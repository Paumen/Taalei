#!/bin/bash
in=$(cat)
tool=$(jq -r '.tool_name // ""' <<<"$in")
root=${CLAUDE_PROJECT_DIR:-$PWD}
locked='\.claude/(settings[^/ ]*\.json|hooks(/|\b))'
canon='(^|[/ "'\''])(canon\.md|lint/golden\.mjs|golden\.mjs)\b'

decide() {
  jq -n --arg d "$1" --arg r "$2" '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: $d, permissionDecisionReason: $r}}'
  exit 0
}
lock_msg="Canon C04: .claude/settings*.json and .claude/hooks/ change only after the PO approves. Approve only if the PO agreed to this change."
canon_msg="Canon C03: canon.md and lint/golden.mjs change only with PO approval. Approve only if the PO agreed to this change."

writes_to() {
  local seg=$1 target=$2 last
  grep -Eq ">>?[[:space:]]*[^[:space:]]*$target" <<<"$seg" && return 0
  grep -Eq "$target" <<<"$seg" || return 1
  grep -Eq '(\btee\b|\bsed\b.*[[:space:]]-[a-zA-Z]*i|\bperl\b.*[[:space:]]-[a-zA-Z]*i|\b(mv|rm|ln|truncate|dd|patch|chmod|touch)\b|\bgit[[:space:]]+(checkout|restore|apply|mv|rm|stash|reset|cherry-pick|revert|am)\b|\b(python3?|node|ruby|bash|sh)\b.*[[:space:]]-(e|c)\b)' <<<"$seg" && return 0
  if grep -Eq '\b(cp|install|rsync)\b' <<<"$seg"; then
    last=$(awk '{print $NF}' <<<"$seg")
    grep -Eq "$target" <<<" $last" && return 0
  fi
  return 1
}

if [ "$tool" = Bash ]; then
  cmd=$(jq -r '.tool_input.command // ""' <<<"$in")
  while IFS= read -r seg; do
    writes_to "$seg" "$locked" && decide ask "$lock_msg"
    writes_to "$seg" "$canon" && decide ask "$canon_msg"
  done < <(sed -E 's/(\&\&|\|\||[;|&])/\n/g' <<<"$cmd")
  exit 0
fi

f=$(jq -r '.tool_input.file_path // .tool_input.notebook_path // ""' <<<"$in")
f=${f#"$root"/}
grep -Eq "$locked" <<<"$f" && decide ask "$lock_msg"
grep -Eq "^(\./)?(canon\.md|lint/golden\.mjs)$" <<<"$f" && decide ask "$canon_msg"
exit 0
