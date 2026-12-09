---
# GENERATED from skills/sigma/evals/evals.json (id 7) by scripts/build-evals.mjs. Do not edit.
description: "sigma #7 (edge)"
tags: [sigma, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs node <plugin root>/tools/sigma/sigma.mjs recapture --hub <hub> --preview (after states --preview to see the selection), not a whole capture or a plain recapture of every reached state. Reports the states captured on the preview platform, names what the preview left out and that the gate checks it before merge, and reports the run's timing."
---

I changed the primary button's padding. Show me what it looks like now, quickly, for the demo video.
