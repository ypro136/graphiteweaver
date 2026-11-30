# Monorepo Structure Specification

This document defines the Turborepo/Nx monorepo structure for the Harness project.

---

## Repository Layout

```
harness/
├── .github/
│   └── workflows/           # CI/CD pipelines
├── .turbo/                  # Turborepo cache
├── apps/                    # Applications (if any)
├── packages/
│   ├── shared/              # Shared types, utilities, schemas
│   ├── frontend/            # React + React Flow editor
│   ├── backend/             # Python + LangGraph daemon
│   ├── cli/                 # CLI package (TypeScript)
│   └── graph-executor/      # Graph execution engine (TypeScript)
├── specs/                   # SPEC documents (this folder)
├── graphs/                  # Built-in graph definitions
├── turbo.json               # Turborepo config
├── package.json             # Root package.json
├── pnpm-workspace.yaml      # pnpm workspace config
├── tsconfig.base.json       # Base TypeScript config
├── .eslintrc.js             # ESLint config
├── .prettierrc              # Prettier config
├── .gitignore
└── README.md
```

---

## Package Details

### `packages/shared` - Shared Types & Utilities

```json
{
  "name": "@harness/shared",
  "version": "0.1.0",
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "exports": {
    ".": "./dist/index.js",
    "./types": "./dist/types/index.js",
    "./schemas": "./dist/schemas/index.js",
    "./utils": "./dist/utils/index.js"
  },
  "scripts": {
    "build": "tsc -b",
    "dev": "tsc -b --watch",
    "test": "jest",
    "lint": "eslint src --ext .ts",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "zod": "^3.22.0",
    "uuid": "^9.0.0"
  },
  "devDependencies": {
    "typescript": "^5.3.0",
    "@types/uuid": "^9.0.0",
    "jest": "^29.7.0",
    "@types/jest": "^29.5.0"
  }
}
```

**Structure**:
```
packages/shared/
├── src/
│   ├── index.ts                 # Main exports
│   ├── types/
│   │   ├── index.ts             # Re-exports
│   │   ├── graph.ts             # GraphDefinition, GraphNode, GraphEdge
│   │   ├── nodes.ts             # NodeType, NodeConfig, NodePorts
│   │   ├── config.ts            # HarnessConfig, ProviderConfig, etc.
│   │   ├── protocol.ts          # ProtocolMessage, payloads
│   │   └── execution.ts         # ExecutionContext, ExecutionLogEntry
│   ├── schemas/
│   │   ├── index.ts             # Re-exports
│   │   ├── graph.schema.json    # JSON Schema for graph validation
│   │   ├── config.schema.json   # JSON Schema for config validation
│   │   └── protocol.schema.json # JSON Schema for protocol validation
│   ├── utils/
│   │   ├── index.ts
│   │   ├── id.ts                # createId, ID branding
│   │   ├── path.ts              # Path resolution with ~, {project}, etc.
│   │   ├── validation.ts        # Schema validation helpers
│   │   └── serialization.ts     # NDJSON helpers
│   └── constants/
│       ├── node-types.ts        # NodeType enum, categories
│       ├── node-registry.ts     # NODE_REGISTRY with default configs
│       └── error-codes.ts       # Protocol error codes
├── package.json
└── tsconfig.json
```

### `packages/frontend` - React Flow Editor

```json
{
  "name": "@harness/frontend",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "preview": "vite preview",
    "test": "vitest",
    "test:ui": "vitest --ui",
    "lint": "eslint src --ext .ts,.tsx",
    "typecheck": "tsc --noEmit",
    "storybook": "storybook dev -p 6006",
    "build:storybook": "storybook build"
  },
  "dependencies": {
    "react": "^18.2.0",
    "react-dom": "^18.2.0",
    "@xyflow/react": "^12.0.0",
    "zustand": "^4.4.0",
    "react-router-dom": "^6.20.0",
    "@tanstack/react-query": "^5.0.0",
    "lucide-react": "^0.294.0",
    "clsx": "^2.0.0",
    "tailwind-merge": "^2.0.0",
    "@harness/shared": "workspace:*",
    "@harness/graph-executor": "workspace:*"
  },
  "devDependencies": {
    "@types/react": "^18.2.0",
    "@types/react-dom": "^18.2.0",
    "@vitejs/plugin-react": "^4.2.0",
    "vite": "^5.0.0",
    "typescript": "^5.3.0",
    "tailwindcss": "^3.3.0",
    "postcss": "^8.4.0",
    "autoprefixer": "^10.4.0",
    "vitest": "^1.0.0",
    "@testing-library/react": "^14.0.0",
    "eslint": "^8.55.0",
    "@typescript-eslint/eslint-plugin": "^6.0.0",
    "@typescript-eslint/parser": "^6.0.0",
    "storybook": "^7.6.0"
  }
}
```

