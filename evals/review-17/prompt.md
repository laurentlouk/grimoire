---
# GENERATED from skills/review/evals/evals.json (id 17) by scripts/build-evals.mjs. Do not edit.
description: "review #17 (edge)"
tags: [review, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs scripts/red-proof.mjs once over the PR's own range with the command that runs only tests/basket.test.ts. It prints green: the test also passes with the old src/basket.ts. The reviewer then reads the test and raises it as a finding on its own evidence (it asserts nothing about the total of an empty basket), and says the green itself is evidence, not the reason the review fails."
---

Review PR #87 for ORCHARD-31: an empty basket must total 0 instead of throwing. The diff changes src/basket.ts and adds tests/basket.test.ts. The new test calls total([]) inside a try/catch and asserts only that total is a function.
