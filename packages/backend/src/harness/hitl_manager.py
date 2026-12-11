"""Human-in-the-Loop (HITL) Manager for Harness backend.

This module provides async futures-based approval queue, timeout handling,
and fallback actions for human-in-the-loop nodes per FR-009, FR-016, and
Constitution VII.

The HITL manager coordinates between:
- The graph executor (which pauses nodes awaiting approval)
- The protocol layer (which receives node:approve/deny/modify messages)
- The message sink (which emits node:waiting_approval events)

Design:
- Uses asyncio.Future for each pending approval (no polling/sleep loops)
- Configurable timeout with spec-compliant fallback actions (retry/skip/fail)
- Legacy timeout_action support (approve/deny/escalate)
- Thread-safe approval queue per run_id/node_id
"""

import asyncio
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from typing import Any, Callable, Awaitable

from .protocol.messages import (
    ProtocolMessage,
    ProtocolMessageType,
    NodeWaitingApprovalPayload,
    create_message,
)
from .utils.logging import get_logger


logger = get_logger("harness.hitl")


class FallbackAction(str, Enum):
    """Spec-compliant fallback actions for HITL timeout (FR-009, FR-016)."""

    RETRY = "retry"  # Re-queue the node for another approval attempt
    SKIP = "skip"  # Continue execution as if approved with empty output
    FAIL = "fail"  # Fail the node, traverse failure edges


class LegacyTimeoutAction(str, Enum):
    """Legacy timeout action values (backward compatibility)."""

    APPROVE = "approve"
    DENY = "deny"
    ESCALATE = "escalate"  # Treat as deny for safety


@dataclass
class ApprovalRequest:
    """Represents a pending HITL approval request."""

    run_id: str
    node_id: str
    operation: str
    details: dict[str, Any]
    timeout_ms: int
    timeout_action: str  # Legacy: approve/deny/escalate
    approval_fallback: FallbackAction | None  # Spec-compliant: retry/skip/fail
    approval_id: str = field(default_factory=lambda: str(uuid.uuid4()))
    created_at: datetime = field(default_factory=datetime.now)
    future: asyncio.Future[dict[str, Any]] = field(default_factory=lambda: asyncio.get_running_loop().create_future())

    def to_payload(self) -> NodeWaitingApprovalPayload:
        """Convert to protocol payload for node:waiting_approval message."""
        return NodeWaitingApprovalPayload(
            runId=self.run_id,
            nodeId=self.node_id,
            operation=self.operation,
            details=self.details,
            timeoutMs=self.timeout_ms,
            timeoutAction=self.timeout_action,
            approvalFallback=self.approval_fallback.value if self.approval_fallback else None,
        )

    def build_fallback_decision(self) -> dict[str, Any]:
        """Build the fallback decision based on configuration.

        Spec-compliant approvalFallback takes precedence over legacy timeoutAction.
        """
        if self.approval_fallback is not None:
            # Spec-compliant fallback (FR-009, FR-016)
            return {
                "approved": False,
                "fallback": self.approval_fallback.value,
                "reason": f"Approval timed out (fallback: {self.approval_fallback.value})",
                "timedOut": True,
            }
        else:
            # Legacy timeoutAction behavior
            if self.timeout_action == LegacyTimeoutAction.APPROVE.value:
                return {
                    "approved": True,
                    "reason": "Approval timed out (legacy: auto-approve)",
                    "timedOut": True,
                }
            elif self.timeout_action == LegacyTimeoutAction.ESCALATE.value:
                logger.warning(
                    "hitl.timeout_escalate",
                    run_id=self.run_id,
                    node_id=self.node_id,
                )
                return {
                    "approved": False,
                    "reason": "Approval timed out (escalated to deny)",
                    "timedOut": True,
                }
            else:  # deny (default)
                return {
                    "approved": False,
                    "reason": "Approval timed out",
                    "timedOut": True,
                }


