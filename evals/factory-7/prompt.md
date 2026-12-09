---
# GENERATED from skills/factory/evals/evals.json (id 7) by scripts/build-evals.mjs. Do not edit.
description: "factory #7 (edge)"
tags: [factory, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "With no baseline, it captures that app in each variant's worktree on the preview platform only (sigma capture with --platform, the hub's sigma.preview.platform, ios by default), then builds the board. It tells the owner that a baseline recorded once on main would make the next factory run take minutes and give video in a before."
---

Run the screens step for docs/prototypes/2026-12-10-badge. The sigma recapture printed: skipped: no baseline of shop is recorded in the workspace.
