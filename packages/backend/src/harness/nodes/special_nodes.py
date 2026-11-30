"""Additive node implementations: text composition, SemIf Decision, fan-out."""

from __future__ import annotations

import sys
import json
import time
from typing import Any

from ..graph.fanout import (
    FanoutElementOutcome,
    FanoutExpander,
    GroupScopeSnapshot,
    to_plain,
)
from ..graph.schema import GraphDefinition, GraphEdge, GraphNode
from .base import BaseNode, SimulationResult


def _now() -> int:
    return int(time.time() * 1000)


def _error_payload(message: str, cause: str, **extra: Any) -> dict[str, Any]:
    return {
        "nodeId": "",
        "message": message,
        "timestamp": _now(),
        "cause": cause,
        **extra,
    }


class TextInputNode(BaseNode):
    """FR-054: no inputs, one editable string output."""

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        text = self.config.get("text", "")
        return SimulationResult(
            output_values={"text": "" if text is None else str(text)},
            log_message=f"text-input: {text}",
            delay_ms=20,
        )

    def validate(self) -> bool:
        return True


class TextAppendNode(BaseNode):
    """FR-055/FR-056: first + separator + second."""

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        first = "" if inputs.get("first") is None else str(inputs.get("first"))
        second = "" if inputs.get("second") is None else str(inputs.get("second"))
        separator = str(self.config.get("separator", ""))
        text = f"{first}{separator}{second}"
        return SimulationResult(
            output_values={"text": text},
            log_message=f"text-append: {text}",
            delay_ms=20,
        )

    def validate(self) -> bool:
        return True


def simulate_semif(config: dict[str, Any], inputs: dict[str, Any]) -> dict[str, Any]:
    """Deterministic SemIf routing shared by the node and fan-out copies.

    FR-086/FR-087/FR-088: exactly one option emits; low confidence emits an
    `error` but still routes; unavailable/invalid fails with no option handle.
    """
    question = config.get("question") or {}
    options = [option for option in (question.get("options") or []) if isinstance(option, dict)]
    received = inputs.get("errors") or inputs.get("context") or inputs
    forced = inputs.get("semif_status")
    requested = inputs.get("semif_answer", inputs.get("answer"))
    selected = None
    if isinstance(requested, str):
        selected = next(
            (
                option
                for option in options
                if option.get("id") == requested or option.get("label") == requested
            ),
            None,
        )
    elif options:
        selected = options[0]

    def fail(cause: str, message: str) -> dict[str, Any]:
        error = _error_payload(message, cause, details={"requested": requested})
        return {
            "error": error,
            "always": error,
            "result": {"passed": False, "semifError": cause},
        }

    if forced == "unavailable":
        return fail("semif-unavailable", "SemIf decision model is unavailable")
    if forced == "invalid" or not options:
        return fail("invalid-answer", "SemIf returned no valid configured option")
    if selected is None:
        return fail(
            "invalid-answer",
            f"SemIf returned '{requested}' which is not one of the configured options",
        )

    requested_confidence = inputs.get("semif_confidence", inputs.get("confidence"))
    confidence = (
        int(requested_confidence)
        if isinstance(requested_confidence, (int, float))
        and 0 <= float(requested_confidence) <= 100
        else 100
    )
    min_confidence = int(config.get("minConfidence", 0) or 0)
    annotation = {
        "selectedOptionId": selected.get("id"),
        "selectedAnswer": selected.get("label"),
        "confidence": confidence,
        "simulated": True,
    }
    record = (
        {**received, "semif": annotation}
        if isinstance(received, dict)
        else {"input": received, "semif": annotation}
    )
    output_values: dict[str, Any] = {
        str(selected.get("id")): record,
        "confidence": confidence,
        "always": record,
    }
    if min_confidence > 0 and confidence < min_confidence:
        output_values["error"] = _error_payload(
            f"Confidence {confidence} is below the configured minimum {min_confidence}",
            "low-confidence",
            confidence=confidence,
            minConfidence=min_confidence,
        )
    return output_values


