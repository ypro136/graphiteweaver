#!/usr/bin/env bash
#
# bootstrap.sh - verify the toolchain this monorepo needs and print the exact
# fix when something is missing.
#
# Why this exists: `pnpm` is usually provided by Corepack as a shim in
# ~/.local/bin, so it disappears whenever a shell runs with a PATH that omits
# that directory. Turbo then fails with "Unable to find package manager binary".
# This script detects that case up front and tells you how to fix it.
#
# Usage:
#   scripts/bootstrap.sh            # check only (default)
#   scripts/bootstrap.sh --install  # check, then pnpm install --frozen-lockfile
#   scripts/bootstrap.sh --strict   # require pnpm on PATH (turbo needs it)
#   scripts/bootstrap.sh --quiet    # only print problems
#   scripts/bootstrap.sh --help
#
set -euo pipefail

# --- locate repo root -------------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PKG_JSON="$ROOT_DIR/package.json"

# --- args -------------------------------------------------------------------
MODE="check"
QUIET=0
STRICT=0
for arg in "$@"; do
  case "$arg" in
    --install) MODE="install" ;;
    --strict)  STRICT=1 ;;
    --quiet)   QUIET=1 ;;
    -h|--help)
      # Print the leading comment block, minus the shebang, stopping at the
      # first non-comment line.
      awk 'NR > 1 {
             if ($0 !~ /^#/) exit
             sub(/^# ?/, "")
             if (!started && $0 == "") next
             started = 1
             print
           }' "${BASH_SOURCE[0]}"
      exit 0
      ;;
    *)
      echo "bootstrap: unknown argument: $arg (try --help)" >&2
      exit 2
      ;;
  esac
done

# --- colors (only on a tty) -------------------------------------------------
if [ -t 1 ]; then
  C_OK=$'\033[32m'; C_WARN=$'\033[33m'; C_ERR=$'\033[31m'; C_DIM=$'\033[2m'; C_OFF=$'\033[0m'
else
  C_OK=''; C_WARN=''; C_ERR=''; C_DIM=''; C_OFF=''
fi

ok()   { [ "$QUIET" -eq 1 ] || printf '%s[ok]%s   %s\n' "$C_OK" "$C_OFF" "$*"; }
warn() { printf '%s[warn]%s %s\n' "$C_WARN" "$C_OFF" "$*"; }
err()  { printf '%s[err]%s  %s\n' "$C_ERR" "$C_OFF" "$*"; }
info() { [ "$QUIET" -eq 1 ] || printf '%s[info]%s %s\n' "$C_DIM" "$C_OFF" "$*"; }

FAILED=0
fail() { err "$*"; FAILED=1; }

# --- version helpers --------------------------------------------------------
# Strip a leading "v" and any pre-release suffix.
clean_version() {
  printf '%s' "${1#v}" | sed -E 's/[-+].*$//'
}

