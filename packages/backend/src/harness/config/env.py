"""Environment variable parsing for Harness configuration."""

import os
import re
from pathlib import Path
from typing import Any


def parse_env_config(env: dict[str, str] | None = None) -> dict[str, Any]:
    """Parse HARNESS_* environment variables into nested config dict."""
    env = dict(env) if env is not None else dict(os.environ)
    config: dict[str, Any] = {}

    for key, value in env.items():
        if key.startswith("HARNESS_"):
            # Convert HARNESS_SECTION__SUBSECTION__KEY to nested dict
            parts = key[8:].lower().split("__")
            _set_nested(config, parts, value)
    
    return config


def _set_nested(d: dict[str, Any], parts: list[str], value: str) -> None:
    """Set nested dictionary value from path parts."""
    current = d
    for part in parts[:-1]:
        if part not in current:
            current[part] = {}
        current = current[part]
    
    # Try to parse value
    try:
        if value.lower() in ("true", "false"):
            current[parts[-1]] = value.lower() == "true"
        elif value.isdigit():
            current[parts[-1]] = int(value)
        else:
            try:
                current[parts[-1]] = float(value)
            except ValueError:
                current[parts[-1]] = value
    except Exception:
        current[parts[-1]] = value


def resolve_path(path: str, project_root: str = "") -> str:
    """Resolve path with ~, {project}, {config_dir}, ${VAR}."""
    if not isinstance(path, str):
        return path
    
    # Expand ~
    if path.startswith("~/"):
        path = str(Path.home() / path[2:])
    elif path == "~":
        path = str(Path.home())
    
    # Expand {project}
    if project_root:
        path = path.replace("{project}", project_root)
    
    # Expand {config_dir}
    path = path.replace("{config_dir}", str(Path.home() / ".config" / "harness"))
    
    # Expand ${VAR}
    def replace_var(match: re.Match[str]) -> str:
        var_name = match.group(1)
        return os.environ.get(var_name, match.group(0))
    path = re.sub(r'\$\{([A-Z_][A-Z0-9_]*)\}', replace_var, path)
    
    return path


def resolve_config_paths(config: dict[str, Any], project_root: str = "") -> dict[str, Any]:
    """Resolve all paths in config."""
    def resolve_value(value: Any) -> Any:
        if isinstance(value, str):
            return resolve_path(value, project_root)
        elif isinstance(value, dict):
            return {k: resolve_config_paths(v, project_root) for k, v in value.items()}
        elif isinstance(value, list):
            return [resolve_path(item) if isinstance(item, str) else item for item in value]
        return value
    
    result: dict[str, Any] = resolve_value(config)
    return result


def get_env_var(name: str, default: Any = None) -> Any:
    """Get environment variable with type inference."""
    value = os.environ.get(name)
    if value is None:
        return default
    
    # Try to parse
    if value.lower() in ("true", "false"):
        return value.lower() == "true"
    if value.isdigit():
        return int(value)
    try:
        return float(value)
    except ValueError:
        return value

