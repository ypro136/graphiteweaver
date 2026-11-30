# References — OpenCode-Compatible Named External Directories

Named external directories from `opencode.json`. Local paths and Git repositories supported. Git checkouts cloned lazily on first use into `HARNESS_DATA_DIR` (default `~/.local/share/harness`) and reused. Reference tools are read-only and sandboxed to the reference root.

## Configuration (opencode.json)

```json
{
  "references": {
    "my-ref": {
      "path": "./relative/path",
      "description": "Local directory"
    },
    "github-repo": {
      "repository": "owner/repo",
      "branch": "main",
      "description": "GitHub repository"
    },
    "git-url": {
      "repository": "https://github.com/owner/repo.git",
      "description": "Full Git URL"
    }
  }
}
```

## Spec Fields

| Field | Description |
|-------|-------------|
| `path` | Local directory (relative to config dir, supports `~`, `.`, `/`) |
| `repository` | Git URL or shorthand (`owner/repo` → `https://github.com/owner/repo.git`, `git@host:path` supported) |
| `branch` | Git branch/tag (default: repo default) |
| `description` | Shown in advertised list |
| `hidden` | If true, not advertised to the model |

## Discovery

`entries()` returns list of reference items with:
- `alias`, `spec`, `config_dir`, `path`, `description`, `hidden`, `error`
- Precedence: later sources override earlier (last wins)

## Git Caching

- Cloned to `HARNESS_DATA_DIR/repos/<host>/<path>@<branch>`
- Depth 1 clone (`--depth 1`)
- Reused if `.git` dir exists or directory non-empty
- 120s timeout for clone

## Tools (Sandboxed to Reference Root)

### `list_reference(alias, path?)`
List directory (non-recursive). Files and dirs (dirs end with `/`). Capped at 2000 entries.

### `read_reference(alias, path?, max_bytes?, start_line?, end_line?)`
Read text file from reference. Supports line ranges like `read_file`. Max bytes: `HARNESS_REFERENCE_MAX_BYTES` (default 2MB).

### `grep_reference(alias, pattern, path?)`
Regex search inside reference. Returns `alias/path:line` matches, capped at `HARNESS_REFERENCE_MAX_GREP_MATCHES` (default 200).

**Pattern Safety:**
- Max pattern length: `HARNESS_REFERENCE_PATTERN_MAX` (default 200)
- Nested quantifiers rejected: `(a+)+`, `(a*)*`, `(a{n,})+` — can backtrack catastrophically on 2MB files

## Advertised Text

`advertised_text()` returns lines for prompt injection:
```
- alias: /path/to/ref — description
```

Hidden refs and refs without description are omitted.

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `HARNESS_DATA_DIR` | `~/.local/share/harness` | Git repo cache root |
| `HARNESS_REFERENCE_MAX_BYTES` | 2,000,000 | Max bytes to read from reference file |
| `HARNESS_REFERENCE_MAX_GREP_MATCHES` | 200 | Max grep matches |
| `HARNESS_REFERENCE_PATTERN_MAX` | 200 | Max pattern length for grep |

## Security

- All paths resolved and checked with `_safe_path()` — escapes reference root → `ValueError`
- Read-only: no write tools exposed for references
- Git credentials: uses system git config (SSH keys, credential helpers)