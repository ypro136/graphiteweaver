"""Executor control tests: permissions, budgets and async approvals (FR-011, FR-021, FR-023)."""

import asyncio
from pathlib import Path

import pytest

from harness.graph.executor import GraphExecutor
from harness.protocol.handler import MessageHandler
from harness.protocol.messages import ProtocolMessageType

PERMISSION_CONFIG = """\
permissions:
  subagent_restriction: true
  rules:
    - action: read
      path: "secrets/**"
      effect: deny
      priority: 0
    - action: read
      path: "src/**"
      effect: allow
      priority: 1
"""


@pytest.fixture()
def project(tmp_path: Path) -> Path:
    (tmp_path / ".harness").mkdir()
    (tmp_path / ".graphiteweaver").mkdir()
    return tmp_path


@pytest.mark.asyncio
async def test_permission_rules_are_enforced(project: Path) -> None:
    (project / ".graphiteweaver" / "config.yaml").write_text(PERMISSION_CONFIG, encoding="utf-8")
    executor = GraphExecutor(str(project))

    allowed, _ = executor._check_permission("read", "src/main.py")
    assert allowed is True

    denied, reason = executor._check_permission("read", "secrets/key.txt")
    assert denied is False
    assert reason is not None and "denied" in reason.lower()

    # Actions without a matching rule are denied by default.
    unmatched, _ = executor._check_permission("write", "src/main.py")
    assert unmatched is False

    # Subagents need an explicit subagent_allowed rule.
    subagent_allowed, reason = executor._check_permission(
        "read", "src/main.py", is_subagent=True
    )
    assert subagent_allowed is False
    assert reason is not None and "subagent" in reason.lower()


@pytest.mark.asyncio
async def test_async_approval_resolves_waiting_node(project: Path) -> None:
    executor = GraphExecutor(str(project))

    waiter = asyncio.create_task(
        executor._wait_for_approval("run-1", "hitl", 5000, {"approved": False})
    )
    # Let the waiter register its future before resolving it.
    await asyncio.sleep(0)

    assert executor.resolve_approval("run-1", "hitl", {"approved": True}) is True
    decision = await waiter

    # HitlManager validates and normalizes the decision, adding reason field
    assert decision.get("approved") is True
    # The future is consumed, so a second decision is rejected.
    assert executor.resolve_approval("run-1", "hitl", {"approved": True}) is False


@pytest.mark.asyncio
async def test_approval_timeout_uses_fallback(project: Path) -> None:
    executor = GraphExecutor(str(project))

    decision = await executor._wait_for_approval(
        "run-timeout", "hitl", 1, {"approved": False, "reason": "timeout"}
    )

    assert decision == {"approved": False, "reason": "timeout"}


@pytest.mark.asyncio
async def test_step_budget_fails_run(project: Path) -> None:
    handler = MessageHandler(project_root=str(project))
    graph = await handler._load_graph("core-flow", str(project))
    assert graph is not None

    executor = GraphExecutor(str(project))
    executor._max_steps_per_task = 1

    messages = [
        message
        async for message in executor.execute(graph, {"task": "budget test"}, "budget-run")
    ]

    failed = [m for m in messages if m.type == ProtocolMessageType.GRAPH_FAILED]
    assert failed, "expected the run to fail once the step budget is exceeded"
    error = failed[0].payload["error"]
    assert error["code"] == "BUDGET_EXCEEDED"
    assert "Step budget exceeded" in error["message"]
