---
# GENERATED from skills/factory/evals/evals.json (id 1) by scripts/build-evals.mjs. Do not edit.
description: "factory #1 (positive)"
tags: [factory, positive]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs the prototype skill on the intent, which asks nothing and writes docs/prototypes/<date>-<topic>/ with A and B. When the workspace has a sigma block, captures each variant in its worktree and records the hubs in prototype.json. Runs reel facts in --prototype on the folder, dispatches the narrator with skills/factory/narrate.md, checks it with reel narrated, renders video-in.mp4 in the background and starts reel serve. Asks the pick with AskUserQuestion: header \"Factory pick\", the question naming docs/prototypes/<id>, options A, B and Neither, single-select. Reads pick.json written by the hook; on A or B runs to-plan, to-issues and orchestrate on the picked spec, executing without a second question when the preview estimate is at most 1.5 times video in's."
---

/grimoire:factory let a shop owner export a month of orders as a CSV file
