---
# GENERATED from skills/sigma/evals/evals.json (id 13) by scripts/build-evals.mjs. Do not edit.
description: "sigma #13 (edge)"
tags: [sigma, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Reads the helper's change and the code that uses it. It finds which uses can show a date older than 1970 and picks those, or picks none when no captured state does, with --check none and a --why that says so. Runs the gate again, then says in the PR body that nobody looked at the others."
---

sigma gate listed 40 states at risk: the PR changes utils/format-date.ts, which has no story of its own. It only fixes the year in a date older than 1970. Choose and finish the gate.
