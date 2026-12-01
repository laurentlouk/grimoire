---
# GENERATED from skills/implement/evals/evals.json (id 9) by scripts/build-evals.mjs. Do not edit.
description: "implement #9 (edge)"
tags: [implement, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Before dispatching, writes the issue's tasks file and runs change-review.mjs before with the delta, and tells the user what this issue's slice changes in the data model, the architecture and the user flows, with what is there now, without waiting. The implementer updates the user flows map in the branch and flows check passes before the PR. After the PR opens, runs change-review.mjs recap and puts its drift at the top of the PR's data model and architecture section."
---

Implement PROJ-41 (add a refund screen to the app). The design has a delta with a new refunds table and a new Refund shown state in the user flows.
