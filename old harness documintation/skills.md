# Skills — OpenCode-Compatible Agent Skills (SKILL.md)

A skill is a root-level markdown file or a directory containing `SKILL.md`. Discovery follows OpenCode's sources and precedence. The advertised list contains only ID, name, and description; the body is loaded on demand by the `skill` tool. Supporting files beside `SKILL.md` are listed but not read.

## Skill Format (SKILL.md)

```markdown
---
name: "Skill Name"
description: "What this skill does and when to use it"
metadata:
  opencode/autoinvoke: true  # or disable-model-invocation: false
---

# Skill Instructions

Your instructions here...
```

### Frontmatter

| Field | Description |
|-------|-------------|
| `name` | Display name (default: skill ID) |
| `description` | Shown in advertised list; used for auto-invoke matching |
| `metadata.opencode/autoinvoke` | `true` = advertise to model; `false` = hidden (legacy: `disable-model-invocation: true` = hidden) |

## Discovery Sources (in order)

1. `~/.claude/skills/` (unless `HARNESS_DISABLE_CLAUDE_CODE=1` or `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS=1`)
2. Project `.claude/skills/` (per project root, farthest first)
3. `~/.agents/skills/`
4. Project `.agents/skills/` (per project root, farthest first)
5. `~/.config/opencode/skills/`
6. Project `.opencode/skills/` (per project root, farthest first)
7. `opencode.json "skills"` entries — local paths (relative to project/workspace) or HTTP catalogs (not yet supported)

### File Patterns
- `*.md` files at source root (non-directory skills) — ID = filename stem
- `SKILL.md` in subdirectories (directory-based skills) — ID = directory name
- Max depth: 6
- Skips dot-dirs and `node_modules`

## Caching

Cache keyed by `(source_path, mtime_ns)` for all sources + all skill files. Returns cached skills if nothing changed.

## Skill Object

```python
@dataclass
class Skill:
    id: str                    # Directory name or file stem
    name: str                  # From frontmatter or ID
    description: str           # From frontmatter
    path: Path                 # Path to SKILL.md or .md file
    base_dir: Path             # Parent directory (skill root)
    body: str                  # Markdown body after frontmatter
    autoinvoke: bool           # From metadata
    directory_based: bool      # True if directory with SKILL.md
    support_files: list[str]   # Relative paths of supporting files (max 10)
```

## Advertised Text

`advertised_text()` returns lines for prompt injection (only `autoinvoke=True` skills with description):
```
- skill-id: Skill Name — Description
```

## Skill Mentions in Task

`expand_mentions(text)` finds `@skill-id` references in the task text and prepends their full body to the context:
```
# SKILL skill-id (referenced in the task)
<skill body>

[Skill base directory: /path/to/skill]
[Supporting files: file1.py, file2.md]
```

## Loading a Skill

`load_skill(skill_id: str)` → `("semantic", "loaded skill X (N chars)", body + metadata)`

Returns hard error if unknown skill ID.

## Functions

| Function | Description |
|----------|-------------|
| `discover(force=False)` | Returns list of all Skill objects |
| `get(skill_id)` | Returns Skill object or None |
| `advertised_text()` | Returns advertised skills text for prompt |
| `expand_mentions(text)` | Returns expanded @skill mentions for prompt |
| `load_skill(skill_id)` | Tool-callable: loads skill body + metadata |
| `list_skills()` | Returns list of dicts with all metadata |
| `reset_cache()` | Force rediscovery |

## Environment Variables

| Variable | Effect |
|----------|--------|
| `HARNESS_DISABLE_CLAUDE_CODE=1` | Disable Claude Code skills entirely |
| `OPENCODE_DISABLE_CLAUDE_CODE=1` | Same |
| `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS=1` | Disable only skills (not instructions) |

## Supporting Files

For directory-based skills, all non-dot, non-node_modules files under the skill directory (except `SKILL.md`) are listed as `support_files` (max 10). Not automatically loaded — the skill body should reference them.