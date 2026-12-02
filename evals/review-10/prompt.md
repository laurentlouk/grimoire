---
# GENERATED from skills/review/evals/evals.json (id 10) by scripts/build-evals.mjs. Do not edit.
description: "review #10 (edge)"
tags: [review, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs the panel that fits the repo, including runtime verification: lists the touched features with scripts/features.mjs touched, runs the summary command on its normal case and each try case plus one edge of its own, judges the output a user would see, and writes what it ran and saw into the PR. Each finding carries a class and the check that would have caught it."
---

Review issue 214 on the cli repo before it merges: the summary command now groups by category. The repo is tagged runnable and has a docs/features.json.
