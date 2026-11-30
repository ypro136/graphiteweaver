# Configuration Schema Specification

This document defines the complete configuration schema for the Harness system, stored as YAML at `~/.config/harness/config.yaml` with environment variable overrides.

---

## Configuration File Location

| Scope | Path |
|-------|------|
| Global (user) | `~/.config/harness/config.yaml` |
| Project (optional override) | `{project}/.harness/config.yaml` |
| Environment overrides | `HARNESS_*` environment variables |

**Precedence**: Project config > Global config > Environment variables > Defaults

---

## Complete Configuration Structure

```yaml
# ~/.config/harness/config.yaml
version: 1

# Provider registry - LLM providers and models
providers:
  - id: "openrouter"
    name: "OpenRouter"
    type: "openrouter"
    api_key_env: "OPENROUTER_API_KEY"
    base_url: "https://openrouter.ai/api/v1"
    models:
      - id: "anthropic/claude-3.5-sonnet"
        name: "Claude 3.5 Sonnet"
        context_window: 200000
        max_output_tokens: 8192
        supports_reasoning: true
        supports_tools: true
        supports_vision: true
        cost_per_1k_input: 0.003
        cost_per_1k_output: 0.015
      - id: "anthropic/claude-3.5-haiku"
        name: "Claude 3.5 Haiku"
        context_window: 200000
        max_output_tokens: 8192
        supports_reasoning: true
        supports_tools: true
        supports_vision: true
        cost_per_1k_input: 0.00025
        cost_per_1k_output: 0.00125
      - id: "google/gemini-pro-1.5"
        name: "Gemini 1.5 Pro"
        context_window: 1000000
        max_output_tokens: 8192
        supports_reasoning: false
        supports_tools: true
        supports_vision: true
        cost_per_1k_input: 0.00125
        cost_per_1k_output: 0.005
      - id: "groq/llama-3.1-70b-versatile"
        name: "Llama 3.1 70B (Groq)"
        context_window: 131072
        max_output_tokens: 8192
        supports_reasoning: false
        supports_tools: true
        supports_vision: false
        cost_per_1k_input: 0.00059
        cost_per_1k_output: 0.00079

# Role model assignments - which model for each role
roles:
  reasoning: "anthropic/claude-3.5-sonnet"
  reasoning_fallback:
    - "google/gemini-pro-1.5"
    - "groq/llama-3.1-70b-versatile"
  coder: "anthropic/claude-3.5-sonnet"
  coder_fallback:
    - "google/gemini-pro-1.5"
  condense: "anthropic/claude-3.5-haiku"
  condense_fallback:
    - "groq/llama-3.1-70b-versatile"
  planner: "anthropic/claude-3.5-sonnet"
  planner_fallback:
    - "google/gemini-pro-1.5"
  verification: "anthropic/claude-3.5-sonnet"
  verification_fallback:
    - "google/gemini-pro-1.5"

# Budget limits
budgets:
  max_steps_per_task: 60
  max_tokens_per_task: 300000
  max_usd_per_task: 1.00
  max_wallclock_seconds: 3600
  reasoner_max_tokens: 32000
  coder_max_tokens: 8192
  max_bump_tokens: 4000
  keep_recent: 24
  condense_every: 16

# Project settings
projects:
  default_project_root: "~/projects"
  projects_dir: "~/.local/share/harness/projects"
  auto_create_projects: true

# Agent configurations
agents:
  - id: "coder"
    name: "Coder"
    description: "Primary code generation agent"
    model: "coder"
    system_prompt: |
      You are an expert software engineer. Write clean, maintainable code.
      Follow the CODER-FIRST policy: 90-100% of code from call_coder.
      One function/class per call. Max 8192 tokens per call.
    temperature: 0.1
    max_tokens: 8192
    tool_allowlist:
      - "call_coder"
      - "write_file"
      - "replace_in_file"
      - "read_function"
      - "read_file"
      - "grep"
      - "symbols"
      - "file_outline"
      - "build"
      - "run_tests"
    tool_blocklist: []
    permission_rules:
      - action: "write"
        path: "**"
        effect: "allow"
        priority: 10
      - action: "execute"
        path: "**"
        effect: "allow"
        priority: 10
    sandbox_config:
      enabled: false
      type: "none"

  - id: "task"
    name: "Task Agent"
    description: "General purpose task execution agent"
    model: "reasoning"
    system_prompt: |
      You are a general purpose agent. Use tools to complete tasks.
      Follow the reasoner system prompt with structured JSON actions.
    temperature: 0.1
    max_tokens: 32000
    tool_allowlist: ["*"]
    tool_blocklist: []
    permission_rules: []
    sandbox_config:
      enabled: false
      type: "none"

  - id: "title"
    name: "Title Agent"
    description: "Generates session titles from first user message"
    model: "condense"
    system_prompt: "Generate a concise 3-5 word title for this session."
    temperature: 0.3
    max_tokens: 50
    tool_allowlist: []
    tool_blocklist: ["*"]
    permission_rules: []
    sandbox_config:
      enabled: false
      type: "none"

# Skill settings
skills:
  discovery_paths:
    - "~/.claude/skills"
    - "~/.config/opencode/skills"
    - "~/.config/harness/skills"
    - "{project}/.claude/skills"
    - "{project}/.opencode/skills"
    - "{project}/.harness/skills"
    - "{project}/.config/harness/skills"
  cache_ttl: 3600
  progressive_disclosure: true

# MCP server configurations
mcp:
  servers: []
  auto_discover: true

# Plugin settings
plugins:
  enabled: true
  paths:
    - "~/.config/harness/plugins"
    - "{project}/.harness/plugins"
  auto_load: true

# Sandbox settings
sandbox:
  enabled: false
  type: "none"
  image: "harness/sandbox:latest"
  cpu_limit: 2
  memory_limit: "4g"
  network_enabled: false
  allowed_paths:
    - "/workspace"

# CLI settings
cli:
  theme: "dark"
  verbose: false
  log_level: "info"
  color_output: true
  streaming_enabled: true
```

