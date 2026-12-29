---
# GENERATED from skills/prototype/evals/evals.json (id 8) by scripts/build-evals.mjs. Do not edit.
description: "prototype #8 (edge)"
tags: [prototype, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs as usual. Nothing a user sees changes, so it draws no screens, and says why in one line in decisions.json's noScreens (a nightly job, with no screen). prototype.mjs check accepts the folder because of that line; without it, the check refuses a prototype with no design."
---

/grimoire:prototype a nightly job in the api repo that archives orders older than two years. Don't ask me anything.
