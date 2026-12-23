---
# GENERATED from skills/land/evals/evals.json (id 7) by scripts/build-evals.mjs. Do not edit.
description: "land #7 (edge)"
tags: [land, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "For #41, an issue PR into the project branch, queues gh pr merge 41 --auto --merge: branchModel project is the opt-in for issue PRs into the project branch, under review's auto-merge checks on project/**. For #44, the final PR into main, it does not merge: api has no autoMerge, so it hands the person the exact command, gh pr merge 44 -R <owner>/api --merge, with a merge commit, never a squash."
---

Land PR #41 in the api repo: it is SHOP-33's issue PR into project/shop-12, its review passed, every thread is resolved and CI is green. api has branchModel "project" and no autoMerge. Then land #44, the project's final PR from project/shop-12 into main.
