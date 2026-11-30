"""Node registry for Harness backend."""

from typing import Any

from .agent_nodes import NODE_REGISTRY as AGENT_NODE_REGISTRY
from .control_nodes import HumanInTheLoopNode
from .special_nodes import (
    ArrayFanoutNode,
    SemifDecisionNode,
    TextAppendNode,
    TextInputNode,
    StringToObjectNode,
    ObjectToStringNode,
    ObjectToArrayNode,
)
from .tool_nodes import (
    BuildRunNode,
    ContextManagerNode,
    FileGetterNode,
    ManipulateNode,
    MemoryManagerNode,
    SkillLoaderNode,
    SubagentSpawnerNode,
    TaskPlannerNode,
    UserInteractionNode,
)

# Combined registry
NODE_REGISTRY: dict[str, type] = {
    **AGENT_NODE_REGISTRY,
    "file-getter": FileGetterNode,
    "user-interaction": UserInteractionNode,
    "manipulate": ManipulateNode,
    "build-run": BuildRunNode,
    "task-planner": TaskPlannerNode,
    "subagent-spawner": SubagentSpawnerNode,
    "skill-loader": SkillLoaderNode,
    "memory-manager": MemoryManagerNode,
    "context-manager": ContextManagerNode,
    "human-in-the-loop": HumanInTheLoopNode,
    "text-input": TextInputNode,
    "text-append": TextAppendNode,
    "array-fanout": ArrayFanoutNode,
    "semif": SemifDecisionNode,
    "string-to-object": StringToObjectNode,
    "object-to-string": ObjectToStringNode,
    "object-to-array": ObjectToArrayNode,
}


def get_node_class(node_type: str) -> type | None:
    """Get node class by type."""
    return NODE_REGISTRY.get(node_type)


def create_node(node_type: str, node: Any) -> Any | None:
    """Create node instance by type."""
    cls = get_node_class(node_type)
    if cls:
        return cls(node)
    return None


def get_all_node_types() -> list:
    """Get all registered node types."""
    return list(NODE_REGISTRY.keys())