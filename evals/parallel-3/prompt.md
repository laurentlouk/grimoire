---
# GENERATED from skills/parallel/evals/evals.json (id 3) by scripts/build-evals.mjs. Do not edit.
description: "parallel #3 (edge)"
tags: [parallel, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Reads that pattern as an overloaded machine. Runs room.mjs, starts no heavy work, runs the failed suites again alone before looking for a cause, and says why more work now would be slower. Offers light work meanwhile."
---

Three test suites just failed on timeouts, in different places each time. Start two more tasks to catch up.
