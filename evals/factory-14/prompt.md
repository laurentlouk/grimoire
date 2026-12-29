---
# GENERATED from skills/factory/evals/evals.json (id 14) by scripts/build-evals.mjs. Do not edit.
description: "factory #14 (edge)"
tags: [factory, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Ends the run with conduct.mjs end, writes the recap, then makes video out in the same turn, without asking: facts out, the narrator, reel narrated, reel render, the review page. When the narrator is refused twice, reel narrated --plain writes the words and the video is rendered all the same. Runs factory.mjs next, and says that the factory is finished only when it exits 0."
---

The final PRs of my factory's run 20261214-090000-loans are ready and conduct.mjs next says finished. The spec is docs/prototypes/2026-12-14-loans/a-design.md.
