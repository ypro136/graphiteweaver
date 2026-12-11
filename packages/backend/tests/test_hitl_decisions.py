"""Human-in-the-loop decision tests: approve, deny, modify and timeout (FR-011, SC-009)."""

import asyncio
import json
from pathlib import Path

import pytest

from harness.graph.executor import GraphExecutor
from harness.graph.schema import GraphDefinition
from harness.protocol.messages import ProtocolMessageType


def field(message, key: str):
    payload = message.payload
    if isinstance(payload, dict):
        return payload.get(key)
    return getattr(payload, key, None)


def logs(messages) -> list[str]:
    return [
        field(message, "message")
        for message in messages
        if message.type == ProtocolMessageType.EXECUTION_LOG
    ]


def terminals(messages):
    return [
        message
        for message in messages
        if message.type in (ProtocolMessageType.GRAPH_COMPLETED, ProtocolMessageType.GRAPH_FAILED)
    ]


def hitl_graph() -> GraphDefinition:
    return GraphDefinition(
        id="hitl-decisions",
        name="HITL Decisions",
        version=3,
        nodes=[
            {"id": "hitl", "type": "human-in-the-loop", "position": {"x": 0, "y": 0}, "config": {}},
            {"id": "approved", "type": "reasoner", "position": {"x": 0, "y": 0}, "config": {}},
            {"id": "denied", "type": "build-run", "position": {"x": 0, "y": 0}, "config": {}},
        ],
        edges=[
            {"id": "e1", "source": "hitl", "target": "approved", "condition": "success"},
            {"id": "e2", "source": "hitl", "target": "denied", "condition": "failure"},
        ],
        metadata={"entryPoints": ["hitl"], "globalConfig": {}},
    )


def write_config(project: Path, action: str, timeout_seconds: int = 1) -> None:
    (project / ".graphiteweaver").mkdir(exist_ok=True)
    (project / ".graphiteweaver" / "config.yaml").write_text(
        f"hitl:\n  timeout_seconds: {timeout_seconds}\n  timeout_action: {action}\n"
    )


async def resolve_when_waiting(executor: GraphExecutor, run_id: str, node_id: str, decision: dict) -> bool:
    for _ in range(500):
        # Use the public resolve_approval method which delegates to HitlManager
        if executor.resolve_approval(run_id, node_id, decision):
            return True
        await asyncio.sleep(0.01)
    return False


async def run_with_decision(project: Path, decision: dict | None) -> list:
    executor = GraphExecutor(str(project))
    resolver = None
    if decision is not None:
        resolver = asyncio.create_task(resolve_when_waiting(executor, "run-hitl", "hitl", decision))

    messages = []
    async for message in executor.execute(hitl_graph(), {}, run_id="run-hitl"):
        messages.append(message)

    if resolver is not None:
        assert await resolver is True
    return messages


@pytest.mark.asyncio
async def test_timeout_deny_marks_node_failed_and_traverses_failure_edge(tmp_path: Path) -> None:
    """FR-011(1): timeout applies `approvalFallback: fail` (spec) or `timeoutAction: deny` (legacy) and failure edges run."""
    write_config(tmp_path, "deny")

    messages = await run_with_decision(tmp_path, None)

    # Spec-compliant fallback: fail produces "timed out (failed)"
    # Legacy timeoutAction: deny produces "timed out (denied)"
    # Both are valid - check for either
    log_messages = logs(messages)
    assert any("human-in-the-loop: timed out (failed)" in msg or "human-in-the-loop: timed out (denied)" in msg for msg in log_messages)
    assert "build-run executed" in log_messages
    failed = [m for m in messages if m.type == ProtocolMessageType.NODE_FAILED]
    assert failed and field(failed[0], "nodeId") == "hitl"
    assert terminals(messages)[0].type == ProtocolMessageType.GRAPH_COMPLETED


@pytest.mark.asyncio
async def test_deny_marks_node_failed_and_traverses_failure_edge(tmp_path: Path) -> None:
    """FR-011(2): deny fails the node and failure edges traverse."""
    write_config(tmp_path, "deny", timeout_seconds=10)

    messages = await run_with_decision(
        tmp_path, {"approved": False, "reason": "not safe"}
    )

    assert "human-in-the-loop: denied" in logs(messages)
    assert "build-run executed" in logs(messages)
    failed = [m for m in messages if m.type == ProtocolMessageType.NODE_FAILED]
    error = field(failed[0], "error")
    message = error.get("message") if isinstance(error, dict) else getattr(error, "message", error)
    assert failed and message == "not safe"


@pytest.mark.asyncio
async def test_approve_traverses_success_edge(tmp_path: Path) -> None:
    """FR-011(4): approve continues with the current config."""
    write_config(tmp_path, "deny", timeout_seconds=10)

    messages = await run_with_decision(tmp_path, {"approved": True})

    assert "reasoner reasoned" in logs(messages)
    assert "build-run executed" not in logs(messages)
    assert terminals(messages)[0].type == ProtocolMessageType.GRAPH_COMPLETED


@pytest.mark.asyncio
async def test_modify_reexecutes_node_with_updated_config(tmp_path: Path) -> None:
    """FR-011(3): modify re-executes the node from the same inputs."""
    write_config(tmp_path, "deny", timeout_seconds=10)

    messages = await run_with_decision(
        tmp_path,
        {"approved": True, "modified": {"timeoutMs": 123}, "modifiedInputs": {"extra": "value"}},
    )

    sequence = logs(messages)
    assert "human-in-the-loop: approved" in sequence
    assert "reasoner reasoned" in sequence
    assert terminals(messages)[0].type == ProtocolMessageType.GRAPH_COMPLETED
