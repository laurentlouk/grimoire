---
# GENERATED from skills/prototype/evals/evals.json (id 5) by scripts/build-evals.mjs. Do not edit.
description: "prototype #5 (edge)"
tags: [prototype, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Climbs the ladder; for the questions docs, code and past decisions leave open, it sends one read-only codebase-scout to search only this project's own sessions under ~/.claude/projects/, and records each answer it finds as kind conversation with the session and its date. What stays open becomes a recommendation. It builds each variant slice by slice and, before each slice, compares the variant's minutes since its first dispatch and its summed output tokens with the cap of 20 minutes and 500000 tokens. Once one is reached it starts no more slices, records stoppedBy and built out of slices in prototype.json, and reports how far each variant got."
---

Prototype the team invite flow. grimoire.config.json has prototype.conversations set to true and prototype.maxMinutes set to 20. We talked about invite expiry in a session last month.
