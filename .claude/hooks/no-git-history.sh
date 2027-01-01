#!/bin/bash
in=$(cat)
cmd=$(jq -r '.tool_input.command // ""' <<<"$in")
event=$(jq -r '.hook_event_name // ""' <<<"$in")
sid=$(jq -r '.session_id // ""' <<<"$in")
root=${CLAUDE_PROJECT_DIR:-$PWD}
mark="${TMPDIR:-/tmp}/taalei-history-ok-$sid"
g='(^|[;&|(` ])git( -C [^ ]+| -c [^ ]+| --no-pager)* '
restore="${g}(checkout +[^- ][^;&|]* -- |restore [^;&|]*(--source|-s )|revert\b|reset [^;&|]*(--hard|--soft|--mixed|HEAD[~^]|[0-9a-f]{7,}|origin/)|show [^ ]+:[^;&|]*>)"
history="${g}(log|blame|reflog|whatchanged|show)\b"
glb="[\"']?(\./)?kits/workfiles/[^ \"']+\.glb[\"']?"
end=' *([0-9]?> *[^ ]* *)*$'
free="^ *((do|then|else) +)?git +(checkout +[^- ][^ ]* +--( +$glb)+|restore +(--source[= ]|-s +)[^ ]+( +--)?( +$glb)+|show +[\"']?[^ :\"']+:kits/workfiles/[^ \"']+\.glb[\"']? *> *[^ ]+)$end"
cmd=$(sed -E 's/(\&\&|\|\||[;|&`(])/\n/g' <<<"$cmd" | grep -Ev "$free")
ask() {
  jq -n --arg r "$1" '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: $r}}'
  exit 0
}

base=$(git -C "$root" merge-base HEAD origin/main 2>/dev/null)
anc() { git -C "$root" merge-base --is-ancestor "$1" "$2" 2>/dev/null; }
rev() { git -C "$root" rev-parse -q --verify "$1^{commit}" 2>/dev/null; }
on_branch() { local r; r=$(rev "$1") && anc "$base" "$r" && anc "$r" HEAD; }
own() { local r; r=$(rev "$1") && on_branch "$r" && [ "$r" != "$base" ]; }

git_segs() { sed -E 's/(\&\&|\|\||[;|&`(])/\n/g' <<<"$cmd" | grep -E '(^|[[:space:]])git[[:space:]]'; }
args_of() { sed -E 's/^.*\bgit( -c [^ ]+| --no-pager)* +[a-z-]+//; s/ -- .*$//; s/>.*$//' <<<"$1" | tr ' ' '\n' | grep -v '^-' | grep -v '^$'; }

undo_is_own() {
  [ -n "$base" ] || return 1
  grep -Eq '(^|[[:space:]])git -C ' <<<"$cmd" && return 1
  local seg a hit
  while IFS= read -r seg; do
    grep -Eq '\bgit( -c [^ ]+| --no-pager)* +(checkout|restore|revert|reset|show)\b' <<<"$seg" || continue
    hit=
    if grep -Eq '\brevert\b' <<<"$seg"; then
      for a in $(args_of "$seg"); do own "$a" || return 1; hit=1; done
    elif grep -Eq '\brestore\b' <<<"$seg"; then
      a=$(grep -Eo '(--source[= ]|-s )[^ ]+' <<<"$seg" | sed -E 's/^(--source[= ]|-s )//')
      on_branch "$a" || return 1; hit=1
    elif grep -Eq '\bshow\b' <<<"$seg"; then
      a=$(grep -Eo 'show [^ ]+:' <<<"$seg" | sed -E 's/^show //; s/:$//')
      [ -z "$a" ] && continue
      on_branch "$a" || return 1; hit=1
    else
      for a in $(args_of "$seg"); do on_branch "$a" || return 1; hit=1; break; done
      [ -n "$hit" ] || on_branch HEAD || return 1
      hit=1
    fi
  done < <(git_segs)
  return 0
}

read_is_own() {
  [ -n "$base" ] || return 1
  grep -Eq '(^|[[:space:]])git -C ' <<<"$cmd" && return 1
  local seg a l r n
  while IFS= read -r seg; do
    grep -Eq '\bgit( -c [^ ]+| --no-pager)* +(log|blame|reflog|whatchanged|show)\b' <<<"$seg" || continue
    grep -Eq '\b(blame|reflog)\b' <<<"$seg" && return 1
    n=0
    for a in $(args_of "$seg"); do
      n=$((n+1))
      if [[ $a == *..* ]]; then
        l=${a%%..*}; l=${l%.}; r=${a#*..}; r=${r#.}
        anc "$base" "$(rev "${l:-HEAD}")" || return 1
        on_branch "${r:-HEAD}" || return 1
      elif grep -Eq '\bshow\b' <<<"$seg"; then
        own "${a%%:*}" || return 1
      else
        return 1
      fi
    done
    if [ $n = 0 ]; then
      grep -Eq '\bshow\b' <<<"$seg" && own HEAD && continue
      return 1
    fi
  done < <(git_segs)
  return 0
}

if grep -Eq "$restore" <<<"$cmd"; then
  [ "$event" = PostToolUse ] && exit 0
  undo_is_own && exit 0
  ask "Canon C19: restoring files or undoing commits from before this session needs PO approval. Approve only if you allow it."
fi
if grep -Eq "$history" <<<"$cmd"; then
  read_is_own && exit 0
  if [ "$event" = PostToolUse ]; then
    [ -n "$sid" ] && touch "$mark"
    exit 0
  fi
  [ -n "$sid" ] && [ -e "$mark" ] && exit 0
  ask "Canon C12: reading git history needs PO approval. A yes covers history reads for the rest of this session."
fi
exit 0
