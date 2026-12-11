"""Subgraph execution for the Harness backend.

Implements FR-010:
* input/output mapping (``inputMapping`` / ``outputMapping`` node config)
* context isolation (only mapped inputs reach the subgraph)
* checkpoint isolation (own namespace/key prefix, independent of the parent)
* error and timeout propagation to the parent node (-> conditional edges)

Phase 1 executes subgraphs deterministically (no LLM calls) with the same
simulated node implementations used by the parent graph. Nested nodes are
reported through execution-log entries with namespaced ids; they do not emit
their own protocol node events (the parent node owns that lifecycle). Subgraph
checkpoint files are audit/isolation artifacts; a parent resume re-runs the
parent subgraph node from its entry (Phase 1 limitation).
"""

import asyncio
import json
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from ..nodes.registry import get_node_class
from ..utils.secrets import scrub_secrets
from .coder_first import CoderFirstEnforcer, FileOperation
from .schema import GraphDefinition, GraphNode


@dataclass
class SubgraphResult:
    """Result of a subgraph execution."""

    success: bool
    outputs: dict[str, Any] = field(default_factory=dict)
    logs: list[dict[str, Any]] = field(default_factory=list)
    checkpoints: list[str] = field(default_factory=list)
    error: str | None = None
    timed_out: bool = False


