#!/usr/bin/env bash
# grimoire · PreToolUse pick gate wrapper (Workflow). Runs pick-gate.mjs and passes its exit code
# through (2 = refuse, stderr is the reason). It fails closed: with no node, or when node fails, a
# launch that names a spec or a prototype is refused; any other launch passes.
IN=$(cat)
held() { case "$IN" in *specPath*|*docs/prototypes/*|*grimoire:prototype*) return 0 ;; esac; return 1; }
if ! command -v node >/dev/null 2>&1; then
  held || exit 0
  echo 'grimoire pick gate: node is not on PATH, so the pick for this launch cannot be checked; launch it from a shell with node' >&2
  exit 2
fi
printf '%s' "$IN" | node "$(dirname "$0")/pick-gate.mjs"
code=$?
case "$code" in 0|2) exit "$code" ;; esac
held || exit 0
echo "grimoire pick gate: the gate failed (exit $code), so this launch is refused" >&2
exit 2
