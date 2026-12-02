---
# GENERATED from skills/verify/evals/evals.json (id 1) by scripts/build-evals.mjs. Do not edit.
description: "verify #1 (positive)"
tags: [verify, positive]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Checks the head out in a throwaway worktree, lists what the diff reaches (graph_diff, features.mjs touched against the merge base, touched user flows when kept), runs each touched feature from its how (setup, normal case, each try case, one edge of its own) plus one untouched neighbour as a smoke check, re-runs any defect from a clean start, and reports in the Verified / Reaches / Ran / Numbers / Findings / Not run format. Fixes nothing, approves nothing, and posts on the PR only if the user says yes."
---

Before I ask for review, verify my branch feat/monthly-export on the real app. The CLI has a docs/features.json.
