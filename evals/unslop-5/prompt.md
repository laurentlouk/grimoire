---
# GENERATED from skills/unslop/evals/evals.json (id 5) by scripts/build-evals.mjs. Do not edit.
description: "unslop #5 (edge)"
tags: [unslop, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs the scan on the whole repository, shows the ranked modules and how many pull requests that makes, and starts on the user's go, one module per pull request. Learns the layers from the project's own architecture docs, conventions and folders, moves code only toward that shape, and reports a fix that needs a new layer, folder, pattern or a public interface change as a proposal for roast instead of making it."
---

Make the whole project follow clean architecture and get rid of the AI slop everywhere.
