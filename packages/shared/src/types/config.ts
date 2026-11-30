export interface ProviderConfig {
  id: string;
  name: string;
  type:
    | 'openai'
    | 'anthropic'
    | 'openrouter'
    | 'gemini'
    | 'groq'
    | 'cerebras'
    | 'github'
    | 'mistral'
    | 'custom';
  apiKeyEnv?: string;
  baseUrl?: string;
  defaultHeaders?: Record<string, string>;
  models: ProviderModel[];
}

export interface ProviderModel {
  id: string;
  name: string;
  contextWindow: number;
  maxOutputTokens: number;
  supportsReasoning?: boolean;
  supportsTools?: boolean;
  supportsVision?: boolean;
  costPer1kInput?: number;
  costPer1kOutput?: number;
}

export interface RoleConfig {
  reasoning: string;
  reasoningFallback?: string[];
  coder: string;
  coderFallback?: string[];
  condense: string;
  condenseFallback?: string[];
  planner?: string;
  plannerFallback?: string[];
  verification?: string;
  verificationFallback?: string[];
}

export interface BudgetConfig {
  maxStepsPerTask: number;
  maxTokensPerTask: number;
  maxUsdPerTask: number;
  maxWallclockSeconds: number;
  maxTokensPerPrompt?: number;
  reasonerMaxTokens: number;
  coderMaxTokens: number;
  maxBumpTokens: number;
  keepRecent: number;
  condenseEvery: number;
}

export interface ProjectConfig {
  defaultProjectRoot?: string;
  projectsDir?: string;
  autoCreateProjects?: boolean;
}

export interface AgentConfig {
  id: string;
  name: string;
  description?: string;
  model: string;
  systemPrompt?: string;
  temperature?: number;
  maxTokens?: number;
  toolAllowlist?: string[];
  toolBlocklist?: string[];
  permissionRules?: PermissionRule[];
  sandboxConfig?: SandboxConfig;
}

export interface PermissionRule {
  action: 'read' | 'write' | 'execute' | 'delete' | 'network';
  path: string;
  /** Preferred FR-021 form: true = allow, false = deny. */
  allow?: boolean;
  /** Backward-compatible alias for `allow`. */
  effect?: 'allow' | 'deny';
  /** Legacy ordering hint; evaluation is declaration-order first-match. */
  priority?: number;
  subagentAllowed?: boolean;
}

export interface SandboxConfig {
  enabled: boolean;
  type: 'none' | 'docker' | 'firejail' | 'bubblewrap';
  image?: string;
  cpuLimit?: number;
  memoryLimit?: string;
  networkEnabled?: boolean;
  allowedPaths?: string[];
}

export interface SkillConfig {
  discoveryPaths?: string[];
  cacheTtl?: number;
  progressiveDisclosure?: boolean;
}

export interface McpConfig {
  servers?: McpServerConfig[];
  autoDiscover?: boolean;
}

export interface McpServerConfig {
  name: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
  transport: 'stdio' | 'sse';
  enabled: boolean;
}

export interface PluginConfig {
  enabled?: boolean;
  paths?: string[];
  autoLoad?: boolean;
}

export interface CliConfig {
  /** CLI theme preference. The editor theme is renderer-local and is not controlled by this field. */
  theme?: 'dark' | 'light' | 'auto';
  verbose?: boolean;
  logLevel?: 'debug' | 'info' | 'warn' | 'error';
  colorOutput?: boolean;
  streamingEnabled?: boolean;
}

export interface PermissionsConfig {
  rules: PermissionRule[];
  subagentRestriction: boolean;
}

export interface ExecutionConfig {
  maxParallelNodes: number;
  synchronizationBarrier: boolean;
}

export interface LoopBreakersConfig {
  maxRetries: number;
  maxSameToolWithoutVerify: number;
  maxSuccessWithoutVerify: number;
  requireReadBeforeEdit: boolean;
  antiReadEnabled: boolean;
}

export interface HistoryConfig {
  keepRecent: number;
  condenseEvery: number;
}

export interface HitlConfig {
  timeoutSeconds: number;
  timeoutAction: 'approve' | 'deny';
  allowModify: boolean;
}

export interface HarnessConfig {
  version: number;
  providers: ProviderConfig[];
  roles: RoleConfig;
  budgets: BudgetConfig;
  projects: ProjectConfig;
  agents: AgentConfig[];
  skills: SkillConfig;
  mcp: McpConfig;
  plugins: PluginConfig;
  sandbox: SandboxConfig;
  permissions: PermissionsConfig;
  execution: ExecutionConfig;
  loopBreakers: LoopBreakersConfig;
  history: HistoryConfig;
  hitl: HitlConfig;
  cli: CliConfig;
}

export interface RetryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  backoffMultiplier: number;
  retryableErrors?: string[];
}