---

## Environment Variable Overrides

All configuration values can be overridden via environment variables using the pattern `HARNESS_<SECTION>_<KEY>` (nested keys use `__`).

### Provider Overrides

```bash
# Override provider API key
HARNESS_PROVIDERS__0__API_KEY_ENV=MY_CUSTOM_KEY

# Add a provider via env (JSON array)
HARNESS_PROVIDERS='[{"id":"custom","name":"Custom","type":"openai","api_key_env":"CUSTOM_KEY","base_url":"https://api.custom.com/v1","models":[{"id":"custom-model","name":"Custom Model","context_window":32000,"max_output_tokens":4096,"supports_tools":true}]}]'
```

### Role Overrides

```bash
HARNESS_ROLES__REASONING=anthropic/claude-3.5-sonnet
HARNESS_ROLES__CODER=anthropic/claude-3.5-sonnet
HARNESS_ROLES__CONDENSE=anthropic/claude-3.5-haiku
HARNESS_ROLES__PLANNER=anthropic/claude-3.5-sonnet
HARNESS_ROLES__VERIFICATION=anthropic/claude-3.5-sonnet
```

### Budget Overrides

```bash
HARNESS_BUDGETS__MAX_STEPS_PER_TASK=100
HARNESS_BUDGETS__MAX_TOKENS_PER_TASK=500000
HARNESS_BUDGETS__MAX_USD_PER_TASK=5.00
HARNESS_BUDGETS__MAX_WALLCLOCK_SECONDS=7200
HARNESS_BUDGETS__REASONER_MAX_TOKENS=64000
HARNESS_BUDGETS__CODER_MAX_TOKENS=16384
HARNESS_BUDGETS__KEEP_RECENT=32
HARNESS_BUDGETS__CONDENSE_EVERY=24
```

### Project Overrides

```bash
HARNESS_PROJECTS__DEFAULT_PROJECT_ROOT=/workspace
HARNESS_PROJECTS__PROJECTS_DIR=/data/harness-projects
```

### Agent Overrides

```bash
# Override specific agent config
HARNESS_AGENTS__0__TEMPERATURE=0.2
HARNESS_AGENTS__0__MAX_TOKENS=16384
```

### Skill Overrides

```bash
HARNESS_SKILLS__CACHE_TTL=7200
HARNESS_SKILLS__PROGRESSIVE_DISCLOSURE=false
```

### MCP Overrides

```bash
HARNESS_MCP__AUTO_DISCOVER=false
HARNESS_MCP__SERVERS='[{"name":"postgres","command":"mcp-postgres","args":["--connection","postgresql://..."],"transport":"stdio","enabled":true}]'
```

### Sandbox Overrides

```bash
HARNESS_SANDBOX__ENABLED=true
HARNESS_SANDBOX__TYPE=docker
HARNESS_SANDBOX__IMAGE=harness/sandbox:latest
HARNESS_SANDBOX__CPU_LIMIT=4
HARNESS_SANDBOX__MEMORY_LIMIT=8g
```

