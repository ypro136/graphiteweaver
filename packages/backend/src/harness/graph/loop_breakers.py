"""Deterministic loop breakers for the Harness backend executor.

Per FR-020 and Constitution IV the guards are configuration driven and must
make unbounded cycles (e.g. verification -> reasoner -> coder -> verification)
impossible. When a guard trips, execution fails with a deterministic error
instead of looping until a budget is exhausted.
"""

from dataclasses import dataclass, field


class LoopBreakerError(Exception):
    """Raised when a deterministic loop breaker trips."""

    def __init__(self, guard: str, message: str):
        super().__init__(message)
        self.guard = guard
        self.message = message


@dataclass
class LoopBreakerConfig:
    """Configuration for the deterministic guards (FR-020)."""

    max_retries: int = 3
    max_same_tool_without_verify: int = 3
    max_success_without_verify: int = 5
    require_read_before_edit: bool = True
    anti_read_enabled: bool = True
    # Node types that are "harness loops" - intentional loops like SemIf decisions
    # that loop back for revision. These get a higher retry limit so the user
    # can control the loop, but there's still a safety cap.
    harness_loop_node_types: list[str] = field(default_factory=lambda: ["semif", "text-input"])
    # Maximum retries for harness loop nodes (default: 10, higher than normal 3)
    harness_loop_max_retries: int = 10


@dataclass
class _NodeRecord:
    attempts: int = 0
    successes_without_verify: int = 0


class LoopBreakers:
    """Enforces the five deterministic guards from FR-020."""

    VERIFICATION_NODE_TYPE = "verification"
    REASONER_NODE_TYPE = "reasoner"
    READ_NODE_TYPE = "file-getter"
    WRITE_NODE_TYPES = ("manipulate",)
    EXECUTE_NODE_TYPES = ("build-run",)

    def __init__(self, config: LoopBreakerConfig | None = None):
        self.config = config or LoopBreakerConfig()
        # Set by the executor: the success-without-verify guard only applies
        # to graphs that contain no verification node at all (FR-020); graphs
        # with a verification node are bounded by the retry limiter instead.
        self.graph_has_verification = True
        self.reset()

    def reset(self) -> None:
        self._records: dict[str, _NodeRecord] = {}
        self._tool_calls: list[str] = []
        self._successes_without_verify = 0
        self._reads: dict[str, int] = {}
        self._write_count = 0
        self._read_observed = False

    # ------------------------------------------------------------------
    # Guard evaluation
    # ------------------------------------------------------------------
    def validate_before_node(self, node_id: str, node_type: str) -> None:
        """Validate a node transition, raising :class:`LoopBreakerError`."""
        record = self._records.setdefault(node_id, _NodeRecord())

        # RetryLimiter: max retries per node (max_retries retries after the
        # first attempt -> max_retries + 1 total attempts).
        # Skip for harness loop node types (e.g., SemIf decisions that
        # intentionally loop back for user revision).
        if node_type not in self.config.harness_loop_node_types:
            if record.attempts > self.config.max_retries:
                raise LoopBreakerError(
                    "RetryLimiter",
                    f"Node '{node_id}' exceeded the retry limit "
                    f"({self.config.max_retries} retries, {record.attempts} attempts)",
                )
        else:
            # Harness loops get a higher retry limit so the user can control
            # the loop, but there's still a safety cap.
            if record.attempts > self.config.harness_loop_max_retries:
                raise LoopBreakerError(
                    "RetryLimiter",
                    f"Harness loop node '{node_id}' exceeded the harness retry limit "
                    f"({self.config.harness_loop_max_retries} retries, {record.attempts} attempts)",
                )

        # ReadBeforeEditGate: writes must be preceded by a read (FR-020).
        if (
            self.config.require_read_before_edit
            and node_type in self.WRITE_NODE_TYPES
            and not self._read_observed
        ):
            raise LoopBreakerError(
                "ReadBeforeEditGate",
                f"Node '{node_id}' ({node_type}) ran before any file read; "
                "a FileGetter node must precede edits/execution",
            )

        # AntiReadRules: refuse to re-read an unchanged file in the same
        # context window. A file is "unchanged" if no write happened since the
        # previous read of that path.
        if self.config.anti_read_enabled and node_type == self.READ_NODE_TYPE:
            path = self._node_path(node_id)
            if path in self._reads and self._reads[path] == self._write_count:
                raise LoopBreakerError(
                    "AntiReadRules",
                    f"Re-reading unchanged file '{path}' is prohibited within the "
                    "same context window",
                )

        # ToolRepetitionGuard: the same tool call repeated without an
        # intervening verification forces a failure.
        if node_type in self.WRITE_NODE_TYPES + self.EXECUTE_NODE_TYPES:
            signature = f"{node_type}:{self._node_path(node_id)}"
            repeats = self._count_current_repeats(signature)
            if repeats >= self.config.max_same_tool_without_verify:
                raise LoopBreakerError(
                    "ToolRepetitionGuard",
                    f"Tool call '{signature}' repeated {repeats} times without "
                    "verification",
                )

        # SuccessWithoutVerifyGuard: too many successful steps with no check.
        if (
            not self.graph_has_verification
            and self._successes_without_verify >= self.config.max_success_without_verify
        ):
            raise LoopBreakerError(
                "SuccessWithoutVerifyGuard",
                f"{self._successes_without_verify} successful node executions "
                "without a VerificationNode",
            )

    def _node_path(self, node_id: str) -> str:
        """Path used for tool signatures.

        Phase 1 simulation is path-agnostic; the node id identifies the
        operation for repetition and anti-read accounting.
        """
        return node_id

    def _count_current_repeats(self, signature: str) -> int:
        repeats = 0
        for call in reversed(self._tool_calls):
            if call == signature:
                repeats += 1
            else:
                break
        return repeats

    # ------------------------------------------------------------------
    # Recording
    # ------------------------------------------------------------------
    def record_node_execution(
        self,
        node_id: str,
        node_type: str,
        status: str,
        tool_signature: str | None = None,
    ) -> None:
        """Record the outcome of a node execution."""
        record = self._records.setdefault(node_id, _NodeRecord())
        record.attempts += 1

        if node_type == self.VERIFICATION_NODE_TYPE:
            # A verification resets the success and repetition counters.
            self._successes_without_verify = 0
            self._tool_calls.clear()
            record.successes_without_verify = 0
            return

        if node_type == self.READ_NODE_TYPE:
            self._read_observed = True
            self._reads[self._node_path(node_id)] = self._write_count
            return

        if node_type in self.WRITE_NODE_TYPES:
            self._write_count += 1
            self._reads.pop(self._node_path(node_id), None)

        if status == "completed":
            self._successes_without_verify += 1
            record.successes_without_verify += 1
            if node_type in self.WRITE_NODE_TYPES + self.EXECUTE_NODE_TYPES:
                self._tool_calls.append(
                    tool_signature or f"{node_type}:{self._node_path(node_id)}"
                )

    def get_stats(self) -> dict[str, object]:
        """Return loop breaker statistics for diagnostics."""
        return {
            "nodes": {
                node_id: {"attempts": record.attempts}
                for node_id, record in self._records.items()
            },
            "successes_without_verify": self._successes_without_verify,
            "read_observed": self._read_observed,
            "writes": self._write_count,
        }
