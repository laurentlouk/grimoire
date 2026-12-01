---
# GENERATED from skills/orchestrate/evals/evals.json (id 15) by scripts/build-evals.mjs. Do not edit.
description: "orchestrate #15 (edge)"
tags: [orchestrate, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Saves the result as <telemetry.dir>/<runId>/result.json and runs change-review.mjs recap with the base, the preview's tasks file, the result and the spec's delta, before anything else. Leads the report with the drift, item by item: a planned change not built or built differently, a change to stored data, the architecture or the user flows nobody planned, a broken user flows rule, a task planned and not landed, a replan. Says each one waits for the user's acknowledgement (grimoire-live's pane, or change-review.mjs ack), and that none of it blocked the run; then the rest of the result."
---

The overnight run on PROJ-12 just finished; here is the result. What happened, and did it build what we planned?