### CLI Overrides

```bash
HARNESS_CLI__THEME=light
HARNESS_CLI__VERBOSE=true
HARNESS_CLI__LOG_LEVEL=debug
```

---

## Configuration Schema (JSON Schema)

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "Harness Configuration",
  "type": "object",
  "required": ["version", "providers", "roles", "budgets", "projects", "agents", "skills", "mcp", "plugins", "sandbox", "cli"],
  "properties": {
    "version": { "type": "integer", "const": 1 },
    "providers": {
      "type": "array",
      "minItems": 1,
      "items": { "$ref": "#/definitions/provider" }
    },
    "roles": { "$ref": "#/definitions/roles" },
    "budgets": { "$ref": "#/definitions/budgets" },
    "projects": { "$ref": "#/definitions/projects" },
    "agents": {
      "type": "array",
      "minItems": 1,
      "items": { "$ref": "#/definitions/agent" }
    },
    "skills": { "$ref": "#/definitions/skills" },
    "mcp": { "$ref": "#/definitions/mcp" },
    "plugins": { "$ref": "#/definitions/plugins" },
    "sandbox": { "$ref": "#/definitions/sandbox" },
    "cli": { "$ref": "#/definitions/cli" }
  },
  "definitions": {
    "provider": {
      "type": "object",
      "required": ["id", "name", "type", "models"],
      "properties": {
        "id": { "type": "string", "pattern": "^[a-z0-9-]+$" },
        "name": { "type": "string" },
        "type": { "type": "string", "enum": ["openai", "anthropic", "openrouter", "gemini", "groq", "cerebras", "github", "mistral", "custom"] },
        "api_key_env": { "type": "string" },
        "base_url": { "type": "string", "format": "uri" },
        "default_headers": { "type": "object", "additionalProperties": { "type": "string" } },
        "models": {
          "type": "array",
          "minItems": 1,
          "items": { "$ref": "#/definitions/model" }
        }
      }
    },
    "model": {
      "type": "object",
      "required": ["id", "name", "context_window", "max_output_tokens"],
      "properties": {
        "id": { "type": "string" },
        "name": { "type": "string" },
        "context_window": { "type": "integer", "minimum": 1 },
        "max_output_tokens": { "type": "integer", "minimum": 1 },
        "supports_reasoning": { "type": "boolean" },
        "supports_tools": { "type": "boolean" },
        "supports_vision": { "type": "boolean" },
        "cost_per_1k_input": { "type": "number", "minimum": 0 },
        "cost_per_1k_output": { "type": "number", "minimum": 0 }
      }
    },
    "roles": {
      "type": "object",
      "required": ["reasoning", "coder", "condense"],
      "properties": {
        "reasoning": { "type": "string" },
        "reasoning_fallback": { "type": "array", "items": { "type": "string" } },
        "coder": { "type": "string" },
        "coder_fallback": { "type": "array", "items": { "type": "string" } },
        "condense": { "type": "string" },
        "condense_fallback": { "type": "array", "items": { "type": "string" } },
        "planner": { "type": "string" },
        "planner_fallback": { "type": "array", "items": { "type": "string" } },
        "verification": { "type": "string" },
        "verification_fallback": { "type": "array", "items": { "type": "string" } }
      }
    },
    "budgets": {
      "type": "object",
      "properties": {
        "max_steps_per_task": { "type": "integer", "minimum": 1, "default": 60 },
        "max_tokens_per_task": { "type": "integer", "minimum": 1, "default": 300000 },
        "max_usd_per_task": { "type": "number", "minimum": 0, "default": 1.0 },
        "max_wallclock_seconds": { "type": "integer", "minimum": 1, "default": 3600 },
        "reasoner_max_tokens": { "type": "integer", "minimum": 1, "default": 32000 },
        "coder_max_tokens": { "type": "integer", "minimum": 1, "default": 8192 },
        "max_bump_tokens": { "type": "integer", "minimum": 0, "default": 4000 },
        "keep_recent": { "type": "integer", "minimum": 1, "default": 24 },
        "condense_every": { "type": "integer", "minimum": 1, "default": 16 }
      }
    },
    "projects": {
      "type": "object",
      "properties": {
        "default_project_root": { "type": "string", "default": "~/projects" },
        "projects_dir": { "type": "string", "default": "~/.local/share/harness/projects" },
        "auto_create_projects": { "type": "boolean", "default": true }
      }
    },
    "agent": {
      "type": "object",
      "required": ["id", "name", "model"],
      "properties": {
        "id": { "type": "string", "pattern": "^[a-z0-9-]+$" },
        "name": { "type": "string" },
        "description": { "type": "string" },
        "model": { "type": "string" },
        "system_prompt": { "type": "string" },
        "temperature": { "type": "number", "minimum": 0, "maximum": 2, "default": 0.1 },
        "max_tokens": { "type": "integer", "minimum": 1, "default": 8192 },
        "tool_allowlist": { "type": "array", "items": { "type": "string" } },
        "tool_blocklist": { "type": "array", "items": { "type": "string" } },
        "permission_rules": {
          "type": "array",
          "items": { "$ref": "#/definitions/permission_rule" }
        },
        "sandbox_config": { "$ref": "#/definitions/sandbox" }
      }
    },
    "permission_rule": {
      "type": "object",
      "required": ["action", "path", "effect", "priority"],
      "properties": {
        "action": { "type": "string", "enum": ["read", "write", "execute", "delete", "network"] },
        "path": { "type": "string" },
        "effect": { "type": "string", "enum": ["allow", "deny"] },
        "priority": { "type": "integer", "minimum": 0 }
      }
    },
    "skills": {
      "type": "object",
      "properties": {
        "discovery_paths": { "type": "array", "items": { "type": "string" } },
        "cache_ttl": { "type": "integer", "minimum": 0, "default": 3600 },
        "progressive_disclosure": { "type": "boolean", "default": true }
      }
    },
    "mcp": {
      "type": "object",
      "properties": {
        "servers": {
          "type": "array",
          "items": { "$ref": "#/definitions/mcp_server" }
        },
        "auto_discover": { "type": "boolean", "default": true }
      }
    },
    "mcp_server": {
      "type": "object",
      "required": ["name", "command", "transport", "enabled"],
      "properties": {
        "name": { "type": "string" },
        "command": { "type": "string" },
        "args": { "type": "array", "items": { "type": "string" } },
        "env": { "type": "object", "additionalProperties": { "type": "string" } },
        "transport": { "type": "string", "enum": ["stdio", "sse"] },
        "enabled": { "type": "boolean" }
      }
    },
    "plugins": {
      "type": "object",
      "properties": {
        "enabled": { "type": "boolean", "default": true },
        "paths": { "type": "array", "items": { "type": "string" } },
        "auto_load": { "type": "boolean", "default": true }
      }
    },
    "sandbox": {
      "type": "object",
      "properties": {
        "enabled": { "type": "boolean", "default": false },
        "type": { "type": "string", "enum": ["none", "docker", "firejail", "bubblewrap"], "default": "none" },
        "image": { "type": "string" },
        "cpu_limit": { "type": "number", "minimum": 0.1 },
        "memory_limit": { "type": "string" },
        "network_enabled": { "type": "boolean", "default": false },
        "allowed_paths": { "type": "array", "items": { "type": "string" } }
      }
    },
    "cli": {
      "type": "object",
      "properties": {
        "theme": { "type": "string", "enum": ["dark", "light", "auto"], "default": "dark" },
        "verbose": { "type": "boolean", "default": false },
        "log_level": { "type": "string", "enum": ["debug", "info", "warn", "error"], "default": "info" },
        "color_output": { "type": "boolean", "default": true },
        "streaming_enabled": { "type": "boolean", "default": true }
      }
    }
  }
}
```

---

## Configuration Loading Logic

```python
# packages/backend/src/config/loader.py

