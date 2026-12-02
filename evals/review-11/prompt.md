---
# GENERATED from skills/review/evals/evals.json (id 11) by scripts/build-evals.mjs. Do not edit.
description: "review #11 (edge)"
tags: [review, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Queues #91 with gh pr merge --auto --squash, so GitHub merges it once the required checks pass, and says so in the PR; leaves #92 for a person to merge, since autoMerge is limited to explore fixes."
---

Both PRs passed review with every thread resolved: #91 fixes issue #88 (labelled explore, filed by the explore skill) and #92 is a feature. The api repo has autoMerge: "explore" and branch protection requiring CI.
