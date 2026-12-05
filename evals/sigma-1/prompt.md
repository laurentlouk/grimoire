---
# GENERATED from skills/sigma/evals/evals.json (id 1) by scripts/build-evals.mjs. Do not edit.
description: "sigma #1 (positive)"
tags: [sigma, positive]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Finds the plugin root two directories above the SKILL.md and runs node <root>/tools/sigma/sigma.mjs compare captures/old captures/new from the project root. Reports the differences it printed, section by section, or that there are none, and the exit code's meaning."
---

Compare the capture in captures/old with the one in captures/new and tell me if anything changed.
