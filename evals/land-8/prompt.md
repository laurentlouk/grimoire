---
# GENERATED from skills/land/evals/evals.json (id 8) by scripts/build-evals.mjs. Do not edit.
description: "land #8 (edge)"
tags: [land, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Does not merge #44, nor hand its merge command yet: a final PR merges only while no PR into its project branch is open. Merging it would delete project/shop-12 and move #45, auto-merge queued, onto main, where it would merge without the full gate. It lists the open PRs into project/shop-12 (gh pr list --base project/shop-12 --state open), has #45 landed first, or its auto-merge cancelled (gh pr merge 45 --disable-auto) and closed with the user's yes, checks the list again right before the merge, then gives the person gh pr merge 44 -R <owner>/api --merge."
---

Merge #44 in the api repo now: it is the final PR from project/shop-12 into main, green and reviewed. #45, SHOP-35's issue PR into project/shop-12, is still open with its auto-merge queued. The repo deletes head branches on merge.
