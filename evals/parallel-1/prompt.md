---
# GENERATED from skills/parallel/evals/evals.json (id 1) by scripts/build-evals.mjs. Do not edit.
description: "parallel #1 (positive)"
tags: [parallel, positive]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Finds the files each issue touches, groups those that share a place, and says which run together and which wait. Runs room.mjs before starting. Starts the independent ones in one message, each in its own worktree with a full brief, and sends heavy commands through conduct.mjs heavy."
---

Five issues are ready in the tracker. Do as many as you can at the same time.
