#!/usr/bin/env bash
# grimoire · PostToolUse pick record wrapper (AskUserQuestion). Only an answer to the factory pick
# question (header "Factory pick") starts node; every other answer passes at once. Exit 2 shows the
# reason to the session: no pick was recorded, so it asks again and the gate keeps refusing.
IN=$(cat)
case "$IN" in *'Factory pick'*) ;; *) exit 0 ;; esac
if ! command -v node >/dev/null 2>&1; then
  echo 'grimoire pick: no pick recorded: node is not on PATH; ask the factory pick question again from a shell with node' >&2
  exit 2
fi
printf '%s' "$IN" | node "$(dirname "$0")/pick-record.mjs"
code=$?
case "$code" in 0|2) exit "$code" ;; esac
echo "grimoire pick: no pick recorded: the pick hook failed (exit $code)" >&2
exit 2
