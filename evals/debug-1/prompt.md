---
# GENERATED from skills/debug/evals/evals.json (id 1) by scripts/build-evals.mjs. Do not edit.
description: "debug #1 (positive)"
tags: [debug, positive]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Writes down the symptom, reproduces it with the smallest failing command or test, narrows it (git bisect between the last good and the release, or halving the cart), states the root cause in one sentence with its path:line, writes a regression test that fails for that reason (tdd), fixes only the cause, searches for the same rounding pattern elsewhere, and reports in the debug format."
---

The checkout total is off by a cent for some carts since last week's release. Find out why and fix it.
