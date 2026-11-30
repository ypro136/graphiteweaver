"""Base node class for Harness backend nodes."""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

from ..graph.schema import GraphNode


@dataclass
class SimulationResult:
    """Result of node simulation."""
    output_values: dict[str, Any]
    log_message: str
    delay_ms: int | None = None
    # Additional deterministic log lines emitted after the primary message
    # (e.g. the subagent report following the spawn message).
    extra_logs: list[str] = field(default_factory=list)


class BaseNode(ABC):
    """Base class for all node implementations."""
    
    def __init__(self, node: GraphNode):
        self.node = node
        self.config = node.config
    
    @abstractmethod
    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        """Execute the node with given inputs and context."""
        pass
    
    @abstractmethod
    def validate(self) -> bool:
        """Validate node configuration."""
        pass
    
    def get_config(self, key: str, default: Any = None) -> Any:
        """Get configuration value."""
        return self.config.get(key, default)
    
    def get_input(self, inputs: dict[str, Any], key: str, default: Any = None) -> Any:
        """Get input value."""
        return inputs.get(key, default)