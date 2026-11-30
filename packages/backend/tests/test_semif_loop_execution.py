"""Desktop Run-path integration for the SemIf loop and fan-out template (T190)."""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from harness.graph.executor import GraphExecutor
from harness.graph.schema import GraphDefinition

GRAPH_PATH = Path(__file__).resolve().parents[3] / "graphs" / "semif-loop.json"


@pytest.mark.asyncio
async def test_semif_loop_template_runs_on_desktop_path(tmp_path: Path) -> None:
    project_root = tmp_path
    os.makedirs(project_root / ".harness", exist_ok=True)
    graph = GraphDefinition(**json.loads(GRAPH_PATH.read_text(encoding="utf-8")))
    executor = GraphExecutor(str(project_root))

    messages = []
    async for message in executor.execute(graph, {}, "run-semif-loop"):
        messages.append(message)

    def message_type(message) -> str:
        return message.type.value if hasattr(message.type, "value") else str(message.type)

    def completed(node_id: str):
        return [
            message
            for message in messages
            if message_type(message) == "node:completed"
            and message.payload.get("nodeId") == node_id
        ]

    fan_runs = completed("fan")
    decision_runs = completed("decision")
    reconsider_runs = completed("reconsider")

    # SC-016: the fan-out expands the three task-planner items exactly once.
    assert len(fan_runs) == 1
    fan_output = fan_runs[0].payload.get("outputValues", {})
    assert fan_output["always"]["total"] == 3
    assert fan_output["always"]["succeeded"] == 3
    assert fan_output["groupResult"]["snapshot"]["variables"] == ["tasks"]
    assert "constant" in fan_output["groupResult"]["snapshot"]["constants"]

    # SC-025: the Decision takes the revise branch (never accept) and loops.
    assert len(decision_runs) >= 2
    assert len(reconsider_runs) >= 2
    for run in decision_runs:
        outputs = run.payload.get("outputValues", {})
        assert "opt-revise" in outputs
        assert "opt-accept" not in outputs
        assert "success" not in outputs
        assert "failure" not in outputs

    # SC-024/FR-084: the loop is bounded and surfaces the loop-breaker outcome.
    final = [
        message
        for message in messages
        if message_type(message) in ("graph:completed", "graph:failed")
    ]
    assert final, messages[-5:]
    assert message_type(final[-1]) == "graph:failed"
    assert final[-1].payload["error"]["code"] == "LOOP_BREAKER_TRIGGERED"
