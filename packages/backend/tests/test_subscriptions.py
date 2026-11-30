"""log:subscribe streaming and execution:variables (FR-005, T708)."""

import asyncio
import json
from pathlib import Path

import pytest

from harness.graph.executor import GraphExecutor
from harness.graph.schema import GraphDefinition
from harness.protocol.handler import MessageHandler
from harness.protocol.messages import ProtocolMessage, ProtocolMessageType, create_message

GRAPHS = Path(__file__).resolve().parents[3] / "graphs"


@pytest.mark.asyncio
async def test_log_subscribe_queues_execution_events(tmp_path: Path) -> None:
    handler = MessageHandler(str(tmp_path))
    handler.active_runs["run-sub"] = {}
    queues = []
    handler.on_log_subscriber = queues.append

    response = await handler.handle_log_subscribe(
        ProtocolMessage(
            type=ProtocolMessageType.LOG_SUBSCRIBE, payload={"runId": "run-sub"}
        )
    )
    assert response is not None and response.error is None
    assert len(queues) == 1

    event = create_message(
        ProtocolMessageType.EXECUTION_LOG,
        {"nodeId": "n1", "nodeType": "reasoner", "message": "reasoner reasoned"},
    )
    handler._publish("run-sub", event)

    received = await asyncio.wait_for(queues[0].get(), timeout=1)
    assert received.type == ProtocolMessageType.EXECUTION_LOG


@pytest.mark.asyncio
async def test_executor_emits_execution_variables(tmp_path: Path) -> None:
    (tmp_path / ".harness").mkdir()
    graph = GraphDefinition(**json.loads((GRAPHS / "core-flow.json").read_text()))
    executor = GraphExecutor(str(tmp_path))

    types = []
    async for message in executor.execute(graph, {"task": "vars"}, run_id="vars-run"):
        types.append(message.type)

    assert ProtocolMessageType.EXECUTION_VARIABLES in types
