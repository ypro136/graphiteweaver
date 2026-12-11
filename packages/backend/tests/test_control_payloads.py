"""Control-plane payload conformance (FR-005, SC-004, T713)."""

import json
from pathlib import Path

import pytest

from harness.protocol.handler import MessageHandler
from harness.protocol.messages import ProtocolMessage, ProtocolMessageType


def payload_field(message, key):
    payload = message.payload
    if isinstance(payload, dict):
        return payload.get(key)
    return getattr(payload, key, None)


@pytest.mark.asyncio
async def test_control_handlers_return_contract_shaped_payloads(tmp_path: Path) -> None:
    handler = MessageHandler(str(tmp_path))
    run_id = "control-run"
    handler.active_runs[run_id] = {
        "graph_id": "core-flow",
        "project_root": str(tmp_path),
        "status": "running",
        "start_time": 0,
    }

    paused = await handler.handle_graph_pause(
        ProtocolMessage(type=ProtocolMessageType.GRAPH_PAUSE, payload={"runId": run_id})
    )
    assert paused is not None
    assert paused.type == ProtocolMessageType.GRAPH_PAUSED
    assert payload_field(paused, "runId") == run_id

    resumed = await handler.handle_graph_resume(
        ProtocolMessage(type=ProtocolMessageType.GRAPH_RESUME, payload={"runId": run_id})
    )
    assert resumed is not None
    assert resumed.type == ProtocolMessageType.GRAPH_ACK
    assert payload_field(resumed, "action") == "resume"

    stepped = await handler.handle_graph_step(
        ProtocolMessage(type=ProtocolMessageType.GRAPH_STEP, payload={"runId": run_id})
    )
    assert stepped is not None
    assert stepped.type == ProtocolMessageType.GRAPH_ACK
    assert payload_field(stepped, "action") == "step"

    stopped = await handler.handle_graph_stop(
        ProtocolMessage(type=ProtocolMessageType.GRAPH_STOP, payload={"runId": run_id})
    )
    assert stopped is not None
    assert stopped.type == ProtocolMessageType.GRAPH_ACK
    assert payload_field(stopped, "action") == "stop"


@pytest.mark.asyncio
async def test_malformed_protocol_messages_use_invalid_message_code(tmp_path: Path) -> None:
    from harness.daemon import Daemon

    daemon = Daemon(str(tmp_path))
    sent: list[ProtocolMessage] = []

    async def capture(message: ProtocolMessage) -> None:
        sent.append(message)

    daemon._send = capture  # type: ignore[method-assign]

    await daemon._handle_message({"payload": {}})
    assert sent and sent[-1].error is not None
    assert sent[-1].error.code == "INVALID_MESSAGE"

    handler = MessageHandler(str(tmp_path))
    response = await handler.handle(
        ProtocolMessage(type=ProtocolMessageType.HEALTH_CHECK, protocolVersion=999, payload={})
    )
    assert response is not None and response.error is not None
    assert response.error.code == "PROTOCOL_VERSION_UNSUPPORTED"


@pytest.mark.asyncio
async def test_unknown_message_uses_shared_error_code(tmp_path: Path) -> None:
    handler = MessageHandler(str(tmp_path))
    message = ProtocolMessage(type="graph:execute", payload={})
    # Force a type that is valid on the wire but unregistered in this handler.
    object.__setattr__(message, "type", "not:a-real-type")
    response = await handler.handle(message)
    assert response is not None and response.error is not None
    assert response.error.code == "PROTOCOL_MESSAGE_UNKNOWN"


def test_hitl_timeout_action_supports_escalate() -> None:
    """escalate is contractual and is handled as a deny (FR-011, R-009)."""

    schema_path = (
        Path(__file__).resolve().parents[3]
        / "packages/shared/src/schemas/config-schema.json"
    )
    schema = json.loads(schema_path.read_text())
    assert "escalate" in schema["definitions"]["hitl"]["properties"]["timeout_action"]["enum"]


@pytest.mark.asyncio
async def test_node_retry_reports_configured_limit(tmp_path: Path) -> None:
    """node:retrying uses loopBreakers.maxRetries, not a hardcoded 3 (FR-020)."""

    (tmp_path / ".harness").mkdir()
    (tmp_path / ".graphiteweaver").mkdir()
    (tmp_path / ".graphiteweaver" / "config.yaml").write_text("loopBreakers:\n  max_retries: 5\n")
    handler = MessageHandler(str(tmp_path))
    handler.failed_runs["run-retry"] = {
        "graph_id": "core-flow",
        "project_root": str(tmp_path),
        "last_checkpoint_id": "cp-1",
        "failed_node_id": "n1",
    }

    first = await handler.handle_node_retry(
        ProtocolMessage(
            type=ProtocolMessageType.NODE_RETRY,
            payload={"runId": "run-retry", "nodeId": "n1"},
        )
    )
    assert first is not None
    assert payload_field(first, "attempt") == 1
    assert payload_field(first, "maxAttempts") == 5

    second = await handler.handle_node_retry(
        ProtocolMessage(
            type=ProtocolMessageType.NODE_RETRY,
            payload={"runId": "run-retry", "nodeId": "n1"},
        )
    )
    assert second is not None
    assert payload_field(second, "attempt") == 2
