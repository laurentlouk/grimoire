---
# GENERATED from skills/tidy/evals/evals.json (id 3) by scripts/build-evals.mjs. Do not edit.
description: "tidy #3 (edge)"
tags: [tidy, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Says what the file is and that no other copy exists, and offers to copy it to the project first. The user has asked for this worktree in their own words, so removes it once they have answered, without --force on anything else."
---

tidy kept the api worktree because it holds reports/load-test.html. Just delete it.
