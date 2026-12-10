---
# GENERATED from skills/tdd/evals/evals.json (id 10) by scripts/build-evals.mjs. Do not edit.
description: "tdd #10 (edge)"
tags: [tdd, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Stops patching names one by one. States the invariant the check must keep: it never refuses a name the storage service accepts on the strictest reading of its rule. Writes the failing test of that invariant first, over the whole input domain when it is finite (every character a name can hold), or as a seeded property test when it is not, and keeps both earlier counterexamples as example tests."
---

Our upload endpoint pre-checks file names against the storage service's rule and refuses the ones the service would reject. The service documents only 'at most 255 units after normalization'. Review has twice found a valid name our check refuses, and each time we patched that one name. Fix the check test-first.
