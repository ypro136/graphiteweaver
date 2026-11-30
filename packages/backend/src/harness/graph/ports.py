"""Node port definitions for backend graph validation.

Mirrors ``NODE_PORTS`` in ``packages/shared/src/types/nodes.ts`` so the backend
``graph:save``/``graph:validate`` handlers perform the same handle checks as the
TypeScript validator (FR-017, SC-007, T655).

Condition variants (``X_success``/``X_failure``/``X_always``) and instance-level
dynamic ports (Verification answer options) are resolved without enumerating
every variant.
"""

from typing import Any

# Legacy ports retained only for reading older saved graphs. They are kept out
# of the parity-checked NODE_PORTS table so the TypeScript and Python base port
# definitions stay identical.
LEGACY_NODE_PORTS: dict[str, tuple[list[tuple[str, str]], list[tuple[str, str]]]] = {
    "verification": (
        [("files", "array"), ("plan", "object")],
        [("result", "object"), ("issues", "array")],
    ),
}


# node type -> (input ports, output ports), each port is (id, type)
NODE_PORTS: dict[str, tuple[list[tuple[str, str]], list[tuple[str, str]]]] = {
    "prompt-engineer": ([], [("task", "string")]),
    "planner": ([("task", "string")], [("plan", "object")]),
    "reasoner": ([("task", "string"), ("context", "string")], [("reasoning", "string")]),
    "coder": (
        [("plan", "object"), ("context", "string")],
        [("files", "array")],
    ),
    # Current single-question Verification Gate plus legacy handles (served from
    # LEGACY_NODE_PORTS) so older saved graphs still load/save.
    "verification": (
        [("errors", "any"), ("context", "string")],
        [
            ("success", "any"),
            ("failure", "error"),
            ("always", "any"),
            ("confidence", "number"),
            ("error", "error"),
        ],
    ),
    # FR-086: routing-only SemIf Decision. No correctness success/failure.
    "semif": (
        [("errors", "any"), ("context", "string")],
        [("always", "any"), ("confidence", "number"), ("error", "error")],
    ),
    "file-getter": (
        [("path", "string"), ("pattern", "string")],
        [("content", "string")],
    ),
    "user-interaction": ([("prompt", "string")], [("response", "string")]),
    "manipulate": (
        [("path", "string"), ("content", "string")],
        [("result", "object")],
    ),
    "build-run": (
        [("command", "string"), ("args", "array")],
        [("stdout", "string"), ("stderr", "string"), ("exitCode", "number")],
    ),
    "task-planner": ([("plan", "object")], [("tasks", "array")]),
    "subagent-spawner": ([("task", "string")], [("report", "string")]),
    "skill-loader": ([("skillName", "string")], [("skill", "object")]),
    "memory-manager": ([("content", "string")], [("memory", "string")]),
    "context-manager": ([("query", "string")], [("context", "object")]),
    "human-in-the-loop": ([("operation", "string")], [("decision", "object")]),
    # Additive node types.
    "text-input": ([], [("text", "string")]),
    "text-append": (
        [("first", "string"), ("second", "string")],
        [("text", "string")],
    ),
    "array-fanout": (
        [("items", "array")],
        [
            ("item", "any"),
            ("index", "number"),
            ("success", "array"),
            ("failure", "array"),
            ("always", "object"),
        ],
    ),
    # Retained converters (enabled or disabled in the palette).
    "string-to-number": ([("input", "string")], [("output", "number")]),
    "number-to-string": ([("input", "number")], [("output", "string")]),
    "string-to-object": ([("input", "string")], [("output", "object")]),
    "object-to-string": ([("input", "object")], [("output", "string")]),
    "object-to-array": ([("input", "object")], [("output", "array")]),
    "array-to-object": ([("input", "array")], [("output", "object")]),
}

_CONDITION_VARIANTS: tuple[tuple[str, str | None], ...] = (
    ("_success", None),
    ("_failure", "error"),
    ("_always", "any"),
)


def are_types_compatible(source_type: str, target_type: str) -> bool:
    """Port type compatibility: mirrors the TypeScript TypeChecker."""
    if source_type == target_type:
        return True
    if "any" in (source_type, target_type):
        return True
    if source_type == "error" and target_type in ("error", "string"):
        return True
    return {source_type, target_type} <= {"string", "number"}


def _dynamic_port_list(dynamic_ports: Any, direction: str) -> list[tuple[str, str]]:
    """Extract ``direction`` entries from an instance-level dynamic port set."""
    if not isinstance(dynamic_ports, dict):
        return []
    entries = dynamic_ports.get(direction) or []
    ports: list[tuple[str, str]] = []
    if not isinstance(entries, list):
        return ports
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        port_id = entry.get("id")
        port_type = entry.get("type")
        if isinstance(port_id, str) and isinstance(port_type, str):
            ports.append((port_id, port_type))
    return ports


def _resolve_port(ports: list[tuple[str, str]], handle: str) -> str | None:
    """Resolve a handle to its type, including derived condition variants."""
    table = dict(ports)
    if handle in table:
        return table[handle]
    for suffix, override in _CONDITION_VARIANTS:
        if handle.endswith(suffix):
            base = handle[: -len(suffix)]
            if base in table:
                return override if override is not None else table[base]
    return None


def check_handle_compatibility(
    source_type_name: str,
    target_type_name: str,
    source_handle: str,
    target_handle: str,
    source_dynamic_ports: Any = None,
    target_dynamic_ports: Any = None,
) -> tuple[bool, str]:
    """Return ``(compatible, error)`` for a pair of handles."""
    if not source_handle and not target_handle:
        return True, ""

    source_inputs, source_outputs = NODE_PORTS.get(source_type_name, ([], []))
    target_inputs, target_outputs = NODE_PORTS.get(target_type_name, ([], []))

    legacy_source_inputs, legacy_source_outputs = LEGACY_NODE_PORTS.get(
        source_type_name, ([], [])
    )
    legacy_target_inputs, legacy_target_outputs = LEGACY_NODE_PORTS.get(
        target_type_name, ([], [])
    )

    source_outputs = (
        list(source_outputs)
        + list(legacy_source_outputs)
        + _dynamic_port_list(source_dynamic_ports, "outputs")
    )
    target_inputs = (
        list(target_inputs)
        + list(legacy_target_inputs)
        + _dynamic_port_list(target_dynamic_ports, "inputs")
    )

    source_port: str | None = None
    if source_handle:
        source_port = _resolve_port(source_outputs, source_handle)
        if source_port is None:
            return False, (
                f"Source handle '{source_handle}' not found on node type '{source_type_name}'"
            )

    target_port: str | None = None
    if target_handle:
        target_port = _resolve_port(target_inputs, target_handle)
        if target_port is None:
            return False, (
                f"Target handle '{target_handle}' not found on node type '{target_type_name}'"
            )

    if source_handle and target_handle and source_port is not None and target_port is not None:
        if not are_types_compatible(source_port, target_port):
            return False, (
                f"Type mismatch: source handle '{source_handle}' ({source_port}) -> "
                f"target handle '{target_handle}' ({target_port})"
            )

    return True, ""
