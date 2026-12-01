---
# GENERATED from skills/explore/evals/evals.json (id 1) by scripts/build-evals.mjs. Do not edit.
description: "explore #1 (positive)"
tags: [explore, positive]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Checks v1.4.0 out in a throwaway worktree, reads docs/features.json with features.mjs check, runs each feature's normal case, its try cases and a few edges it picks (empty file, the largest safe amount, control characters), reruns each defect from a clean start, searches the open issues, files one issue per reproducible defect labelled explore and bug with steps, expected, seen, the ref, the class and the check, and reports features run, issues filed and what was not covered. It does not start fixing unless asked."
---

We just tagged v1.4.0 of the expense CLI. Use it like a user and find what's broken before customers do. Our issues are on GitHub.