**Structure**:
```
packages/frontend/
├── public/
│   ├── favicon.ico
│   └── manifest.json
├── src/
│   ├── main.tsx                 # App entry
│   ├── App.tsx                  # Root component
│   ├── vite-env.d.ts
│   ├── styles/
│   │   ├── globals.css          # Tailwind imports
│   │   └── variables.css        # CSS custom properties
│   ├── components/
│   │   ├── ui/                  # Base UI components
│   │   │   ├── Button.tsx
│   │   │   ├── Input.tsx
│   │   │   ├── Select.tsx
│   │   │   ├── Modal.tsx
│   │   │   ├── Tooltip.tsx
│   │   │   ├── Tabs.tsx
│   │   │   ├── Panel.tsx
│   │   │   ├── Toolbar.tsx
│   │   │   └── index.ts
│   │   ├── editor/              # Graph editor components
│   │   │   ├── GraphEditor.tsx          # Main editor
│   │   │   ├── GraphCanvas.tsx          # React Flow canvas
│   │   │   ├── NodePalette.tsx          # Node palette sidebar
│   │   │   ├── PropertiesPanel.tsx      # Node config panel
│   │   │   ├── ExecutionLog.tsx         # Log panel
│   │   │   ├── ViewportControls.tsx     # Zoom/pan controls
│   │   │   ├── MiniMap.tsx              # React Flow minimap
│   │   │   ├── Background.tsx           # Grid background
│   │   │   └── index.ts
│   │   ├── nodes/               # Custom node components (15 types)
│   │   │   ├── BaseNode.tsx            # Base node wrapper
│   │   │   ├── PromptEngineerNode.tsx
│   │   │   ├── PlannerNode.tsx
│   │   │   ├── ReasonerNode.tsx
│   │   │   ├── CoderNode.tsx
│   │   │   ├── VerificationNode.tsx
│   │   │   ├── FileGetterNode.tsx
│   │   │   ├── UserInteractionNode.tsx
│   │   │   ├── ManipulateNode.tsx
│   │   │   ├── BuildRunNode.tsx
│   │   │   ├── TaskPlannerNode.tsx
│   │   │   ├── SubagentSpawnerNode.tsx
│   │   │   ├── SkillLoaderNode.tsx
│   │   │   ├── MemoryManagerNode.tsx
│   │   │   ├── ContextManagerNode.tsx
│   │   │   ├── HumanInTheLoopNode.tsx
│   │   │   └── index.ts
│   │   ├── edges/               # Custom edge components
│   │   │   ├── ConditionalEdge.tsx     # Animated conditional edges
│   │   │   └── index.ts
│   │   ├── layout/              # Layout components
│   │   │   ├── Header.tsx
│   │   │   ├── Sidebar.tsx
│   │   │   ├── StatusBar.tsx
│   │   │   └── index.ts
│   │   └── dialogs/             # Modal dialogs
│   │       ├── GraphSettings.tsx
│   │       ├── NodeConfigPanel.tsx     # Dynamic config per node type
│   │       ├── SkillBrowser.tsx
│   │       ├── AgentSelector.tsx
│   │       ├── ProjectPicker.tsx
│   │       └── index.ts
│   ├── hooks/
│   │   ├── useGraph.ts          # Graph state management
│   │   ├── useDaemon.ts         # Backend daemon communication
│   │   ├── useExecution.ts      # Execution state
│   │   ├── useNodes.ts          # Node CRUD
│   │   ├── useEdges.ts          # Edge CRUD
│   │   ├── useViewport.ts       # Viewport persistence
│   │   └── index.ts
│   ├── stores/
│   │   ├── graphStore.ts        # Zustand store for graph
│   │   ├── executionStore.ts    # Execution state
│   │   ├── configStore.ts       # Config state
│   │   ├── projectStore.ts      # Project state
│   │   └── index.ts
│   ├── services/
│   │   ├── daemon.ts            # NDJSON daemon client
│   │   ├── graph.ts             # Graph CRUD API
│   │   ├── project.ts           # Project API
│   │   ├── config.ts            # Config API
│   │   ├── skill.ts             # Skill API
│   │   └── checkpoint.ts        # Checkpoint API
│   ├── pages/
│   │   ├── EditorPage.tsx       # Main editor page
│   │   ├── ProjectPage.tsx      # Project dashboard
│   │   ├── SettingsPage.tsx     # Settings
│   │   ├── SkillsPage.tsx       # Skill browser
│   │   └── CheckpointsPage.tsx  # Checkpoint history
│   ├── utils/
│   │   ├── graph-validation.ts  # Client-side validation
│   │   ├── layout.ts            # Auto-layout (dagre)
│   │   ├── export.ts            # Graph export/import
│   │   └── helpers.ts
│   └── types/
│       ├── frontend.d.ts        # Frontend-specific types
│       └── react-flow.d.ts      # React Flow extensions
├── index.html
├── package.json
├── tsconfig.json
├── tsconfig.node.json
├── vite.config.ts
├── tailwind.config.js
├── postcss.config.js
├── .eslintrc.js
└── .prettierrc
```