# version_ge A B  ->  0 if A >= B (dotted numeric comparison)
version_ge() {
  local IFS=.
  local -a a=($1) b=($2)
  local i max
  max=${#a[@]}
  [ ${#b[@]} -gt "$max" ] && max=${#b[@]}
  for ((i = 0; i < max; i++)); do
    local x="${a[i]:-0}" y="${b[i]:-0}"
    # numeric-only guard
    [[ "$x" =~ ^[0-9]+$ ]] || x=0
    [[ "$y" =~ ^[0-9]+$ ]] || y=0
    if ((10#$x > 10#$y)); then return 0; fi
    if ((10#$x < 10#$y)); then return 1; fi
  done
  return 0
}

# --- read package.json fields ----------------------------------------------
read_field() {
  # $1 = node expression evaluated against the parsed package.json
  node -e "const p=require(process.argv[1]); console.log(eval(process.argv[2]))" \
    "$PKG_JSON" "$1" 2>/dev/null || true
}

if [ ! -f "$PKG_JSON" ]; then
  err "package.json not found at $PKG_JSON"
  exit 1
fi

ENGINE_NODE="$(read_field "p.engines && p.engines.node || ''")"
PKG_MANAGER="$(read_field "p.packageManager || ''")"
WANT_PNPM=""
if [[ "$PKG_MANAGER" == pnpm@* ]]; then
  WANT_PNPM="${PKG_MANAGER#pnpm@}"
fi

# --- 1. Node ----------------------------------------------------------------
if ! command -v node >/dev/null 2>&1; then
  fail "node not found on PATH. Install Node.js ${ENGINE_NODE:-20.19+} and retry."
else
  NODE_RAW="$(node --version 2>&1)"
  NODE_VER="$(clean_version "$NODE_RAW")"
  if [ -n "$ENGINE_NODE" ]; then
    # engines may be a range like ">=20.19.0"; take the first version-ish token.
    ENGINE_MIN="$(printf '%s' "$ENGINE_NODE" | grep -oE '[0-9]+(\.[0-9]+){0,2}' | head -1)"
    if [ -n "$ENGINE_MIN" ] && ! version_ge "$NODE_VER" "$ENGINE_MIN"; then
      fail "node $NODE_RAW is below required engines.node ($ENGINE_NODE)"
    else
      ok "node $NODE_RAW (requires $ENGINE_NODE)"
    fi
  else
    ok "node $NODE_RAW"
  fi

  # .nvmrc hint (informational, not fatal)
  if [ -f "$ROOT_DIR/.nvmrc" ]; then
    NVMRC="$(tr -d '[:space:]' < "$ROOT_DIR/.nvmrc")"
    if [ -n "$NVMRC" ] && [ "$NODE_VER" != "$(clean_version "$NVMRC")" ]; then
      info "node $NODE_VER differs from .nvmrc ($NVMRC). For a reproducible build: nvm use"
    fi
  fi
fi

# --- 2. npm -----------------------------------------------------------------
if command -v npm >/dev/null 2>&1; then
  ok "npm $(npm --version 2>/dev/null)"
else
  fail "npm not found on PATH (it normally ships with Node.js)."
fi

# --- 3. pnpm ----------------------------------------------------------------
PNPM_CMD=""
if command -v pnpm >/dev/null 2>&1; then
  PNPM_CMD="pnpm"
  PNPM_VER="$(pnpm --version 2>/dev/null || true)"
  ok "pnpm $PNPM_VER ($(command -v pnpm))"
elif [ "$STRICT" -eq 1 ]; then
  # Turbo shells out to a literal `pnpm` binary, so a corepack fallback is not
  # enough for `npm run build`. Fail loudly with the exact PATH fix.
  fail "pnpm is not on PATH (turbo needs a literal 'pnpm' binary)."
  err  "Fix one of these ways:"
  err  "  1) export PATH=\"\$HOME/.local/bin:\$PATH\"   # Corepack shim lives there"
  err  "  2) corepack enable --install-directory \"\$HOME/.local/bin\""
  err  "  3) sudo corepack enable --install-directory /usr/local/bin"
  err  "Then re-run: npm run build"
elif command -v corepack >/dev/null 2>&1 && corepack pnpm --version >/dev/null 2>&1; then
  PNPM_CMD="corepack pnpm"
  PNPM_VER="$(corepack pnpm --version 2>/dev/null || true)"
  warn "pnpm is not on PATH; falling back to 'corepack pnpm' ($PNPM_VER)."
  info "Fix permanently: export PATH=\"\$HOME/.local/bin:\$PATH\""
  info "Note: 'turbo run build' still needs pnpm on PATH; use --strict to enforce that."
else
  fail "pnpm not found (and 'corepack pnpm' is unavailable)."
  err  "This is why 'turbo run build' fails with 'Unable to find package manager binary'."
  err  "Fix one of these ways:"
  err  "  1) export PATH=\"\$HOME/.local/bin:\$PATH\"   # Corepack shim lives there"
  err  "  2) corepack enable --install-directory \"\$HOME/.local/bin\""
  err  "  3) sudo corepack enable --install-directory /usr/local/bin"
  err  "  4) use 'corepack pnpm <cmd>' directly"
fi

# --- 4. pnpm version matches packageManager --------------------------------
if [ -n "$PNPM_CMD" ] && [ -n "$WANT_PNPM" ] && [ -n "${PNPM_VER:-}" ]; then
  if [ "$(clean_version "$PNPM_VER")" = "$(clean_version "$WANT_PNPM")" ]; then
    ok "pnpm version matches packageManager ($PKG_MANAGER)"
  else
    warn "pnpm $(clean_version "$PNPM_VER") != packageManager ($PKG_MANAGER); Corepack may switch versions on install."
  fi
fi

# --- 5. optional install ----------------------------------------------------
if [ "$FAILED" -ne 0 ]; then
  err "bootstrap: toolchain check failed."
  exit 1
fi

if [ "$MODE" = "install" ]; then
  info "running: $PNPM_CMD install --frozen-lockfile"
  ( cd "$ROOT_DIR" && $PNPM_CMD install --frozen-lockfile )
  ok "dependencies installed"
fi

[ "$QUIET" -eq 1 ] || printf '\n%sAll checks passed.%s\n' "$C_OK" "$C_OFF"
