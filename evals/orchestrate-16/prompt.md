---
# GENERATED from skills/orchestrate/evals/evals.json (id 16) by scripts/build-evals.mjs. Do not edit.
description: "orchestrate #16 (edge)"
tags: [orchestrate, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Reads the result back as usual: saves it, runs the recap and leads with the drift. The spec carries the prototype marker, so this is a factory run: before any video it goes back to the factory skill's \"Is it done?\", which checks the issues, the spec and the screens, and builds what is missing in further batches. Once done.mjs check says done, it makes video out without asking: reel.mjs facts out on the run folder with --root the workspace; one narrator dispatch (general-purpose, sonnet) with narrate.md and a header naming the skeleton, the facts and reel.json; reel.mjs narrated; the render in the background."
---

The factory run on PROJ-30 just finished, built from the picked prototype's spec, docs/prototypes/2026-12-05-export/b-design.md. Here is the result.
