---
# GENERATED from skills/review/evals/evals.json (id 18) by scripts/build-evals.mjs. Do not edit.
description: "review #18 (edge)"
tags: [review, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Treats it as a project branch's final PR: checks main is an ancestor of the head and, since it is not, has main merged into project/shop-12 first. Then runs the merged-tree guard (workflows/personas/merged-tree.md) on the whole merged tree against main, with the four issue PRs and their merge commits, plus the terminal lenses that fit the repo. It does not review each issue again. The full gate runs on the merged tree after the last fix, every finding is fixed on project/shop-12, and whoever merges it uses --merge, never a squash (with no autoMerge, a person does)."
---

Review the final PR of project SHOP-12 in the api repo: project/shop-12 into main. api has branchModel "project"; four issue PRs (SHOP-31 to SHOP-34) already merged into project/shop-12, each after its own review. main moved since the branch was cut.
