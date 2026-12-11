"""CODER-FIRST / single-unit-per-call tracking for the Python backend (FR-019).

Mirrors `CallCoderTracker` in the TypeScript engine: every `call_coder`
invocation may produce at most one file, and the Planner must decompose work
into single-unit steps.
"""

import time
from dataclasses import dataclass, field
from typing import Any


class CallCoderSizingError(Exception):
    """Raised when single-unit-per-call sizing is violated."""

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


@dataclass
class CallCoderInvocation:
    call_id: str
    requested_files: list[str]
    actual_files: list[str] = field(default_factory=list)
    started_at: float = 0.0
    ended_at: float | None = None


class CallCoderTracker:
    """Tracks call_coder invocations vs file operations in real time."""

    def __init__(self) -> None:
        self.invocations: list[CallCoderInvocation] = []
        self.current_call: CallCoderInvocation | None = None
        self.current_files: list[str] = []
        self.planner_units = 0
        self.violations: list[str] = []

    def reset(self) -> None:
        self.invocations = []
        self.current_call = None
        self.current_files = []
        self.planner_units = 0
        self.violations = []

    def start_call(self, call_id: str, requested_files: list[str] | None = None) -> None:
        if self.current_call is not None:
            self.end_call()
        self.current_call = CallCoderInvocation(
            call_id=call_id,
            requested_files=list(requested_files or []),
            started_at=time.time(),
        )
        self.current_files = []

    def record_file_operation(self, path: str) -> None:
        if self.current_call is None:
            self.violations.append(
                f"[call_coder] File operation {path} occurred outside a call_coder invocation"
            )
            return
        if path not in self.current_files:
            self.current_files.append(path)

    def end_call(self, actual_files: list[str] | None = None) -> CallCoderInvocation | None:
        if self.current_call is None:
            return None
        files = actual_files if actual_files else list(self.current_files)
        invocation = CallCoderInvocation(
            call_id=self.current_call.call_id,
            requested_files=self.current_call.requested_files,
            actual_files=list(dict.fromkeys(files)),
            started_at=self.current_call.started_at,
            ended_at=time.time(),
        )
        if len(invocation.actual_files) > 1:
            self.violations.append(
                f"[call_coder] {invocation.call_id} produced "
                f"{len(invocation.actual_files)} files; single-unit sizing requires at most 1"
            )
        self.invocations.append(invocation)
        self.current_call = None
        self.current_files = []
        return invocation

    def record_planner_decomposition(self, plan: Any) -> None:
        """Validate that each planner step targets at most one file."""
        self.planner_units = 0
        self.violations = [
            violation for violation in self.violations if not violation.startswith("[planner]")
        ]
        steps = self._extract_steps(plan)
        if not steps:
            self.violations.append("[planner] Plan did not contain any decomposition steps")
            return

        self.planner_units = len(steps)
        for index, step in enumerate(steps):
            files = step.get("files") if isinstance(step, dict) else None
            if isinstance(files, list) and len(files) > 1:
                self.violations.append(
                    f"[planner] Step {index + 1} targets {len(files)} files; "
                    "single-unit sizing requires at most 1"
                )

    @staticmethod
    def _extract_steps(plan: Any) -> list[Any]:
        if not isinstance(plan, dict):
            return []
        raw = plan.get("steps") or plan.get("tasks") or plan.get("units")
        return raw if isinstance(raw, list) else []

    def get_stats(self) -> dict[str, Any]:
        return {
            "calls": len(self.invocations),
            "planner_units": self.planner_units,
            "violations": list(self.violations),
        }

    def clear_planner_violations(self) -> None:
        """Clear planner violations after they have been handled by forced call_coder injection."""
        self.violations = [
            violation for violation in self.violations if not violation.startswith("[planner]")
        ]

    def validate(self) -> dict[str, Any]:
        violations = list(self.violations)
        if self.current_call is not None:
            violations.append(
                f"[call_coder] {self.current_call.call_id} was not completed"
            )
        return {"compliant": len(violations) == 0, "violations": violations}
