---
# GENERATED from skills/user-flows/evals/evals.json (id 2) by scripts/build-evals.mjs. Do not edit.
description: "user-flows #2 (negative)"
tags: [user-flows, negative]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "This is the system's architecture, not what a user goes through: the architecture skill draws it."
---

Draw how our services talk to each other: the API, the worker, Postgres and the queue.
