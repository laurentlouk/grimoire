---
# GENERATED from skills/sigma/evals/evals.json (id 14) by scripts/build-evals.mjs. Do not edit.
description: "sigma #14 (edge)"
tags: [sigma, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Before the work's commands start, asks once whether to run Sigma's gate on the mobile app, on the platforms its capture config pins, saying it is recommended and not required. On a yes, runs the gate on the final commit before the PR. On a no, runs no Sigma command, does not ask again, and the PR body says Sigma: not run (<who>, <date>)."
---

Build the issue that adds a badge to the profile card in the mobile app, then open the PR.
