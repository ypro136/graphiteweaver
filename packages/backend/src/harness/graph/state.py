"""LangGraph StateSchema for Harness execution state.

Concurrent fan-out (``dependsOn``, FR-003) requires reducer-annotated channels:
independent branches update the same keys in one super-step and LangGraph must
merge those updates instead of raising INVALID_CONCURRENT_GRAPH_UPDATE.
"""

import operator
from typing import Annotated, Any, TypedDict

from langgraph.graph import StateGraph


def merge_dict(left: dict[str, Any], right: dict[str, Any]) -> dict[str, Any]:
    """Last-write-wins per key merge for concurrent branches."""
    return {**left, **right}


def merge_dicts(left: dict[str, dict[str, Any]], right: dict[str, dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Merge nested per-node dictionaries."""
    merged = dict(left)
    for key, value in right.items():
        if key in merged and isinstance(merged[key], dict) and isinstance(value, dict):
            merged[key] = {**merged[key], **value}
        else:
            merged[key] = value
    return merged


class ExecutionState(TypedDict, total=False):
    """State schema for graph execution."""

    # Core execution state (written once at start, never in a node update)
    run_id: str
    graph_id: str
    project_root: str

    # Current execution state
    current_node_id: str | None
    completed_nodes: Annotated[list[str], operator.add]
    failed_nodes: Annotated[list[str], operator.add]

    # Variables and data
    variables: Annotated[dict[str, Any], merge_dict]
    node_outputs: Annotated[dict[str, dict[str, Any]], merge_dicts]
    # Last simulation result per node, used to emit logs without re-executing.
    node_results: Annotated[dict[str, dict[str, Any]], merge_dicts]

    # File operations tracking
    file_operations: Annotated[list[dict[str, Any]], operator.add]

    # Symbol index and repo map
    symbol_index: dict[str, Any] | None
    repo_map: dict[str, Any] | None

    # Memory and skills
    memory: str | None
    loaded_skills: Annotated[list[dict[str, Any]], operator.add]

    # Subagents
    subagents: Annotated[list[dict[str, Any]], operator.add]

    # Checkpoints
    checkpoints: Annotated[list[str], operator.add]

    # Status
    status: str  # running, completed, failed, paused
    error: str | None

    # HITL approval
    approval_pending: dict[str, Any] | None

    # Node statuses for conditional edges
    node_statuses: Annotated[dict[str, str], merge_dict]


def create_state_schema() -> Any:
    """Create the StateGraph schema for execution."""
    return StateGraph(ExecutionState)
