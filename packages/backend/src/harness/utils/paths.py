"""Path resolution utilities for GraphiteWeaver backend."""

import os
import re
from pathlib import Path
from typing import Any


def resolve_path(
    path: str,
    project_root: str | None = None,
    config_dir: str | None = None,
    env: dict[str, str] | None = None
) -> str:
    """Resolve path with ~, {project}, {config_dir}, ${VAR}."""
    if not isinstance(path, str):
        return path
    
    resolved = path
    
    # Expand ~
    if resolved.startswith("~/"):
        resolved = str(Path.home() / resolved[2:])
    elif resolved == "~":
        resolved = str(Path.home())
    
    # Expand {project}
    if project_root:
        resolved = resolved.replace("{project}", project_root)
    
    # Expand {config_dir}
    if config_dir:
        resolved = resolved.replace("{config_dir}", config_dir)
    else:
        resolved = resolved.replace("{config_dir}", str(Path.home() / ".config" / "graphiteweaver"))
    
    # Expand ${VAR}
    def replace_var(match: re.Match[str]) -> str:
        var_name = match.group(1)
        if env and var_name in env:
            return env[var_name]
        return os.environ.get(var_name, match.group(0))
    resolved = re.sub(r'\$\{([A-Z_][A-Z0-9_]*)\}', replace_var, resolved)
    
    return resolved


def resolve_config_paths(config: dict[str, Any], project_root: str = "", config_dir: str = "") -> dict[str, Any]:
    """Resolve all paths in config."""
    def resolve_value(value: Any) -> Any:
        if isinstance(value, str):
            return resolve_path(value, project_root, config_dir)
        elif isinstance(value, dict):
            return {k: resolve_config_paths(v) for k, v in value.items()}
        elif isinstance(value, list):
            return [resolve_path(item) if isinstance(item, str) else item for item in value]
        return value
    
    return resolve_config_paths(config)


def get_project_graphiteweaver_dir(project_root: str) -> Path:
    """Get .graphiteweaver directory for project."""
    return Path(project_root) / ".graphiteweaver"


def get_global_config_dir() -> Path:
    """Get global config directory."""
    return Path.home() / ".config" / "graphiteweaver"


def get_global_graphiteweaver_dir() -> Path:
    """Get global graphiteweaver data directory."""
    return Path.home() / ".local" / "share" / "graphiteweaver"


def get_projects_dir(global_graphiteweaver_dir: str | None = None) -> Path:
    """Get projects directory."""
    base = global_graphiteweaver_dir or get_global_graphiteweaver_dir()
    return Path(base) / "projects"


def get_project_config_path(project_root: str) -> Path:
    """Get project config path."""
    return get_project_graphiteweaver_dir(project_root) / "config.yaml"


def get_project_graph_path(project_root: str) -> Path:
    """Get project graph path."""
    return get_project_graphiteweaver_dir(project_root) / "graph.json"


def get_project_checkpoints_db_path(project_root: str) -> Path:
    """Get project checkpoints database path."""
    return get_project_graphiteweaver_dir(project_root) / "checkpoints.db"


def get_project_skills_dir(project_root: str) -> Path:
    """Get project skills directory."""
    return get_project_graphiteweaver_dir(project_root) / "skills"


def get_project_plugins_dir(project_root: str) -> Path:
    """Get project plugins directory."""
    return get_project_graphiteweaver_dir(project_root) / "plugins"


def get_project_agents_md_path(project_root: str) -> Path:
    """Get project AGENTS.md path."""
    return get_project_graphiteweaver_dir(project_root) / "AGENTS.md"


def get_project_plan_path(project_root: str) -> Path:
    """Get project plan path."""
    return get_project_graphiteweaver_dir(project_root) / "plan.md"


def get_project_work_log_path(project_root: str) -> Path:
    """Get project work log path."""
    return get_project_graphiteweaver_dir(project_root) / "work_log.md"


def get_project_symbol_index_path(project_root: str) -> Path:
    """Get project symbol index path."""
    return get_project_graphiteweaver_dir(project_root) / "symbol_index.json"


def get_project_compressed_log_path(project_root: str) -> Path:
    """Get project compressed log path."""
    return get_project_graphiteweaver_dir(project_root) / "compressed_log.jsonl"