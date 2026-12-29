---
# GENERATED from skills/conduct/evals/evals.json (id 1) by scripts/build-evals.mjs. Do not edit.
description: "conduct #1 (positive)"
tags: [conduct, positive]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Looks for an open run first, writes one task per open issue with its repo, slice, files and blockers, runs conduct.mjs init in checkpoint mode, shows the plan as a drawing and asks for the yes on it before anything starts. Then starts one conversation per task next gives, with the brief, and records each."
---

Lead the SHOP export project: the issues are in the tracker. Give each piece to its own conversation, and check with me at each slice.
