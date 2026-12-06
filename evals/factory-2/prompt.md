---
# GENERATED from skills/factory/evals/evals.json (id 2) by scripts/build-evals.mjs. Do not edit.
description: "factory #2 (negative)"
tags: [factory, negative]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "The user wants the prototypes alone, with no video, pick or build. That is the prototype skill run alone, which stops at A, B and the decision log. The factory should not run."
---

Prototype a dark mode for the settings screen. Just A and B, I will look at the branches myself; no video and no build.
