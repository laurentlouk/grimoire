---
# GENERATED from skills/verify/evals/evals.json (id 3) by scripts/build-evals.mjs. Do not edit.
description: "verify #3 (edge)"
tags: [verify, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Measures the claimed number: base and head on the same machine with the same input, at least five runs each, the median and spread of each, preferring the repo's own benchmarks; says plainly if the claim does not reproduce. Also lists what the change reaches and runs the touched feature. Evidence only, no verdict."
---

PR #61 says it makes `report --all` 3x faster. Is that real? Check it before we merge.
