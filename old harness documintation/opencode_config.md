# OpenCode Config — opencode.json / opencode.jsonc Discovery

JSONC parsed without a dependency (comments and trailing commas stripped). Sources merged in precedence order: global config, then ancestors of the harness workspace (farthest first), then the workspace itself. Arrays (instructions, skills, plugins) are concatenated; references are merged per alias with later sources winning.

## Config File Locations (Precedence: Later Wins)

1. Global: `~/.config/opencode/opencode.json` or `.jsonc`
2. Project roots (farthest first):
   - `opencode.json` / `opencode.jsonc`
   - `.opencode/opencode.jsonc` / `.opencode/opencode.json`
3. Workspace itself (same as above)

## JSONC Parser

Handles:
- Line comments (`// ...`)
- Block comments (`/* ... */`)
- Trailing commas in objects/arrays
- Strings with escaped quotes

No external dependency — pure Python implementation.

## Merge Rules

| Key | Merge Strategy |
|-----|----------------|
| `instructions` | Concatenate arrays (later sources appended) |
| `skills` | Concatenate arrays |
| `plugins` | Concatenate arrays |
| `references` | Merge dicts (later alias wins) |
| Others | Later source wins (simple overwrite) |

## Example Config

```jsonc
{
  // Instructions loaded into every prompt
  "instructions": [
    "./AGENTS.md",
    "https://example.com/rules.md"
  ],

  // Skills to discover
  "skills": [
    "./.opencode/skills",
    "~/.agents/skills"
  ],

  // Python plugins
  "plugins": [
    "./.opencode/plugins"
  ],

  // Named external directories (references)
  "references": {
    "my-lib": {
      "path": "../my-library",
      "description": "Shared library code"
    },
    "external-repo": {
      "repository": "owner/repo",
      "branch": "main",
      "description": "Upstream dependency"
    }
  },

  // Slash commands
  "commands": {
    "my-cmd": {
      "description": "My custom command",
      "template": "Do something with $ARGUMENTS"
    }
  }
}
```

## Functions

| Function | Description |
|----------|-------------|
| `global_config_dir()` | Returns `~/.config/opencode` (respects `XDG_CONFIG_HOME`) |
| `project_roots()` | Returns `[WORKSPACE_DIR, PROJECT_DIR, harness_script_dir]` (deduped) |
| `load_sources()` | Returns `[(path, config_dir, data)]` for all valid config files |
| `merged()` | Returns merged config dict (all sources combined per rules) |
| `entries(key)` | Returns `[(item, config_dir)]` for a specific key (instructions, skills, plugins, references, commands) |

## Entry Resolution

For `entries("instructions")` etc., each entry paired with its `config_dir` for relative path resolution.

## Usage by Other Modules

- `instructions.py` — loads AGENTS.md/CLAUDE.md + config instructions
- `references.py` — discovers references from config
- `skills.py` — discovers skills from config
- `plugins.py` — discovers plugins from config
- `commands.py` — discovers commands from config

## Environment

- `XDG_CONFIG_HOME` — Base for global config dir (default: `~/.config`)

## Error Handling

Invalid JSONC files: warning printed once, file skipped. Errors don't break the harness.