"""Loop breakers, config precedence, validation and skill tests (FR-017/020/013/014/015)."""

import json
from pathlib import Path

import pytest

from harness.config.loader import ConfigLoader
from harness.graph.executor import GraphExecutor
from harness.graph.loop_breakers import LoopBreakerConfig, LoopBreakers, LoopBreakerError
from harness.graph.schema import GraphDefinition
from harness.graph.validation import GraphValidator
from harness.protocol.messages import ProtocolMessageType
from harness.skills import clear_skill_cache, discover_skills


def terminals(messages):
    return [
        message
        for message in messages
        if message.type in (ProtocolMessageType.GRAPH_COMPLETED, ProtocolMessageType.GRAPH_FAILED)
    ]


def field(message, key: str):
    payload = message.payload
    if isinstance(payload, dict):
        return payload.get(key)
    return getattr(payload, key, None)


# ---------------------------------------------------------------------------
# Loop breakers (FR-020, Constitution IV)
# ---------------------------------------------------------------------------
def test_retry_limiter_fails_deterministically() -> None:
    breakers = LoopBreakers(LoopBreakerConfig(max_retries=2))
    for _ in range(3):
        breakers.validate_before_node("reasoner", "reasoner")
        breakers.record_node_execution("reasoner", "reasoner", "completed")

    with pytest.raises(LoopBreakerError) as exc:
        breakers.validate_before_node("reasoner", "reasoner")
    assert exc.value.guard == "RetryLimiter"


def test_read_before_edit_gate() -> None:
    breakers = LoopBreakers()
    with pytest.raises(LoopBreakerError) as exc:
        breakers.validate_before_node("manipulate", "manipulate")
    assert exc.value.guard == "ReadBeforeEditGate"

    breakers.record_node_execution("file-getter", "file-getter", "completed")
    breakers.validate_before_node("manipulate", "manipulate")  # allowed after a read


def test_anti_read_rules_block_unchanged_reread() -> None:
    breakers = LoopBreakers()
    breakers.record_node_execution("file-getter", "file-getter", "completed")

    with pytest.raises(LoopBreakerError) as exc:
        breakers.validate_before_node("file-getter", "file-getter")
    assert exc.value.guard == "AntiReadRules"

    # A write refreshes the context window and permits the reread.
    breakers.record_node_execution("manipulate", "manipulate", "completed")
    breakers.validate_before_node("file-getter", "file-getter")


def test_tool_repetition_guard() -> None:
    breakers = LoopBreakers(LoopBreakerConfig(max_same_tool_without_verify=2))
    breakers.record_node_execution("file-getter", "file-getter", "completed")
    breakers.record_node_execution("build-run", "build-run", "completed")
    breakers.record_node_execution("build-run", "build-run", "completed")

    with pytest.raises(LoopBreakerError) as exc:
        breakers.validate_before_node("build-run", "build-run")
    assert exc.value.guard == "ToolRepetitionGuard"


@pytest.mark.asyncio
async def test_executor_fails_with_guard_error(tmp_path: Path) -> None:
    """T644: a tripped guard yields a single deterministic GRAPH_FAILED."""
    (tmp_path / ".harness").mkdir()
    (tmp_path / ".graphiteweaver").mkdir()
    (tmp_path / ".graphiteweaver" / "config.yaml").write_text("loopBreakers:\n  max_retries: 0\n")

    core_flow = Path(__file__).resolve().parents[3] / "graphs" / "core-flow.json"
    graph = GraphDefinition(**json.loads(core_flow.read_text()))
    executor = GraphExecutor(str(tmp_path))

    messages = []
    async for message in executor.execute(graph, {}, run_id="run-guard"):
        messages.append(message)

    failed = terminals(messages)[0]
    assert failed.type == ProtocolMessageType.GRAPH_FAILED
    assert field(failed, "error")["code"] == "LOOP_BREAKER_TRIGGERED"
    assert len(terminals(messages)) == 1


# ---------------------------------------------------------------------------
# Config precedence (FR-003/011/013/020/022, T645)
# ---------------------------------------------------------------------------
def test_config_precedence_defaults_global_project_env(tmp_path: Path, monkeypatch) -> None:
    project = tmp_path / "project"
    (project / ".harness").mkdir(parents=True)
    global_config = tmp_path / "global.yaml"
    global_config.write_text("execution:\n  max_parallel_nodes: 1\n")
    (project / ".harness" / "config.yaml").write_text("execution:\n  max_parallel_nodes: 2\n")
    monkeypatch.setenv("HARNESS_EXECUTION__MAX_PARALLEL_NODES", "3")

    loader = ConfigLoader()
    loader.global_config_path = global_config
    config = loader.load_config(project_root=str(project))

    assert config.execution.max_parallel_nodes == 3


