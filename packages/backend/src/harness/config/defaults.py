"""Default configuration values for Harness."""

from .schema import (
    AgentConfig,
    BudgetConfig,
    CliConfig,
    ExecutionConfig,
    HarnessConfig,
    HistoryConfig,
    HitlConfig,
    LoopBreakersConfig,
    McpConfig,
    PermissionRule,
    PermissionsConfig,
    PluginConfig,
    ProjectConfig,
    ProviderConfig,
    ProviderModel,
    ProviderType,
    RoleConfig,
    SandboxConfig,
    SkillConfig,
)

DEFAULT_CONFIG = HarnessConfig(
    version=1,
    providers=[
        ProviderConfig(
            id="openai",
            name="OpenAI",
            type=ProviderType.OPENAI,
            api_key_env="OPENAI_API_KEY",
            models=[
                ProviderModel(id="gpt-4-turbo", name="GPT-4 Turbo", context_window=128000, max_output_tokens=4096, supports_tools=True, supports_vision=True),
                ProviderModel(id="gpt-3.5-turbo", name="GPT-3.5 Turbo", context_window=16384, max_output_tokens=4096, supports_tools=True),
            ],
        ),
        ProviderConfig(
            id="anthropic",
            name="Anthropic",
            type=ProviderType.ANTHROPIC,
            api_key_env="ANTHROPIC_API_KEY",
            models=[
                ProviderModel(id="claude-3-opus", name="Claude 3 Opus", context_window=200000, max_output_tokens=4096, supports_tools=True, supports_vision=True),
                ProviderModel(id="claude-3-sonnet", name="Claude 3 Sonnet", context_window=200000, max_output_tokens=4096, supports_tools=True, supports_vision=True),
                ProviderModel(id="claude-3-haiku", name="Claude 3 Haiku", context_window=200000, max_output_tokens=4096, supports_tools=True, supports_vision=True),
            ],
        ),
    ],
    roles=RoleConfig(
        reasoning="anthropic/claude-3-opus",
        reasoning_fallback=["anthropic/claude-3-sonnet", "openai/gpt-4-turbo"],
        coder="anthropic/claude-3-sonnet",
        coder_fallback=["openai/gpt-4-turbo", "anthropic/claude-3-opus"],
        condense="openai/gpt-3.5-turbo",
        condense_fallback=["anthropic/claude-3-haiku"],
        planner="anthropic/claude-3-opus",
        planner_fallback=["anthropic/claude-3-sonnet"],
        verification="anthropic/claude-3-sonnet",
        verification_fallback=["openai/gpt-4-turbo"],
    ),
    budgets=BudgetConfig(
        max_steps_per_task=60,
        max_tokens_per_task=300000,
        max_usd_per_task=1.0,
        max_wallclock_seconds=3600,
        max_tokens_per_prompt=32768,
        reasoner_max_tokens=32000,
        coder_max_tokens=8192,
        max_bump_tokens=4000,
        keep_recent=24,
        condense_every=16,
    ),
    projects=ProjectConfig(
        default_project_root="~/projects",
        projects_dir="~/.local/share/harness/projects",
        auto_create_projects=True,
    ),
    agents=[
        AgentConfig(
            id="default",
            name="Default Agent",
            model="anthropic/claude-3-sonnet",
            temperature=0.1,
            max_tokens=8192,
        )
    ],
    skills=SkillConfig(
        discovery_paths=[],
        cache_ttl=3600,
        progressive_disclosure=True,
    ),
    mcp=McpConfig(
        servers=[],
        auto_discover=True,
    ),
    plugins=PluginConfig(
        enabled=True,
        paths=[],
        auto_load=True,
    ),
    sandbox=SandboxConfig(
        enabled=False,
        type="none",
    ),
    cli=CliConfig(
        theme="dark",
        verbose=False,
        log_level="info",
        color_output=True,
        streaming_enabled=True,
    ),
    permissions=PermissionsConfig(
        rules=[
            # Specific denies first (first-match-wins, FR-021).
            PermissionRule(action="read", path="/etc/**", allow=False, priority=10, subagentAllowed=False),
            PermissionRule(action="write", path="/etc/**", allow=False, priority=10, subagentAllowed=False),
            PermissionRule(action="read", path="/root/**", allow=False, priority=10, subagentAllowed=False),
            PermissionRule(action="write", path="/root/**", allow=False, priority=10, subagentAllowed=False),
            PermissionRule(action="read", path="~/.ssh/**", allow=False, priority=10, subagentAllowed=False),
            PermissionRule(action="write", path="~/.ssh/**", allow=False, priority=10, subagentAllowed=False),
            PermissionRule(action="read", path="~/.aws/**", allow=False, priority=10, subagentAllowed=False),
            PermissionRule(action="write", path="~/.aws/**", allow=False, priority=10, subagentAllowed=False),
            PermissionRule(action="network", path="**", allow=False, priority=50, subagentAllowed=False),
            # Project-scoped allows.
            PermissionRule(action="read", path="**", allow=True, priority=100, subagentAllowed=True),
            PermissionRule(action="write", path="**", allow=True, priority=100, subagentAllowed=False),
            PermissionRule(action="execute", path="**", allow=True, priority=100, subagentAllowed=False),
        ],
        subagent_restriction=True,
    ),
    execution=ExecutionConfig(max_parallel_nodes=4, synchronization_barrier=True),
    loopBreakers=LoopBreakersConfig(
        max_retries=3,
        max_same_tool_without_verify=3,
        max_success_without_verify=5,
        require_read_before_edit=True,
        anti_read_enabled=True,
    ),
    history=HistoryConfig(keep_recent=24, condense_every=16),
    hitl=HitlConfig(timeout_seconds=300, timeout_action="deny", allow_modify=True),
)