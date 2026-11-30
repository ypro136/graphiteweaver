"""Protocol terminal-message and checkpoint-resume tests (FR-005, FR-009, SC-008, T654)."""

import json
from pathlib import Path

import pytest

from harness.graph.executor import GraphExecutor
from harness.graph.schema import GraphDefinition
from harness.protocol.handler import MessageHandler
from harness.protocol.messages import (
    ProtocolMessage,
    ProtocolMessageType,
    create_message,
)

GRAPHS_DIR = Path(__file__).resolve().parents[3] / "graphs"


def load_graph(name: str) -> GraphDefinition:
    return GraphDefinition(**json.loads((GRAPHS_DIR / f"{name}.json").read_text()))


def field(message, key: str):
    payload = message.payload
    if isinstance(payload, dict):
        return payload.get(key)
    return getattr(payload, key, None)


def terminals(messages):
    return [
        message
        for message in messages
        if message.type in (ProtocolMessageType.GRAPH_COMPLETED, ProtocolMessageType.GRAPH_FAILED)
    ]


@pytest.fixture()
def project(tmp_path: Path) -> Path:
    (tmp_path / ".harness").mkdir()
    (tmp_path / ".harness" / "config.yaml").write_text("hitl:\n  timeout_seconds: 1\n")
    return tmp_path


@pytest.mark.asyncio
async def test_handler_emits_exactly_one_terminal_on_failure(project: Path) -> None:
    handler = MessageHandler(str(project))

    async def failing_execute(**_kwargs):
        yield create_message(
            ProtocolMessageType.GRAPH_FAILED,
            {
                "runId": "run-1",
                "graphId": "core-flow",
                "error": {"code": "EXECUTION_FAILED", "message": "boom"},
                "failedNodeId": "reasoner",
                "executionLog": [],
                "durationMs": 1,
            },
        )

    handler.graph_executor.execute = failing_execute  # type: ignore[method-assign]

    message = ProtocolMessage(
        type=ProtocolMessageType.GRAPH_EXECUTE,
        payload={"graphId": "core-flow", "projectRoot": str(project)},
    )

    emitted = [event async for event in handler.handle_graph_execute(message)]

    assert len(terminals(emitted)) == 1
    assert terminals(emitted)[0].type == ProtocolMessageType.GRAPH_FAILED


@pytest.mark.asyncio
async def test_handler_emits_exactly_one_terminal_on_success(project: Path) -> None:
    handler = MessageHandler(str(project))

    async def successful_execute(**_kwargs):
        yield create_message(
            ProtocolMessageType.GRAPH_COMPLETED,
            {
                "runId": "run-2",
                "graphId": "core-flow",
                "finalVariables": {},
                "executionLog": [],
                "durationMs": 2,
            },
        )

    handler.graph_executor.execute = successful_execute  # type: ignore[method-assign]

    message = ProtocolMessage(
        type=ProtocolMessageType.GRAPH_EXECUTE,
        payload={"graphId": "core-flow", "projectRoot": str(project)},
    )

    emitted = [event async for event in handler.handle_graph_execute(message)]

    assert len(terminals(emitted)) == 1
    assert terminals(emitted)[0].type == ProtocolMessageType.GRAPH_COMPLETED


@pytest.mark.asyncio
async def test_checkpoint_resume_continues_from_next_node(project: Path) -> None:
    """SC-008: resuming from a mid-run LangGraph checkpoint skips completed nodes."""
    graph = load_graph("core-flow")
    executor = GraphExecutor(str(project))

    checkpoint_id = None
    logs_first_run = []
    stream = executor.execute(graph, {}, run_id="run-resume")
    try:
        async for message in stream:
            if message.type == ProtocolMessageType.EXECUTION_LOG:
                logs_first_run.append(field(message, "message"))
            if (
                message.type == ProtocolMessageType.EXECUTION_CHECKPOINT
                and field(message, "nodeId") == "planner"
            ):
                checkpoint_id = field(message, "id")
                break
    finally:
        await stream.aclose()

    assert checkpoint_id, "planner checkpoint was not emitted"
    assert logs_first_run[:2] == [
        "prompt engineer(user prompt + Q&A)",
        "planner produced a plan",
    ]

    resumed_executor = GraphExecutor(str(project))
    resumed_logs = []
    async for message in resumed_executor.execute(
        graph, {}, run_id="run-resume", resume_from_checkpoint=checkpoint_id
    ):
        if message.type == ProtocolMessageType.EXECUTION_LOG:
            resumed_logs.append(field(message, "message"))

    # The resumed run continues from the checkpoint's state without replaying
    # the nodes already recorded there.
    assert "prompt engineer(user prompt + Q&A)" not in resumed_logs
    assert "planner produced a plan" not in resumed_logs
    # The last log message is the verification simulation detail (extra_logs)
    assert resumed_logs[-1] == 'Verification simulated: question "Does the implementation satisfy the acceptance criteria?" -> option "Yes"'
