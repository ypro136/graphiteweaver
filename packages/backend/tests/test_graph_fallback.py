"""Built-in graph fallback tests (FR-018, SC-006)."""

import os
from pathlib import Path
from unittest.mock import patch

import pytest

from harness.protocol.handler import MessageHandler


@pytest.fixture()
def handler(tmp_path: Path) -> MessageHandler:
    return MessageHandler(project_root=str(tmp_path))


@pytest.mark.asyncio
async def test_single_loop_falls_back_to_builtin(handler: MessageHandler) -> None:
    """single-loop resolves from the bundled graphs directory when no project graph exists."""
    env = {key: value for key, value in os.environ.items() if key != "HARNESS_PLANNER"}
    with patch.dict(os.environ, env, clear=True):
        graph = await handler._load_graph("single-loop", str(handler.project_root))

    assert graph is not None
    assert graph.id == "single-loop"
    node_ids = {node.id for node in graph.nodes}
    assert {"prompt-engineer", "planner", "reasoner", "coder", "verification"} <= node_ids


@pytest.mark.asyncio
async def test_planner_env_switches_single_loop(handler: MessageHandler) -> None:
    """HARNESS_PLANNER=1 replaces the default single-loop graph with planner."""
    with patch.dict(os.environ, {"HARNESS_PLANNER": "1"}):
        graph = await handler._load_graph("single-loop", str(handler.project_root))

    assert graph is not None
    assert graph.id == "planner"
    assert "task-planner" in {node.id for node in graph.nodes}


@pytest.mark.asyncio
async def test_planner_graph_loads_directly(handler: MessageHandler) -> None:
    """The planner graph can be requested explicitly regardless of HARNESS_PLANNER."""
    with patch.dict(os.environ, {"HARNESS_PLANNER": "0"}):
        graph = await handler._load_graph("planner", str(handler.project_root))

    assert graph is not None
    assert graph.id == "planner"


@pytest.mark.asyncio
async def test_unknown_graph_returns_none(handler: MessageHandler) -> None:
    """Missing graphs return None instead of raising."""
    assert await handler._load_graph("does-not-exist", str(handler.project_root)) is None
