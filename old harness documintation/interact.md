# Interact — Direct Model ↔ User Interaction

Provides `msg_user` and `ask_user` tools for the planner and reasoning agent. The coder, condenser, and audit calls never see them (not tool-loop agents).

## Handler Interface

```python
handler.send(text) -> str    # Model-to-user message (fire & forget)
handler.ask(questions) -> str # Blocking Q&A, returns formatted answers
```

Default: `TerminalHandler` writes to stdout, reads from stdin.
Tests/non-REPL callers can replace via `interact.set_handler()`.

## Safety Switches

| Env Var | Default | Description |
|---------|---------|-------------|
| `HARNESS_ALLOW_USER_TOOLS` | 1 | Set to `0` to hide `msg_user`/`ask_user` completely (automation/CI) |
| `HARNESS_ASK_TIMEOUT_S` | 0 | Cap how long ONE `ask_user` round may block (0 = unlimited) |

If interaction impossible (no TTY, stdin closed), tools return **hard signal** so model adapts instead of hanging.

## Functions

### `allowed()` → bool
Returns `False` when `HARNESS_ALLOW_USER_TOOLS=0`.

### `ask_timeout_s()` → int
Max seconds one `ask_user` round may block.

### `set_handler(handler)`
Replace the default handler. Handler must implement `send(text)` and `ask(questions)`.

### `reset_handler()`
Restore default handler.

### `send_message(text)` → detail
Model → user note. Returns "delivered". Raises if disabled or no handler.

### `ask(questions)` → `([(question, answer)], count)`
Blocking Q&A. Questions normalized via `normalize_questions()`.

**Timeout:** If `HARNESS_ASK_TIMEOUT_S > 0`, runs on thread with timeout. Raises `UserTimeout` on expiry (thread left daemonized).

### `normalize_questions(questions)` → list
Accepts JSON array of strings or `{"question": "...", "options": [...]}` objects.
- JSON-encoded array strings decoded first
- Max 50 questions
- Max 4000 chars per question
- Max 10 options per question
- Returns `[{"question": "...", "options": [...]}]`

### `answers_to_text(answers)` → string
Formats `[(question, answer)]` as `Q: ...\nA: ...` lines.

## TerminalHandler (Default)

```python
class TerminalHandler:
    def send(self, text):
        print(f"\n\033[1;36m[MODEL MESSAGE]\033[0m {text}", flush=True)
        return "delivered"

    def ask(self, questions):
        # Prints cyan "[MODEL QUESTION]" header
        # For each question: prints bold prompt with options in brackets
        # Reads from stdin (Enter = skip)
        # Returns [(question, answer)] — "(skipped)" for empty
```

Raises `UserUnavailableError` on EOF/KeyboardInterrupt.

## Error Classes

| Class | When Raised |
|-------|-------------|
| `UserUnavailableError` | No TTY, disabled, handler failed |
| `UserTimeout` | `ask_user` timeout exceeded |

## Usage in Tools

```python
# tools.py
def msg_user(message: str):
    detail = interact.send_message(message)
    return "semantic", f"message delivered to user: {detail}", ""

def ask_user(questions):
    answers, n = interact.ask(questions)
    body = interact.answers_to_text(answers)
    return "semantic", f"asked user {n} question(s); received {len(answers)} answer(s)", body
```

## Example Questions Format

```json
[
  {"question": "Which database?", "options": ["PostgreSQL", "SQLite", "MySQL"]},
  "Simple yes/no question",
  {"question": "API key?", "options": ["I'll provide it", "Use env var"]}
]
```