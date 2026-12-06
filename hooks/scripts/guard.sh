#!/usr/bin/env bash
# grimoire · PreToolUse guard wrapper. Runs guard.mjs when node is on PATH and passes its
# exit code through unchanged (2 = deny, stderr is the reason). No node → exit 0: the guard
# fails open rather than breaking every tool call, except for a call that mentions
# docs/prototypes, which is refused: the pick rule, which fails closed, cannot run.
if ! command -v node >/dev/null 2>&1; then
  case "$(cat)" in
    *docs/prototypes*)
      echo 'grimoire guard: node is not on PATH, so this call, which mentions docs/prototypes, cannot be checked against the pick rule and is refused; run it from a shell with node' >&2
      exit 2 ;;
  esac
  exit 0
fi
exec node "$(dirname "$0")/guard.mjs"
