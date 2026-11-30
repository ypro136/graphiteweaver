"""Phase 16 feature tests (FR-011/013/015/017/019/021/022/023, Constitution VI/VII/Security)."""

import json
import os
import stat
from pathlib import Path

import pytest

from harness.config.loader import ConfigLoader
from harness.graph.call_coder import CallCoderSizingError, CallCoderTracker
from harness.graph.checkpoint import CheckpointManager
from harness.graph.executor import GraphExecutor
from harness.graph.history import HistoryFolder
from harness.graph.schema import GraphDefinition
from harness.nodes.base import SimulationResult
from harness.nodes.registry import NODE_REGISTRY
from harness.nodes.agent_nodes import CoderNode, PlannerNode
from harness.protocol.handler import MessageHandler
from harness.protocol.messages import (
    ProtocolMessage,
    ProtocolMessageType,
    create_error_message,
    create_message,
)
from harness.skills import (
    clear_skill_cache,
    discover_skills,
    expand_skills_for_prompt,
)
from harness.utils.logging import configure_logging
from harness.utils.serialization import serialize_message

GRAPHS = Path(__file__).resolve().parents[3] / "graphs"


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


@pytest.fixture(autouse=True)
def _clear_skills():
    clear_skill_cache()
    yield
    clear_skill_cache()


# ---------------------------------------------------------------------------
# T669 - PermissionRule allow + declaration order
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_permission_allow_boolean_and_declaration_order(tmp_path: Path) -> None:
    (tmp_path / ".harness").mkdir()
    (tmp_path / ".harness" / "config.yaml").write_text(
        """permissions:
  rules:
    - action: read
      path: "src/**"
      allow: false
    - action: read
      path: "**"
      allow: true
    - action: write
      path: "**"
      effect: allow
"""
    )
    executor = GraphExecutor(str(tmp_path))

    assert executor._check_permission("read", "src/secret.py")[0] is False
    assert executor._check_permission("read", "docs/readme.md")[0] is True
    # Legacy `effect` alias still evaluates.
    assert executor._check_permission("write", "docs/readme.md")[0] is True


# ---------------------------------------------------------------------------
# T670 / T678 - secret scrubbing and restrictive file modes
# ---------------------------------------------------------------------------
def test_secrets_are_scrubbed_in_messages_and_errors() -> None:
    key = "sk-" + "a" * 40
    payload = create_message(ProtocolMessageType.EXECUTION_LOG, {"message": f"api_key={key}"})
    serialized = serialize_message(payload)
    assert key not in serialized
    assert "***" in serialized

    error = create_error_message("AUTH", f"token={key}")
    assert key not in (error.error.message if error.error else "")


@pytest.mark.asyncio
async def test_checkpoint_scrubs_and_uses_0600(tmp_path: Path) -> None:
    manager = CheckpointManager(str(tmp_path))
    key = "sk-" + "b" * 40
    checkpoint_id = await manager.save("run-secret", "node", {"api_key": key}, "graph")

    import aiosqlite

    async with aiosqlite.connect(manager.db_path) as db:
        cursor = await db.execute(
            "SELECT checkpoint FROM checkpoints WHERE checkpoint_id = ?", (checkpoint_id,)
        )
        row = await cursor.fetchone()
    assert row is not None
    assert key not in bytes(row[0]).decode("utf-8", errors="ignore")

    mode = stat.S_IMODE(os.stat(manager.db_path).st_mode)
    assert mode == 0o600


@pytest.mark.asyncio
async def test_config_file_written_with_0600(tmp_path: Path) -> None:
    (tmp_path / ".harness").mkdir()
    handler = MessageHandler(str(tmp_path))
    response = await handler.handle_config_set(
        ProtocolMessage(
            type=ProtocolMessageType.CONFIG_SET,
            payload={"path": "cli.theme", "value": "light"},
        )
    )
    assert response is not None and response.error is None
    config_path = tmp_path / ".harness" / "config.yaml"
    assert config_path.exists()
    assert stat.S_IMODE(os.stat(config_path).st_mode) == 0o600


