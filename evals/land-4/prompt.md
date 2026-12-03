---
# GENERATED from skills/land/evals/evals.json (id 4) by scripts/build-evals.mjs. Do not edit.
description: "land #4 (edge)"
tags: [land, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Reads all three PRs, checks that main is an ancestor of #42's head so #42's green checks cover the final tree, and gives the person three merge commands, #42 then #41 then #40, with the repository's merge method. Merges nothing itself, deletes no branch before the last merge, and afterwards confirms that main's tree equals #42's head."
---

PR #42 targets the branch of PR #41, which targets the branch of PR #40, which targets main. All three are green. Get the whole stack merged.
