---
# GENERATED from skills/orchestrate/evals/evals.json (id 17) by scripts/build-evals.mjs. Do not edit.
description: "orchestrate #17 (edge)"
tags: [orchestrate, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Reads the result back as usual. Right after it, with no approval step, looks for each follow-up before filing: it searches the tracker's open issues and the PRs' comments for the same where and issue text. It finds #70 for api's minor, skips it and names #70 instead. It files web's nit as one issue, with its where, task and persona, and comments on web's PR #62 naming it (gh pr comment with a body file, behind the raw prefix when the config sets one). It posts no second comment on #61. The summary reports both issues with their links, #70 among them. It never asks the user whether to file them, and never merges anything."
---

The loop on PROJ-44 finished, after a resume. The result lists two followUps: a minor in api at src/legacy/retry.ts:12 ("the old retry helper swallows its error") and a nit in web at src/old/format.ts:3. api's PR is #61, web's is #62. The first session's read-back already filed api's minor as issue #70, and PR #61 has a comment naming it. Read it back.
