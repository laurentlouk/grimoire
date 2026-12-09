---
# GENERATED from skills/factory/evals/evals.json (id 6) by scripts/build-evals.mjs. Do not edit.
description: "factory #6 (edge)"
tags: [factory, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "For each variant, in its worktree's hub, it runs sigma recapture with --preview, --baseline <workspace> and --since the base from prototype.json, one capture at a time. It never runs a whole sigma capture, because a baseline exists. It reports each variant's Sigma minutes from the recapture record's timing, records the hubs in prototype.json, and gives video in --sigma."
---

The prototype for docs/prototypes/2026-12-10-badge is built, A and B both. The workspace has a sigma block, and main's baseline was recorded last week. Do the screens step.
