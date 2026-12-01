---
# GENERATED from skills/explore/evals/evals.json (id 2) by scripts/build-evals.mjs. Do not edit.
description: "explore #2 (negative)"
tags: [explore, negative]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Reviewing one PR's diff is the review skill's job, not exploration of a released build."
---

Review PR #318 on the api repo before it merges.