class SemifDecisionNode(BaseNode):
    """FR-086/FR-087/FR-088: routing-only decision, no correctness scoring."""

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        output_values = simulate_semif(self.config, inputs)
        failure = output_values.get("result")
        if isinstance(failure, dict) and failure.get("passed") is False:
            log_message = f"semif: {failure.get('semifError', 'failed')}, no route"
        elif output_values.get("error"):
            log_message = "semif: routed with low-confidence error"
        else:
            log_message = "semif: routing decision simulated"
        return SimulationResult(output_values=output_values, log_message=log_message, delay_ms=50)

    def validate(self) -> bool:
        return True


def _simple_simulate(node: GraphNode, inputs: dict[str, Any]) -> dict[str, Any]:
    """Minimal deterministic simulation for tagged-group copies (Phase 1)."""
    node_type = node.type.value
    config = node.config or {}
    if node_type == "text-input":
        return {"text": str(config.get("text", ""))}
    if node_type == "text-append":
        first = "" if inputs.get("first") is None else str(inputs.get("first"))
        second = "" if inputs.get("second") is None else str(inputs.get("second"))
        return {"text": f"{first}{config.get('separator', '')}{second}"}
    if node_type == "reasoner":
        return {"reasoning": f"Analysis for: {inputs.get('task')}", "context": inputs.get("context")}
    if node_type == "coder":
        return {"files": [{"path": "main.py", "operation": "write", "content": "# Implementation"}]}
    if node_type == "planner":
        return {"plan": {"steps": ["Analyze", "Implement", "Test"], "task": inputs.get("task")}}
    if node_type == "prompt-engineer":
        return {"task": f"Clarified: {inputs.get('task', 'No task provided')}"}
    if node_type == "verification":
        selected = (config.get("question") or {}).get("options") or [{"id": "", "label": ""}]
        correct = config.get("correctOptionId")
        threshold = float(config.get("threshold", 0) or 0)
        selected_id = selected[0].get("id")
        ratio = 1.0 if correct and selected_id == correct else 0.0
        record = {"input": inputs, "selectedOptionId": selected_id, "confidence": 100}
        outputs: dict[str, Any] = {"confidence": 100, "always": record, selected_id: record}
        if correct:
            if ratio >= threshold:
                outputs["success"] = record
            else:
                outputs["failure"] = _error_payload("ratio below threshold", "below-threshold")
        else:
            outputs["error"] = _error_payload("No correct option", "missing-correct-option")
        return outputs
    if node_type == "semif":
        # T183/FR-088: full decision semantics inside every fan-out copy,
        # including low-confidence, unavailable, and invalid answers.
        return simulate_semif(config, inputs)
    if node_type == "string-to-object":
        raw = inputs.get("input", "")
        try:
            parsed = json.loads(raw if isinstance(raw, str) else json.dumps(raw))
        except Exception as error:
            message = f"String → Object failed: {error}"
            return {
                "error": _error_payload(message, "invalid-json"),
                "result": {"passed": False, "conversionError": "invalid-json"},
            }
        return {"output": parsed}
    if node_type == "object-to-string":
        return {"output": json.dumps(to_plain(inputs.get("input")))}
    if node_type == "object-to-array":
        return {"output": [inputs.get("input")]}
    if node_type == "string-to-number":
        try:
            return {"output": float(inputs.get("input", 0))}
        except (TypeError, ValueError):
            return {"output": 0}
    if node_type == "number-to-string":
        return {"output": str(inputs.get("input", ""))}
    if node_type == "array-to-object":
        values = inputs.get("input")
        return {"output": values[0] if isinstance(values, list) and values else {}}
    # Identity fallback: expose the incoming keys so downstream copies can run.
    return {key: value for key, value in inputs.items() if key not in ("scope",)}


