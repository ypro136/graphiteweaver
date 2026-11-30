"""node:started must be emitted before the node executes (T696)."""

import asyncio
import json
import time
from pathlib import Path

import pytest

from harness.graph.executor import GraphExecutor
from harness.graph.schema import GraphDefinition
from harness.nodes.agent_nodes import ReasonerNode
from harness.nodes.base import SimulationResult
from harness.nodes.registry import NODE_REGISTRY
from harness.protocol.messages import ProtocolMessageType

GRAPHS = Path(__file__).resolve().parents[3] / "graphs"


def field(message, key: str):
    payload = message.payload
    if isinstance(payload, dict):
        return payload.get(key)
    return getattr(payload, key, None)


@pytest.mark.asyncio
async def test_node_started_precedes_execution(tmp_path: Path, monkeypatch) -> None:
    class SlowReasoner(ReasonerNode):
        async def execute(self, inputs, context):
            await asyncio.sleep(0.25)
            return await super().execute(inputs, context)

    monkeypatch.setitem(NODE_REGISTRY, "reasoner", SlowReasoner)
    (tmp_path / ".harness").mkdir()
    graph = GraphDefinition(**json.loads((GRAPHS / "core-flow.json").read_text()))

    executor = GraphExecutor(str(tmp_path))
    started: list[float] = []
    completed: list[float] = []
    first_log_after_start: dict[str, float] = {}

    async def sink(message):
        if message.type == ProtocolMessageType.NODE_STARTED:
            if field(message, "nodeId") == "reasoner":
                started.append(time.monotonic())
        return None

    executor.set_message_sink(sink)

    async for message in executor.execute(graph, {}, run_id="order-run"):
        if message.type == ProtocolMessageType.EXECUTION_LOG and field(message, "nodeId") == "reasoner":
            first_log_after_start.setdefault("reasoner", time.monotonic())
        if message.type == ProtocolMessageType.NODE_COMPLETED and field(message, "nodeId") == "reasoner":
            completed.append(time.monotonic())

    assert len(started) == len(completed) == 2
    assert completed[0] - started[0] >= 0.2
    # The log for the node arrives after the start (not before execution).
    assert "reasoner" in first_log_after_start
    assert first_log_after_start["reasoner"] >= started[0] + 0.2
