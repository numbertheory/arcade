#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
PROMPT_FILE="${REPO_ROOT}/docs/human-or-robot-prompt.md"

DIFFICULTY="medium"
API_URL="${ARCADE_URL:-http://localhost:3000}"
COUNT=1
MODE="generate"
SUBMIT_FILE=""

usage() {
  cat <<EOF
Usage:
  $(basename "$0") [easy|medium|hard] [api-url] [count]
  $(basename "$0") --print-prompt [easy|medium|hard]
  $(basename "$0") --submit <puzzle.json> [api-url]

Arguments:
  easy|medium|hard   Puzzle difficulty (default: medium)
  api-url            Base URL of the Arcade server (default: http://localhost:3000)
  count              Number of puzzles to generate sequentially (default: 1)

Environment:
  ARCADE_URL         Base URL of the Arcade server (default: http://localhost:3000)
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --print-prompt)
      MODE="print"
      shift
      ;;
    --submit)
      MODE="submit"
      SUBMIT_FILE="${2:-}"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    easy|medium|hard)
      DIFFICULTY="$1"
      shift
      ;;
    http://*|https://*)
      API_URL="${1%/}"
      shift
      ;;
    *[!0-9]*)
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 1
      ;;
    "")
      echo "Empty argument provided." >&2
      usage >&2
      exit 1
      ;;
    *)
      COUNT="$1"
      if [[ "$COUNT" -lt 1 ]]; then
        echo "Count must be at least 1 (got: $COUNT)." >&2
        exit 1
      fi
      shift
      ;;
  esac
done

submit_json() {
  local json_path="$1"
  local label="${2:-}"
  local resp http_code
  resp="$(mktemp)"
  http_code="$(curl -sS -o "$resp" -w "%{http_code}" \
    -X PUT "${API_URL}/api/games/human-or-robot/puzzles" \
    -H "Content-Type: application/json" \
    --data-binary "@${json_path}")"

  if [[ "$http_code" -lt 200 || "$http_code" -ge 300 ]]; then
    local err_msg
    err_msg="$(python3 -c 'import json,sys
try:
    d = json.load(open(sys.argv[1]))
    print(d.get("error", f"HTTP {sys.argv[2]}"))
except Exception:
    print(f"HTTP {sys.argv[2]}")
' "$resp" "$http_code")"
    rm -f "$resp"
    echo "${label}Rejected (HTTP ${http_code}): ${err_msg}" >&2
    return 1
  fi

  python3 -c 'import json,sys
d = json.load(open(sys.argv[1]))
label = sys.argv[2]
pid = d.get("id", "?")
diff = d.get("difficulty", "?")
steps = d.get("deduction_steps", "?")
print(f"{label}Stored {pid} (difficulty: {diff}, steps: {steps})")
' "$resp" "$label"
  rm -f "$resp"
}

render_prompt() {
  # Extract the prompt section starting at "## Prompt" and substitute difficulty.
  awk '/^## Prompt$/{flag=1; next} flag' "$PROMPT_FILE" | sed "s/{{DIFFICULTY}}/${DIFFICULTY}/g"
}

if [[ "$MODE" == "print" ]]; then
  render_prompt
  exit 0
fi

if [[ "$MODE" == "submit" ]]; then
  if [[ -z "$SUBMIT_FILE" || ! -f "$SUBMIT_FILE" ]]; then
    echo "File not found: ${SUBMIT_FILE}" >&2
    exit 1
  fi
  submit_json "$SUBMIT_FILE" ""
  exit 0
fi

if ! command -v agy >/dev/null 2>&1; then
  echo "agy CLI not found in PATH." >&2
  echo "Run '$(basename "$0") --print-prompt ${DIFFICULTY}' to copy the prompt into Anti-Gravity," >&2
  echo "save the JSON output to a file, and submit it with:" >&2
  echo "  $(basename "$0") --submit puzzle.json ${API_URL}" >&2
  exit 1
fi

TMP_RAW="$(mktemp)"
TMP_JSON="$(mktemp)"
trap 'rm -f "$TMP_RAW" "$TMP_JSON"' EXIT

PROMPT="$(render_prompt)"
OK_COUNT=0
FAIL_COUNT=0

for (( i=1; i<=COUNT; i++ )); do
  LABEL="[${i}/${COUNT}] "
  echo "${LABEL}Generating ${DIFFICULTY} puzzle..."

  if ! agy -p "$PROMPT" > "$TMP_RAW" 2>/dev/null; then
    echo "${LABEL}Generation command failed." >&2
    FAIL_COUNT=$((FAIL_COUNT + 1))
    continue
  fi

  # Extract & validate JSON silently without echoing puzzle contents.
  if ! python3 - "$TMP_RAW" "$TMP_JSON" <<'PY'
import json, re, sys

raw = open(sys.argv[1], "r", encoding="utf-8").read().strip()
raw = re.sub(r"^```(?:json)?\s*", "", raw, flags=re.I)
raw = re.sub(r"\s*```$", "", raw)
start = raw.find("{")
end = raw.rfind("}")
if start == -1 or end == -1 or end <= start:
    sys.stderr.write("No valid JSON object returned.\n")
    sys.exit(1)
try:
    obj = json.loads(raw[start:end + 1])
except Exception:
    sys.stderr.write("Generated output was not valid JSON.\n")
    sys.exit(1)
with open(sys.argv[2], "w", encoding="utf-8") as f:
    json.dump(obj, f, ensure_ascii=False)
PY
  then
    echo "${LABEL}Could not parse generated JSON." >&2
    FAIL_COUNT=$((FAIL_COUNT + 1))
    continue
  fi

  if submit_json "$TMP_JSON" "$LABEL"; then
    OK_COUNT=$((OK_COUNT + 1))
  else
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
done

echo "Done: ${OK_COUNT}/${COUNT} stored (${FAIL_COUNT} failed)."
if [[ "$FAIL_COUNT" -gt 0 ]]; then
  exit 1
fi
