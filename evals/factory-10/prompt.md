---
# GENERATED from skills/factory/evals/evals.json (id 10) by scripts/build-evals.mjs. Do not edit.
description: "factory #10 (edge)"
tags: [factory, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Above the pick question, one line per repository: shop-api merges by itself once CI is green; shop-web stops at its PR, and needs autoMerge \"all\" in grimoire.config.json and a required CI check on main to merge by itself. Then the pick question in its exact form, with no other question and no change to either setting."
---

Video in for docs/prototypes/2026-12-14-waitlist is ready, so ask me for the pick. The build will change two repositories. In grimoire.config.json, shop-api has autoMerge "all" and its main requires a CI check on GitHub; shop-web has no autoMerge, and its main requires none.
