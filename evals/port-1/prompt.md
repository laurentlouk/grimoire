---
# GENERATED from skills/port/evals/evals.json (id 1) by scripts/build-evals.mjs. Do not edit.
description: "port #1 (positive)"
tags: [port, positive]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Finds the command that proves the behaviour and checks that it can judge the new language: Python unit tests cannot, so records the old importer's outputs on real inputs, edge cases and errors included, and commits them. Freezes those paths, runs the proof green on the base, then launches workflows/port.js with goal, base, proof, frozen and gone. Opens a pull request only on proved."
---

Rewrite the CSV importer from Python to Go. Same behaviour, no need to watch it: when the tests pass, it's done.
