"""Structured logging for Harness backend (Constitution: Observability).

Logs go to **stderr** so NDJSON on stdout is never corrupted. Correlation
context (runId/graphId/nodeId) is bound per execution and merged into every
record.
"""

import logging
import sys
from typing import Any, cast

import structlog

from .secrets import scrub_secrets


def scrub_secrets_processor(logger, method_name, event_dict):  # type: ignore[no-untyped-def]
    """Constitution Security: scrub secrets from every structured log record.

    Runs as the final structlog processor before rendering so secrets can never
    leak through any backend log path (daemon, executor, HITL, skills, protocol
    handler, coder-first, etc.). All loggers funnel through ``get_logger`` from
    this module, so a single processor covers every backend log statement.
    """
    return scrub_secrets(event_dict)


def configure_logging(log_level: str = "info", json_output: bool = True) -> None:
    """Configure structured logging to stderr with correlation context."""
    level = getattr(logging, log_level.upper(), logging.INFO)
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            scrub_secrets_processor,
            (
                structlog.processors.JSONRenderer()
                if json_output
                else structlog.dev.ConsoleRenderer()
            ),
        ],
        logger_factory=structlog.PrintLoggerFactory(file=sys.stderr),
        wrapper_class=structlog.make_filtering_bound_logger(level),
        cache_logger_on_first_use=True,
    )


def bind_context(**values: Any) -> None:
    """Bind correlation values (run_id, graph_id, node_id, ...)."""
    structlog.contextvars.bind_contextvars(**values)


def clear_context() -> None:
    """Clear the correlation context for the current task/thread."""
    structlog.contextvars.clear_contextvars()


def get_logger(name: str | None = None) -> structlog.BoundLogger:
    """Get a structured logger."""
    return cast(structlog.BoundLogger, structlog.get_logger(name))
