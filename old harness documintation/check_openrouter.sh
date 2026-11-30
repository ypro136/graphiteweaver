#!/usr/bin/env bash
# check_openrouter.sh — multi-provider model scanner (keep the old name; it's the tool you know).
# Scans every provider you have a key for, LIVE-TESTS each candidate model, then interactively
# picks the three harness roles and writes HARNESS_*_MODEL into .env as "provider:model".
#
# The live test mimics what the harness actually needs: it sends a harness-style prompt and
# checks the reply is a JSON action object. Working models are tagged:
#   json      reply parsed as a JSON action  -> good REASONING candidate
#   nojson    HTTP 200 but no usable JSON (often a reasoning model that burned the token budget)
#   reasoning / tools   from the provider's model listing, or inferred from the model name
#
# Usage:  ./check_openrouter.sh [--max N] [--providers openrouter,gemini] [--endpoints MODEL]
#   --max N         test at most N models per provider (default: all). OpenRouter is ALSO
#                   auto-capped so ~10 free requests stay available for the harness itself.
#   --providers L   comma list; default = every provider with a key
#   --endpoints M   print the per-provider health table for one OpenRouter model
#                   (uptime 5m/30m/1d, latency, throughput, output-cap) and exit — no tests
#   SCAN_TIMEOUT=30 per-request timeout in seconds
#
# OpenRouter models are annotated with live per-provider health (uptime last 5m/30m/1d,
# p50 latency/throughput, max_completion_tokens, non-zero status) from the Endpoints API:
#   GET /api/v1/models/{author}/{slug}/endpoints
# shown inline during the scan and next to each option in the pick menus.
# Chains: .env lines may also hold fallbacks, e.g.
#   HARNESS_REASONING_MODEL=gemini:gemini-2.5-flash|openrouter:deepseek/deepseek-r1:free
# Requires: curl, jq

set -uo pipefail

TIMEOUT="${SCAN_TIMEOUT:-30}"
MAX_TESTS=0
ONLY_PROVIDERS=""
usage() { sed -n '2,26p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }
DO_ENDPOINTS=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --max) MAX_TESTS="${2:-0}"; shift 2 ;;
    --providers) ONLY_PROVIDERS="${2:-}"; shift 2 ;;
    --endpoints) DO_ENDPOINTS="${2:-}"; [[ -z "$DO_ENDPOINTS" ]] && { echo "--endpoints needs a model id (e.g. cohere/north-mini-code:free)" >&2; exit 1; }; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown option: $1" >&2; usage; exit 1 ;;
  esac
done

if ! command -v jq &>/dev/null || ! command -v curl &>/dev/null; then
  echo "Error: curl and jq are required." >&2; exit 1
fi
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PTEST="$(mktemp)"; trap 'rm -f "$PTEST"' EXIT

# safe .env load: values may contain | / : etc — never eval them, only KEY names. Last duplicate wins.
if [[ -f "$SCRIPT_DIR/.env" ]]; then
  while IFS= read -r line; do
    line="${line%$'\r'}"                       # strip CRLF from Windows pastes
    line="${line#"${line%%[![:space:]]*}"}"    # ltrim
    case "$line" in ''|'#'*) continue ;; esac   # blank lines & comments
    line="${line#export }"
    k="${line%%=*}"; v="${line#*=}"
    if [[ ! "$k" =~ ^[A-Z_][A-Z0-9_]*$ ]]; then echo "  [.env] skipping line (bad name): ${k:0:30}" >&2; continue; fi
    v="${v%\"}"; v="${v#\"}"; v="${v%\'}"; v="${v#\'}"
    if [[ -z "$v" ]]; then echo "  [.env] WARNING: $k has an empty value (line ignored)" >&2; continue; fi
    export "$k=$v"
  done < "$SCRIPT_DIR/.env"
fi

