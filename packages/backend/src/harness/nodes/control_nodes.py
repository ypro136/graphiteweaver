"""Control node implementations for Harness backend - Phase 1 simulation."""

from typing import Any

from .base import BaseNode, SimulationResult
from .simulation_strings import (
    HUMAN_IN_THE_LOOP_APPROVED,
    HUMAN_IN_THE_LOOP_AWAITING,
    HUMAN_IN_THE_LOOP_DENIED,
)


class HumanInTheLoopNode(BaseNode):
    """Human in the Loop node - requires human approval for sensitive operations.

    Call count is tracked per-run via context (not class variable) to ensure
    deterministic behavior across graph executions.
    """

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        # Get per-run call count from context
        hitl_state = context.get("_hitl_state", {})
        call_count = hitl_state.get("call_count", 0) + 1
        hitl_state["call_count"] = call_count
        context["_hitl_state"] = hitl_state

        call_mod = call_count % 3

        if call_mod == 1:
            return SimulationResult(
                # The deterministic fallback decision is approval; a live
                # client can still deny/modify while the node is waiting.
                output_values={"decision": {"approved": True}},
                log_message=HUMAN_IN_THE_LOOP_AWAITING,
                delay_ms=5000,
            )
        elif call_mod == 2:
            return SimulationResult(
                output_values={"decision": {"approved": True}},
                log_message=HUMAN_IN_THE_LOOP_APPROVED,
                delay_ms=100,
            )
        else:
            return SimulationResult(
                output_values={"decision": {"approved": False}},
                log_message=HUMAN_IN_THE_LOOP_DENIED,
                delay_ms=100,
            )

    def validate(self) -> bool:
        return True


# Registry for control node classes
CONTROL_NODE_REGISTRY = {
    "human-in-the-loop": HumanInTheLoopNode,
}


def get_control_node_class(node_type: str) -> type[BaseNode] | None:
    """Get control node class by type."""
    return CONTROL_NODE_REGISTRY.get(node_type)