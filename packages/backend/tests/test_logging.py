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
