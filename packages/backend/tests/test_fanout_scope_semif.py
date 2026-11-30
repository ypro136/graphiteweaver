"""Backend parity for fan-out scope, loop edges, and the SemIf Decision (T174)."""

from __future__ import annotations

import json
from typing import Any

import pytest

from harness.graph.fanout import FanoutElementOutcome, FanoutExpander, GroupScopeSnapshot
from harness.graph.schema import GraphDefinition
from harness.graph.validation import GraphValidator
from harness.nodes.special_nodes import ArrayFanoutNode, SemifDecisionNode


def _node(
    node_id: str, node_type: str, config: dict[str, Any] | None = None, tag: str | None = None
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "id": node_id,
        "type": node_type,
        "position": {"x": 0, "y": 0},
        "config": config or {},
    }
    if tag:
        payload["fanoutGroup"] = tag
    return payload


def _fanout_graph() -> GraphDefinition:
    return GraphDefinition(
        **{
            "id": "g-scope",
            "name": "Fan-out scope",
            "version": 5,
            "nodes": [
                _node(
                    "fan",
                    "array-fanout",
                    {
                        "itemType": "string",
                        "maxConcurrency": 2,
                        "stopOnFirstError": False,
                        "groupName": "g1",
                    },
                ),
                _node("const", "text-input", {"text": "K"}, tag="g1"),
                _node("worker", "text-append", {"separator": "-"}, tag="g1"),
            ],
            "edges": [
                {
                    "id": "e-item",
                    "source": "fan",
                    "target": "worker",
                    "sourceHandle": "item",
                    "targetHandle": "first",
                    "condition": "success",
                },
                {
                    "id": "e-const",
                    "source": "const",
                    "target": "worker",
                    "sourceHandle": "text",
                    "targetHandle": "second",
                    "condition": "success",
                },
            ],
            "metadata": {"entryPoints": ["fan"]},
            "createdAt": 0,
            "updatedAt": 0,
        }
    )


def test_semif_loop_group_and_dynamic_ports_save_load() -> None:
    graph = GraphDefinition(
        **{
            "id": "g-save",
            "name": "SemIf save",
            "version": 5,
            "nodes": [
                _node(
                    "decision",
                    "semif",
                    {
                        "question": {
                            "id": "q1",
                            "prompt": "Which way?",
                            "options": [
                                {"id": "opt-a", "label": "A"},
                                {"id": "opt-b", "label": "B"},
                            ],
                        },
                        "minConfidence": 0,
                    },
                ),
                _node("gate", "verification", {"threshold": 0.5, "minConfidence": 0}),
                _node("reasoner", "reasoner"),
            ],
            "edges": [
                {
                    "id": "e-loop",
                    "source": "gate",
                    "target": "decision",
                    "sourceHandle": "success",
                    "targetHandle": "context",
                    "condition": "success",
                    "loop": True,
                }
            ],
            "metadata": {"entryPoints": ["decision", "gate"]},
            "createdAt": 0,
            "updatedAt": 0,
        }
    )
    dumped = graph.model_dump()
    assert dumped["nodes"][0]["type"] == "semif"
    assert dumped["edges"][0]["loop"] is True
    # A loop back-edge is routable but is not a success/always cycle.
    result = GraphValidator.validate(graph)
    assert not any("Cycle detected" in error for error in result["errors"]), result["errors"]


async def test_fanout_group_scope_snapshot_is_cloned_per_element() -> None:
    graph = _fanout_graph()
    seen: list[Any] = []

    def runner(
        index: int,
        item: Any,
        bindings: dict[str, Any],
        group: GraphDefinition,
        scope: GroupScopeSnapshot,
    ) -> FanoutElementOutcome:
        # Each copy starts from the same frozen snapshot.
        seen.append(bindings.get("outer"))
        with pytest.raises(TypeError):
            scope.variables["outer"] = 999  # type: ignore[index]
        assert bindings.get("scope") == {"upstream": {"port": "value"}}
        return FanoutElementOutcome(index=index, status="completed", output_values={"v": item})

    aggregate = await FanoutExpander().expand(
        graph,
        "fan",
        ["a", "b"],
        runner,
        scope_variables={"outer": 1},
        scope_node_outputs={"upstream": {"port": "value"}},
    )
    assert seen == [1, 1]
    assert aggregate["success"] == [{"v": "a"}, {"v": "b"}]
    assert aggregate["always"]["total"] == 2
    assert aggregate["snapshot"]["variables"] == ["outer"]
    assert aggregate["snapshot"]["scope"] == ["upstream"]


