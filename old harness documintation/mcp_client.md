# MCP Client — Generic Model Context Protocol Integration

Connects to any MCP server (subprocess via stdio, or HTTP/SSE), discovers its tools via `list_tools`, and wraps each as a callable compatible with the harness's tool registry. Lets you add **ENTIRE TOOL SETS** (like Batho's 20 graph-query tools, filesystem, github, etc.) with one config line — no manual schema writing.

## Configuration

Set `HARNESS_MCP_SERVERS` env var to a comma-separated list of server specs:

```
HARNESS_MCP_SERVERS="batho:batho mcp,fs:npx -y @modelcontextprotocol/server-filesystem /tmp"
```

Each spec is `"name:command"` (subprocess/stdio) or `"name:url"` (HTTP/SSE).

Tools are namespaced as `mcp__{name}__{tool_name}` to avoid collisions with built-in tools.

## Automatic Integration

At import time, `tools.py` calls `init_mcp_servers()` which:
1. Parses `HARNESS_MCP_SERVERS`
2. Spawns/connects to each MCP server
3. Calls `list_tools()` to discover available tools + their JSON schemas
4. Registers each tool in `tools.TOOLS` + `tools._MCP_SCHEMAS`
5. `get_schemas()` merges MCP tools with built-in tools

The reasoning model sees MCP tools alongside built-in tools in its prompt. When it calls one, the harness routes the call through the MCP client.

## Batho Example

```
HARNESS_MCP_SERVERS="batho:batho mcp"
```
→ spawns `batho mcp` as a subprocess
→ discovers 20 tools (graph_overview, get_entity, trace_path, search_entities, ...)
→ registers them as `mcp__batho__graph_overview`, `mcp__batho__get_entity`, etc.
→ the reasoner can call `mcp__batho__search_entities("Session")` to find symbols via the Batho graph instead of grep

## Architecture

### `MCPServerConnection`

One connection to an MCP server. Holds the subprocess/session and caches the discovered tool list. Thread-safe for tool calls (all async operations are scheduled on a single persistent event loop running in a background thread — the MCP SDK requires this because the session's internal state is tied to the loop it was created on).

#### Methods
- `connect()` → bool: Spawn server, initialize session, discover tools
- `call_tool(tool_name, arguments)` → (signal_class, detail, result): Thread-safe tool call
- `get_schemas()` → list: Returns discovered tools as harness-compatible schema dicts
- `disconnect()`: Clean up session + subprocess

### Schema Conversion

MCP tools use full JSON Schema with `type`, `description`, `required`, etc. Converted to harness's simplified format:
```python
{"path": "str", "content": "str", "max_bytes": "int?"}
```

Type mapping:
| JSON Schema | Harness |
|-------------|---------|
| string | str |
| integer | int |
| number | float |
| boolean | bool |
| array | list |
| object | dict |

Optional params get `?` suffix.

## Server Registry

- `_CONNECTIONS`: name → `MCPServerConnection`
- `_REGISTERED_TOOLS`: list of `(tool_name, schema_dict, connection, raw_tool_name)`

### `init_mcp_servers()` → list
Parse env, connect, discover. Returns list of tuples for caller to register. Best-effort: failed servers skipped.

### `call_mcp_tool(tool_name, args)` → tuple
Route a tool call to the right MCP server. Called by harness's tool dispatcher when model calls an `mcp__*` tool. Returns `(signal_class, detail, result)`.

### `get_mcp_schemas()` → list
Return schemas for all MCP-discovered tools (for merging into `tools.get_schemas()`).

### `cleanup_all()`
Disconnect from all MCP servers. Called at harness shutdown (atexit).

### `status()` → dict
Debug info: which servers connected, tool counts, errors.

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `HARNESS_MCP_SERVERS` | "" | Comma-separated server specs |
| `HARNESS_MCP_DESC_CHARS` | 1000 | Per-tool description cap in reasoner prompt |

## Requirements

- `mcp` SDK (`pip install mcp`) — already installed as dep of Batho
- For HTTP/SSE transport: not yet supported (only stdio subprocess)