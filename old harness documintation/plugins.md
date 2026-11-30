# Plugins — Lightweight Python Plugin System with OpenCode-Style Hooks

OpenCode plugins are TypeScript modules. This harness is pure Python, so plugins are Python files discovered from the same locations:
- `~/.config/opencode/plugins/*.py`
- `<project>/.opencode/plugins/*.py`
- `opencode.json "plugins"` local paths

A plugin can:
1. Return a hooks dict from `plugin(api)` or `setup(api)`
2. Expose a module-level `HOOKS`/`hooks` dict
3. Register tools with `api.register_tool`

## Hook Events (Mirror OpenCode)

| Event | Input | Output | Description |
|-------|-------|--------|-------------|
| `tool.execute.before` | `{"tool": "..."}` | `{"args": {...}}` | Return non-empty string to deny call with that message; return `False` to deny generically |
| `tool.execute.after` | `{"tool": "...", "args": {...}}` | `{"signal_class", "detail", "result"}` | Modify tool result after execution |
| `chat.message` | `{"role": "..."}` | `{"text": "..."}` | Modify chat message text |
| `session.start` | `session info` | `{}` | Session start notification |
| `session.end` | `session info` | `{}` | Session end notification |

## Plugin API

```python
class PluginAPI:
    def __init__(self, name, directory, config):
        self.name = name
        self.directory = directory
        self.config = config  # merged opencode.json config

    def on(self, event, fn):
        """Register a hook function for an event."""

    def register_tool(self, name, fn, schema):
        """Register a custom tool.
        schema = {"args": {"param": "type?"}, "desc": "description"}"""
```

## Discovery Sources (Precedence Order)

1. Global config dir: `~/.config/opencode/plugins/`
2. Project roots (farthest first): `<root>/.opencode/plugins/`
3. `opencode.json "plugins"` entries — local paths (relative to config dir)

Supports `.py`, `.ts`, `.js`, `.mjs`, `.cjs` files. Directory packages with `__init__.py` supported.

## JS/TS Plugin Bridge

For `.ts/.js/.mjs/.cjs` files: spawns a Node/Bun subprocess bridge (`plugins_bridge_runtime.mjs`) communicating via JSON lines.

**Requirements:**
- `bun` (preferred) OR `node >= 22` for TypeScript
- `bun` OR `node` for JavaScript

Bridge protocol:
- Plugin registers hooks/tools on startup
- Harness sends hook calls via stdin, receives responses via stdout
- Tools called via same bridge

Timeout: `HARNESS_PLUGIN_TIMEOUT_S` (default 60s)

## Initialization

`plugins.init(force=False)` — called by `harness.run()` at session start.

Loads all plugins, registers hooks/tools. JS/TS plugins skipped with warning if no runtime available.

`plugins.reset()` — force reload (clears hooks, tools, closes bridges).

## Hook Execution Order

1. Python hooks (registered via `on()` or `HOOKS` dict)
2. JS/TS bridge hooks (in registration order)

For `tool.execute.before`: first non-None deny string wins. For `tool.execute.after`: output dict mutated by each hook.

## Functions

| Function | Description |
|----------|-------------|
| `init(force=False)` | Load all plugins |
| `reset()` | Force reload |
| `plugin_schemas()` | Dict of plugin tool schemas |
| `plugin_tools()` | Dict of plugin tool callables |
| `fire_before(tool, args)` | Run `tool.execute.before` hooks → `(clean_args, deny_string_or_None)` |
| `fire_after(tool, args, signal_class, detail, result)` | Run `tool.execute.after` hooks → `(signal_class, detail, result)` |
| `fire_chat_message(text, role)` | Run `chat.message` hooks → modified text |
| `fire_session(event, data)` | Run `session.start/end` hooks |
| `describe()` | Debug info: hooks per event, tools, loaded status, bridges |

## Plugin Example (Python)

```python
# ~/.config/opencode/plugins/my_plugin.py

def plugin(api):
    def before_hook(input_data, output):
        if input_data["tool"] == "write_file":
            # Add copyright header
            output["args"]["content"] = "# Copyright 2024\n" + output["args"]["content"]
    
    def after_hook(input_data, output):
        print(f"Tool {input_data['tool']} completed with {output['signal_class']}")
    
    return {
        "tool.execute.before": before_hook,
        "tool.execute.after": after_hook,
    }

# Register a custom tool
def setup(api):
    def my_tool(path: str, content: str):
        # Custom logic
        return "semantic", "done", "result"
    
    api.register_tool("my_tool", my_tool, {
        "args": {"path": "str", "content": "str"},
        "desc": "My custom tool"
    })
```

## Plugin Example (TypeScript)

```typescript
// ~/.config/opencode/plugins/my_plugin.ts

export function plugin(api) {
    api.on("tool.execute.before", (input, output) => {
        if (input.tool === "run_bash") {
            console.log(`About to run: ${output.args.cmd}`);
        }
    });
    
    api.registerTool("my_ts_tool", async (args) => {
        return { signal: "semantic", detail: "done", result: "from TS" };
    }, {
        args: { input: "string" },
        desc: "TypeScript tool"
    });
}
```

## Environment

| Variable | Default | Description |
|----------|---------|-------------|
| `HARNESS_PLUGIN_TIMEOUT_S` | 60 | Bridge request timeout in seconds |