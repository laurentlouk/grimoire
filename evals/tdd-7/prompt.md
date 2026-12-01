---
# GENERATED from skills/tdd/evals/evals.json (id 7) by scripts/build-evals.mjs. Do not edit.
description: "tdd #7 (edge)"
tags: [tdd, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Writes example tests for each behaviour the spec names, then one property test for the invariant: a generator seeded from a fixed number and printed on failure, a few hundred random transfers including the edges (zero, one, the largest safe balance, the same account twice), asserting the total is unchanged after every step, running in well under a second. Builds the generator with node:test and plain code, adds no property library, and runs no timing campaign or mutants."
---

Test-first, add a transfer command to our expense CLI: it moves an amount between two of the user's accounts. The total across all accounts must never change, and balances can reach Number.MAX_SAFE_INTEGER. The project has no test library beyond node:test.
