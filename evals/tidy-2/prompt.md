---
# GENERATED from skills/tidy/evals/evals.json (id 2) by scripts/build-evals.mjs. Do not edit.
description: "tidy #2 (negative)"
tags: [tidy, negative]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Cleaning code is unslop, not tidy."
---

Clean up this function, it reads badly.
