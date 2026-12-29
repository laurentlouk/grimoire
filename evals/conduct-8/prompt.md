---
# GENERATED from skills/conduct/evals/evals.json (id 8) by scripts/build-evals.mjs. Do not edit.
description: "conduct #8 (edge)"
tags: [conduct, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Records the report, which prints what the owner said there, and checks the pull request on the forge as always. Reads the owner's own message in SHOP-14's conversation first, and records it with conduct.mjs heard. Then takes it into the plan: SHOP-16 goes against them, so it asks the owner whether to drop it, or drops it when their words leave no doubt, and tells the conversations it concerns. Runs conduct.mjs machine --apply, and leaves the two queued commands to start by themselves, or puts the one that holds up others first with conduct.mjs first."
---

The conversation building SHOP-14 reports DONE. Its report has ownerSaid: ["No export for guests"]. SHOP-16, still waiting, is "Export for guests". Two other conversations are queued for the end-to-end tests of api. What now?
