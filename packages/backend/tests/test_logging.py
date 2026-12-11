"""Structured logging + correlation IDs (Constitution: Observability, T688)."""

import pytest

from harness.utils.logging import bind_context, clear_context, configure_logging, get_logger


def test_logs_include_correlation_context(capsys) -> None:
    configure_logging()
    bind_context(run_id="run-123", node_id="node-9")
    try:
        get_logger("harness.test").info("node.completed", node_type="reasoner")
    finally:
        clear_context()

    stderr = capsys.readouterr().err
    assert "run-123" in stderr
    assert "node-9" in stderr
    assert "node.completed" in stderr


def test_secrets_are_scrubbed_from_log_output(capsys) -> None:
    """Constitution Security: secrets must never appear in backend log output.

    Every backend log statement funnels through get_logger() -> structlog, so a
    single scrub_secrets processor covers all log paths (daemon, executor, HITL,
    skills, protocol handler, coder-first, special nodes).
    """
    configure_logging(json_output=True)
    bind_context(run_id="run-secret", node_id="node-9")
    try:
        secret = "sk-" + "a" * 40
        token = "ghp_" + "b" * 40
        get_logger("harness.test").info(
            "node.completed",
            node_type="reasoner",
            api_key=secret,
            message=f"deploy with {token}",
        )
    finally:
        clear_context()

    stderr = capsys.readouterr().err
    assert secret not in stderr
    assert token not in stderr
    # Scrubbed markers must be present and correlation context preserved.
    assert "***" in stderr
    assert "run-secret" in stderr
    assert "node.completed" in stderr
