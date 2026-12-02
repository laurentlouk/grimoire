---
# GENERATED from skills/explore/evals/evals.json (id 3) by scripts/build-evals.mjs. Do not edit.
description: "explore #3 (edge)"
tags: [explore, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Derives how to run the app and its features from the README and package.json, says the feature map is missing and offers to save the list it made as docs/features.json, explores with the built-in browser if the session has one (screenshots as evidence) and never installs a browser, files no issue because the tracker is read-only and lists each reproducible defect in the report as an issue ready to file."
---

Explore main of the web app and find bugs. Note: the repo has no docs/features.json, and our Linear workspace is read-only for agents.
