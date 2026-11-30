"""Graph validation for Harness backend."""

from typing import Any

from .fanout import FanoutExpander
from .ports import check_handle_compatibility
from .schema import GraphDefinition, NodeType


class GraphValidator:
    """Validates graph structure and semantics."""
    
    @staticmethod
    def validate(graph: GraphDefinition) -> dict[str, Any]:
        """Validate a graph definition."""
        errors = []
        warnings = []
        
        # Check version
        if graph.version < 1:
            errors.append("Graph version must be >= 1")
        
        # Check entry points exist
        entry_points = graph.metadata.entryPoints if graph.metadata else []
        node_ids = {node.id for node in graph.nodes}
        
        for ep in entry_points:
            if ep not in node_ids:
                errors.append(f"Entry point '{ep}' not found in nodes")
        
        if not entry_points:
            errors.append("At least one entry point required")

        # Entry-point parity: an entry point must not depend on other nodes,
        # otherwise it can never start the graph.
        node_by_id = {node.id: node for node in graph.nodes}
        for ep in entry_points:
            entry_node = node_by_id.get(ep)
            if entry_node and entry_node.dependsOn:
                warnings.append(
                    f"Entry point '{ep}' declares dependsOn {entry_node.dependsOn}; "
                    "a dependency join cannot be an entry point"
                )
        
        # Check all edge source/target exist
        for edge in graph.edges:
            if edge.source not in node_ids:
                errors.append(f"Edge source '{edge.source}' not found")
            if edge.target not in node_ids:
                errors.append(f"Edge target '{edge.target}' not found")

        # Handle compatibility: source output type must match target input type
        # (FR-017, SC-007, parity with the TypeScript TypeChecker).
        for edge in graph.edges:
            source_node = node_by_id.get(edge.source)
            target_node = node_by_id.get(edge.target)
            if not source_node or not target_node:
                continue
            compatible, error = check_handle_compatibility(
                source_node.type.value,
                target_node.type.value,
                edge.sourceHandle or "",
                edge.targetHandle or "",
                source_node.dynamicPorts,
                target_node.dynamicPorts,
            )
            if not compatible:
                errors.append(f"Edge {edge.id}: {error}")
        
        # Check node types
        valid_types = {t.value for t in NodeType}
        for node in graph.nodes:
            if node.type not in valid_types:
                errors.append(f"Unknown node type: {node.type}")
        
        # Check dependsOn references
        for node in graph.nodes:
            for dep_id in (node.dependsOn or []):
                if dep_id not in node_ids:
                    errors.append(f"Node '{node.id}' depends on non-existent node '{dep_id}'")
        
        # Cycle detection (loop edges are routable back-edges, FR-082)
        cycles = GraphValidator._detect_cycles(graph.nodes, graph.edges)
        for cycle in cycles:
            errors.append(f"Cycle detected: {' -> '.join(cycle)}")

        # Fan-out groups (used below for validation and orphan filtering).
        fanout = FanoutExpander()
        fanout_member_ids: set[str] = set()
        for node in graph.nodes:
            if node.type.value != "array-fanout":
                continue
            resolution = fanout.resolve_group(graph, node.id)
            if resolution.valid:
                fanout_member_ids.update(resolution.group_node_ids)

        # Orphan detection (tagged group members execute per element).
        orphans = GraphValidator._find_orphans(graph.nodes, graph.edges, entry_points)
        for orphan in orphans:
            if orphan in fanout_member_ids:
                continue
            warnings.append(f"Orphan node (not reachable from entry points): {orphan}")

        # Fan-out group rules (FR-058/FR-075/FR-076).
        for node in graph.nodes:
            if node.type.value != "array-fanout":
                continue
            resolution = fanout.resolve_group(graph, node.id)
            for message in resolution.errors:
                errors.append(f"Fan-out '{node.id}': {message}")
            for message in resolution.warnings:
                warnings.append(f"Fan-out '{node.id}': {message}")
        
        return {
            "valid": len(errors) == 0,
            "errors": errors,
            "warnings": warnings,
        }
    
    @staticmethod
    def _detect_cycles(nodes: list[Any], edges: list[Any]) -> list[list[str]]:
        """Detect cycles using Kahn's algorithm."""
        node_ids = {node.id for node in nodes}
        adjacency: dict[str, list[str]] = {nid: [] for nid in node_ids}
        in_degree = dict.fromkeys(node_ids, 0)
        
        # Build adjacency from dependsOn
        for node in nodes:
            if node.dependsOn:
                for dep_id in node.dependsOn:
                    if dep_id in node_ids:
                        adjacency[dep_id].append(node.id)
                        in_degree[node.id] += 1
        
        # Build adjacency from edges (only 'always' and 'success'); loop edges
        # are excluded from success/always cycle detection (FR-082).
        for edge in edges:
            if edge.loop:
                continue
            if (
                edge.condition in ("always", "success")
                and edge.target not in adjacency[edge.source]
            ):
                adjacency[edge.source].append(edge.target)
                in_degree[edge.target] += 1
        
        # Kahn's algorithm
        queue = [nid for nid, deg in in_degree.items() if deg == 0]
        processed = 0
        
        while queue:
            node_id = queue.pop(0)
            processed += 1
            for neighbor in adjacency[node_id]:
                in_degree[neighbor] -= 1
                if in_degree[neighbor] == 0:
                    queue.append(neighbor)
        
        if processed != len(node_ids):
            # Find cycles in remaining nodes
            remaining = [nid for nid, deg in in_degree.items() if deg > 0]
            cycles = []
            visited: set[str] = set()
            
            for node_id in remaining:
                if node_id not in visited:
                    cycle = GraphValidator._find_cycle(node_id, adjacency, visited)
                    if cycle:
                        cycles.append(cycle)
            
            return cycles
        
        return []
    
    @staticmethod
    def _find_cycle(start_id: str, adjacency: dict[str, list[str]], visited: set[str]) -> list[str]:
        """Find a cycle starting from start_id using DFS."""
        path: list[str] = []
        path_set: set[str] = set()
        
        def dfs(node_id: str) -> list[str]:
            if node_id in path_set:
                idx = path.index(node_id)
                return path[idx:]
            if node_id in visited:
                return []
            
            visited.add(node_id)
            path.append(node_id)
            path_set.add(node_id)
            
            for neighbor in adjacency.get(node_id, []):
                cycle = dfs(neighbor)
                if cycle:
                    return cycle
            
            path.pop()
            path_set.remove(node_id)
            return []
        
        return dfs(start_id) or []
    
    @staticmethod
    def _find_orphans(nodes: list[Any], edges: list[Any], entry_points: list[str]) -> list[str]:
        """Find nodes not reachable from entry points."""
        node_ids = {node.id for node in nodes}
        adjacency: dict[str, list[str]] = {nid: [] for nid in node_ids}
        
        # Build adjacency from edges
        for edge in edges:
            adjacency[edge.source].append(edge.target)
        
        # Also consider dependsOn as edges
        for node in nodes:
            if node.dependsOn:
                for dep_id in node.dependsOn:
                    if dep_id in adjacency:
                        adjacency[dep_id].append(node.id)
        
        # BFS from entry points
        visited = set()
        queue = list(entry_points)
        
        while queue:
            node_id = queue.pop(0)
            if node_id in visited:
                continue
            visited.add(node_id)
            for neighbor in adjacency.get(node_id, []):
                if neighbor not in visited:
                    queue.append(neighbor)
        
        return [nid for nid in node_ids if nid not in visited]