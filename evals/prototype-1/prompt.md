---
# GENERATED from skills/prototype/evals/evals.json (id 1) by scripts/build-evals.mjs. Do not edit.
description: "prototype #1 (positive)"
tags: [prototype, positive]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Reads the prototype key through project-config.mjs (60 minutes, 500000 output tokens, conversations off by default). Roasts the intent itself and answers each question from the first rung that settles it: docs and memory, then the code and history, then past decisions, then (only when on) past conversations, else a recommendation. Asks the owner nothing. Writes docs/prototypes/<date>-csv-export/decisions.json, each entry with a source (kind and ref) or marked as a recommendation with a confidence and what was checked. Runs prototype.mjs variants, writes a-design.md and b-design.md with their markers, and runs prototype.mjs check before building. Writes prototype.json, makes proto/<id>-a and proto/<id>-b in their own worktrees, and dispatches the api repo's owning team agent twice in one message with the build brief (fake data, stand-ins, a smoke check, no tracker issues), slice by slice under the cap. Then reports A, B and the decision log, and stops: no video, no pick question, no to-plan."
---

/grimoire:prototype a CSV export of the monthly summary in the api repo. Don't ask me anything, just show me what you would build.
