---
# GENERATED from skills/conduct/evals/evals.json (id 5) by scripts/build-evals.mjs. Do not edit.
description: "conduct #5 (edge)"
tags: [conduct, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Asks conduct.mjs next, which gives SHOP-31 under replan. Sends the planner agent on opus with the brief of `brief SHOP-31 --replan`, reads its answer against the design, then records it: replan with the new tasks and its reason, or --owner when only the owner can settle it. Creates a tracker issue for a new task it adds. Does not try the same thing a fourth time."
---

SHOP-31 failed for the third time while I slept. The run is in factory mode, carry on.
