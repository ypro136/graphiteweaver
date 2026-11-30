# Instructions Loader — AGENTS.md / CLAUDE.md / opencode.json

Loads project rules, global rules, and opencode.json instructions. OpenCode-compatible discovery order.

## Discovery Order

1. **Project rules**: Walk up from workspace; `AGENTS.md` wins over `CLAUDE.md`
2. **Global rules**: `~/.config/opencode/AGENTS.md`, else `~/.claude/CLAUDE.md`
3. **opencode.json "instructions"**: Local files, globs, and remote URLs

## Disable Options

| Env Var | Effect |
|---------|--------|
| `HARNESS_DISABLE_CLAUDE_CODE=1` | Disable ALL Claude Code compatibility |
| `HARNESS_DISABLE_CLAUDE_CODE_PROMPT=1` | Disable only for prompt injection (still loads for other uses) |
| `OPENCODE_DISABLE_CLAUDE_CODE=1` | Same as above |
| `OPENCODE_DISABLE_CLAUDE_CODE_PROMPT=1` | Same as above |

## File Resolution

- Project roots: from `opencode_config.project_roots()` (walks up from cwd finding `.git`, `pyproject.toml`, etc.)
- Config entries: from `opencode_config.entries("instructions")` — each entry has a config directory for relative path resolution
- Remote URLs: `http://` or `https://` — fetched with 5s timeout, cached in `_REMOTE_CACHE`
- Local paths: Relative to config directory; globs supported (`*`, `?`, `[...]`)
- Max chars: `HARNESS_MAX_INSTRUCTIONS_CHARS` (default 32000) — truncated with marker

## Caching

Cache keyed by `(file_path, mtime_ns)` for project/global files + raw config entries. Returns cached value if nothing changed.

## Output Format

Combined with headers:
```
# PROJECT RULES: /path/to/AGENTS.md
<content>

# GLOBAL RULES: /path/to/AGENTS.md
<content>

# INSTRUCTIONS: /path/to/file.md
<content>
```

Injected into every reasoner prompt as "PROJECT INSTRUCTIONS (binding)".

## Functions

| Function | Description |
|----------|-------------|
| `load()` | Returns composed instructions text (cached) |
| `reset_cache()` | Force reload on next `load()` |
| `project_rule_file()` | Path to project AGENTS.md/CLAUDE.md or None |
| `global_rule_file()` | Path to global AGENTS.md/CLAUDE.md or None |