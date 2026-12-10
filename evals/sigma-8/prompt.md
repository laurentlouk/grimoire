---
# GENERATED from skills/sigma/evals/evals.json (id 8) by scripts/build-evals.mjs. Do not edit.
description: "sigma #8 (edge)"
tags: [sigma, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Lists the frames with node <plugin root>/tools/sigma/sigma.mjs to-draw --hub <hub> --json, then dispatches one subagent per frame in a single message, each with a header (plugin root, hub, app, state, brief path, round cap 4) followed by skills/sigma/draw.md verbatim. Never runs claude -p. Reads each return's status and share per round, shows the owner what is drawn and what is still over the target, then runs sigma init --cleanup and offers to commit the design folder."
---

sigma init finished and says 3 screen artboards to draw. Draw them.