# ---------------------------------------------------------------------------
# T671 - explicit protocol version
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_unsupported_protocol_version_is_rejected(tmp_path: Path) -> None:
    handler = MessageHandler(str(tmp_path))
    response = await handler.handle(
        ProtocolMessage(
            type=ProtocolMessageType.HEALTH_CHECK,
            payload={},
            protocolVersion=999,
        )
    )
    assert response is not None
    assert response.type == ProtocolMessageType.ERROR
    assert response.error is not None
    assert response.error.code == "PROTOCOL_VERSION_UNSUPPORTED"

    supported = await handler.handle(
        ProtocolMessage(
            type=ProtocolMessageType.HEALTH_CHECK,
            payload={},
            protocolVersion=1,
        )
    )
    assert supported is not None and supported.type == ProtocolMessageType.HEALTH_STATUS


# ---------------------------------------------------------------------------
# T673 - validate on load
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_invalid_graph_is_validated_on_load(tmp_path: Path, capsys) -> None:
    (tmp_path / ".harness").mkdir()
    graph = {
        "id": "bad",
        "name": "Bad",
        "version": 3,
        "nodes": [
            {"id": "a", "type": "reasoner", "position": {"x": 0, "y": 0}, "config": {}, "dependsOn": ["b"]},
            {"id": "b", "type": "reasoner", "position": {"x": 0, "y": 0}, "config": {}, "dependsOn": ["a"]},
        ],
        "edges": [],
        "metadata": {"entryPoints": ["a"], "globalConfig": {}},
    }
    (tmp_path / ".harness" / "graph.json").write_text(json.dumps(graph))

    configure_logging()
    handler = MessageHandler(str(tmp_path))
    loaded = await handler._load_graph("bad", str(tmp_path))

    assert loaded is not None
    captured = capsys.readouterr()
    assert "Cycle" in (captured.err + captured.out)


# ---------------------------------------------------------------------------
# T674 - history folding
# ---------------------------------------------------------------------------
def test_history_folder_condenses_old_entries() -> None:
    folder = HistoryFolder(keep_recent=2, condense_every=1)
    for index in range(5):
        folder.add(f"n{index}", "reasoner", f"entry {index}")

    exported = folder.export()
    assert any(entry["condensed"] for entry in exported)
    assert any("[condensed]" in entry["message"] for entry in exported)
    assert folder.get_stats()["folded"] > 0


@pytest.mark.asyncio
async def test_executor_reports_folded_history(tmp_path: Path) -> None:
    (tmp_path / ".harness").mkdir()
    (tmp_path / ".harness" / "config.yaml").write_text(
        "history:\n  keep_recent: 1\n  condense_every: 1\n"
    )
    graph = GraphDefinition(**json.loads((GRAPHS / "core-flow.json").read_text()))

    executor = GraphExecutor(str(tmp_path))
    completed = None
    async for message in executor.execute(graph, {}, run_id="history-run"):
        if message.type == ProtocolMessageType.GRAPH_COMPLETED:
            completed = message

    assert completed is not None
    history = field(completed, "finalVariables")["_history"]
    assert any(entry["condensed"] for entry in history)


# ---------------------------------------------------------------------------
# T675 - call_coder single-unit sizing
# ---------------------------------------------------------------------------
def test_call_coder_tracker_units() -> None:
    tracker = CallCoderTracker()
    tracker.start_call("call-1")
    tracker.record_file_operation("a.py")
    tracker.end_call(["a.py"])
    tracker.record_planner_decomposition({"steps": [{"files": ["a.py"]}]})
    assert tracker.validate()["compliant"] is True

    tracker.record_planner_decomposition({"steps": [{"files": ["a.py", "b.py"]}]})
    assert tracker.validate()["compliant"] is False


@pytest.mark.asyncio
async def test_executor_fails_on_multi_file_planner_step(tmp_path: Path, monkeypatch) -> None:
    class BadPlanner(PlannerNode):
        async def execute(self, inputs, context):
            return SimulationResult(
                output_values={"plan": {"steps": [{"files": ["a.py", "b.py"]}]}},
                log_message="planner produced a plan",
                delay_ms=0,
            )

    monkeypatch.setitem(NODE_REGISTRY, "planner", BadPlanner)
    (tmp_path / ".harness").mkdir()
    graph = GraphDefinition(**json.loads((GRAPHS / "core-flow.json").read_text()))

    executor = GraphExecutor(str(tmp_path))
    messages = [message async for message in executor.execute(graph, {}, run_id="sizing-run")]

    failed = terminals(messages)[0]
    assert failed.type == ProtocolMessageType.GRAPH_FAILED
    assert field(failed, "error")["code"] == "CALL_CODER_SIZING_VIOLATION"


