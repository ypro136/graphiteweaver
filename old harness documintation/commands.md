# Commands — OpenCode-Style Slash-Commands

Prompt templates discovered from markdown files (spec-kit installs its `/speckit.*` commands here).

## Discovery Sources (Precedence Order)

1. Global: `~/.config/opencode/commands/*.md`
2. Global config dir: `~/.config/opencode/commands/*.md`
3. Project roots (farthest first): `<root>/.opencode/commands/*.md`
4. Legacy fallback: `<root>/.opencode/command/*.md`
5. `opencode.json "commands"` entries — local dirs or `{"name": {..., "template"}}`

## Command ID

File path relative to its source root, without the `.md` suffix:
- `speckit.specify.md` → `/speckit.specify`
- `speckit/plan.md` → `/speckit/plan`

Nested spec-kit layouts (`.opencode/commands/speckit/*.md`) work out of the box.

## Frontmatter

```markdown
---
description: "What this command does"
agent: "reasoning"        # or "planner", "coder", etc.
model: "provider:model"   # override model for this command
subtask: true             # run as subtask
argument-hint: "file path"  # shown on missing positional args
---

# Prompt Template

Your prompt here with $ARGUMENTS or $1..$9
```

## Template Syntax

- `$ARGUMENTS` / `${ARGUMENTS}` — replaced with raw argument text
- `$1` .. `$9` — replaced with quoted argument positions (shlex-split)
- `!`-prefix shell lines are NOT executed (left as literal text)

If no placeholders in body and args provided → args appended to body.

## Discovery & Caching

Cached by source paths + file mtimes + config entries. `force=True` to bypass.

## Functions

| Function | Description |
|----------|-------------|
| `discover(force=False)` | Returns dict of `id` → `Command` objects |
| `get(cmd_id)` | Returns `Command` or `None` |
| `list_commands()` | Returns list of command metadata dicts |
| `expand(cmd_id, args_str="")` | Returns `(expanded_text, Command)`; raises `KeyError` for unknown, `ValueError` for missing positional args |
| `reset_cache()` | Force rediscovery |

## Command Object

```python
@dataclass
class Command:
    id: str
    description: str
    body: str           # Template body
    path: Path          # Source file (None for config commands)
    agent: str          # Frontmatter agent
    model: str          # Frontmatter model
    subtask: bool       # Frontmatter subtask
    argument_hint: str  # Frontmatter argument-hint
```

## Usage in CLI

```bash
# List commands
python3 cli.py --commands

# Run a command
python3 cli.py /speckit.specify "Create a REST API"
python3 cli.py /speckit.plan
```

## CLI Dispatch

Tasks starting with `/` dispatched through commands registry:
- `/commands` or `/cmds` → lists commands
- `/<id> [args]` → expands command template, runs as task

## Example Command File

```markdown
---
description: "Create a new feature specification"
agent: "planner"
argument-hint: "feature description"
---

Create a detailed specification for: $ARGUMENTS

Requirements:
1. Clear problem statement
2. User stories
3. Acceptance criteria
4. Technical approach
5. Test plan

Output as SPEC.md in the project root.
```

## Environment

No specific env vars. Uses `opencode_config` for discovery.