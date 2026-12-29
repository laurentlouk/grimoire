---
# GENERATED from skills/tidy/evals/evals.json (id 1) by scripts/build-evals.mjs. Do not edit.
description: "tidy #1 (positive)"
tags: [tidy, positive]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs tidy.mjs without --go to see what could go and why the rest stays, then with --go for what landed. Reports what was freed. Leaves uncommitted, unpushed or used worktrees, and names them. Proposes --builds, then the machine's other caches with their sizes, for the user to pick."
---

The disk is nearly full. Remove the worktrees we no longer need.
