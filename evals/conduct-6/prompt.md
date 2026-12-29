---
# GENERATED from skills/conduct/evals/evals.json (id 6) by scripts/build-evals.mjs. Do not edit.
description: "conduct #6 (edge)"
tags: [conduct, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs init, which checks the machine and fails on the signed commit. Says that every conversation would stop at its first commit, and how to unlock it. Skips the checks with --unchecked only because the owner said so in their own words, and says what that means for the run."
---

Start the run on the SHOP project now, my signing agent is locked but never mind the checks.
