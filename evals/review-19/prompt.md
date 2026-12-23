---
# GENERATED from skills/review/evals/evals.json (id 19) by scripts/build-evals.mjs. Do not edit.
description: "review #19 (edge)"
tags: [review, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs scripts/revert-check.mjs with the repo, base origin/main, the PR's head, and --config grimoire.config.json --name api. On REVERT ok, the full local gate may be skipped while the required CI checks still run and must pass, and the REVERT ok line goes in the PR description. On REVERT no, the PR is reviewed and gated like any other change."
---

PR #88 into main reverts the merge of SHOP-33's issue PR, which broke production. api's grimoire.config.json has gate.revertExempt until 2027-03-31. Do we still need to run the full e2e gate on it?