def test_config_new_sections_and_env_casing(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("HARNESS_LOOPBREAKERS__MAX_RETRIES", "9")
    monkeypatch.setenv("HARNESS_HISTORY__KEEP_RECENT", "12")
    monkeypatch.setenv("HARNESS_HITL__TIMEOUT_SECONDS", "7")

    config = ConfigLoader().load_config(project_root=str(tmp_path))

    assert config.loopBreakers.max_retries == 9
    assert config.history.keep_recent == 12
    assert config.hitl.timeout_seconds == 7
    assert config.loopBreakers.max_same_tool_without_verify == 3


# ---------------------------------------------------------------------------
# Graph validation (FR-017, SC-007, T655)
# ---------------------------------------------------------------------------
def make_graph(nodes, edges, entry_points) -> GraphDefinition:
    return GraphDefinition(
        id="validate",
        name="Validate",
        version=3,
        nodes=nodes,
        edges=edges,
        metadata={"entryPoints": entry_points, "globalConfig": {}},
    )


def test_handle_compatibility_mismatch() -> None:
    graph = make_graph(
        [
            {"id": "pe", "type": "prompt-engineer", "position": {"x": 0, "y": 0}, "config": {}},
            {"id": "coder", "type": "coder", "position": {"x": 0, "y": 0}, "config": {}},
        ],
        [
            {
                "id": "e1",
                "source": "pe",
                "target": "coder",
                "condition": "success",
                "sourceHandle": "task",
                "targetHandle": "plan",
            }
        ],
        ["pe"],
    )

    result = GraphValidator.validate(graph)
    assert result["valid"] is False
    assert any("Type mismatch" in error for error in result["errors"])


def test_orphan_nodes_warn() -> None:
    graph = make_graph(
        [
            {"id": "pe", "type": "prompt-engineer", "position": {"x": 0, "y": 0}, "config": {}},
            {"id": "coder", "type": "coder", "position": {"x": 0, "y": 0}, "config": {}},
        ],
        [],
        ["pe"],
    )

    result = GraphValidator.validate(graph)
    assert any("Orphan" in warning for warning in result["warnings"])


def test_cycle_detected() -> None:
    graph = make_graph(
        [
            {"id": "a", "type": "reasoner", "position": {"x": 0, "y": 0}, "config": {}, "dependsOn": ["b"]},
            {"id": "b", "type": "reasoner", "position": {"x": 0, "y": 0}, "config": {}, "dependsOn": ["a"]},
        ],
        [],
        ["a"],
    )

    result = GraphValidator.validate(graph)
    assert result["valid"] is False
    assert any("Cycle" in error for error in result["errors"])


def test_entry_point_missing() -> None:
    graph = make_graph(
        [{"id": "a", "type": "reasoner", "position": {"x": 0, "y": 0}, "config": {}}],
        [],
        ["missing"],
    )

    result = GraphValidator.validate(graph)
    assert any("not found" in error for error in result["errors"])


# ---------------------------------------------------------------------------
# Skill discovery precedence and caching (FR-014, FR-015, SC-014, T651)
# ---------------------------------------------------------------------------
SKILL = """---
name: shared-skill
description: {description}
auto_invoke: true
---
Body for {description}
"""


@pytest.fixture(autouse=True)
def _clear_skill_cache():
    clear_skill_cache()
    yield
    clear_skill_cache()


@pytest.mark.asyncio
async def test_project_skill_overrides_lower_priority_project_path(tmp_path: Path) -> None:
    """Test that higher-priority project paths override lower-priority ones."""
    claude_dir = tmp_path / ".claude" / "skills" / "shared-skill"
    harness_dir = tmp_path / ".harness" / "skills" / "shared-skill"
    claude_dir.mkdir(parents=True)
    harness_dir.mkdir(parents=True)
    # project/claude has higher priority than project/graphiteweaver
    (claude_dir / "SKILL.md").write_text(SKILL.format(description="from claude"))
    (harness_dir / "SKILL.md").write_text(SKILL.format(description="from harness"))

    skills = await discover_skills(str(tmp_path))
    skill = next(item for item in skills if item["name"] == "shared-skill")

    # project/claude should win (higher priority)
    assert skill["source"] == "claude"
    assert skill["frontmatter"]["description"] == "from claude"
    assert skill["frontmatter"]["autoInvoke"] is True


@pytest.mark.asyncio
async def test_skill_cache_invalidates_on_mtime(tmp_path: Path) -> None:
    import os

    skills_dir = tmp_path / ".harness" / "skills" / "shared-skill"
    skills_dir.mkdir(parents=True)
    skill_file = skills_dir / "SKILL.md"
    skill_file.write_text(SKILL.format(description="first"))

    first = await discover_skills(str(tmp_path))
    assert next(s for s in first if s["name"] == "shared-skill")["frontmatter"]["description"] == "first"

    skill_file.write_text(SKILL.format(description="second"))
    os.utime(skill_file, (skill_file.stat().st_atime + 10, skill_file.stat().st_mtime + 10))

    second = await discover_skills(str(tmp_path))
    assert next(s for s in second if s["name"] == "shared-skill")["frontmatter"]["description"] == "second"


def test_port_specific_handles_validate() -> None:
    """A UI-created edge with real NODE_PORTS ids passes graph validation (T742)."""
    graph = GraphDefinition(
        id="handles",
        name="Handles",
        version=3,
        nodes=[
            {"id": "reasoner", "type": "reasoner", "position": {"x": 0, "y": 0}},
            {"id": "coder", "type": "coder", "position": {"x": 0, "y": 0}},
        ],
        edges=[
            {
                "id": "e1",
                "source": "reasoner",
                "target": "coder",
                "condition": "success",
                "sourceHandle": "reasoning",
                "targetHandle": "context",
            }
        ],
        metadata={"entryPoints": ["reasoner"], "globalConfig": {}},
    )

    assert GraphValidator.validate(graph)["valid"] is True
