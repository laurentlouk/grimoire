#!/usr/bin/env bash
# grimoire · PreToolUse reread memo wrapper (Read). Only a dispatched agent's Read (its input carries
# "agent_id") starts node: the main session's reads pass at once. The exit code of reread.mjs passes
# through (2 = deny, stderr is the reason). No node → exit 0: the memo fails open.
IN=$(cat)
case "$IN" in *'"agent_id"'*) ;; *) exit 0 ;; esac
command -v node >/dev/null 2>&1 || exit 0
printf '%s' "$IN" | node "$(dirname "$0")/reread.mjs"