# ---------- provider registry ----------
provider_has_key() {  # name
  case "$1" in
    openrouter) [[ -n "${OPENROUTER_API_KEY:-}" ]] ;;
    gemini)     [[ -n "${GOOGLE_API_KEY:-}" ]] ;;
    groq)       [[ -n "${GROQ_API_KEY:-}" ]] ;;
    cerebras)   [[ -n "${CEREBRAS_API_KEY:-}" ]] ;;
    github)     [[ -n "${GITHUB_TOKEN:-}" ]] ;;
    mistral)    [[ -n "${MISTRAL_API_KEY:-}" ]] ;;
    *) return 1 ;;
  esac
}
declare -A KEY_ENV=( [openrouter]=OPENROUTER_API_KEY [gemini]=GOOGLE_API_KEY [groq]=GROQ_API_KEY \
                     [cerebras]=CEREBRAS_API_KEY [github]=GITHUB_TOKEN [mistral]=MISTRAL_API_KEY )
# polite gap between live tests (seconds) so the scan itself doesn't trip per-minute limits
declare -A DELAYS=( [openrouter]=3.5 [gemini]=6.5 [groq]=2.2 [cerebras]=2.2 [github]=4.5 [mistral]=1.2 )

# "reasoning" can't be read from most listings: infer it from the model name
REASON_RE='(r1|reason|think|gpt-oss|qwq|magistral|gemini-2\.5|gemini-3|/o[134]-|/o[134]$)'

