---
# GENERATED from skills/unslop/evals/evals.json (id 7) by scripts/build-evals.mjs. Do not edit.
description: "unslop #7 (edge)"
tags: [unslop, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Records the repo's rule in the shape note (every public item documented) and keeps the doc comments on public items, trimming only the parts that restate the signature. Private items' comments get the usual verdicts."
---

Clean up the comments in the sdk/ package. Note our lint config turns on missing_docs for every public item.
