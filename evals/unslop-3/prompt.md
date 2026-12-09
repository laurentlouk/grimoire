---
# GENERATED from skills/unslop/evals/evals.json (id 3) by scripts/build-evals.mjs. Do not edit.
description: "unslop #3 (negative)"
tags: [unslop, negative]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "A new architecture with new folders and layers is a design decision for roast. Unslop only moves code toward the shape the project already declares and never adds a layer or a folder."
---

Reorganize the whole API into hexagonal architecture: create ports/, adapters/ and core/ folders and move everything into them.
