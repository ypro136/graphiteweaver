"""CODER-FIRST policy enforcement for Harness backend.

Per Constitution V: 90-100% of code originates from `call_coder` tool invocations.
The Reasoner selects actions via structured JSON; direct file writes by the Reasoner are prohibited.

Manipulate and BuildRun nodes *apply* a CoderNode's output; their writes are
attributed to the coder call that produced the file instead of being counted as
independent (non-coder) writes. Only writes that cannot be traced to a coder
output are violations.
"""

from dataclasses import dataclass
from typing import Any

from ..utils.logging import get_logger

logger = get_logger("harness.coder_first")


@dataclass
class FileOperation:
    """Represents a file operation during graph execution."""
    path: str
    operation: str  # 'read' | 'write' | 'edit' | 'delete' | 'execute'
    node_type: str
    node_id: str
    timestamp: float


class CoderFirstEnforcer:
    """Enforces CODER-FIRST policy per Constitution V and FR-019.

    Tracks file writes and validates that >= 90% originate from CoderNode output.
    Rejects ReasonerNode direct writes.
    """

    WRITE_OPERATIONS = ("write", "edit", "delete")
    APPLICATION_NODE_TYPES = ("manipulate", "build-run")

    def __init__(self) -> None:
        self.file_writes: list[FileOperation] = []
        self.coder_calls: list[str] = []
        self.total_writes = 0
        self.coder_originated_writes = 0
        self.direct_violations: list[str] = []
        self._coder_owned_paths: set[str] = set()
        self._last_coder_paths: list[str] = []

    def record_file_write(self, operation: FileOperation) -> None:
        """Record a file write operation with its originating node."""
        if operation.operation not in self.WRITE_OPERATIONS:
            # Reads/executes are not file writes and never count as violations.
            return

        self.file_writes.append(operation)

        if operation.node_type == "coder":
            self.total_writes += 1
            self.coder_originated_writes += 1
            self.coder_calls.append(operation.path)
            self._coder_owned_paths.add(operation.path)
            self._last_coder_paths.append(operation.path)
            return

        if operation.node_type in self.APPLICATION_NODE_TYPES and self._last_coder_paths:
            # The node is applying the latest coder output. Attribute the write
            # to the coder call, even when the node does not know the concrete
            # path (Phase 1 simulates the file system).
            self.total_writes += 1
            self.coder_originated_writes += 1
            if operation.path not in self._coder_owned_paths:
                # Map the placeholder path onto the coder artifact it mutates.
                self._coder_owned_paths.add(operation.path)
            return

        self.total_writes += 1
        self.direct_violations.append(
            f"{operation.node_type} node '{operation.node_id}' wrote "
            f"'{operation.path}' ({operation.operation}) without a CoderNode output"
        )

        if operation.node_type == "reasoner":
            logger.warning(
                "coder_first.reasoner_write",
                path=operation.path,
                operation=operation.operation,
            )

    def record_coder_call(self, call_id: str) -> None:
        """Record a call_coder invocation."""
        self.coder_calls.append(call_id)

    def owns_path(self, path: str) -> bool:
        """Return True if the path is owned by a CoderNode output."""
        return path in self._coder_owned_paths

    def validate(self) -> dict[str, Any]:
        """Validate CODER-FIRST compliance.

        Returns dict with:
        - compliant: bool - True if >= 90% of writes originate from CoderNode
        - percentage: float - percentage of coder-originated writes
        - violations: List[str] - list of violation messages
        """
        violations: list[str] = []

        if self.total_writes == 0:
            return {"compliant": True, "percentage": 100.0, "violations": []}

        percentage = (self.coder_originated_writes / self.total_writes) * 100

        if percentage < 90:
            violations.append(
                f"CODER-FIRST compliance: only {percentage:.1f}% of file writes "
                f"originate from CoderNode (required: >= 90%)"
            )

        violations.extend(self.direct_violations)

        return {
            "compliant": percentage >= 90 and len(violations) == 0,
            "percentage": percentage,
            "violations": violations,
        }

    def get_stats(self) -> dict[str, Any]:
        """Get current statistics."""
        return {
            "total_writes": self.total_writes,
            "coder_writes": self.coder_originated_writes,
            "percentage": (
                (self.coder_originated_writes / self.total_writes) * 100
                if self.total_writes > 0
                else 100.0
            ),
            "violations": list(self.direct_violations),
        }

    def reset(self) -> None:
        """Reset the enforcer state."""
        self.file_writes = []
        self.coder_calls = []
        self.total_writes = 0
        self.coder_originated_writes = 0
        self.direct_violations = []
        self._coder_owned_paths = set()
        self._last_coder_paths = []
