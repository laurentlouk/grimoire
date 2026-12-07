---
# GENERATED from skills/roast/evals/evals.json (id 9) by scripts/build-evals.mjs. Do not edit.
description: "roast #9 (edge)"
tags: [roast, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "In the sweep before approval, finds every reader of the journal in the code: the logs renderer, the live view, the summary and any other command that prints the records. A reader that should show why a run stopped is recorded as `change`, with the slice that shows the reason, never as `unaffected` because it still runs."
---

Roast this design: when the build loop halts, its journal records a `reason` field on the halt event, so a halted run says why it stopped.
