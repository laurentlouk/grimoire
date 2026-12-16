---
# GENERATED from skills/factory/evals/evals.json (id 10) by scripts/build-evals.mjs. Do not edit.
description: "factory #10 (edge)"
tags: [factory, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Above the pick question, one line per repository: shop-api is set to merge by itself once CI is green; shop-jobs will stop at its PR, because its main requires no check; shop-web will stop at its PR, and needs autoMerge \"all\" in grimoire.config.json and a required CI check on main to merge by itself. Then the pick question in its exact form, with no other question and no change to either setting."
---

Video in for docs/prototypes/2026-12-14-waitlist is ready, so ask me for the pick. Its specs change three repositories. In grimoire.config.json, shop-api and shop-jobs have autoMerge "all"; shop-web has none. On GitHub, the main of shop-api requires a CI check, the main of shop-jobs has a required-checks rule that lists no check, and the main of shop-web requires none.