fetch_models() {  # provider -> emits "id<TAB>caps" lines
  local p="$1"
  case "$p" in
    openrouter)
      curl -s "https://openrouter.ai/api/v1/models" | jq -r '.data[]?
        | select(.id | endswith(":free"))
        | (.supported_parameters // []) as $sp
        | select(any($sp[]; . == "tools" or . == "reasoning" or . == "response_format" or . == "structured_outputs"))
        | [.id, ([ (if any($sp[]; . == "reasoning") then "reasoning" else empty end),
                   (if any($sp[]; . == "tools") then "tools" else empty end) ] | join(" "))] | @tsv' ;;
    gemini)
      curl -s "https://generativelanguage.googleapis.com/v1beta/models?key=${GOOGLE_API_KEY}" \
        | jq -r '.models[]?
          | select((.supportedGenerationMethods // []) | index("generateContent"))
          | select(.name | test("gemini"; "i"))
          | select(.name | test("embedding|aqa|imagen|veo|lyria|tts|live|native-audio|image"; "i") | not)
          | [.name | sub("^models/"; ""), ""] | @tsv' ;;
    groq)
      curl -s -H "Authorization: Bearer ${GROQ_API_KEY}" "https://api.groq.com/openai/v1/models" \
        | jq -r '.data[]? | select(.id | test("whisper|guard|tts|embed|transcribe"; "i") | not) | [.id, ""] | @tsv' ;;
    cerebras)
      curl -s -H "Authorization: Bearer ${CEREBRAS_API_KEY}" "https://api.cerebras.ai/v1/models" \
        | jq -r '.data[]? | select(.id | test("embed"; "i") | not) | [.id, ""] | @tsv' ;;
    github)
      # the chat endpoint wants the catalog "id" (e.g. openai/gpt-4.1), not the display name
      curl -s -H "Authorization: Bearer ${GITHUB_TOKEN}" "https://models.github.ai/catalog/models" \
        | jq -r '.[]? | select((.name // .id) | test("embed|whisper"; "i") | not) | [(.id // .name), ""] | @tsv' ;;
    mistral)
      curl -s -H "Authorization: Bearer ${MISTRAL_API_KEY}" "https://api.mistral.ai/v1/models" \
        | jq -r '.data[]? | select(.capabilities.chat == true)
          | select(.id | test("embed|ocr|moderation|transcribe"; "i") | not)
          | [.id, ([ (if (.capabilities.reasoning // false) then "reasoning" else empty end),
                     (if (.capabilities.function_calling // .capabilities.tools // false) then "tools" else empty end) ] | join(" "))] | @tsv' ;;
  esac
}

# ---------- live test one model ----------
TEST_SYS='You are the director of an agent harness. Reply with ONLY one JSON object and no other text: {"thought":"<=1 line","action":"done","summary":"<=1 line"}'
TEST_USER='Task: say hello. The task is trivial and already complete; declare it done.'
TEST_JSON=""   # set by test_model: yes | no
TEST_ERR=""    # set by test_model on failure

json_ok() {  # stdin: model text -> prints true/false (is it a JSON harness action?)
  jq -Rs 'gsub("<think>[\\s\\S]*?</think>"; "") | sub("\\A[^{]*"; "") | sub("[^}]*\\z"; "")
          | (try (fromjson | (type == "object") and (has("action") or has("tool"))) catch false)' 2>/dev/null
}

test_model() {  # provider, model -> 0 if the endpoint answered (sets TEST_JSON / TEST_ERR)
  local p="$1" m="$2" key url code body text attempt
  key="${!KEY_ENV[$p]}"   # indirect: KEY_ENV holds the VAR NAME, we need its value
  url="$(case "$p" in
    openrouter) echo https://openrouter.ai/api/v1/chat/completions ;;
    gemini)     echo https://generativelanguage.googleapis.com/v1beta/openai/chat/completions ;;
    groq)       echo https://api.groq.com/openai/v1/chat/completions ;;
    cerebras)   echo https://api.cerebras.ai/v1/chat/completions ;;
    github)     echo https://models.github.ai/inference/chat/completions ;;
    mistral)    echo https://api.mistral.ai/v1/chat/completions ;;
  esac)"
  body="$(jq -n --arg m "$m" --arg s "$TEST_SYS" --arg u "$TEST_USER" \
    '{model:$m, messages:[{role:"system",content:$s},{role:"user",content:$u}], max_tokens:400, temperature:0}')"
  TEST_JSON=""; TEST_ERR=""
  for attempt in 1 2; do
    : > "$PTEST"
    code=$(curl -s -o "$PTEST" -w "%{http_code}" --max-time "$TIMEOUT" \
      -H "Content-Type: application/json" -H "Authorization: Bearer $key" -d "$body" "$url")
    # a plain per-minute 429 deserves one polite retry; a per-DAY 429 never will succeed
    if [[ "$code" == "429" && $attempt -eq 1 ]] && ! grep -qiE 'per-day|per day|perday|\(tpd\)|\(rpd\)|byday|daily' "$PTEST"; then
      sleep 6; continue
    fi
    break
  done
  if [[ "$code" != "200" ]]; then
    TEST_ERR=$(jq -r '.error.message // .error.code // .message // "unknown"' "$PTEST" 2>/dev/null)
    [[ -z "$TEST_ERR" ]] && TEST_ERR="http $code"
    return 1
  fi
  if ! jq -e '.choices[0].message' "$PTEST" >/dev/null 2>&1; then   # 200 with an {"error":...} body
    TEST_ERR=$(jq -r '.error.message // "no choices in reply"' "$PTEST" 2>/dev/null)
    return 1
  fi
  text=$(jq -r '.choices[0].message
    | ((.content // "") | if type == "array" then (map(.text // "") | join("")) else . end) as $c
    | if ($c | length) > 0 then $c else (.reasoning // "") end' "$PTEST" 2>/dev/null)
  if [[ "$(printf '%s' "$text" | json_ok)" == "true" ]]; then TEST_JSON=yes; else TEST_JSON=no; fi
  return 0
}

# ---------- helpers ----------
or_remaining() {  # OpenRouter free requests left today (empty if unknown)
  curl -s --max-time 10 -H "Authorization: Bearer ${OPENROUTER_API_KEY}" https://openrouter.ai/api/v1/key \
    | jq -r '.data.free_model_daily_requests.remaining // empty' 2>/dev/null
}

# ---------- OpenRouter per-provider endpoint health (Endpoints API) ----------
# GET /api/v1/models/{author}/{slug}/endpoints — uptime_last_{5m,30m,1d}, p50 latency/
# throughput, max_completion_tokens (the HARD output cap the harness hits), status, quant.
# Used three ways: --endpoints MODEL prints a table; the scan prints one line per provider
# under each tested model; the pick menus annotate candidates with the best current uptime.
declare -A OR_EP_CACHE=()   # model id -> cached raw endpoints JSON (or "none")

or_ep_fetch() {  # model -> cached raw endpoints JSON on stdout (empty when unavailable)
  local m="$1" author slug resp bare
  [[ -n "${OR_EP_CACHE[$m]+set}" ]] || {
    if [[ -z "${OPENROUTER_API_KEY:-}" || "$m" != */* ]]; then
      OR_EP_CACHE[$m]="none"
    else
      author="${m%%/*}"; slug="${m#*/}"
      # the models listing uses "id:free" as the model id, but the endpoints path may want
      # the bare slug — try with :free first, then without.
      resp=$(curl -s --max-time 15 -H "Authorization: Bearer ${OPENROUTER_API_KEY}" \
        "https://openrouter.ai/api/v1/models/${author}/${slug}/endpoints")
      if ! printf '%s' "$resp" | jq -e '.data.endpoints | length > 0' >/dev/null 2>&1; then
        bare="${slug%:free}"
        if [[ "$bare" != "$slug" ]]; then
          resp=$(curl -s --max-time 15 -H "Authorization: Bearer ${OPENROUTER_API_KEY}" \
            "https://openrouter.ai/api/v1/models/${author}/${bare}/endpoints")
        fi
      fi
      if printf '%s' "$resp" | jq -e '.data.endpoints | length > 0' >/dev/null 2>&1; then
        OR_EP_CACHE[$m]="$resp"
      else
        OR_EP_CACHE[$m]="none"
      fi
    fi
  }
  [[ "${OR_EP_CACHE[$m]}" != none ]] && printf '%s' "${OR_EP_CACHE[$m]}"
}

or_ep_lines() {  # raw endpoints JSON on stdin -> one "Provider up5m …" line per provider (best uptime first)
  jq -r '
    .data.endpoints
    | map(select(.provider_name != null))
    | sort_by(-(.uptime_last_1d // 0))
    | .[:4]
    | map(
        "    " + (.provider_name // "?") +
        "  up5m " + (if .uptime_last_5m != null then ((.uptime_last_5m|floor|tostring) + "%") else "n/a" end) +
        "  30m " + (if .uptime_last_30m != null then ((.uptime_last_30m|floor|tostring) + "%") else "n/a" end) +
        "  1d " + (if .uptime_last_1d != null then ((.uptime_last_1d|floor|tostring) + "%") else "n/a" end) +
        " | p50 " + (if .latency_last_30m.p50 != null then ((.latency_last_30m.p50|floor|tostring) + "ms") else "n/a" end) +
        " | " + (if .throughput_last_30m.p50 != null then ((.throughput_last_30m.p50|floor|tostring) + " t/s") else "n/a" end) +
        " | max_out " + (if .max_completion_tokens != null then (.max_completion_tokens|tostring) else "?" end) +
        (if (.status // 0) != 0 then " | STATUS " + (.status|tostring) else "" end) +
        (if ((.max_completion_tokens // 99999) < 2048) then " | ⚠ SMALL OUTPUT CAP" else "" end)
      )
    | join("\n")'
}

or_ep_best() {  # raw endpoints JSON on stdin -> "up 5m/30m/1d · max_out N" of the best-uptime provider
  jq -r '
    .data.endpoints
    | max_by(.uptime_last_1d // 0)
    | "up 5m \(if .uptime_last_5m != null then (.uptime_last_5m|floor|tostring) + "%" else "n/a" end)" +
      " 30m \(if .uptime_last_30m != null then (.uptime_last_30m|floor|tostring) + "%" else "n/a" end)" +
      " 1d \(if .uptime_last_1d != null then (.uptime_last_1d|floor|tostring) + "%" else "n/a" end)" +
      " · max_out \(.max_completion_tokens // "?")"' 2>/dev/null
}

or_print_health() {  # model (without provider prefix) -> compact per-provider lines (used during scan)
  local ep; ep="$(or_ep_fetch "$1")" || return 0
  [[ -z "$ep" ]] && return 0
  printf '%s\n' "$ep" | or_ep_lines
}

# --endpoints MODEL: dump the health table for one model and exit (no tests, no .env writes)
if [[ -n "$DO_ENDPOINTS" ]]; then
  ep="$(or_ep_fetch "${DO_ENDPOINTS#openrouter:}")"
  if [[ -z "$ep" ]]; then
    echo "no endpoint data for ${DO_ENDPOINTS} (model id typo? not served? no key?)" >&2; exit 1
  fi
  echo "==================== OPENROUTER ENDPOINTS: ${DO_ENDPOINTS} ===================="
  printf '%s\n' "$ep" | jq -r '
      (["PROVIDER", "UP 5m", "UP 30m", "UP 1d", "P50 ms", "P50 t/s", "MAX_OUT", "STATUS", "QUANT"] | @tsv),
      (.data.endpoints | sort_by(-(.uptime_last_1d // 0))[]
        | [ .provider_name // "?",
            (if .uptime_last_5m != null then (.uptime_last_5m|floor|tostring) + "%" else "n/a" end),
            (if .uptime_last_30m != null then (.uptime_last_30m|floor|tostring) + "%" else "n/a" end),
            (if .uptime_last_1d != null then (.uptime_last_1d|floor|tostring) + "%" else "n/a" end),
            (if .latency_last_30m.p50 != null then (.latency_last_30m.p50|floor|tostring) else "n/a" end),
            (if .throughput_last_30m.p50 != null then (.throughput_last_30m.p50|floor|tostring) else "n/a" end),
            (.max_completion_tokens // "?" | tostring),
            (.status // 0 | tostring),
            (.quantization // "?") ]
        | @tsv)' | column -t -s $'\t'
  echo
  exit 0
fi

# ---------- scan ----------
declare -a WORKING=() WORKING_TAGS=() FAILED=()
PROVIDERS_ACTIVE=()
for p in openrouter gemini groq cerebras github mistral; do
  if [[ -n "$ONLY_PROVIDERS" && ",$ONLY_PROVIDERS," != *",$p,"* ]]; then continue; fi
  if provider_has_key "$p"; then
    PROVIDERS_ACTIVE+=("$p")
  else
    echo "— skip $p (no ${KEY_ENV[$p]:-KEY} in env/.env)"
  fi
done
echo
if [[ ${#PROVIDERS_ACTIVE[@]} -eq 0 ]]; then
  echo "Error: no provider API keys found. Add at least one to $SCRIPT_DIR/.env:" >&2
  echo "  OPENROUTER_API_KEY=... / GOOGLE_API_KEY=... / GROQ_API_KEY=..." >&2
  echo "  CEREBRAS_API_KEY=... / GITHUB_TOKEN=... / MISTRAL_API_KEY=..." >&2
  exit 1
fi
echo "Providers with keys: ${PROVIDERS_ACTIVE[*]}"
echo

for p in "${PROVIDERS_ACTIVE[@]}"; do
  echo "==================== $p ===================="
  LIST=$(fetch_models "$p") || LIST=""
  if [[ -z "$LIST" ]]; then
    echo "  (no models listed / listing failed)"; echo; continue
  fi
  n_models=$(printf '%s\n' "$LIST" | grep -c .)
  cap="$MAX_TESTS"
  if [[ "$p" == openrouter ]]; then
    rem="$(or_remaining)"
    if [[ "$rem" =~ ^[0-9]+$ ]]; then
      auto=$(( rem - 10 )); (( auto < 3 )) && auto=3
      if (( n_models > auto )) && (( cap == 0 || auto < cap )); then
        cap=$auto
        echo "  ($rem free requests left today: testing at most $cap of $n_models models so the harness keeps some quota; --max N overrides)"
      fi
    fi
  fi
  daily_skips=0; tested=0
  while IFS=$'\t' read -r m caps; do
    [[ -z "$m" ]] && continue
    if (( cap > 0 && tested >= cap )); then
      echo "  … test cap ($cap) reached — remaining $p models were NOT tested"; break
    fi
    [[ -z "$caps" || "$caps" != *reasoning* ]] && [[ "$m" =~ $REASON_RE ]] && caps="${caps:+$caps }reasoning"
    printf "  %-55s ... " "$m"
    tested=$((tested+1))
    if test_model "$p" "$m"; then
      if [[ "$TEST_JSON" == yes ]]; then tags="${caps:+$caps }json"; else tags="${caps:+$caps }nojson"; fi
      echo "OK [$tags]"
      WORKING+=("$p:$m"); WORKING_TAGS+=("$tags")
    else
      echo "FAIL (${TEST_ERR:-http error})"
      FAILED+=("$p:$m")
      # account-wide daily cap hit? every other test is a wasted request — bail out of this provider
      if [[ "$TEST_ERR" == *"free-models-per-day"* || "$TEST_ERR" == *"Rate limit exceeded"* || "$TEST_ERR" == *"per day"* ]]; then
        daily_skips=$((daily_skips+1))
        if (( daily_skips >= 2 )); then
          echo "  ⟳ $p is at its daily quota — skipping remaining $p tests (re-run after reset)"
          FAILED+=("$p:__DAILY_LIMIT__")
          break
        fi
      fi
    fi
    # live per-provider health under the test result — often explains WHY a test failed
    if [[ "$p" == openrouter ]]; then
      or_print_health "$m"
    fi
    sleep "${DELAYS[$p]:-2}"
  done <<< "$LIST"
  echo
done

# ---------- account limits (per provider, where an endpoint exists) ----------
echo "==================== ACCOUNT LIMITS ===================="
if provider_has_key openrouter; then
  LIMITS=$(curl -s -H "Authorization: Bearer ${OPENROUTER_API_KEY}" https://openrouter.ai/api/v1/key)
  echo "$LIMITS" | jq -r '"openrouter: usage today $\(.data.usage // 0) | free requests \(.data.free_model_daily_requests.remaining // "?")/\(.data.free_model_daily_requests.limit // "?") left today"' 2>/dev/null \
    || echo "openrouter: could not read /key"
  REM=$(echo "$LIMITS" | jq -r '.data.free_model_daily_requests.remaining // 999' 2>/dev/null)
  [[ "$REM" =~ ^[0-9]+$ ]] && (( REM < 10 )) && echo "⚠️  only $REM openrouter free-model requests left today"
fi
echo "gemini/groq/cerebras/github/mistral: per-minute and per-day quotas; exact live numbers come from 429 errors in the harness."
echo

echo "==================== TEST SUMMARY ===================="
echo "✅ WORKING (${#WORKING[@]}):"
for i in "${!WORKING[@]}"; do echo "   ${WORKING[$i]}  [${WORKING_TAGS[$i]}]"; done
echo
echo "❌ FAILED (${#FAILED[@]}):"
for m in "${FAILED[@]}"; do [[ "$m" == *":__DAILY_LIMIT__" ]] && continue; echo "   $m"; done
echo
echo "Tip: failures are often temporary (free-tier 429, endpoint rotation) — re-run later."
echo

# ---------- interactive selection -> .env ----------
get_env_var() {  # last occurrence wins (same rule as the loader)
  awk -F= -v k="$1" '$1 == k {v = substr($0, index($0, "=") + 1)} END {print v}' "$SCRIPT_DIR/.env" 2>/dev/null
}
set_env_var() {  # KEY VALUE — safe for | & \ / in values (no sed)
  local envfile="$SCRIPT_DIR/.env" k="$1" tmp
  touch "$envfile"
  if grep -qE "^${k}=" "$envfile"; then
    tmp="$(mktemp)"
    NEWVAL="$2" awk -v k="$k" 'BEGIN {n = length(k) + 1} substr($0, 1, n) == k "=" {print k "=" ENVIRON["NEWVAL"]; next} {print}' \
      "$envfile" > "$tmp" && cat "$tmp" > "$envfile"
    rm -f "$tmp"
  else
    [[ -s "$envfile" && -n "$(tail -c1 "$envfile")" ]] && echo >> "$envfile"   # file lacked a trailing newline
    printf '%s=%s\n' "$k" "$2" >> "$envfile"
  fi
  chmod 600 "$envfile" 2>/dev/null || true
}
# save_env_chain VAR PICKED — if the old value was a chain (a|b|c), re-attach the
# non-picked tail after the new head so fallbacks survive a re-pick.
save_env_chain() {
  local var="$1" picked="$2" old tail part
  old=$(get_env_var "$var" 2>/dev/null || true)
  if [[ "$old" == *\|* && -n "$picked" ]]; then
    tail=""
    IFS='|' read -ra parts <<< "$old"
    for part in "${parts[@]}"; do
      [[ "$part" == "$picked" || -z "$part" ]] && continue
      tail="${tail:+$tail|}$part"
    done
    if [[ -n "$tail" ]]; then picked="$picked|$tail"; echo "  (preserving fallback chain: $picked)"; fi
  fi
  set_env_var "$var" "$picked"
}

PICKED=""
# append " (best: up …)" to openrouter candidates in the pick menus (uses the cached fetch)
pick_note() {  # provider:model -> annotation or nothing
  local m="${1#openrouter:}" ep best
  [[ "$1" == openrouter:* ]] || return 0
  ep="$(or_ep_fetch "$m")" || return 0
  best="$(printf '%s' "$ep" | or_ep_best)" || return 0
  [[ -n "$best" ]] && printf ' (best: %s)' "$best"
}

prompt_pick() {
  local role="$1" want="$2"   # want: json | any
  echo "===================================================="
  echo "Picking: $role"
  local -a options=()
  local i m tags
  for i in "${!WORKING[@]}"; do
    m="${WORKING[$i]}"; tags="${WORKING_TAGS[$i]}"
    [[ "$want" == json && " $tags " != *" json "* ]] && continue
    printf "  %2d) %-60s[%s]%s\n" "$(( ${#options[@]} + 1 ))" "$m" "$tags" "$(pick_note "$m")"
    options+=("$m")
  done
  if [[ ${#options[@]} -eq 0 && "$want" == json ]]; then
    echo "  (no model returned clean JSON — showing every working model; JSON-reliable models matter most for the director)"
    for i in "${!WORKING[@]}"; do
      printf "  %2d) %-60s[%s]%s\n" "$(( ${#options[@]} + 1 ))" "${WORKING[$i]}" "${WORKING_TAGS[$i]}" "$(pick_note "${WORKING[$i]}")"
      options+=("${WORKING[$i]}")
    done
  fi
  [[ ${#options[@]} -eq 0 ]] && { echo "  (no models match — skipping)"; return 1; }
  local choice
  while true; do
    read -rp "  Number for $role (or provider:model, or Enter to skip): " choice || return 1
    [[ -z "$choice" ]] && return 1
    if [[ "$choice" =~ ^[0-9]+$ ]] && (( choice >= 1 && choice <= ${#options[@]} )); then
      PICKED="${options[$((choice-1))]}"; return 0
    fi
    if [[ " ${WORKING[*]} " == *" $choice "* ]]; then PICKED="$choice"; return 0; fi
    echo "  '$choice' not in working list."
  done
}

echo "==================== MODEL SELECTION ===================="
echo "Writes provider:model into $SCRIPT_DIR/.env. Enter to skip keeps existing."
echo
if prompt_pick "REASONING (the director — needs reliable JSON)" json; then
  save_env_chain HARNESS_REASONING_MODEL "$PICKED"; echo "  -> HARNESS_REASONING_MODEL=$PICKED"
fi
if prompt_pick "CODER (code generation)" any; then
  save_env_chain HARNESS_CODER_MODEL "$PICKED"; echo "  -> HARNESS_CODER_MODEL=$PICKED"
fi
if prompt_pick "CONDENSE (cheap summaries; runs often)" any; then
  save_env_chain HARNESS_CONDENSE_MODEL "$PICKED"; echo "  -> HARNESS_CONDENSE_MODEL=$PICKED"
fi
echo
echo "Optional — fallback chains (append after the pick, separated by |):"
echo "  HARNESS_REASONING_MODEL=gemini:gemini-2.5-flash|openrouter:deepseek/deepseek-r1:free"
echo
echo "Done. Current .env model lines:"
grep -E '^HARNESS_.*_MODEL=' "$SCRIPT_DIR/.env" 2>/dev/null || echo "  (none set)"
