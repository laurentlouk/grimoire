---
# GENERATED from skills/sigma/evals/evals.json (id 9) by scripts/build-evals.mjs. Do not edit.
description: "sigma #9 (edge)"
tags: [sigma, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "With the app repo on main, clean, reads sigma init --status --json, whose next step is update, then runs node <plugin root>/tools/sigma/sigma.mjs update --hub <hub> --app <name> (with --dry-run first to show the states it would capture). Never runs a whole sigma init. Reports the drawings corrected with no model and those left to draw with why, runs the model pass on those left only, then publishes what changed and commits the design folder."
---

We merged a PR that changes the secondary button's colour in the mobile app. Bring the design up to date.