def _topological_order(nodes: list[GraphNode], edges: list[GraphEdge]) -> list[GraphNode]:
    by_id = {node.id: node for node in nodes}
    incoming = {node.id: 0 for node in nodes}
    outgoing: dict[str, list[str]] = {node.id: [] for node in nodes}
    for edge in edges:
        if edge.source not in by_id or edge.target not in by_id:
            continue
        if edge.loop:
            continue
        incoming[edge.target] += 1
        outgoing[edge.source].append(edge.target)
    queue = [node.id for node in nodes if incoming[node.id] == 0]
    ordered: list[GraphNode] = []
    seen: set[str] = set()
    while queue:
        node_id = queue.pop(0)
        if node_id in seen:
            continue
        seen.add(node_id)
        ordered.append(by_id[node_id])
        for next_id in outgoing.get(node_id, []):
            incoming[next_id] -= 1
            if incoming[next_id] <= 0:
                queue.append(next_id)
    ordered.extend(node for node in nodes if node.id not in seen)
    return ordered


class StringToObjectNode(BaseNode):
    """String → Object converter: parses JSON string to object."""

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        raw = inputs.get("input", "")
        try:
            parsed = json.loads(raw if isinstance(raw, str) else json.dumps(raw))
        except Exception as error:
            message = f"String → Object failed: {error}"
            return SimulationResult(
                output_values={
                    "error": _error_payload(message, "invalid-json"),
                    "result": {"passed": False, "conversionError": "invalid-json"},
                },
                log_message=f"String → Object failed: {error}",
                delay_ms=50,
            )
        return SimulationResult(
            output_values={"output": parsed},
            log_message="string-to-object: parsed JSON string to object",
            delay_ms=50,
        )

    def validate(self) -> bool:
        return True


class ObjectToStringNode(BaseNode):
    """Object → String converter: serializes object to JSON string."""

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        from ..graph.fanout import to_plain
        return SimulationResult(
            output_values={"output": json.dumps(to_plain(inputs.get("input")))},
            log_message="object-to-string: serialized object to JSON string",
            delay_ms=50,
        )

    def validate(self) -> bool:
        return True


class ObjectToArrayNode(BaseNode):
    """Object → Array converter: wraps object in array."""

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        return SimulationResult(
            output_values={"output": [inputs.get("input")]},
            log_message="object-to-array: wrapped object in array",
            delay_ms=50,
        )

    def validate(self) -> bool:
        return True


