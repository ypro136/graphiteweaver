"""Graph version migration utilities for Python backend.

Handles auto-migration of graph definitions on load, preserving version history.
Per FR-025 and Clarification Q5: automatic with notification.
"""

from dataclasses import dataclass
from typing import Any, TypedDict


class MigrationResult(TypedDict):
    graph: dict[str, Any]
    migrated: bool
    from_version: int
    to_version: int
    changes: list[str]


@dataclass
class VersionMigration:
    from_version: int
    to_version: int
    description: str
    # migrate function takes graph dict and returns migrated graph dict


MIGRATIONS: list[VersionMigration] = [
    VersionMigration(
        from_version=1,
        to_version=2,
        description="Add node label field and edge type field",
    ),
    VersionMigration(
        from_version=2,
        to_version=3,
        description="Add dependsOn field to nodes and condition field validation",
    ),
]


def _parse_version(version: Any) -> int:
    """Parse version to integer for comparison.
    Handles both integer versions (1, 2, 3) and semantic versions (1.0.0, 2.0.0, etc.)
    """
    if isinstance(version, int):
        return version
    if isinstance(version, str):
        # Extract major version from semantic version
        parts = version.split('.')
        try:
            return int(parts[0])
        except (ValueError, IndexError):
            return 1
    return 1


def migrate_graph(graph: dict[str, Any]) -> MigrationResult:
    """Migrates a graph definition to the latest version.

    Returns the migrated graph and migration metadata.
    """
    current_version = _parse_version(graph.get("version", 1))
    latest_version = get_latest_version()

    if current_version >= latest_version:
        return {
            "graph": graph,
            "migrated": False,
            "from_version": current_version,
            "to_version": latest_version,
            "changes": [],
        }

    migrated_graph = dict(graph)
    changes: list[str] = []

    for migration in MIGRATIONS:
        if migration.from_version >= current_version and migration.to_version <= latest_version:
            migrated_graph = _apply_migration(migrated_graph, migration)
            changes.append(f"v{migration.from_version}→v{migration.to_version}: {migration.description}")

    # Create version history entry
    history_entry = {
        "version": latest_version,
        "timestamp": int(__import__("time").time() * 1000),
        "changes": "; ".join(changes),
    }

    # Update version and metadata
    migrated_graph["version"] = latest_version
    if "metadata" not in migrated_graph:
        migrated_graph["metadata"] = {}
    if "versionHistory" not in migrated_graph["metadata"]:
        migrated_graph["metadata"]["versionHistory"] = []
    migrated_graph["metadata"]["versionHistory"].append(history_entry)
    migrated_graph["updatedAt"] = int(__import__("time").time() * 1000)

    return {
        "graph": migrated_graph,
        "migrated": True,
        "from_version": current_version,
        "to_version": latest_version,
        "changes": changes,
    }


def _apply_migration(graph: dict[str, Any], migration: VersionMigration) -> dict[str, Any]:
    """Applies a specific migration to the graph."""
    if migration.from_version == 1 and migration.to_version == 2:
        # v1 -> v2: Ensure all nodes have label field, edges have type field
        migrated_nodes = []
        for node in graph.get("nodes", []):
            migrated_node = dict(node)
            if "label" not in migrated_node:
                migrated_node["label"] = node.get("type", "")
            migrated_nodes.append(migrated_node)

        migrated_edges = []
        for edge in graph.get("edges", []):
            migrated_edge = dict(edge)
            if "type" not in migrated_edge:
                migrated_edge["type"] = "smoothstep"
            migrated_edges.append(migrated_edge)

        return {**graph, "nodes": migrated_nodes, "edges": migrated_edges, "version": 2}

    elif migration.from_version == 2 and migration.to_version == 3:
        # v2 -> v3: Ensure dependsOn is array, validate edge conditions
        migrated_nodes = []
        for node in graph.get("nodes", []):
            migrated_node = dict(node)
            if "dependsOn" not in migrated_node:
                migrated_node["dependsOn"] = []
            migrated_nodes.append(migrated_node)

        migrated_edges = []
        for edge in graph.get("edges", []):
            migrated_edge = dict(edge)
            if "condition" not in migrated_edge:
                migrated_edge["condition"] = "success"
            migrated_edges.append(migrated_edge)

        return {**graph, "nodes": migrated_nodes, "edges": migrated_edges, "version": 3}

    return graph


