---
# GENERATED from skills/conduct/evals/evals.json (id 3) by scripts/build-evals.mjs. Do not edit.
description: "conduct #3 (edge)"
tags: [conduct, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Treats the report as a claim: saves the report block, records it with conduct.mjs report, checks the PR on the forge (open, at the reported head, checks green, no open thread) and its diff, merges pinned to that head only when next says the conductor merges, then records the landing with conduct.mjs land and asks next again."
---

The conversation building SHOP-14 says it is done and its PR is ready. Merge it and move on.
