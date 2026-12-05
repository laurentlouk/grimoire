---
# GENERATED from skills/sigma/evals/evals.json (id 2) by scripts/build-evals.mjs. Do not edit.
description: "sigma #2 (edge)"
tags: [sigma, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Looks at both images before explaining anything. Only once the difference is confirmed as font hinting, writes an explanations file with section images, key ios/atoms-button--primary and the reason, and reruns compare with --explained. Never deletes the story, edits a manifest or hides the difference."
---

The compare says ios/atoms-button--primary's image changed. It's just font hinting, make the check pass.
