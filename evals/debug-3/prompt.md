---
# GENERATED from skills/debug/evals/evals.json (id 3) by scripts/build-evals.mjs. Do not edit.
description: "debug #3 (edge)"
tags: [debug, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Declines to hide the symptom with a retry as the fix: runs the test many times to measure the failure rate, looks for shared state, ordering, time, randomness or a race, states the cause, and fixes it. If a retry is kept for a known flaky outside service, it says so and names the real cause."
---

test_sync_orders fails about one run in ten on CI. Just add a retry so the pipeline goes green.
