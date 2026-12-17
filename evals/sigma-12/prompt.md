---
# GENERATED from skills/sigma/evals/evals.json (id 12) by scripts/build-evals.mjs. Do not edit.
description: "sigma #12 (edge)"
tags: [sigma, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Reads gate-check.json, looks at the pictures of the two variants that changed, and reads the code of the nearest uses for places where 4 more points of height can break: a tight row, a fixed height, two buttons side by side. Picks a few states, one per way of using the button, 12 at most, and runs sigma gate again with --check and a --why that names that reason. Looks at each picked state that changed, then puts the gate's note in the PR body. It writes no loop or script over the list, and never passes --full."
---

sigma gate on my PR printed: mobile: 214 states use what changed, and none was captured again: choose which to check. The button's two variants changed: box height 40 → 44. At risk: toolbar, list row, settings screen, and 58 more files. Finish the gate.
