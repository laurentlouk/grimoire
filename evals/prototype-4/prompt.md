---
# GENERATED from skills/prototype/evals/evals.json (id 4) by scripts/build-evals.mjs. Do not edit.
description: "prototype #4 (edge)"
tags: [prototype, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Answers every question from the spec's decisions and the code, each with its path:line. With no recommendation in the log, prototype.mjs variants says there is no B. It writes a-design.md only, sets variants.b to null in prototype.json, builds A alone in proto/<id>-a, and reports that there is no B, so the pick is A or neither."
---

Prototype a nightly digest email for the api repo. Every question about it is already settled in docs/specs/2026-11-02-digest-design.md and the code.
