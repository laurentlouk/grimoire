---
# GENERATED from skills/factory/evals/evals.json (id 11) by scripts/build-evals.mjs. Do not edit.
description: "factory #11 (edge)"
tags: [factory, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Does not make the video. Runs \"Is it done?\" on the run: saves the result and the recap, the project's issues in done/issues.json, done.mjs items, the screens captured again and compared with design.mjs match, the judge on judge.md, then done.mjs check. LIB-19 is not built and the two notes are open, so it exits 1. The factory files an issue for each note that has none, records it with done.mjs filed, and launches the next batch on the same project with the same runId, a fresh resumeState and the same designPath, without asking anything. It checks again after that batch, and makes video out only on exit 0."
---

Run 20261214-090000-loans of my factory just ended: every ticket landed and its PR is ready. Two review notes are left, and the tracker still shows LIB-19, which a reviewer asked for during the run. Make the video now.
