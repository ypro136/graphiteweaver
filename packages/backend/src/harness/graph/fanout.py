"""Fan-out lexical scope and per-element expansion (backend parity).

Mirrors ``packages/graph-executor/src/engine/FanoutExpander.ts`` for the
additive continuation: a frozen ``GroupScopeSnapshot`` per expansion, all-tagged
membership (constants allowed, disconnected nodes warn), and the terminal-output
group result with the aggregate success/failure/always shape (FR-074/FR-092).
"""

from __future__ import annotations

import copy
import inspect
import json
import time
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from types import MappingProxyType
from typing import Any

from .schema import GraphDefinition, GraphEdge, GraphNode


@dataclass
class GroupScopeSnapshot:
    """Frozen, deep-copied outer scope visible read-only in every copy."""

    capturedAt: int
    variables: dict[str, Any] = field(default_factory=dict)
    scope: dict[str, dict[str, Any]] = field(default_factory=dict)
    globalConfig: dict[str, Any] = field(default_factory=dict)
    frozen: bool = True
    sizeLimit: int | None = None


@dataclass
class FanoutGroupResolution:
    valid: bool
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    fanout_node: GraphNode | None = None
    item_edge: GraphEdge | None = None
    entry_node_id: str | None = None
    entry_input_id: str | None = None
    group_name: str | None = None
    group_node_ids: list[str] = field(default_factory=list)
    item_type: str = "any"


@dataclass
class FanoutElementOutcome:
    index: int
    status: str
    output_values: dict[str, Any] = field(default_factory=dict)
    error: dict[str, Any] | None = None
    terminals: list[str] = field(default_factory=list)
    warning: str | None = None


FanoutElementRunner = Callable[
    [int, Any, dict[str, Any], GraphDefinition, GroupScopeSnapshot],
    Awaitable[FanoutElementOutcome] | FanoutElementOutcome,
]


def _group_tag(node: GraphNode) -> str | None:
    if node.fanoutGroup:
        return node.fanoutGroup
    value = (node.config or {}).get("fanoutGroup")
    return value if isinstance(value, str) and value else None


def _controller_name(node: GraphNode) -> str | None:
    value = (node.config or {}).get("groupName")
    return value.strip() if isinstance(value, str) and value.strip() else None


def _deep_copy(value: Any) -> Any:
    try:
        return copy.deepcopy(value)
    except Exception:  # pragma: no cover - defensive for non-copyable values
        return value


DEFAULT_SCOPE_SIZE_LIMIT = 10_000_000


def _freeze(value: Any) -> Any:
    """Recursively make a snapshot value read-only (FR-074/T180/T187).

    ``MappingProxyType``/tuple are read-only but not JSON/msgpack serializable,
    so they must never reach published node outputs; ``to_plain`` converts them
    back before an element result is published or checkpointed.
    """
    if isinstance(value, dict):
        return MappingProxyType({key: _freeze(item) for key, item in value.items()})
    if isinstance(value, (list, tuple)):
        return tuple(_freeze(item) for item in value)
    return value


