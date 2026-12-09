---
# GENERATED from skills/unslop/evals/evals.json (id 1) by scripts/build-evals.mjs. Do not edit.
description: "unslop #1 (positive)"
tags: [unslop, positive]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs scripts/unslop-scan.mjs on services/billing, reads the declared architecture and conventions and writes the shape note before any edit, gives each comment one verdict (delete only what the code beside it already says, encode units, ranges and rules into names, types, asserts or tests, keep outside rules and public contracts, hold what it could not check), runs the module's tests, type check and lint after each batch, has the independent reviewer review the diff with the slop lens, and reports in the unslop format."
---

Our backend has comments everywhere and half of them just repeat the code. Clean up services/billing so the code explains itself.
