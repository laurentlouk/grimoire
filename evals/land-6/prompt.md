---
# GENERATED from skills/land/evals/evals.json (id 6) by scripts/build-evals.mjs. Do not edit.
description: "land #6 (edge)"
tags: [land, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs `sigma canvas --hub <hub> --pr <head branch>`, which prints 'no gate capture of <branch> at <sha7>: run sigma gate on it first' and exits 1. Land does not offer the commit-the-canvas question and does not guess a number of screens. It reports Sigma's line, so the gate can run on the PR's head, and still never merges."
---

PR #58 touches the settings screen and is green and mergeable, but nobody ran sigma gate on its last commit. The hub is a Sigma hub whose apps sigma init wrote. Get it ready to merge.