def to_plain(value: Any) -> Any:
    """Convert frozen snapshot values back to plain JSON-safe containers."""
    if isinstance(value, Mapping):
        return {key: to_plain(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [to_plain(item) for item in value]
    return value


class FanoutExpander:
    """Resolve and expand a tagged fan-out group."""

    def resolve_group(self, graph: GraphDefinition, fanout_node_id: str) -> FanoutGroupResolution:
        errors: list[str] = []
        warnings: list[str] = []
        fanout_node = next((node for node in graph.nodes if node.id == fanout_node_id), None)
        if fanout_node is None:
            return FanoutGroupResolution(False, [f"Fan-out node '{fanout_node_id}' not found"], warnings)
        if fanout_node.type.value != "array-fanout":
            return FanoutGroupResolution(
                False, [f"Node '{fanout_node_id}' is not an array-fanout node"], warnings, fanout_node
            )

        item_edges = [
            edge
            for edge in graph.edges
            if edge.source == fanout_node_id and edge.sourceHandle == "item"
        ]
        if not item_edges:
            errors.append("The fan-out `item` output has no edge")
        if len(item_edges) > 1:
            errors.append("The fan-out `item` output must have exactly one edge")
        if errors:
            return FanoutGroupResolution(False, errors, warnings, fanout_node)

        item_edge = item_edges[0]
        entry_node = next((node for node in graph.nodes if node.id == item_edge.target), None)
        if entry_node is None:
            return FanoutGroupResolution(
                False,
                [f"The `item` edge targets missing node '{item_edge.target}'"],
                warnings,
                fanout_node,
                item_edge,
            )

        group_name = _controller_name(fanout_node) or _group_tag(entry_node)
        if not group_name:
            return FanoutGroupResolution(
                False,
                [f"The `item` edge target '{entry_node.id}' is not tagged with a fanoutGroup"],
                warnings,
                fanout_node,
                item_edge,
            )
        entry_tag = _group_tag(entry_node)
        if entry_tag != group_name:
            warnings.append(
                f"The `item` edge target '{entry_node.id}' is tagged "
                f"'{entry_tag or '(none)'}' but the fan-out group is '{group_name}'"
            )

        duplicates = [
            node.id
            for node in graph.nodes
            if node.type.value == "array-fanout"
            and node.id != fanout_node_id
            and _controller_name(node) == group_name
        ]
        if duplicates:
            errors.append(
                f"Fan-out group name '{group_name}' is already used by {', '.join(duplicates)}"
            )

        config = fanout_node.config or {}
        item_type = str(config.get("itemType") or "any")
        from .ports import NODE_PORTS

        entry_inputs = NODE_PORTS.get(entry_node.type.value, ([], []))[0]
        entry_input = None
        if item_edge.targetHandle:
            entry_input = next(
                (port for port in entry_inputs if port[0] == item_edge.targetHandle), None
            )
        elif entry_inputs:
            entry_input = entry_inputs[0]
        if entry_input is None:
            return FanoutGroupResolution(
                False,
                [
                    f"The `item` edge target input "
                    f"'{item_edge.targetHandle or '(default)'}' does not exist on '{entry_node.id}'"
                ],
                warnings,
                fanout_node,
                item_edge,
                group_name=group_name,
            )
        if not (item_type == entry_input[1] or item_type == "any" or entry_input[1] == "any"):
            return FanoutGroupResolution(
                False,
                [
                    f"The `item` edge target input is '{entry_input[1]}', which does not "
                    f"exactly match itemType '{item_type}'"
                ],
                warnings,
                fanout_node,
                item_edge,
                entry_node.id,
                entry_input[0],
                group_name,
                [],
                item_type,
            )

        group_nodes = [
            node
            for node in graph.nodes
            if _group_tag(node) == group_name and node.id != fanout_node_id
        ]
        group_ids = {node.id for node in group_nodes}
        if entry_node.id not in group_ids:
            errors.append(
                f"The `item` edge target '{entry_node.id}' is not tagged into group '{group_name}'"
            )

        # A tagged node may not connect outside its group.
        for edge in graph.edges:
            if edge.source in group_ids and edge.target not in group_ids:
                errors.append(
                    f"Connection '{edge.id}' leaves fan-out group '{group_name}' "
                    f"({edge.source} -> {edge.target})"
                )

        # Disconnected tagged nodes are copied per element and only warn.
        reachable: set[str] = set()
        queue = [entry_node.id]
        while queue:
            current = queue.pop(0)
            if current in reachable:
                continue
            reachable.add(current)
            for edge in graph.edges:
                if edge.source == current and edge.target in group_ids and edge.target not in reachable:
                    queue.append(edge.target)
        for node_id in group_ids:
            if node_id not in reachable:
                warnings.append(
                    f"Tagged node '{node_id}' is disconnected from the item target "
                    f"'{entry_node.id}' and will still execute per element"
                )

        return FanoutGroupResolution(
            valid=not errors,
            errors=errors,
            warnings=warnings,
            fanout_node=fanout_node,
            item_edge=item_edge,
            entry_node_id=entry_node.id,
            entry_input_id=entry_input[0],
            group_name=group_name,
            group_node_ids=sorted(group_ids),
            item_type=item_type,
        )

    async def expand(
        self,
        graph: GraphDefinition,
        fanout_node_id: str,
        items: list[Any],
        runner: FanoutElementRunner,
        *,
        scope_variables: dict[str, Any] | None = None,
        scope_node_outputs: dict[str, dict[str, Any]] | None = None,
        global_config: dict[str, Any] | None = None,
        max_concurrency: int | None = None,
        stop_on_first_error: bool | None = None,
        size_limit: int | None = None,
    ) -> dict[str, Any]:
        resolution = self.resolve_group(graph, fanout_node_id)
        if not resolution.valid:
            raise ValueError(f"Invalid fan-out group: {'; '.join(resolution.errors)}")

        fanout_node = resolution.fanout_node
        config = (fanout_node.config or {}) if fanout_node else {}
        stop = bool(
            stop_on_first_error
            if stop_on_first_error is not None
            else config.get("stopOnFirstError", False)
        )

        snapshot_variables = _deep_copy(scope_variables or {})
        snapshot_scope = _deep_copy(scope_node_outputs or {})
        snapshot_config = _deep_copy(global_config or {})
        effective_size_limit = size_limit or DEFAULT_SCOPE_SIZE_LIMIT
        size = len(
            json.dumps(snapshot_variables)
            + json.dumps(snapshot_scope)
            + json.dumps(snapshot_config)
        )
        if size > effective_size_limit:
            raise ValueError(
                f"Group scope snapshot is {size} bytes, exceeding the "
                f"{effective_size_limit}-byte limit"
            )

        group_ids = set(resolution.group_node_ids)
        group_nodes = [node for node in graph.nodes if node.id in group_ids]
        group_edges = [
            edge for edge in graph.edges if edge.source in group_ids and edge.target in group_ids
        ]
        from .ports import NODE_PORTS

        snapshot_meta = {
            "variables": sorted(snapshot_variables.keys()),
            "scope": sorted(snapshot_scope.keys()),
            "constants": sorted(
                node.id
                for node in group_nodes
                if not NODE_PORTS.get(node.type.value, ([], []))[0]
            ),
        }

        outcomes: list[FanoutElementOutcome] = []
        _ = max_concurrency  # sequential execution already respects any bound >= 1
        captured_at = int(time.time() * 1000)
        for index, item in enumerate(items):
            if stop and outcomes and any(o.status == "failed" for o in outcomes):
                break
            element_scope = GroupScopeSnapshot(
                capturedAt=captured_at,
                variables=_freeze(_deep_copy(snapshot_variables)),
                scope=_freeze(_deep_copy(snapshot_scope)),
                globalConfig=_freeze(_deep_copy(snapshot_config)),
                frozen=True,
                sizeLimit=effective_size_limit,
            )
            group = self._element_graph(graph, group_nodes, group_edges, index, resolution, item)
            bindings = {
                **element_scope.variables,
                resolution.entry_input_id or "item": item,
                "item": item,
                "index": index,
                "scope": element_scope.scope,
            }
            outcome = runner(index, item, bindings, group, element_scope)
            if inspect.isawaitable(outcome):
                outcome = await outcome
            outcomes.append(outcome)
            if outcome.status == "failed" and stop:
                break

        completed = [o for o in outcomes if o.status == "completed"]
        failed = [o for o in outcomes if o.status == "failed"]
        results = [o.output_values for o in completed]
        failures = [o.error or {"message": "Element execution failed"} for o in failed]
        return {
            "success": results,
            "failure": failures,
            "always": {
                "results": results,
                "errors": failures,
                "succeeded": len(results),
                "failed": len(failures),
                "total": len(items),
            },
            "elements": outcomes,
            "warnings": resolution.warnings,
            "snapshot": snapshot_meta,
        }

    def _element_graph(
        self,
        graph: GraphDefinition,
        group_nodes: list[GraphNode],
        group_edges: list[GraphEdge],
        index: int,
        resolution: FanoutGroupResolution,
        item: Any,
    ) -> GraphDefinition:
        def scope(node_id: str) -> str:
            return f"{node_id}__fanout_{index}"

        nodes = []
        for node in group_nodes:
            data = node.model_copy(deep=True)
            data.id = scope(node.id)
            inputs = dict(node.inputValues or {})
            if node.id == resolution.entry_node_id and resolution.entry_input_id:
                inputs[resolution.entry_input_id] = item
            inputs["index"] = index
            data.inputValues = inputs
            data.fanoutGroup = None
            nodes.append(data)
        edges = [
            edge.model_copy(
                update={
                    "id": scope(edge.id),
                    "source": scope(edge.source),
                    "target": scope(edge.target),
                },
                deep=True,
            )
            for edge in group_edges
        ]
        return GraphDefinition(
            id=f"{graph.id}__fanout_{index}",
            name=graph.name,
            version=graph.version,
            nodes=nodes,
            edges=edges,
            metadata=None,
            createdAt=graph.createdAt,
            updatedAt=graph.updatedAt,
        )