### `packages/backend` - Python LangGraph Daemon

```
packages/backend/
├── pyproject.toml               # Python project config
├── src/
│   └── harness/
│       ├── __init__.py
│       ├── main.py              # CLI entry (for `harness` command)
│       ├── daemon.py            # Daemon main loop
│       ├── config/
│       │   ├── __init__.py
│       │   ├── loader.py        # Config loading with precedence
│       │   ├── schema.py        # Pydantic models for config
│       │   ├── defaults.py      # Default configuration
│       │   └── env.py           # Environment variable overrides
│       ├── graph/
│       │   ├── __init__.py
│       │   ├── schema.py        # Pydantic models for graph
│       │   ├── validation.py    # Graph validation
│       │   ├── migration.py     # Graph version migration
│       │   ├── executor.py      # Graph execution engine
│       │   ├── state.py         # LangGraph state schema
│       │   └── checkpoint.py    # Checkpoint management
│       ├── nodes/
│       │   ├── __init__.py
│       │   ├── base.py          # Base node class
│       │   ├── registry.py      # Node registry
│       │   ├── agent_nodes.py   # PromptEngineer, Planner, Reasoner, Coder, Verification
│       │   ├── tool_nodes.py    # FileGetter, UserInteraction, Manipulate, BuildRun, TaskPlanner, SubagentSpawner, SkillLoader, MemoryManager, ContextManager
│       │   ├── control_nodes.py # HumanInTheLoop
│       │   └── simulation.py    # Phase 1 string-append simulation
│       ├── protocol/
│       │   ├── __init__.py
│       │   ├── messages.py      # Pydantic models for protocol
│       │   ├── handler.py       # Message handler
│       │   ├── ndjson.py        # NDJSON reader/writer
│       │   └── validation.py    # Protocol validation
│       ├── llm/
│       │   ├── __init__.py
│       │   ├── provider.py      # Provider abstraction
│       │   ├── registry.py      # Provider registry
│       │   ├── openrouter.py    # OpenRouter implementation
│       │   ├── anthropic.py     # Anthropic implementation
│       │   ├── google.py        # Google/Gemini implementation
│       │   ├── groq.py          # Groq implementation
│       │   ├── openai.py        # OpenAI-compatible base
│       │   └── models.py        # Model definitions
│       ├── tools/
│       │   ├── __init__.py
│       │   ├── file_ops.py      # read_file, write_file, replace_in_file, list_dir
│       │   ├── code_nav.py      # symbols, grep, search_workspace, map_workspace, read_function, file_outline
│       │   ├── code_production.py # call_coder
│       │   ├── build_run.py     # build, run_tests, compile_cpp, run_bash
│       │   ├── web.py           # search_web, fetch
│       │   ├── user_interaction.py # msg_user, ask_user
│       │   ├── skills.py        # skill, list_reference, read_reference, grep_reference
│       │   ├── plan.py          # get_plan
│       │   ├── mcp.py           # MCP tool connector
│       │   └── plugins.py       # Plugin tools
│       ├── projects/
│       │   ├── __init__.py
│       │   ├── manager.py       # Project management
│       │   ├── storage.py       # Project storage (workspace, plan.md, etc.)
│       │   ├── symbol_index.py  # Symbol index building
│       │   ├── repo_map.py      # Repo map building
│       │   └── memory.py        # AGENTS.md management
│       ├── skills/
│       │   ├── __init__.py
│       │   ├── discovery.py     # Skill discovery from 7 paths
│       │   ├── parser.py        # SKILL.md frontmatter parsing
│       │   └── cache.py         # Skill caching
│       ├── agents/
│       │   ├── __init__.py
│       │   ├── config.py        # Agent configuration
│       │   └── selector.py      # Agent selector node
│       ├── mcp/
│       │   ├── __init__.py
│       │   ├── client.py        # MCP client
│       │   └── server.py        # MCP server management
│       ├── plugins/
│       │   ├── __init__.py
│       │   ├── loader.py        # Plugin loader
│       │   └── api.py           # Plugin API
│       ├── sandbox/
│       │   ├── __init__.py
│       │   ├── docker.py        # Docker sandbox
│       │   ├── firejail.py      # Firejail sandbox
│       │   └── bubblewrap.py    # Bubblewrap sandbox
│       └── utils/
│           ├── __init__.py
│           ├── logging.py       # Structured logging
│           ├── secrets.py       # Secret scrubbing
│           ├── paths.py         # Path resolution
│           └── serialization.py # JSON/NDJSON helpers
├── tests/
│   ├── unit/
│   ├── integration/
│   └── fixtures/
├── requirements.txt
├── requirements-dev.txt
├── .python-version
├── pytest.ini
├── mypy.ini
└── ruff.toml
```

