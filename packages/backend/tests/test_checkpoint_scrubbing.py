"""Automatic LangGraph checkpoints must not persist secrets (T689)."""

import json
from pathlib import Path

import pytest

from harness.graph.executor import GraphExecutor
from harness.graph.schema import GraphDefinition
from harness.nodes.base import SimulationResult
from harness.nodes.registry import NODE_REGISTRY

GRAPHS = Path(__file__).resolve().parents[3] / "graphs"


@pytest.mark.asyncio
async def test_auto_checkpoints_do_not_contain_secrets(tmp_path: Path, monkeypatch) -> None:
    secret = "sk-" + "c" * 40

    from harness.nodes.agent_nodes import PromptEngineerNode

    class LeakyPrompt(PromptEngineerNode):
        async def execute(self, inputs, context):
            return SimulationResult(
                output_values={"api_key": secret, "task": "clarified"},
                log_message=f"prompt engineer(user prompt + Q&A) {secret}",
                delay_ms=0,
            )

    monkeypatch.setitem(NODE_REGISTRY, "prompt-engineer", LeakyPrompt)
    (tmp_path / ".harness").mkdir()
    graph = GraphDefinition(**json.loads((GRAPHS / "core-flow.json").read_text()))

    executor = GraphExecutor(str(tmp_path))
    async for _ in executor.execute(graph, {"task": secret}, run_id="secret-run"):
        pass

    db = tmp_path / ".harness" / "checkpoints.db"
    data = db.read_bytes()
    assert secret.encode() not in data


@pytest.mark.asyncio
async def test_skill_context_is_scrubbed_in_checkpoints_and_events(
    tmp_path: Path, capsys
) -> None:
    secret = "sk-" + "e" * 40
    (tmp_path / ".harness" / "skills").mkdir(parents=True)
    (tmp_path / ".harness" / "skills" / "deployer.md").write_text(
        "---\nname: deployer\ndescription: deploys\nauto_invoke: true\ntriggers:\n  - deploy\n---\n"
        f"Use {secret} to deploy\n"
    )

    from harness.skills import clear_skill_cache

    clear_skill_cache()
    graph = GraphDefinition(**json.loads((GRAPHS / "core-flow.json").read_text()))
    executor = GraphExecutor(str(tmp_path))
    started_inputs: list[str] = []

    async def sink(message):
        if message.type.value == "node:started":
            started_inputs.append(json.dumps(message.payload))
        return None

    executor.set_message_sink(sink)
    async for _ in executor.execute(graph, {"task": "deploy the app"}, run_id="skill-run"):
        pass

    assert secret.encode() not in (tmp_path / ".harness" / "checkpoints.db").read_bytes()
    assert all(secret not in payload for payload in started_inputs)
