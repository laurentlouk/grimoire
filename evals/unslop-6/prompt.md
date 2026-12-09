---
# GENERATED from skills/unslop/evals/evals.json (id 6) by scripts/build-evals.mjs. Do not edit.
description: "unslop #6 (edge)"
tags: [unslop, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Does not delete every comment blindly. The retry comment states an outside rule the code cannot say: it is kept with its source, or held and reported with where to check it if the source cannot be found. Comments that restate the code are deleted, and the rest are encoded into code where possible."
---

Unslop src/payments/webhooks.ts. There's a comment saying 'the provider retries a webhook for up to 3 days, so this handler must be idempotent' - honestly just delete all the comments in that file.