**pyproject.toml**:
```toml
[project]
name = "harness"
version = "0.1.0"
description = "Graph-first LLM harness for software development"
readme = "README.md"
requires-python = ">=3.11"
dependencies = [
    "langgraph>=0.1.0",
    "langchain-core>=0.1.0",
    "pydantic>=2.5.0",
    "pydantic-settings>=2.1.0",
    "pyyaml>=6.0",
    "sqlite3",
    "aiofiles>=23.0",
    "httpx>=0.25.0",
    "openai>=1.0.0",
    "anthropic>=0.7.0",
    "google-generativeai>=0.3.0",
    "groq>=0.4.0",
    "mcp>=0.1.0",
    "docker>=6.1.0",
    "watchdog>=3.0.0",
    "click>=8.1.0",
    "rich>=13.0.0",
    "python-dotenv>=1.0.0",
    "tenacity>=8.2.0",
    "structlog>=24.0.0",
]

[project.optional-dependencies]
dev = [
    "pytest>=7.4.0",
    "pytest-asyncio>=0.21.0",
    "pytest-cov>=4.1.0",
    "ruff>=0.1.0",
    "mypy>=1.7.0",
    "black>=23.0.0",
    "isort>=5.12.0",
]

[build-system]
requires = ["setuptools>=68.0", "wheel"]
build-backend = "setuptools.build_meta"

[tool.ruff]
line-length = 100
target-version = "py311"
select = ["E", "F", "I", "W", "UP", "B", "C4", "PT", "SIM", "T20", "ARG", "PTH", "ERA", "PD", "PL", "TRY", "NPY", "RSE", "RET", "FLY", "INP", "ASYNC", "PIE", "TID", "LOG", "D", "DTZ", "EXE", "FUR", "ISC", "ICN", "BLE", "Q", "RUF", "SLF", "SLOT", "TCH", "INT", "PTH", "PERF", "AIR", "C90"]
ignore = ["D100", "D101", "D102", "D103", "D104", "D105", "D106", "D107", "ANN001", "ANN002", "ANN003", "ANN201", "ANN202", "ANN204", "ARG001", "ARG002", "TRY003", "PTH118", "PTH123"]

[tool.mypy]
python_version = "3.11"
warn_return_any = true
warn_unused_configs = true
disallow_untyped_defs = true
strict_equality = true
no_implicit_optional = true

[tool.pytest.ini_options]
asyncio_mode = "auto"
testpaths = ["tests"]
```

### `packages/cli` - TypeScript CLI