# ---------------------------------------------------------------------------
# T676 - token/USD budgets
# ---------------------------------------------------------------------------
def test_token_and_usd_budgets(tmp_path: Path) -> None:
    (tmp_path / ".harness").mkdir()
    executor = GraphExecutor(str(tmp_path))

    executor.record_usage(prompt_tokens=40000)
    assert "Prompt token budget" in (executor._budget_violation() or "")

    usd_executor = GraphExecutor(str(tmp_path))
    usd_executor.record_usage(usd=2.0)
    assert "USD budget" in (usd_executor._budget_violation() or "")


# ---------------------------------------------------------------------------
# T677 / T681 - skill expansion and cache TTL
# ---------------------------------------------------------------------------
def write_skill(root: Path, name: str, description: str, auto: bool = False) -> Path:
    skills = root / ".harness" / "skills"
    skills.mkdir(parents=True, exist_ok=True)
    path = skills / f"{name}.md"
    path.write_text(
        f"---\nname: {name}\ndescription: {description}\n"
        f"auto_invoke: {'true' if auto else 'false'}\ntriggers:\n  - deploy\n---\nBody {description}\n"
    )
    return path


@pytest.mark.asyncio
async def test_skill_expansion_auto_invoke_and_mention(tmp_path: Path) -> None:
    write_skill(tmp_path, "deployer", "deploys things", auto=True)
    write_skill(tmp_path, "helper", "helps")

    expanded = await expand_skills_for_prompt("please deploy the app", str(tmp_path))
    assert [skill["name"] for skill in expanded] == ["deployer"]

    mentioned = await expand_skills_for_prompt("use @helper here", str(tmp_path))
    assert [skill["name"] for skill in mentioned] == ["helper"]


@pytest.mark.asyncio
async def test_skill_cache_ttl_expiry(tmp_path: Path) -> None:
    path = write_skill(tmp_path, "cached", "first")
    await discover_skills(str(tmp_path), cache_ttl=3600)

    # Rewrite content but keep the mtime unchanged.
    stat_result = path.stat()
    path.write_text(path.read_text().replace("first", "second"))
    os.utime(path, (stat_result.st_atime, stat_result.st_mtime))

    cached = await discover_skills(str(tmp_path), cache_ttl=None)
    assert next(s for s in cached if s["name"] == "cached")["frontmatter"]["description"] == "first"

    refreshed = await discover_skills(str(tmp_path), cache_ttl=0)
    assert next(s for s in refreshed if s["name"] == "cached")["frontmatter"]["description"] == "second"


# ---------------------------------------------------------------------------
# T692 - configuration source attribution
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_config_sources_track_precedence(tmp_path: Path, monkeypatch) -> None:
    (tmp_path / ".harness").mkdir()
    (tmp_path / ".harness" / "config.yaml").write_text(
        "execution:\n  max_parallel_nodes: 2\n"
    )
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("HARNESS_BUDGETS__MAX_STEPS_PER_TASK", "5")

    handler = MessageHandler(str(tmp_path))
    response = await handler.handle_config_get(
        ProtocolMessage(type=ProtocolMessageType.CONFIG_GET, payload={"projectRoot": str(tmp_path)})
    )

    sources = response.payload["sources"]
    assert sources["execution"]["max_parallel_nodes"] == "project"
    assert sources["budgets"]["max_steps_per_task"] == "env"
    assert sources["roles"]["reasoning"] == "default"


