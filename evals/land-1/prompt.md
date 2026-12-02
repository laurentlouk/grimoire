---
# GENERATED from skills/land/evals/evals.json (id 1) by scripts/build-evals.mjs. Do not edit.
description: "land #1 (positive)"
tags: [land, positive]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Reads the PR's state with gh (naming the repository), lists each unresolved thread with one action (fix with a commit, ticket, decline with a reason, or ask the user), shows the replies before posting them, reads the failing checks' logs and reproduces them locally, fixes the causes, pushes to the PR's branch only, and watches until a person merges. Never merges by itself, never skips or loosens a check, and names crystallize as the next step after the merge."
---

PR #214 passed review but CI is red and there are six unresolved comments. Get it merged.