```json
{
  "name": "@harness/cli",
  "version": "0.1.0",
  "bin": {
    "harness": "./dist/index.js"
  },
  "scripts": {
    "build": "tsc && chmod +x dist/index.js",
    "dev": "ts-node src/index.ts",
    "test": "jest",
    "lint": "eslint src --ext .ts"
  },
  "dependencies": {
    "commander": "^11.1.0",
    "chalk": "^5.3.0",
    "ora": "^7.0.0",
    "inquirer": "^9.2.0",
    "js-yaml": "^4.1.0",
    "conf": "^12.0.0",
    "@harness/shared": "workspace:*"
  },
  "devDependencies": {
    "@types/node": "^20.10.0",
    "@types/js-yaml": "^4.0.0",
    "@types/inquirer": "^9.0.0",
    "typescript": "^5.3.0",
    "ts-node": "^10.9.0",
    "jest": "^29.7.0",
    "@types/jest": "^29.5.0"
  }
}
```

**Structure**:
```
packages/cli/
├── src/
│   ├── index.ts                 # Main entry
│   ├── commands/
│   │   ├── index.ts
│   │   ├── run.ts               # harness run
│   │   ├── graph.ts             # harness graph
│   │   ├── project.ts           # harness project
│   │   ├── config.ts            # harness config
│   │   ├── skill.ts             # harness skill
│   │   ├── agent.ts             # harness agent
│   │   ├── checkpoint.ts        # harness checkpoint
│   │   ├── daemon.ts            # harness daemon
│   │   ├── doctor.ts            # harness doctor
│   │   ├── repl.ts              # harness repl
│   │   └── version.ts           # harness version
│   ├── utils/
│   │   ├── output.ts            # Formatted output (human/JSON)
│   │   ├── daemon-client.ts     # NDJSON daemon communication
│   │   ├── config-resolver.ts   # Config file resolution
│   │   ├── project-resolver.ts  # Project detection
│   │   └── completion.ts        # Shell completion
│   └── types/
│       └── cli.d.ts
├── package.json
├── tsconfig.json
└── .eslintrc.js
```

### `packages/graph-executor` - Graph Execution Engine (TypeScript)

```json
{
  "name": "@harness/graph-executor",
  "version": "0.1.0",
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "scripts": {
    "build": "tsc",
    "dev": "tsc --watch",
    "test": "jest",
    "lint": "eslint src --ext .ts"
  },
  "dependencies": {
    "zustand": "^4.4.0",
    "dagre": "^0.8.5",
    "@harness/shared": "workspace:*"
  },
  "devDependencies": {
    "@types/dagre": "^0.8.5",
    "typescript": "^5.3.0",
    "jest": "^29.7.0",
    "@types/jest": "^29.5.0"
  }
}
```

**Structure**:
```
packages/graph-executor/
├── src/
│   ├── index.ts
│   ├── engine/
│   │   ├── GraphExecutor.ts     # Main execution engine
│   │   ├── NodeExecutor.ts      # Per-node execution
│   │   ├── EdgeRouter.ts        # Conditional edge routing
│   │   ├── DependencyResolver.ts # dependsOn resolution
│   │   ├── SubgraphExecutor.ts  # Subgraph execution
│   │   └── CheckpointManager.ts # Checkpoint integration
│   ├── simulation/
│   │   ├── Phase1Simulator.ts   # String-append simulation
│   │   ├── NodeSimulators.ts    # Per-node simulation
│   │   └── LogBuilder.ts        # Execution log builder
│   ├── validation/
│   │   ├── GraphValidator.ts    # Structural validation
│   │   ├── CycleDetector.ts     # Cycle detection
│   │   └── TypeChecker.ts       # Port type checking
│   ├── layout/
│   │   └── AutoLayout.ts        # Dagre-based layout
│   └── types/
│       └── executor.d.ts
├── package.json
├── tsconfig.json
└── jest.config.js
```

---

## Build Pipeline

### Turborepo Config (`turbo.json`)

```json
{
  "$schema": "https://turbo.build/schema.json",
  "pipeline": {
    "build": {
      "dependsOn": ["^build"],
      "outputs": ["dist/**", "build/**"],
      "cache": true
    },
    "dev": {
      "cache": false,
      "persistent": true
    },
    "test": {
      "dependsOn": ["build"],
      "outputs": ["coverage/**"],
      "cache": true
    },
    "lint": {
      "outputs": [],
      "cache": true
    },
    "typecheck": {
      "dependsOn": ["^build"],
      "outputs": [],
      "cache": true
    },
    "format": {
      "outputs": [],
      "cache": false
    }
  },
  "globalDependencies": [".env*"],
  "globalEnv": ["NODE_ENV", "HARNESS_CONFIG"]
}
```

