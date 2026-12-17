---
# GENERATED from skills/sigma/evals/evals.json (id 10) by scripts/build-evals.mjs. Do not edit.
description: "sigma #10 (edge)"
tags: [sigma, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Reads both files. Recorder.swift records speech and draws nothing: it passes --accept for it. If babel.config.js may change every story, it does not run the gate with --full. It tells the person what is left: the file, the number of stories and the time Sigma printed, and the command, and waits for their answer. Names each accepted file in the PR body, with why."
---

Gate this PR on the mobile app. sigma gate printed: mobile: the PR changes 2 files that Sigma cannot tie to a story, and that may change what is drawn: no capture, no stamp. babel.config.js, ios/Speech/Recorder.swift