def get_latest_version() -> int:
    """Gets the latest supported graph schema version."""
    return max(m.to_version for m in MIGRATIONS) if MIGRATIONS else 1


def validate_graph_schema(graph: dict[str, Any]) -> dict[str, Any]:
    """Validates a graph definition against the current schema.

    Returns validation errors if any.
    """
    errors: list[str] = []

    # Check required fields
    if not graph.get("id"):
        errors.append("Graph id is required")
    if not graph.get("name"):
        errors.append("Graph name is required")
    if not graph.get("version"):
        errors.append("Graph version is required")
    if not isinstance(graph.get("nodes"), list):
        errors.append("Graph nodes array is required")
    if not isinstance(graph.get("edges"), list):
        errors.append("Graph edges array is required")
    if not graph.get("metadata"):
        errors.append("Graph metadata is required")

    # Validate nodes
    nodes = graph.get("nodes", [])
    if nodes:
        node_ids = set()
        valid_types = {
            "prompt-engineer", "planner", "reasoner", "coder", "verification",
            "file-getter", "user-interaction", "manipulate", "build-run",
            "task-planner", "subagent-spawner", "skill-loader", "memory-manager",
            "context-manager", "human-in-the-loop",
        }
        for i, node in enumerate(nodes):
            if not node.get("id"):
                errors.append(f"Node at index {i} missing id")
            elif node["id"] in node_ids:
                errors.append(f"Duplicate node id: {node['id']}")
            else:
                node_ids.add(node["id"])

            if not node.get("type"):
                errors.append(f"Node {node.get('id', i)} missing type")
            elif node["type"] not in valid_types:
                errors.append(f"Node {node.get('id', i)} has invalid type: {node['type']}")

            position = node.get("position")
            if not position or not isinstance(position.get("x"), (int, float)) or not isinstance(position.get("y"), (int, float)):
                errors.append(f"Node {node.get('id', i)} has invalid position")

    # Validate edges
    edges = graph.get("edges", [])
    if edges:
        edge_ids = set()
        for i, edge in enumerate(edges):
            if not edge.get("id"):
                errors.append(f"Edge at index {i} missing id")
            elif edge["id"] in edge_ids:
                errors.append(f"Duplicate edge id: {edge['id']}")
            else:
                edge_ids.add(edge["id"])

            if not edge.get("source"):
                errors.append(f"Edge {edge.get('id', i)} missing source")
            if not edge.get("target"):
                errors.append(f"Edge {edge.get('id', i)} missing target")
            condition = edge.get("condition", "success")
            if condition not in ["success", "failure", "retry", "always"]:
                errors.append(f"Edge {edge.get('id', i)} has invalid condition: {condition}")

    # Validate metadata
    metadata = graph.get("metadata", {})
    if metadata:
        entry_points = metadata.get("entryPoints")
        if not isinstance(entry_points, list):
            errors.append("Graph metadata.entryPoints array is required")
        else:
            for ep in entry_points:
                if not any(n.get("id") == ep for n in nodes):
                    errors.append(f"Entry point {ep} not found in nodes")

    return {"valid": len(errors) == 0, "errors": errors}


def create_default_graph(name: str = "Untitled") -> dict[str, Any]:
    """Creates a default graph definition with current version."""
    return {
        "id": f"graph-{__import__('uuid').uuid4().hex[:8]}",
        "name": name,
        "version": get_latest_version(),
        "nodes": [],
        "edges": [],
        "viewport": {"x": 0, "y": 0, "zoom": 1},
        "metadata": {
            "entryPoints": [],
            "globalConfig": {},
            "versionHistory": [{
                "version": get_latest_version(),
                "timestamp": int(__import__("time").time() * 1000),
                "changes": "Initial creation",
            }],
        },
        "createdAt": int(__import__("time").time() * 1000),
        "updatedAt": int(__import__("time").time() * 1000),
    }


class GraphMigrator:
    """Python GraphMigrator class providing a convenient API for graph migration operations."""

    @staticmethod
    def migrate(graph: dict[str, Any]) -> MigrationResult:
        return migrate_graph(graph)

    @staticmethod
    def validate(graph: dict[str, Any]) -> dict[str, Any]:
        return validate_graph_schema(graph)

    @staticmethod
    def create_default(name: str = "Untitled") -> dict[str, Any]:
        return create_default_graph(name)

    @staticmethod
    def get_latest_version() -> int:
        return get_latest_version()