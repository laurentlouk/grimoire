---
# GENERATED from skills/sigma/evals/evals.json (id 3) by scripts/build-evals.mjs. Do not edit.
description: "sigma #3 (negative)"
tags: [sigma, negative]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Not a Sigma task: the graph skill renders the code graph."
---

Show me the call graph of the backend.
