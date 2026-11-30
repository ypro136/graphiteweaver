"""Node implementations for Harness backend."""

from typing import Any

from .agent_nodes import NODE_REGISTRY as AGENT_NODE_REGISTRY
from .control_nodes import CONTROL_NODE_REGISTRY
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

# Combined registry for all node types
NODE_REGISTRY = {
    **AGENT_NODE_REGISTRY,
    **CONTROL_NODE_REGISTRY,
    "file-getter": FileGetterNode,
    "user-interaction": UserInteractionNode,
    "manipulate": ManipulateNode,
    "build-run": BuildRunNode,
    "task-planner": TaskPlannerNode,
    "subagent-spawner": SubagentSpawnerNode,
    "skill-loader": SkillLoaderNode,
    "memory-manager": MemoryManagerNode,
    "context-manager": ContextManagerNode,
}


def get_node_class(node_type: str) -> Any:
    """Get node class by type."""
    return NODE_REGISTRY.get(node_type)


__all__ = [
    "NODE_REGISTRY",
    "get_node_class",
    "FileGetterNode",
    "UserInteractionNode",
    "ManipulateNode",
    "BuildRunNode",
    "TaskPlannerNode",
    "SubagentSpawnerNode",
    "SkillLoaderNode",
    "MemoryManagerNode",
    "ContextManagerNode",
]