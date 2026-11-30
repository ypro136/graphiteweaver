"""Configuration loader with 4-level precedence."""

import os
from collections.abc import Mapping
from pathlib import Path
from typing import Any

import yaml

from .schema import (
    HarnessConfig,
)


class ConfigLoader:
    """Loads configuration with 4-level precedence: defaults -> global -> project -> env."""
    
    def __init__(self) -> None:
        self.global_config_path = Path.home() / ".config" / "graphiteweaver" / "config.yaml"
    
    def load_config(
        self,
        project_root: str | None = None,
        config_file: str | None = None,
        env_overrides: dict[str, str] | None = None
    ) -> HarnessConfig:
        """Load configuration with 4-level precedence."""
        
        # 1. Start with defaults
        config = self._get_defaults()

        # Explicit "pure defaults" mode used by `graphiteweaver config init`: ignore
        # global/project/env inputs so the generated file is reproducible.
        if os.environ.get("HARNESS_IGNORE_OVERRIDES", "").lower() in ("1", "true", "yes"):
            return HarnessConfig(**config)

        # 2. Apply global config
        global_config = self._load_yaml_config(self.global_config_path)
        if global_config:
            config = self._deep_merge(config, global_config)
        
        # 3. Apply project config
        if project_root:
            project_config_path = Path(project_root) / ".graphiteweaver" / "config.yaml"
            project_config = self._load_yaml_config(project_config_path)
            if project_config:
                config = self._deep_merge(config, project_config)
        
        # 4. Apply explicit config file
        if config_file:
            explicit_config = self._load_yaml_config(Path(config_file))
            if explicit_config:
                config = self._deep_merge(config, explicit_config)
        
        # 5. Apply environment variables
        env_config = self._load_env_config(dict(env_overrides or os.environ))
        if env_config:
            config = self._deep_merge(config, env_config)
        
        # Resolve paths
        config = self._resolve_paths(config, project_root or os.getcwd())
        
        return HarnessConfig(**config)
    
    def _get_defaults(self) -> dict[str, Any]:
        """Get default configuration."""
        return {
            "version": 1,
            "providers": [
                {
                    "id": "openai",
                    "name": "OpenAI",
                    "type": "openai",
                    "api_key_env": "OPENAI_API_KEY",
                    "models": [
                        {"id": "gpt-4-turbo", "name": "GPT-4 Turbo", "context_window": 128000, "max_output_tokens": 4096, "supports_tools": True, "supports_vision": True},
                        {"id": "gpt-3.5-turbo", "name": "GPT-3.5 Turbo", "context_window": 16384, "max_output_tokens": 4096, "supports_tools": True},
                    ],
                },
                {
                    "id": "anthropic",
                    "name": "Anthropic",
                    "type": "anthropic",
                    "api_key_env": "ANTHROPIC_API_KEY",
                    "models": [
                        {"id": "claude-3-opus", "name": "Claude 3 Opus", "context_window": 200000, "max_output_tokens": 4096, "supports_tools": True, "supports_vision": True},
                        {"id": "claude-3-sonnet", "name": "Claude 3 Sonnet", "context_window": 200000, "max_output_tokens": 4096, "supports_tools": True, "supports_vision": True},
                    ],
                },
            ],
            "roles": {
                "reasoning": "anthropic/claude-3-opus",
                "reasoning_fallback": ["anthropic/claude-3-sonnet", "openai/gpt-4-turbo"],
                "coder": "anthropic/claude-3-sonnet",
                "coder_fallback": ["openai/gpt-4-turbo", "anthropic/claude-3-opus"],
                "condense": "openai/gpt-3.5-turbo",
                "condense_fallback": ["anthropic/claude-3-haiku"],
                "planner": "anthropic/claude-3-opus",
                "planner_fallback": ["anthropic/claude-3-sonnet"],
                "verification": "anthropic/claude-3-sonnet",
                "verification_fallback": ["openai/gpt-4-turbo"],
            },
            "budgets": {
                "max_steps_per_task": 60,
                "max_tokens_per_task": 300000,
                "max_usd_per_task": 1.0,
                "max_wallclock_seconds": 3600,
                "max_tokens_per_prompt": 32768,
                "reasoner_max_tokens": 32000,
                "coder_max_tokens": 8192,
                "max_bump_tokens": 4000,
                "keep_recent": 24,
                "condense_every": 16,
            },
            "projects": {
                "default_project_root": "~/projects",
                "projects_dir": "~/.local/share/graphiteweaver/projects",
                "auto_create_projects": True,
            },
            "agents": [
                {
                    "id": "default",
                    "name": "Default Agent",
                    "model": "anthropic/claude-3-sonnet",
                    "temperature": 0.1,
                    "max_tokens": 8192,
                }
            ],
            "skills": {
                "discovery_paths": [],
                "cache_ttl": 3600,
                "progressive_disclosure": True,
            },
            "mcp": {
                "servers": [],
                "auto_discover": True,
            },
            "plugins": {
                "enabled": True,
                "paths": [],
                "auto_load": True,
            },
            "sandbox": {
                "enabled": False,
                "type": "none",
            },
            "permissions": {
                "rules": [
                    # Specific denies first (first-match-wins, FR-021).
                    {"action": "read", "path": "/etc/**", "allow": False, "priority": 10, "subagent_allowed": False},
                    {"action": "write", "path": "/etc/**", "allow": False, "priority": 10, "subagent_allowed": False},
                    {"action": "read", "path": "/root/**", "allow": False, "priority": 10, "subagent_allowed": False},
                    {"action": "write", "path": "/root/**", "allow": False, "priority": 10, "subagent_allowed": False},
                    {"action": "read", "path": "~/.ssh/**", "allow": False, "priority": 10, "subagent_allowed": False},
                    {"action": "write", "path": "~/.ssh/**", "allow": False, "priority": 10, "subagent_allowed": False},
                    {"action": "read", "path": "~/.aws/**", "allow": False, "priority": 10, "subagent_allowed": False},
                    {"action": "write", "path": "~/.aws/**", "allow": False, "priority": 10, "subagent_allowed": False},
                    {"action": "network", "path": "**", "allow": False, "priority": 50, "subagent_allowed": False},
                    {"action": "read", "path": "**", "allow": True, "priority": 100, "subagent_allowed": True},
                    {"action": "write", "path": "**", "allow": True, "priority": 100, "subagent_allowed": False},
                    {"action": "execute", "path": "**", "allow": True, "priority": 100, "subagent_allowed": False},
                ],
                "subagent_restriction": True,
            },
            "cli": {
                "theme": "dark",
                "verbose": False,
                "log_level": "info",
                "color_output": True,
                "streaming_enabled": True,
            },
            "execution": {
                "max_parallel_nodes": 4,
                "synchronization_barrier": True,
            },
            "loopBreakers": {
                "max_retries": 3,
                "max_same_tool_without_verify": 3,
                "max_success_without_verify": 5,
                "require_read_before_edit": True,
                "anti_read_enabled": True,
            },
            "history": {
                "keep_recent": 24,
                "condense_every": 16,
            },
            "hitl": {
                "timeout_seconds": 300,
                "timeout_action": "deny",
                "allow_modify": True,
            },
        }
    
    def _load_yaml_config(self, path: Path) -> dict[str, Any] | None:
        """Load YAML configuration file."""
        if not path.exists():
            return None
        
        try:
            with open(path) as f:
                return yaml.safe_load(f) or {}
        except Exception:
            return None
    
    def _load_env_config(self, env: Mapping[str, str]) -> dict[str, Any] | None:
        """Load configuration from environment variables."""
        config: dict[str, Any] = {}

        # Environment variable segments are lower-cased; restore the canonical
        # casing for camelCase section names defined by the schema.
        canonical_sections = {"loopbreakers": "loopBreakers"}

        # Handle HARNESS_* environment variables with __ delimiter
        for key, value in env.items():
            if key.startswith("HARNESS_"):
                # Convert HARNESS_SECTION__SUBSECTION__KEY to nested dict
                parts = key[8:].lower().split("__")
                if parts:
                    parts[0] = canonical_sections.get(parts[0], parts[0])
                self._set_nested(config, parts, value)

        return config if config else None
    
    def _set_nested(self, d: dict[str, Any], parts: list[str], value: str) -> None:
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
    
    def _deep_merge(self, base: dict[str, Any], override: dict[str, Any]) -> dict[str, Any]:
        """Deep merge two dictionaries."""
        result = base.copy()
        for key, value in override.items():
            if key in result and isinstance(result[key], dict) and isinstance(value, dict):
                result[key] = self._deep_merge(result[key], value)
            else:
                result[key] = value
        return result
    
    def _resolve_paths(self, config: dict[str, Any], project_root: str) -> dict[str, Any]:
        """Resolve path variables in config."""
        # Handle ~, {project}, {config_dir}, ${VAR}
        def resolve_path(path: str) -> str:
            if not isinstance(path, str):
                return path
            
            # Expand ~
            if path.startswith("~/"):
                path = str(Path.home() / path[2:])
            elif path == "~":
                path = str(Path.home())
            
            # Expand {project}
            path = path.replace("{project}", project_root)
            
            # Expand {config_dir}
            path = path.replace("{config_dir}", str(Path.home() / ".config" / "graphiteweaver"))
            
            # Expand ${VAR}
            import re
            def replace_var(match: re.Match[str]) -> str:
                var_name = match.group(1)
                return os.environ.get(var_name, match.group(0))
            path = re.sub(r'\$\{([A-Z_][A-Z0-9_]*)\}', replace_var, path)
            
            return path
        
        def resolve_dict(d: dict[str, Any]) -> dict[str, Any]:
            result: dict[str, Any] = {}
            for k, v in d.items():
                if isinstance(v, str):
                    result[k] = resolve_path(v)
                elif isinstance(v, dict):
                    result[k] = resolve_dict(v)
                elif isinstance(v, list):
                    result[k] = [resolve_path(item) if isinstance(item, str) else item for item in v]
                else:
                    result[k] = v
            return result
        
        return resolve_dict(config)


def load_config(
    project_root: str | None = None,
    config_file: str | None = None
) -> HarnessConfig:
    """Convenience function to load configuration."""
    loader = ConfigLoader()
    return loader.load_config(project_root=project_root, config_file=config_file)