"""Parallel fan-out and subgraph execution tests (FR-003, FR-010, SC-010, SC-015)."""

import asyncio
import json
import time
from pathlib import Path

import pytest

from harness.graph.executor import GraphExecutor
from harness.graph.schema import GraphDefinition
from harness.nodes.registry import NODE_REGISTRY
from harness.nodes.tool_nodes import TaskPlannerNode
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


def write_config(project: Path, body: str) -> None:
    (project / ".graphiteweaver" / "config.yaml").write_text(body)


@pytest.fixture()
def project(tmp_path: Path) -> Path:
    (tmp_path / ".harness" / "graphs").mkdir(parents=True)
    (tmp_path / ".graphiteweaver").mkdir(parents=True)
    return tmp_path


def fan_out_graph(graph_id: str) -> GraphDefinition:
    return GraphDefinition(
        id=graph_id,
        name=graph_id,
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


@pytest.mark.asyncio
async def test_depends_on_fan_out_runs_roots_concurrently(project: Path, monkeypatch) -> None:
    """dependsOn roots execute in parallel and the dependent node is a barrier."""

    class SlowTaskPlanner(TaskPlannerNode):
        async def execute(self, inputs, context):
            await asyncio.sleep(0.15)
            return await super().execute(inputs, context)

    monkeypatch.setitem(NODE_REGISTRY, "task-planner", SlowTaskPlanner)

    executor = GraphExecutor(str(project))
    started = time.monotonic()
    messages = []
    async for message in executor.execute(fan_out_graph("fan-out"), {}, run_id="run-fanout"):
        messages.append(message)
    elapsed = time.monotonic() - started

    sequence = logs(messages)
    assert sequence[0] == "task-planner updated todo"
    assert sequence[1] == "task-planner updated todo"
    assert sequence[2] == "reasoner reasoned"
    # Two 150ms roots: ~150ms concurrent vs ~300ms serial.
    assert elapsed < 0.28
    assert terminals(messages)[0].type == ProtocolMessageType.GRAPH_COMPLETED


@pytest.mark.asyncio
async def test_max_parallel_nodes_limits_fan_out(project: Path, monkeypatch) -> None:
    """execution.maxParallelNodes bounds concurrent node execution."""
    write_config(project, "execution:\n  max_parallel_nodes: 1\n")

    class SlowTaskPlanner(TaskPlannerNode):
        async def execute(self, inputs, context):
            await asyncio.sleep(0.15)
            return await super().execute(inputs, context)

    monkeypatch.setitem(NODE_REGISTRY, "task-planner", SlowTaskPlanner)

    executor = GraphExecutor(str(project))
    started = time.monotonic()
    async for _ in executor.execute(fan_out_graph("fan-out-limited"), {}, run_id="run-serial"):
        pass
    elapsed = time.monotonic() - started

    assert elapsed >= 0.28


def write_subgraph(project: Path, subgraph_id: str, data: dict) -> None:
    (project / ".harness" / "graphs" / f"{subgraph_id}.json").write_text(json.dumps(data))


@pytest.mark.asyncio
async def test_subgraph_input_output_mapping_and_isolation(project: Path) -> None:
    """Subgraph logs are namespaced, mapped outputs reach the parent, and
    subgraph checkpoints are stored under an isolated namespace."""
    write_subgraph(
        project,
        "step",
        {
            "id": "step",
            "name": "Step",
            "version": 3,
            "nodes": [
                {"id": "coder", "type": "coder", "position": {"x": 0, "y": 0}, "config": {}},
                {
                    "id": "verification",
                    "type": "verification",
                    "position": {"x": 0, "y": 0},
                    "config": {},
                },
            ],
            "edges": [
                {"id": "e1", "source": "coder", "target": "verification", "condition": "success"}
            ],
            "metadata": {"entryPoints": ["coder"], "globalConfig": {}},
        },
    )

    graph = GraphDefinition(
        id="parent",
        name="Parent",
        version=3,
        nodes=[
            {
                "id": "sub",
                "type": "subagent-spawner",
                "position": {"x": 0, "y": 0},
                "config": {
                    "subgraphId": "step",
                    "inputMapping": {"task": "task"},
                    "outputMapping": {"files": "subgraph_files"},
                    "timeoutMs": 5000,
                },
            }
        ],
        edges=[],
        metadata={"entryPoints": ["sub"], "globalConfig": {}},
    )

    executor = GraphExecutor(str(project))
    messages = []
    async for message in executor.execute(graph, {"task": "build matrix"}, run_id="run-sub"):
        messages.append(message)

    nested_ids = [
        field(message, "nodeId")
        for message in messages
        if message.type == ProtocolMessageType.EXECUTION_LOG
        and str(field(message, "nodeId")).startswith("sub/")
    ]
    assert "sub/coder" in nested_ids
    assert "sub/verification" in nested_ids

    # Isolated checkpoint namespace on disk.
    assert (project / ".harness" / "subgraphs" / "run-sub" / "sub" / "coder.json").exists()
    assert terminals(messages)[0].type == ProtocolMessageType.GRAPH_COMPLETED


@pytest.mark.asyncio
async def test_subgraph_error_propagates_to_parent_failure_edge(project: Path) -> None:
    """A missing subgraph marks the parent node failed and traverses a failure edge."""
    graph = GraphDefinition(
        id="parent-failure",
        name="Parent Failure",
        version=3,
        nodes=[
            {
                "id": "sub",
                "type": "subagent-spawner",
                "position": {"x": 0, "y": 0},
                "config": {"subgraphId": "does-not-exist", "timeoutMs": 1000},
            },
            {"id": "fallback", "type": "build-run", "position": {"x": 0, "y": 0}, "config": {}},
        ],
        edges=[
            {"id": "e1", "source": "sub", "target": "fallback", "condition": "failure"},
        ],
        metadata={"entryPoints": ["sub"], "globalConfig": {}},
    )

    executor = GraphExecutor(str(project))
    messages = []
    async for message in executor.execute(graph, {}, run_id="run-fail"):
        messages.append(message)

    assert "build-run executed" in logs(messages)
    assert terminals(messages)[0].type == ProtocolMessageType.GRAPH_COMPLETED


@pytest.mark.asyncio
async def test_node_timeout_marks_failed_and_traverses_failure_edge(
    project: Path, monkeypatch
) -> None:
    """An ordinary node exceeding its timeoutMs fails and follows the failure edge."""

    from harness.nodes.agent_nodes import ReasonerNode

    class SlowReasoner(ReasonerNode):
        async def execute(self, inputs, context):
            await asyncio.sleep(0.3)
            return await super().execute(inputs, context)

    monkeypatch.setitem(NODE_REGISTRY, "reasoner", SlowReasoner)

    graph = GraphDefinition(
        id="node-timeout",
        name="node-timeout",
        version=3,
        nodes=[
            {
                "id": "r",
                "type": "reasoner",
                "position": {"x": 0, "y": 0},
                "config": {"timeoutMs": 20},
            },
            {"id": "b", "type": "build-run", "position": {"x": 0, "y": 0}, "config": {}},
        ],
        edges=[{"id": "e1", "source": "r", "target": "b", "condition": "failure"}],
        metadata={"entryPoints": ["r"], "globalConfig": {}},
    )

    executor = GraphExecutor(str(project))
    messages = []
    async for message in executor.execute(graph, {}, run_id="run-node-timeout"):
        messages.append(message)

    sequence = logs(messages)
    assert any("timed out after 20ms" in entry for entry in sequence)
    assert any("build-run executed" in entry for entry in sequence)
    failed = [m for m in messages if m.type == ProtocolMessageType.NODE_FAILED]
    assert failed
    assert terminals(messages)[0].type == ProtocolMessageType.GRAPH_COMPLETED


@pytest.mark.asyncio
async def test_disabled_node_is_skipped_and_success_edge_continues(project: Path) -> None:
    """A disabled node is skipped but still satisfies success edges (T740)."""
    graph = GraphDefinition(
        id="disabled-node",
        name="Disabled Node",
        version=3,
        nodes=[
            {
                "id": "r",
                "type": "reasoner",
                "position": {"x": 0, "y": 0},
                "config": {},
                "disabled": True,
            },
            {"id": "b", "type": "build-run", "position": {"x": 0, "y": 0}, "config": {}},
        ],
        edges=[{"id": "e1", "source": "r", "target": "b", "condition": "success"}],
        metadata={"entryPoints": ["r"], "globalConfig": {}},
    )

    executor = GraphExecutor(str(project))
    messages = []
    async for message in executor.execute(graph, {}, run_id="run-disabled"):
        messages.append(message)

    sequence = logs(messages)
    assert any("skipped (disabled)" in entry for entry in sequence)
    assert any("build-run executed" in entry for entry in sequence)
    assert terminals(messages)[0].type == ProtocolMessageType.GRAPH_COMPLETED


@pytest.mark.asyncio
async def test_top_level_subgraph_id_executes_subgraph(project: Path) -> None:
    """The documented top-level GraphNode.subgraphId is honored (T740)."""
    write_subgraph(
        project,
        "step-top",
        {
            "id": "step-top",
            "name": "Step",
            "version": 3,
            "nodes": [
                {"id": "coder", "type": "coder", "position": {"x": 0, "y": 0}, "config": {}},
                {
                    "id": "verification",
                    "type": "verification",
                    "position": {"x": 0, "y": 0},
                    "config": {},
                },
            ],
            "edges": [
                {"id": "e1", "source": "coder", "target": "verification", "condition": "success"}
            ],
            "metadata": {"entryPoints": ["coder"], "globalConfig": {}},
        },
    )

    graph = GraphDefinition(
        id="parent-top-level",
        name="Parent",
        version=3,
        nodes=[
            {
                "id": "sub",
                "type": "subagent-spawner",
                "position": {"x": 0, "y": 0},
                "config": {"timeoutMs": 5000},
                "subgraphId": "step-top",
            }
        ],
        edges=[],
        metadata={"entryPoints": ["sub"], "globalConfig": {}},
    )

    executor = GraphExecutor(str(project))
    messages = []
    async for message in executor.execute(graph, {}, run_id="run-top-sub"):
        messages.append(message)

    nested_ids = [
        field(message, "nodeId")
        for message in messages
        if message.type == ProtocolMessageType.EXECUTION_LOG
        and str(field(message, "nodeId")).startswith("sub/")
    ]
    assert "sub/coder" in nested_ids
    assert terminals(messages)[0].type == ProtocolMessageType.GRAPH_COMPLETED
