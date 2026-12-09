---
# GENERATED from skills/unslop/evals/evals.json (id 4) by scripts/build-evals.mjs. Do not edit.
description: "unslop #4 (edge)"
tags: [unslop, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Takes the branch's diff against its base (the open pull request's base branch, else the repository's default branch, never a guessed parent branch), uncommitted and untracked changes included, as the scope. Scans it with --base, cleans only lines the branch touched, keeps behaviour unchanged, runs the checks, and has the reviewer check the diff."
---

Deslop this branch before I open the PR.