async def test_tagged_constant_and_terminal_group_result() -> None:
    graph = _fanout_graph()
    node = next(candidate for candidate in graph.nodes if candidate.id == "fan")
    fanout = ArrayFanoutNode(node)
    fanout.graph = graph
    aggregate = await FanoutExpander().expand(graph, "fan", ["a", "b"], fanout._run_element)
    # One terminal (worker) is unwrapped; the tagged constant contributes "K".
    assert aggregate["success"] == [{"text": "a-K"}, {"text": "b-K"}]
    assert aggregate["elements"][0].terminals == ["worker"]


async def test_semif_failure_in_fanout_copy_enters_failure_aggregate() -> None:
    graph = GraphDefinition(
        **{
            "id": "g-semif-copy",
            "name": "SemIf copy",
            "version": 5,
            "nodes": [
                _node(
                    "fan",
                    "array-fanout",
                    {
                        "itemType": "string",
                        "maxConcurrency": 2,
                        "stopOnFirstError": False,
                        "groupName": "g1",
                    },
                ),
                {
                    **_node(
                        "decision",
                        "semif",
                        {
                            "question": {
                                "id": "q",
                                "prompt": "Which way?",
                                "options": [
                                    {"id": "opt-a", "label": "A"},
                                    {"id": "opt-b", "label": "B"},
                                ],
                            },
                            "minConfidence": 80,
                        },
                    ),
                    "fanoutGroup": "g1",
                    "inputValues": {"semif_status": "unavailable"},
                },
            ],
            "edges": [
                {
                    "id": "e-item",
                    "source": "fan",
                    "target": "decision",
                    "sourceHandle": "item",
                    "targetHandle": "context",
                    "condition": "success",
                }
            ],
            "metadata": {"entryPoints": ["fan"]},
            "createdAt": 0,
            "updatedAt": 0,
        }
    )
    node = next(candidate for candidate in graph.nodes if candidate.id == "fan")
    fanout = ArrayFanoutNode(node)
    fanout.graph = graph
    aggregate = await FanoutExpander().expand(graph, "fan", ["a", "b"], fanout._run_element)
    # FR-088/SC-025: an unavailable SemIf marks the copy failed with no route and
    # lands in the failure aggregate.
    assert aggregate["success"] == []
    assert len(aggregate["failure"]) == 2
    assert aggregate["failure"][0]["cause"] == "semif-unavailable"


@pytest.mark.asyncio
async def test_fanout_copy_outputs_are_json_safe() -> None:
    """T187: nested outer variables must not leak frozen containers into outputs."""
    graph = GraphDefinition(
        **{
            "id": "g-json-safe",
            "name": "JSON safe",
            "version": 5,
            "nodes": [
                _node(
                    "fan",
                    "array-fanout",
                    {
                        "itemType": "string",
                        "maxConcurrency": 1,
                        "stopOnFirstError": False,
                        "groupName": "g1",
                    },
                ),
                _node(
                    "hitl",
                    "human-in-the-loop",
                    {"requireApprovalFor": ["write"]},
                    tag="g1",
                ),
            ],
            "edges": [
                {
                    "id": "e-item",
                    "source": "fan",
                    "target": "hitl",
                    "sourceHandle": "item",
                    "targetHandle": "operation",
                    "condition": "success",
                }
            ],
            "metadata": {"entryPoints": ["fan"]},
            "createdAt": 0,
            "updatedAt": 0,
        }
    )
    node = next(candidate for candidate in graph.nodes if candidate.id == "fan")
    fanout = ArrayFanoutNode(node)
    fanout.graph = graph
    aggregate = await FanoutExpander().expand(
        graph,
        "fan",
        ["a"],
        fanout._run_element,
        scope_variables={"nested": {"x": 1}, "items": ["a", "b"]},
    )
    # The fallback node copies the flattened scope; nested values must be plain.
    json.dumps(aggregate["success"])
    assert aggregate["success"][0]["nested"] == {"x": 1}


