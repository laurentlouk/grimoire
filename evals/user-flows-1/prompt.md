---
# GENERATED from skills/user-flows/evals/evals.json (id 1) by scripts/build-evals.mjs. Do not edit.
description: "user-flows #1 (positive)"
tags: [user-flows, positive]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Writes docs/architecture/<name>.flows.json by hand (the graph finds no screen in a CLI): states are the outcomes the spec allows in the user's words (a summary table, JSON, bad lines listed with exit 2, usage with 64, unreadable file with 66), each tied to its feature or source path:line, steps are the commands and conditions, a never rule names a 'stack trace shown' state no step reaches. Runs graph.mjs flows check until it passes, points to the User flows tab, and lists the rules and their status."
---

We have the tallyx CLI (summary per month, JSON output, usage errors). Draw what a user goes through from their side, and make sure a stack trace can never be what they get.