class ArrayFanoutNode(BaseNode):
    """FR-058/FR-074/FR-092: expand a tagged group and aggregate the results."""

    graph: GraphDefinition | None = None

    async def _run_element(
        self,
        index: int,
        item: Any,
        bindings: dict[str, Any],
        group: GraphDefinition,
        scope: GroupScopeSnapshot,
    ) -> FanoutElementOutcome:
        variables: dict[str, Any] = {**bindings, "scope": scope.scope}
        outputs: dict[str, dict[str, Any]] = {}
        outgoing = {edge.source for edge in group.edges}
        # Local import avoids the registry <-> node module cycle.
        from .registry import get_node_class

        for node in _topological_order(group.nodes, group.edges):
            inputs = {**(node.inputValues or {}), **variables}
            for edge in group.edges:
                if edge.target != node.id or not edge.sourceHandle:
                    continue
                value = outputs.get(edge.source, {}).get(edge.sourceHandle)
                if value is not None:
                    inputs[edge.targetHandle or edge.sourceHandle] = value
            # T188: execute the registered node class so every tagged type emits
            # its real ports. Verification uses the Gate simulator (the legacy
            # class has no option-handle semantics); HITL must not block a copy.
            node_type = node.type.value
            node_class = (
                get_node_class(node_type)
                if node_type not in {"verification", "human-in-the-loop", "array-fanout"}
                else None
            )
            if node_class is not None:
                instance = node_class(node)
                instance.graph = group
                result = await instance.execute(
                    inputs,
                    {
                        "variables": dict(variables),
                        "node_outputs": dict(outputs),
                        "scope": scope.scope,
                    },
                )
                node_outputs = dict(result.output_values)
            else:
                node_outputs = _simple_simulate(node, inputs)
            # T187: snapshot values are read-only inside the copy, but published
            # outputs must remain plain JSON-safe containers.
            node_outputs = to_plain(node_outputs)
            if isinstance(node_outputs.get("result"), dict) and node_outputs["result"].get(
                "passed"
            ) is False:
                return FanoutElementOutcome(
                    index=index,
                    status="failed",
                    output_values={},
                    error=_error_payload(
                        f"Node '{node.id}' failed",
                        str(
                            node_outputs["result"].get("semifError")
                            or node_outputs["result"].get("conversionError")
                            or "failed"
                        ),
                    ),
                )
            outputs[node.id] = node_outputs
            variables.update(node_outputs)

        terminals = [
            node.id.split("__fanout_")[0]
            for node in group.nodes
            if node.id not in outgoing
        ]
        if not terminals:
            return FanoutElementOutcome(
                index=index,
                status="completed",
                output_values={},
                terminals=[],
                warning="Fan-out copy has no terminal tagged node; the element result is empty",
            )
        if len(terminals) == 1:
            return FanoutElementOutcome(
                index=index,
                status="completed",
                output_values=dict(outputs.get(f"{terminals[0]}__fanout_{index}", {})),
                terminals=terminals,
            )
        keyed = {
            terminal: dict(outputs.get(f"{terminal}__fanout_{index}", {}))
            for terminal in terminals
        }
        return FanoutElementOutcome(
            index=index,
            status="completed",
            output_values=keyed,
            terminals=terminals,
        )

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        items = inputs.get("items")
        if not isinstance(items, list):
            items = []
        graph = self.graph
        if graph is None:
            results = [{"index": index, "item": item} for index, item in enumerate(items)]
            return SimulationResult(
                output_values={
                    "success": results,
                    "failure": [],
                    "always": {
                        "results": results,
                        "errors": [],
                        "succeeded": len(results),
                        "failed": 0,
                        "total": len(items),
                    },
                },
                log_message=(
                    f"Array fan-out: {len(items)} element(s), "
                    f"{len(results)} succeeded, 0 failed"
                ),
                delay_ms=50,
            )

        print(f"DEBUG ArrayFanoutNode.execute: graph nodes={len(graph.nodes)}, edges={len(graph.edges)}", file=sys.stderr)
        try:
            aggregate = await FanoutExpander().expand(
                graph,
                self.node.id,
                items,
                self._run_element,
                scope_variables=dict(context.get("variables") or {}),
                scope_node_outputs=dict(context.get("node_outputs") or {}),
                global_config={
                    "maxParallelNodes": 4,
                    **(dict((graph.metadata.globalConfig if graph.metadata else {}) or {})),
                },
            )
        except Exception as e:
            print(f"DEBUG ArrayFanoutNode.execute: Exception: {e}", file=sys.stderr)
            import traceback
            traceback.print_exc(file=sys.stderr)
            raise
        summary = aggregate["always"]
        extra_logs = list(aggregate.get("warnings") or [])
        extra_logs.extend(
            f"Fan-out element {element.index}: {element.status}"
            + (f" — {element.error.get('message')}" if element.error else "")
            + (f" — {element.warning}" if element.warning else "")
            for element in aggregate["elements"]
        )
        print(f"DEBUG ArrayFanoutNode.execute: aggregate processed successfully, returning SimulationResult", file=sys.stderr)
        return SimulationResult(
            output_values={
                "success": aggregate["success"],
                "failure": aggregate["failure"],
                "always": summary,
                "groupResult": {
                    "elements": [
                        {
                            "index": element.index,
                            "status": element.status,
                            "result": element.output_values,
                            "terminals": element.terminals,
                            **({"warning": element.warning} if element.warning else {}),
                        }
                        for element in aggregate["elements"]
                    ],
                    "aggregate": summary,
                    "warnings": aggregate.get("warnings") or [],
                    **(
                        {"snapshot": aggregate["snapshot"]}
                        if aggregate.get("snapshot")
                        else {}
                    ),
                },
            },
            log_message=(
                f"Array fan-out: {summary['total']} element(s), "
                f"{summary['succeeded']} succeeded, {summary['failed']} failed"
            ),
            delay_ms=50,
            extra_logs=extra_logs,
        )

    def validate(self) -> bool:
        return True