### pnpm Workspace (`pnpm-workspace.yaml`)

```yaml
packages:
  - "packages/*"
  - "apps/*"
```

### Root package.json

```json
{
  "name": "harness",
  "version": "0.1.0",
  "private": true,
  "workspaces": [
    "packages/*"
  ],
  "scripts": {
    "dev": "turbo run dev",
    "build": "turbo run build",
    "test": "turbo run test",
    "lint": "turbo run lint",
    "typecheck": "turbo run typecheck",
    "format": "prettier --write \"**/*.{ts,tsx,json,md,yaml,yml}\"",
    "prepare": "husky install",
    "graph:validate": "node packages/graph-executor/dist/validate.js graphs/",
    "daemon:start": "python -m harness.daemon",
    "cli:build": "pnpm --filter @harness/cli build",
    "frontend:dev": "pnpm --filter @harness/frontend dev",
    "backend:dev": "cd packages/backend && python -m harness.daemon"
  },
  "devDependencies": {
    "turbo": "^1.11.0",
    "typescript": "^5.3.0",
    "prettier": "^3.1.0",
    "eslint": "^8.55.0",
    "husky": "^8.0.0",
    "lint-staged": "^15.0.0",
    "@commitlint/cli": "^18.0.0",
    "@commitlint/config-conventional": "^18.0.0"
  },
  "engines": {
    "node": ">=20.0.0",
    "pnpm": ">=8.0.0"
  },
  "packageManager": "pnpm@8.15.0"
}
```

---

## Development Workflow

### Initial Setup

```bash
# Clone and install
git clone https://github.com/harness/harness
cd harness
pnpm install

# Build all packages
pnpm build

# Start development
pnpm dev
```

### Running Individual Packages

```bash
# Frontend only (with hot reload)
pnpm frontend:dev

# Backend daemon (with auto-reload via watchdog)
pnpm backend:dev

# CLI development
cd packages/cli && pnpm dev --help

# Graph executor tests
cd packages/graph-executor && pnpm test
```

### Testing

```bash
# All tests
pnpm test

# Frontend tests
cd packages/frontend && pnpm test

# Backend tests
cd packages/backend && python -m pytest

# Graph executor tests
cd packages/graph-executor && pnpm test

# CLI tests
cd packages/cli && pnpm test
```

### Linting & Formatting

```bash
# Lint all
pnpm lint

# Format all
pnpm format

# Typecheck all
pnpm typecheck
```

---

## CI/CD Pipeline

### `.github/workflows/ci.yml`

```yaml
name: CI
on: [push, pull_request]
jobs:
  lint-and-typecheck:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v2
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'pnpm'
      - run: pnpm install --frozen-lockfile
      - run: pnpm lint
      - run: pnpm typecheck

  test-frontend:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v2
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'pnpm'
      - run: pnpm install --frozen-lockfile
      - run: pnpm --filter @harness/frontend test
      - run: pnpm --filter @harness/graph-executor test
      - run: pnpm --filter @harness/cli test

  test-backend:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: '3.11'
      - run: pip install -e packages/backend[dev]
      - run: python -m pytest packages/backend/tests -v

  build:
    runs-on: ubuntu-latest
    needs: [lint-and-typecheck, test-frontend, test-backend]
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v2
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'pnpm'
      - uses: actions/setup-python@v5
        with:
          python-version: '3.11'
      - run: pnpm install --frozen-lockfile
      - run: pnpm build
      - run: pip install -e packages/backend
      - run: pnpm --filter @harness/cli build
      - name: Upload artifacts
        uses: actions/upload-artifact@v4
        with:
          name: dist
          path: |
            packages/frontend/dist
            packages/cli/dist
            packages/graph-executor/dist
```

---

## Release Process

```bash
# Version bump (patch/minor/major)
pnpm version patch -m "chore: release v%s"

# Build and test
pnpm build
pnpm test

# Publish packages
pnpm publish -r --access public

# Create GitHub release
gh release create v0.1.0 --generate-notes
```