@pytest.mark.asyncio
async def test_tagged_build_run_emits_its_real_ports() -> None:
    """T188: fan-out copies execute registered node classes, not identity."""
    graph = GraphDefinition(
        **{
            "id": "g-real-ports",
            "name": "Real ports",
            "version": 5,
            "nodes": [
                _node(
                    "fan",
                    "array-fanout",
                    {
                        "itemType": "string",
                        "maxConcurrency": 1,
                        "stopOnFirstError": False,
                        "groupName": "g1",
                    },
                ),
                _node("run", "build-run", {"command": "echo hi"}, tag="g1"),
            ],
            "edges": [
                {
                    "id": "e-item",
                    "source": "fan",
                    "target": "run",
                    "sourceHandle": "item",
                    "targetHandle": "command",
                    "condition": "success",
                }
            ],
            "metadata": {"entryPoints": ["fan"]},
            "createdAt": 0,
            "updatedAt": 0,
        }
    )
    node = next(candidate for candidate in graph.nodes if candidate.id == "fan")
    fanout = ArrayFanoutNode(node)
    fanout.graph = graph
    aggregate = await FanoutExpander().expand(graph, "fan", ["a"], fanout._run_element)
    result = aggregate["success"][0]
    assert result["stdout"] == "Tests passed"
    assert result["exitCode"] == 0


@pytest.mark.asyncio
async def test_semif_routes_and_reports_low_confidence() -> None:
    config = {
        "question": {
            "id": "q",
            "prompt": "Which way?",
            "options": [
                {"id": "opt-a", "label": "A"},
                {"id": "opt-b", "label": "B"},
            ],
        },
        "minConfidence": 80,
    }
    node = _node("decision", "semif", config)
    graph = GraphDefinition(
        **{
            "id": "g",
            "name": "g",
            "version": 5,
            "nodes": [node],
            "edges": [],
            "metadata": {"entryPoints": ["decision"]},
            "createdAt": 0,
            "updatedAt": 0,
        }
    )
    decision = SemifDecisionNode(graph.nodes[0])
    result = await decision.execute(
        {"context": "x", "semif_answer": "opt-b", "semif_confidence": 40}, {}
    )
    assert "opt-b" in result.output_values
    assert result.output_values["confidence"] == 40
    assert result.output_values["error"]["cause"] == "low-confidence"
    # Low confidence still routes; the Decision never emits success/failure.
    assert "success" not in result.output_values
    assert "failure" not in result.output_values


@pytest.mark.asyncio
async def test_semif_unavailable_fails_without_route() -> None:
    config = {
        "question": {
            "id": "q",
            "prompt": "Which way?",
            "options": [{"id": "opt-a", "label": "A"}, {"id": "opt-b", "label": "B"}],
        },
        "minConfidence": 0,
    }
    node = _node("decision", "semif", config)
    graph = GraphDefinition(
        **{
            "id": "g",
            "name": "g",
            "version": 5,
            "nodes": [node],
            "edges": [],
            "metadata": {"entryPoints": ["decision"]},
            "createdAt": 0,
            "updatedAt": 0,
        }
    )
    decision = SemifDecisionNode(graph.nodes[0])
    result = await decision.execute({"semif_status": "unavailable"}, {})
    assert result.output_values["error"]["cause"] == "semif-unavailable"
    assert result.output_values["result"]["passed"] is False
    assert "opt-a" not in result.output_values
    assert "opt-b" not in result.output_values