class SubgraphRunner:
    """Loads and executes subgraphs with isolation and mapping."""

    def __init__(self, project_root: str, max_steps: int = 60):
        self.project_root = Path(project_root)
        self.max_steps = max_steps

    # ------------------------------------------------------------------
    # Loading
    # ------------------------------------------------------------------
    def load_subgraph(self, subgraph_id: str) -> GraphDefinition | None:
        """Load a subgraph from the project, explicit registry, or built-ins."""
        # Built-in references may include or omit the ``.json`` extension (see
        # ``_builtin_graph_path``); normalize so both forms resolve.
        if subgraph_id.endswith(".json"):
            subgraph_id = subgraph_id[:-5]
        candidates = [
            self.project_root / ".harness" / "graphs" / f"{subgraph_id}.json",
            self.project_root / ".harness" / f"{subgraph_id}.json",
            self.project_root / ".harness" / "graph.json",
        ]

        # Built-in graphs live next to the repository root. Walk up from the
        # package location until a ``graphs`` directory is found.
        package_root = Path(__file__).resolve()
        for parent in package_root.parents:
            candidate = parent / "graphs" / f"{subgraph_id}.json"
            if candidate.exists():
                candidates.append(candidate)

        for candidate in candidates:
            if not candidate.exists():
                continue
            try:
                data = json.loads(candidate.read_text(encoding="utf-8"))
                graph = GraphDefinition(**data)
                if graph.id == subgraph_id or candidate.name == "graph.json":
                    return graph
            except Exception:
                continue
        return None

    # ------------------------------------------------------------------
    # Execution
    # ------------------------------------------------------------------
    async def execute(
        self,
        subgraph: GraphDefinition,
        inputs: dict[str, Any],
        parent_run_id: str,
        parent_node_id: str,
        input_mapping: dict[str, str] | None = None,
        output_mapping: dict[str, str] | None = None,
        timeout_ms: int = 300000,
    ) -> SubgraphResult:
        """Execute a subgraph in an isolated context and checkpoint namespace."""
        try:
            return await asyncio.wait_for(
                self._execute(
                    subgraph,
                    inputs,
                    parent_run_id,
                    parent_node_id,
                    input_mapping,
                    output_mapping,
                ),
                timeout=max(timeout_ms, 1) / 1000.0,
            )
        except TimeoutError:
            return SubgraphResult(
                success=False,
                error=f"Subgraph '{subgraph.id}' timed out after {timeout_ms}ms",
                timed_out=True,
            )
        except Exception as exc:  # pragma: no cover - defensive
            return SubgraphResult(success=False, error=str(exc))

    async def _execute(
        self,
        subgraph: GraphDefinition,
        inputs: dict[str, Any],
        parent_run_id: str,
        parent_node_id: str,
        input_mapping: dict[str, str] | None,
        output_mapping: dict[str, str] | None,
    ) -> SubgraphResult:
        # Context isolation: only mapped inputs are visible to the subgraph.
        if input_mapping:
            sub_inputs = {
                target: inputs.get(source)
                for target, source in input_mapping.items()
                if source in inputs
            }
        else:
            sub_inputs = {k: v for k, v in inputs.items() if not k.startswith("_")}

        namespace = f"sub:{parent_run_id}:{parent_node_id}:{subgraph.id}"
        namespace_dir = (
            self.project_root / ".harness" / "subgraphs" / parent_run_id / parent_node_id
        )
        namespace_dir.mkdir(parents=True, exist_ok=True)

        variables: dict[str, Any] = dict(sub_inputs)
        logs: list[dict[str, Any]] = []
        checkpoints: list[str] = []
        completed_nodes: list[str] = []
        enforcer = CoderFirstEnforcer()

        entry_points = self._entry_points(subgraph)
        if not entry_points:
            return SubgraphResult(
                success=False,
                error=f"Subgraph '{subgraph.id}' has no entry points",
                logs=logs,
            )

        current: str | None = entry_points[0]
        steps = 0

        while current and steps < self.max_steps:
            steps += 1
            node = next((n for n in subgraph.nodes if n.id == current), None)
            if node is None:
                return SubgraphResult(
                    success=False,
                    error=f"Subgraph node '{current}' not found",
                    logs=logs,
                    checkpoints=checkpoints,
                )

            node_class = get_node_class(node.type)
            if node_class is None:
                return SubgraphResult(
                    success=False,
                    error=f"Unknown subgraph node type '{node.type}'",
                    logs=logs,
                    checkpoints=checkpoints,
                )

            instance = node_class(node)
            node_inputs = {**variables, **(node.inputValues or {})}
            result = await instance.execute(
                node_inputs,
                {"variables": variables, "completed_nodes": list(completed_nodes)},
            )

            _record_subgraph_writes(enforcer, node, result.output_values)

            variables.update(result.output_values)
            completed_nodes.append(node.id)
            logs.append(
                {
                    "timestamp": int(time.time() * 1000),
                    "nodeId": f"{parent_node_id}/{node.id}",
                    "nodeType": node.type.value if hasattr(node.type, "value") else node.type,
                    "message": result.log_message,
                    "level": "info",
                }
            )

            # Isolated checkpoint namespace: persisted under the subgraph
            # directory and identified by a namespaced id (never the parent's).
            checkpoint_id = f"{namespace}:{node.id}:{uuid.uuid4().hex[:8]}"
            (namespace_dir / f"{node.id}.json").write_text(
                json.dumps(
                    {
                        "checkpoint_id": checkpoint_id,
                        "graph_id": subgraph.id,
                        "node_id": node.id,
                        "variables": scrub_secrets(variables),
                    },
                    default=str,
                ),
                encoding="utf-8",
            )
            checkpoints.append(checkpoint_id)

            passed = True
            if isinstance(result.output_values.get("result"), dict):
                passed = result.output_values["result"].get("passed", True) is not False

            current = self._next_node(subgraph, node.id, "completed" if passed else "failed")

        if steps >= self.max_steps:
            return SubgraphResult(
                success=False,
                error=f"Subgraph '{subgraph.id}' exceeded its step budget ({self.max_steps})",
                logs=logs,
                checkpoints=checkpoints,
            )

        coder_first = enforcer.validate()
        if not coder_first["compliant"]:
            return SubgraphResult(
                success=False,
                error=f"Subgraph CODER-FIRST violation: {'; '.join(coder_first['violations'])}",
                logs=logs,
                checkpoints=checkpoints,
            )

        # Output mapping: subgraph output -> parent variable.
        if output_mapping:
            outputs = {
                parent_name: variables.get(sub_name)
                for sub_name, parent_name in output_mapping.items()
            }
        else:
            outputs = dict(variables)

        return SubgraphResult(
            success=True, outputs=outputs, logs=logs, checkpoints=checkpoints
        )

    @staticmethod
    def _entry_points(graph: GraphDefinition) -> list[str]:
        entry_points = graph.metadata.entryPoints if graph.metadata else []
        if entry_points:
            return entry_points
        return [
            node.id
            for node in graph.nodes
            if not node.dependsOn and not any(edge.target == node.id for edge in graph.edges)
        ]

    @staticmethod
    def _next_node(graph: GraphDefinition, node_id: str, status: str) -> str | None:
        outgoing = [edge for edge in graph.edges if edge.source == node_id]
        for condition in ("failure", "retry", "success", "always"):
            for edge in outgoing:
                if edge.condition == condition:
                    if condition == "failure" and status != "failed":
                        continue
                    if condition == "retry" and status not in ("failed", "retrying"):
                        continue
                    if condition == "success" and status != "completed":
                        continue
                    return edge.target
        return None


def _record_subgraph_writes(
    enforcer: CoderFirstEnforcer, node: GraphNode, output_values: dict[str, Any]
) -> None:
    """Feed subgraph file writes through CODER-FIRST attribution."""
    files = output_values.get("files")
    if node.type == "coder" and isinstance(files, list):
        for file_op in files:
            if isinstance(file_op, dict) and file_op.get("path"):
                enforcer.record_file_write(
                    FileOperation(
                        path=str(file_op["path"]),
                        operation=str(file_op.get("operation", "write")),
                        node_type=node.type,
                        node_id=node.id,
                        timestamp=time.time(),
                    )
                )
    result = output_values.get("result")
    if node.type in ("manipulate", "build-run") and isinstance(result, dict):
        path = result.get("path")
        if path:
            enforcer.record_file_write(
                FileOperation(
                    path=str(path),
                    operation=str(result.get("operation", "write")),
                    node_type=node.type,
                    node_id=node.id,
                    timestamp=time.time(),
                )
            )
