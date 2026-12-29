---
# GENERATED from skills/implement/evals/evals.json (id 11) by scripts/build-evals.mjs. Do not edit.
description: "implement #11 (edge)"
tags: [implement, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Puts the design folder in the implementer's brief: the changed artboard, its state, and its picture from design.mjs render, as the spec of the screen, built exactly as it is drawn. After the build, recaptures the states the design names with sigma recapture --preview --states screens-reminders--default, waiting on the Sigma gate lock. Compares them with design.mjs match, and sends each difference back to the implementer before the PR. Then runs change-review.mjs recap with the same --delta and --sigma <hub> (the design beside the delta is found by itself), puts each design-missing drift with the other drift, adds a Designed beside built list to the PR, and tells the user."
---

Implement GARDEN-12, the watering reminder screen. The spec docs/specs/2026-12-08-reminders-design.md has a delta, and docs/specs/2026-12-08-reminders.design/ beside it, with a changed artboard Reminders.dc.html for state sigma://garden/ios/screens-reminders--default. The hub has a sigma block for the garden app.