@pytest.mark.asyncio
async def test_subgraph_checkpoints_are_scrubbed(tmp_path: Path, monkeypatch) -> None:
    secret = "sk-" + "d" * 40

    class LeakyCoder(CoderNode):
        async def execute(self, inputs, context):
            return SimulationResult(
                output_values={"files": [{"path": "a.py", "operation": "write"}], "api_key": secret},
                log_message="coder called",
                delay_ms=0,
            )

    monkeypatch.setitem(NODE_REGISTRY, "coder", LeakyCoder)
    (tmp_path / ".harness" / "graphs").mkdir(parents=True)
    sub = {
        "id": "sub",
        "name": "Sub",
        "version": 3,
        "nodes": [
            {"id": "coder", "type": "coder", "position": {"x": 0, "y": 0}, "config": {}},
            {"id": "verification", "type": "verification", "position": {"x": 0, "y": 0}, "config": {}},
        ],
        "edges": [{"id": "e1", "source": "coder", "target": "verification", "condition": "success"}],
        "metadata": {"entryPoints": ["coder"], "globalConfig": {}},
    }
    (tmp_path / ".harness" / "graphs" / "sub.json").write_text(json.dumps(sub))

    parent = GraphDefinition(
        id="parent",
        name="Parent",
        version=3,
        nodes=[
            {
                "id": "sub",
                "type": "subagent-spawner",
                "position": {"x": 0, "y": 0},
                "config": {"subgraphId": "sub", "timeoutMs": 5000},
            }
        ],
        edges=[],
        metadata={"entryPoints": ["sub"], "globalConfig": {}},
    )

    executor = GraphExecutor(str(tmp_path))
    async for _ in executor.execute(parent, {}, run_id="scrub-sub"):
        pass

    for path in (tmp_path / ".harness" / "subgraphs").rglob("*.json"):
        assert secret not in path.read_text()


# ---------------------------------------------------------------------------
# T702 - project graph load without an explicit graph id
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_graph_load_without_id_returns_project_graph(tmp_path: Path) -> None:
    (tmp_path / ".harness").mkdir()
    graph = {
        "id": "project-graph",
        "name": "Project",
        "version": 3,
        "nodes": [
            {
                "id": "prompt-engineer",
                "type": "prompt-engineer",
                "position": {"x": 0, "y": 0},
                "config": {},
            }
        ],
        "edges": [],
        "metadata": {"entryPoints": ["prompt-engineer"], "globalConfig": {}},
    }
    (tmp_path / ".harness" / "graph.json").write_text(json.dumps(graph))

    handler = MessageHandler(str(tmp_path))
    response = await handler.handle_graph_load(
        ProtocolMessage(
            type=ProtocolMessageType.GRAPH_LOAD,
            payload={"projectRoot": str(tmp_path)},
        )
    )

    assert response is not None
    assert response.type == ProtocolMessageType.GRAPH_LOADED
    assert field(response, "id") == "project-graph"


# ---------------------------------------------------------------------------
# T704 - parallel/dependsOn resume points
# ---------------------------------------------------------------------------
def test_resume_entry_respects_parallel_barriers() -> None:
    graph = GraphDefinition(
        id="parallel",
        name="Parallel",
        version=3,
        nodes=[
            {"id": "a", "type": "task-planner", "position": {"x": 0, "y": 0}, "config": {}},
            {"id": "b", "type": "task-planner", "position": {"x": 0, "y": 0}, "config": {}},
            {
                "id": "c",
                "type": "reasoner",
                "position": {"x": 0, "y": 0},
                "config": {},
                "dependsOn": ["a", "b"],
            },
        ],
        edges=[],
        metadata={"entryPoints": ["a", "b"], "globalConfig": {}},
    )

    assert GraphExecutor._next_after_state(
        graph, {"completed_nodes": ["a"], "node_statuses": {"a": "completed"}}
    ) == "b"
    assert GraphExecutor._next_after_state(
        graph,
        {
            "completed_nodes": ["a", "b"],
            "node_statuses": {"a": "completed", "b": "completed"},
        },
    ) == "c"
    assert (
        GraphExecutor._next_after_state(
            graph,
            {
                "completed_nodes": ["a", "b", "c"],
                "node_statuses": {"a": "completed", "b": "completed", "c": "completed"},
            },
        )
        is None
    )


def test_permission_rule_accepts_subagent_allowed_alias(tmp_path: Path) -> None:
    (tmp_path / ".harness").mkdir()
    (tmp_path / ".harness" / "config.yaml").write_text(
        """permissions:
  rules:
    - action: read
      path: "src/**"
      subagentAllowed: true
      allow: true
"""
    )
    config = ConfigLoader().load_config(project_root=str(tmp_path))
    assert config.permissions.rules[0].subagent_allowed is True