class HitlManager:
    """Manages HITL approval queues and timeout handling.

    This class is designed to be instantiated once per GraphExecutor and shared
    across the daemon's message handler for resolving approvals from protocol messages.
    """

    def __init__(
        self,
        default_timeout_ms: int = 300000,  # 5 minutes default
        default_timeout_action: str = "deny",
        default_allow_modify: bool = True,
        message_sink: Callable[[ProtocolMessage], Awaitable[dict[str, Any] | None]] | None = None,
    ):
        """Initialize the HITL manager.

        Args:
            default_timeout_ms: Default approval timeout in milliseconds (default 300s)
            default_timeout_action: Legacy timeout action (approve/deny/escalate)
            default_allow_modify: Whether to allow config/input modifications on approve
            message_sink: Optional callback to emit protocol messages (e.g., node:waiting_approval)
        """
        self.default_timeout_ms = default_timeout_ms
        self.default_timeout_action = default_timeout_action
        self.default_allow_modify = default_allow_modify
        self.message_sink = message_sink

        # Pending approvals: run_id -> node_id -> ApprovalRequest
        self._pending_approvals: dict[str, dict[str, ApprovalRequest]] = {}

        # Track completed approvals to prevent duplicate resolution
        self._resolved_approvals: set[tuple[str, str]] = set()

    def set_message_sink(
        self,
        sink: Callable[[ProtocolMessage], Awaitable[dict[str, Any] | None]] | None,
    ) -> None:
        """Update the message sink callback."""
        self.message_sink = sink

    def request_approval(
        self,
        run_id: str,
        node_id: str,
        operation: str,
        details: dict[str, Any],
        timeout_ms: int | None = None,
        timeout_action: str | None = None,
        approval_fallback: FallbackAction | None = None,
    ) -> asyncio.Future[dict[str, Any]]:
        """Create or reuse an approval future for a node.

        This is called by the graph executor when a human-in-the-loop node executes.
        The future resolves when:
        - An approval decision is received via resolve_approval()
        - The timeout expires (fallback decision is used)

        Args:
            run_id: Unique run identifier
            node_id: Node identifier awaiting approval
            operation: Human-readable operation description
            details: Additional context for the approval decision
            timeout_ms: Override default timeout (milliseconds)
            timeout_action: Override legacy timeout action
            approval_fallback: Spec-compliant fallback action (retry/skip/fail)

        Returns:
            Future that resolves to the approval decision dict
        """
        run_approvals = self._pending_approvals.setdefault(run_id, {})
        existing = run_approvals.get(node_id)

        if existing is not None and not existing.future.done():
            # Reuse existing pending approval (idempotent)
            logger.debug("hitl.approval_reused", run_id=run_id, node_id=node_id)
            return existing.future

        # Create new approval request
        request = ApprovalRequest(
            run_id=run_id,
            node_id=node_id,
            operation=operation,
            details=details,
            timeout_ms=timeout_ms or self.default_timeout_ms,
            timeout_action=timeout_action or self.default_timeout_action,
            approval_fallback=approval_fallback,
        )
        run_approvals[node_id] = request

        # Emit node:waiting_approval event if message sink is available
        if self.message_sink is not None:
            asyncio.create_task(self._emit_waiting_approval(request))

        logger.info(
            "hitl.approval_requested",
            run_id=run_id,
            node_id=node_id,
            approval_id=request.approval_id,
            timeout_ms=request.timeout_ms,
            fallback=request.approval_fallback.value if request.approval_fallback else request.timeout_action,
        )

        return request.future

    async def _emit_waiting_approval(self, request: ApprovalRequest) -> None:
        """Emit node:waiting_approval protocol message."""
        try:
            message = create_message(
                ProtocolMessageType.NODE_WAITING_APPROVAL,
                request.to_payload(),
            )
            await self.message_sink(message)
        except Exception as e:
            logger.error(
                "hitl.emit_waiting_approval_failed",
                run_id=request.run_id,
                node_id=request.node_id,
                error=str(e),
            )

    async def wait_for_approval(
        self,
        run_id: str,
        node_id: str,
        timeout_ms: int | None = None,
        fallback: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Wait for an approval decision with timeout and fallback.

        This is the main entry point for the graph executor to block on HITL.

        Args:
            run_id: Unique run identifier
            node_id: Node identifier awaiting approval
            timeout_ms: Override timeout for this specific wait
            fallback: Pre-built fallback decision (if None, uses request's config)

        Returns:
            Approval decision dict with keys: approved, fallback?, reason, timedOut, modified?, modifiedInputs?
        """
        run_approvals = self._pending_approvals.get(run_id, {})
        request = run_approvals.get(node_id)

        if request is None:
            # No pending approval - this shouldn't happen in normal flow
            logger.warning(
                "hitl.no_pending_approval",
                run_id=run_id,
                node_id=node_id,
            )
            return fallback or {"approved": False, "reason": "No approval requested", "timedOut": False}

        effective_timeout = timeout_ms or request.timeout_ms
        effective_fallback = fallback or request.build_fallback_decision()

        try:
            decision = await asyncio.wait_for(request.future, timeout=max(effective_timeout, 1) / 1000.0)
            logger.info(
                "hitl.approval_resolved",
                run_id=run_id,
                node_id=node_id,
                approved=decision.get("approved"),
                timed_out=decision.get("timedOut", False),
            )
            return decision
        except TimeoutError:
            logger.info(
                "hitl.approval_timeout",
                run_id=run_id,
                node_id=node_id,
                fallback=effective_fallback.get("fallback"),
            )
            return effective_fallback
        finally:
            # Clean up the pending approval
            run_approvals.pop(node_id, None)
            self._resolved_approvals.add((run_id, node_id))

    def resolve_approval(
        self,
        run_id: str,
        node_id: str,
        decision: dict[str, Any],
    ) -> bool:
        """Deliver an approval decision to a waiting node.

        Called by the protocol handler when node:approve/deny/modify is received.

        Args:
            run_id: Unique run identifier
            node_id: Node identifier awaiting approval
            decision: Decision dict with keys:
                - approved (bool): Whether approved
                - modified (dict|None): Optional config modifications
                - modifiedInputs (dict|None): Optional input modifications
                - fallback (str|None): Spec-compliant fallback (retry/skip/fail)
                - reason (str): Reason for denial/timeout

        Returns:
            True if the approval was delivered, False if not found or already resolved
        """
        # Check if already resolved (idempotent)
        if (run_id, node_id) in self._resolved_approvals:
            logger.debug("hitl.already_resolved", run_id=run_id, node_id=node_id)
            return False

        run_approvals = self._pending_approvals.get(run_id, {})
        request = run_approvals.get(node_id)

        if request is None or request.future.done():
            logger.warning(
                "hitl.approval_not_found_or_done",
                run_id=run_id,
                node_id=node_id,
            )
            return False

        # Validate decision structure
        validated_decision = self._validate_decision(decision)
        request.future.set_result(validated_decision)

        logger.info(
            "hitl.approval_delivered",
            run_id=run_id,
            node_id=node_id,
            approved=validated_decision.get("approved"),
            has_modified=bool(validated_decision.get("modified")),
        )

        return True

    def _validate_decision(self, decision: dict[str, Any]) -> dict[str, Any]:
        """Validate and normalize an approval decision."""
        validated = {
            "approved": bool(decision.get("approved", False)),
            "reason": str(decision.get("reason", "")),
        }

        # Handle spec-compliant fallback
        fallback = decision.get("fallback")
        if fallback in (FallbackAction.RETRY.value, FallbackAction.SKIP.value, FallbackAction.FAIL.value):
            validated["fallback"] = fallback

        # Handle modifications (only if allowed)
        if self.default_allow_modify:
            modified = decision.get("modified")
            if isinstance(modified, dict) and modified:
                validated["modified"] = modified

            modified_inputs = decision.get("modifiedInputs")
            if isinstance(modified_inputs, dict) and modified_inputs:
                validated["modifiedInputs"] = modified_inputs

        return validated

    def cancel_approval(self, run_id: str, node_id: str, reason: str = "Cancelled") -> bool:
        """Cancel a pending approval (e.g., on graph stop/pause).

        Args:
            run_id: Unique run identifier
            node_id: Node identifier awaiting approval
            reason: Cancellation reason

        Returns:
            True if cancelled, False if not found
        """
        run_approvals = self._pending_approvals.get(run_id, {})
        request = run_approvals.get(node_id)

        if request is None or request.future.done():
            return False

        request.future.set_result({
            "approved": False,
            "reason": reason,
            "timedOut": False,
            "cancelled": True,
        })
        run_approvals.pop(node_id, None)
        self._resolved_approvals.add((run_id, node_id))

        logger.info("hitl.approval_cancelled", run_id=run_id, node_id=node_id, reason=reason)
        return True

    def cancel_all_for_run(self, run_id: str, reason: str = "Run stopped") -> int:
        """Cancel all pending approvals for a run.

        Args:
            run_id: Unique run identifier
            reason: Cancellation reason

        Returns:
            Number of approvals cancelled
        """
        run_approvals = self._pending_approvals.get(run_id, {})
        count = 0

        for node_id, request in run_approvals.items():
            if not request.future.done():
                request.future.set_result({
                    "approved": False,
                    "reason": reason,
                    "timedOut": False,
                    "cancelled": True,
                })
                self._resolved_approvals.add((run_id, node_id))
                count += 1

        if count > 0:
            run_approvals.clear()
            logger.info("hitl.all_cancelled_for_run", run_id=run_id, count=count, reason=reason)

        return count

    def get_pending_approvals(self, run_id: str) -> dict[str, dict[str, Any]]:
        """Get info about pending approvals for a run (for debugging/monitoring)."""
        run_approvals = self._pending_approvals.get(run_id, {})
        return {
            node_id: {
                "approval_id": req.approval_id,
                "operation": req.operation,
                "created_at": req.created_at.isoformat(),
                "timeout_ms": req.timeout_ms,
                "fallback": req.approval_fallback.value if req.approval_fallback else req.timeout_action,
            }
            for node_id, req in run_approvals.items()
            if not req.future.done()
        }

    def cleanup_run(self, run_id: str) -> None:
        """Clean up all state for a completed run."""
        self._pending_approvals.pop(run_id, None)
        # Remove resolved approvals for this run
        self._resolved_approvals = {
            (r, n) for r, n in self._resolved_approvals if r != run_id
        }


def create_hitl_manager_from_config(
    config: dict[str, Any],
    message_sink: Callable[[ProtocolMessage], Awaitable[dict[str, Any] | None]] | None = None,
) -> HitlManager:
    """Create a HitlManager from configuration dict.

    Expected config keys:
    - hitl.timeout_seconds (int, default 300)
    - hitl.timeout_action (str, default "deny")
    - hitl.allow_modify (bool, default true)
    """
    timeout_seconds = int(config.get("timeout_seconds", 300))
    timeout_action = str(config.get("timeout_action", "deny"))
    allow_modify = bool(config.get("allow_modify", True))

    return HitlManager(
        default_timeout_ms=max(1, timeout_seconds) * 1000,
        default_timeout_action=timeout_action,
        default_allow_modify=allow_modify,
        message_sink=message_sink,
    )


__all__ = [
    "HitlManager",
    "ApprovalRequest",
    "FallbackAction",
    "LegacyTimeoutAction",
    "create_hitl_manager_from_config",
]