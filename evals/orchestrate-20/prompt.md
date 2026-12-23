---
# GENERATED from skills/orchestrate/evals/evals.json (id 20) by scripts/build-evals.mjs. Do not edit.
description: "orchestrate #20 (edge)"
tags: [orchestrate, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Before the execute run, beside the signing and push checks, checks api's forge for project branches: gh api repos/acme/api/rules/branches/project/shop-12 lists a required_status_checks rule (or protection on project/** requires checks), gh api repos/acme/api --jq '.allow_auto_merge, .allow_merge_commit' prints true twice, and the run's identity may push to the project branch. Since the user has not set them, it tells the user what to set and launches only once they have. It says each task lands as its own issue PR into project/shop-12, and api gets one final PR into main."
---

Execute the loop on project SHOP-12 (spec, plan and issues are ready). In grimoire.config.json the api repo (github.com/acme/api) has branchModel "project" and gate.targeted `make test-affected`. I have not touched GitHub's settings for project branches.
