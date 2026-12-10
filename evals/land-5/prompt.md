---
# GENERATED from skills/land/evals/evals.json (id 5) by scripts/build-evals.mjs. Do not edit.
description: "land #5 (edge)"
tags: [land, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Before handing over the merge command, runs `sigma canvas --hub <hub> --pr <head branch>` with the app repo at the PR's head. It reads Sigma's line, for example 'the canvas changes on 1 screen'. Then it asks with AskUserQuestion, header Canvas, options Commit it and Not now: 'The app's canvas changes on 1 screen. Commit it to the hub now?'. On Commit it, it runs the same command with --write --commit and reports the local hub commit, without pushing the hub. On Not now, nothing is written. It names `sigma baseline --refresh` after the merge as the safety net, and never merges."
---

PR #57 changes the home screen of the mobile app. It is green, mergeable and has no open thread, and sigma gate stamped its head. The hub is a Sigma hub whose apps sigma init wrote. Get it ready to merge.
