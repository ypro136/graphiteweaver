"""Pydantic models for Harness configuration."""

from enum import Enum
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class ProviderType(str, Enum):
    OPENAI = "openai"
    ANTHROPIC = "anthropic"
    OPENROUTER = "openrouter"
    GEMINI = "gemini"
    GROQ = "groq"
    CEREBRAS = "cerebras"
    GITHUB = "github"
    MISTRAL = "mistral"
    CUSTOM = "custom"


class ProviderModel(BaseModel):
    id: str
    name: str
    context_window: int
    max_output_tokens: int
    supports_reasoning: bool = False
    supports_tools: bool = False
    supports_vision: bool = False
    cost_per_1k_input: float | None = None
    cost_per_1k_output: float | None = None


class ProviderConfig(BaseModel):
    id: str
    name: str
    type: ProviderType
    api_key_env: str | None = None
    base_url: str | None = None
    default_headers: dict[str, str] = {}
    models: list[ProviderModel]


class RoleConfig(BaseModel):
    reasoning: str
    reasoning_fallback: list[str] = []
    coder: str
    coder_fallback: list[str] = []
    condense: str
    condense_fallback: list[str] = []
    planner: str | None = None
    planner_fallback: list[str] = []
    verification: str | None = None
    verification_fallback: list[str] = []


class BudgetConfig(BaseModel):
    max_steps_per_task: int = 60
    max_tokens_per_task: int = 300000
    max_usd_per_task: float = 1.0
    max_wallclock_seconds: int = 3600
    max_tokens_per_prompt: int = 32768
    reasoner_max_tokens: int = 32000
    coder_max_tokens: int = 8192
    max_bump_tokens: int = 4000
    keep_recent: int = 24
    condense_every: int = 16


class ProjectConfig(BaseModel):
    default_project_root: str = "~/projects"
    projects_dir: str = "~/.local/share/harness/projects"
    auto_create_projects: bool = True


class SandboxConfig(BaseModel):
    enabled: bool = False
    type: str = "none"  # none, docker, firejail, bubblewrap
    image: str | None = None
    cpu_limit: float | None = None
    memory_limit: str | None = None
    network_enabled: bool = False
    allowed_paths: list[str] = []


class AgentConfig(BaseModel):
    id: str
    name: str
    description: str | None = None
    model: str
    system_prompt: str | None = None
    temperature: float = 0.1
    max_tokens: int = 8192
    tool_allowlist: list[str] = []
    tool_blocklist: list[str] = []
    permission_rules: list[dict[str, Any]] = []
    sandbox_config: SandboxConfig | None = None


class PermissionRule(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    action: str  # read, write, execute, delete, network
    path: str
    allow: bool | None = None  # preferred FR-021 form
    effect: str | None = None  # backward-compatible alias ("allow"|"deny")
    priority: int = 0  # legacy ordering hint; evaluation is declaration order
    subagent_allowed: bool = Field(False, alias="subagentAllowed")


class SkillConfig(BaseModel):
    discovery_paths: list[str] = []
    cache_ttl: int = 3600
    progressive_disclosure: bool = True


class McpServerConfig(BaseModel):
    name: str
    command: str
    args: list[str] = []
    env: dict[str, str] = {}
    transport: str = "stdio"  # stdio, sse
    enabled: bool = True


class McpConfig(BaseModel):
    servers: list[McpServerConfig] = []
    auto_discover: bool = True


class PluginConfig(BaseModel):
    enabled: bool = True
    paths: list[str] = []
    auto_load: bool = True


class PermissionsConfig(BaseModel):
    rules: list[PermissionRule] = []
    subagent_restriction: bool = True


class ExecutionConfig(BaseModel):
    max_parallel_nodes: int = 4
    synchronization_barrier: bool = True


class LoopBreakersConfig(BaseModel):
    max_retries: int = 3
    max_same_tool_without_verify: int = 3
    max_success_without_verify: int = 5
    require_read_before_edit: bool = True
    anti_read_enabled: bool = True


class HistoryConfig(BaseModel):
    keep_recent: int = 24
    condense_every: int = 16


class HitlConfig(BaseModel):
    timeout_seconds: int = 300
    timeout_action: str = "deny"
    allow_modify: bool = True


class CliConfig(BaseModel):
    theme: str = "dark"  # dark, light, auto
    verbose: bool = False
    log_level: str = "info"  # debug, info, warn, error
    color_output: bool = True
    streaming_enabled: bool = True


class HarnessConfig(BaseModel):
    version: int = 1
    providers: list[ProviderConfig]
    roles: RoleConfig
    budgets: BudgetConfig
    projects: ProjectConfig
    agents: list[AgentConfig]
    skills: SkillConfig
    mcp: McpConfig
    plugins: PluginConfig
    sandbox: SandboxConfig
    permissions: PermissionsConfig = PermissionsConfig()
    execution: ExecutionConfig = ExecutionConfig()
    loopBreakers: LoopBreakersConfig = LoopBreakersConfig()
    history: HistoryConfig = HistoryConfig()
    hitl: HitlConfig = HitlConfig()
    cli: CliConfig


# For defaults