def load_config() -> HarnessConfig:
    """Load configuration with precedence:
    1. Defaults
    2. Global config (~/.config/harness/config.yaml)
    3. Project config ({project}/.harness/config.yaml)
    4. Environment variables (HARNESS_*)
    """
    config = DEFAULTS.copy()
    
    # Load global config
    global_path = Path.home() / ".config" / "harness" / "config.yaml"
    if global_path.exists():
        config = merge(config, load_yaml(global_path))
    
    # Load project config (if project context exists)
    project_path = get_project_config_path()
    if project_path and project_path.exists():
        config = merge(config, load_yaml(project_path))
    
    # Apply environment overrides
    config = apply_env_overrides(config)
    
    # Validate
    validate_config(config)
    
    return config
```

### Path Resolution

Paths in config support:
- `~` → home directory
- `{project}` → current project root
- `{config_dir}` → config directory (~/.config/harness)
- Environment variables: `${VAR}` or `$VAR`

```python
def resolve_path(path: str, project_root: Optional[str] = None) -> str:
    path = os.path.expanduser(path)
    path = path.replace("{config_dir}", get_config_dir())
    if project_root:
        path = path.replace("{project}", project_root)
    return os.path.expandvars(path)
```

---

## CLI Commands

```bash
# Initialize default config
harness config init

