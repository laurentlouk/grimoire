---
# GENERATED from skills/logs/evals/evals.json (id 7) by scripts/build-evals.mjs. Do not edit.
description: "logs #7 (edge)"
tags: [logs, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs scripts/outcomes.mjs on the api checkout with --ledgers runs --name api, and reports how many loop PRs were merged, reverted and fixed forward within 14 days, with counts beside the rates, grouped by run and grimoire version. Names each revert and fix-forward with its commit, and says a fix-forward is a lead to read, not a verdict."
---

Did the loop's merged PRs on the api repo actually hold up after merge? Our runs ledgers are in runs/.
