"""Shared simulation helpers for Phase 1."""

from typing import Any


def simulate_delay(delay_ms: int) -> None:
    """Simulate execution delay."""
    import time
    time.sleep(delay_ms / 1000.0)


def create_log_entry(node_id: str, node_type: str, message: str, level: str = "info") -> dict[str, Any]:
    """Create an execution log entry."""
    import time
    return {
        "timestamp": int(time.time() * 1000),
        "nodeId": node_id,
        "nodeType": node_type,
        "message": message,
        "level": level,
    }