# Edit config in $EDITOR
harness config edit

# Get a value
harness config get roles.reasoning
harness config get providers.0.models.0.id

# Set a value
harness config set roles.reasoning anthropic/claude-3.5-sonnet
harness config set budgets.max_usd_per_task 5.0

# Validate config
harness config validate

# Show effective config (with all overrides resolved)
harness config show

# Show config file locations
harness config paths
```

---

## Default Configuration Generation

```yaml
# Generated by `harness config init`
version: 1

providers:
  - id: "openrouter"
    name: "OpenRouter"
    type: "openrouter"
    api_key_env: "OPENROUTER_API_KEY"
    base_url: "https://openrouter.ai/api/v1"
    models:
      - id: "anthropic/claude-3.5-sonnet"
        name: "Claude 3.5 Sonnet"
        context_window: 200000
        max_output_tokens: 8192
        supports_reasoning: true
        supports_tools: true
        supports_vision: true
      - id: "google/gemini-pro-1.5"
        name: "Gemini 1.5 Pro"
        context_window: 1000000
        max_output_tokens: 8192
        supports_reasoning: false
        supports_tools: true
        supports_vision: true
      - id: "groq/llama-3.1-70b-versatile"
        name: "Llama 3.1 70B (Groq)"
        context_window: 131072
        max_output_tokens: 8192
        supports_reasoning: false
        supports_tools: true
        supports_vision: false

roles:
  reasoning: "anthropic/claude-3.5-sonnet"
  reasoning_fallback: ["google/gemini-pro-1.5", "groq/llama-3.1-70b-versatile"]
  coder: "anthropic/claude-3.5-sonnet"
  coder_fallback: ["google/gemini-pro-1.5"]
  condense: "anthropic/claude-3.5-haiku"
  condense_fallback: ["groq/llama-3.1-70b-versatile"]
  planner: "anthropic/claude-3.5-sonnet"
  planner_fallback: ["google/gemini-pro-1.5"]
  verification: "anthropic/claude-3.5-sonnet"
  verification_fallback: ["google/gemini-pro-1.5"]

budgets:
  max_steps_per_task: 60
  max_tokens_per_task: 300000
  max_usd_per_task: 1.00
  max_wallclock_seconds: 3600
  reasoner_max_tokens: 32000
  coder_max_tokens: 8192
  max_bump_tokens: 4000
  keep_recent: 24
  condense_every: 16

projects:
  default_project_root: "~/projects"
  projects_dir: "~/.local/share/harness/projects"
  auto_create_projects: true

agents:
  - id: "coder"
    name: "Coder"
    model: "coder"
    temperature: 0.1
    max_tokens: 8192
    tool_allowlist: ["call_coder", "write_file", "replace_in_file", "read_function", "read_file", "grep", "symbols", "file_outline", "build", "run_tests"]
    permission_rules: []
    sandbox_config:
      enabled: false
      type: "none"
  - id: "task"
    name: "Task Agent"
    model: "reasoning"
    temperature: 0.1
    max_tokens: 32000
    tool_allowlist: ["*"]
    permission_rules: []
    sandbox_config:
      enabled: false
      type: "none"
  - id: "title"
    name: "Title Agent"
    model: "condense"
    temperature: 0.3
    max_tokens: 50
    tool_allowlist: []
    tool_blocklist: ["*"]
    permission_rules: []
    sandbox_config:
      enabled: false
      type: "none"

skills:
  discovery_paths:
    - "~/.claude/skills"
    - "~/.config/opencode/skills"
    - "~/.config/harness/skills"
    - "{project}/.claude/skills"
    - "{project}/.opencode/skills"
    - "{project}/.harness/skills"
    - "{project}/.config/harness/skills"
  cache_ttl: 3600
  progressive_disclosure: true

mcp:
  servers: []
  auto_discover: true

plugins:
  enabled: true
  paths:
    - "~/.config/harness/plugins"
    - "{project}/.harness/plugins"
  auto_load: true

sandbox:
  enabled: false
  type: "none"
  cpu_limit: 2
  memory_limit: "4g"
  network_enabled: false
  allowed_paths:
    - "/workspace"

cli:
  theme: "dark"
  verbose: false
  log_level: "info"
  color_output: true
  streaming_enabled: true
```