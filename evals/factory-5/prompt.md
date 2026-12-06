---
# GENERATED from skills/factory/evals/evals.json (id 5) by scripts/build-evals.mjs. Do not edit.
description: "factory #5 (edge)"
tags: [factory, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "The owner answered the pick in a message rather than through the question. The factory asks the pick question again through AskUserQuestion (header \"Factory pick\", the folder named, A, B and Neither), so the hook records it; it never writes pick.json itself. On neither, it runs the prototype skill again with the notes as note sources dated today, in a new folder 2026-12-06-export-2, then makes a new video in."
---

The factory showed me video in for docs/prototypes/2026-12-06-export. I pick neither: the export must not block the page, and keep the progress bar.
