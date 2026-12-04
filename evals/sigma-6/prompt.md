---
# GENERATED from skills/sigma/evals/evals.json (id 6) by scripts/build-evals.mjs. Do not edit.
description: "sigma #6 (edge)"
tags: [sigma, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs node <plugin root>/tools/sigma/sigma.mjs setup --hub <hub> without answers first, shows the owner its questions (apps, publish target, devices, creative development, data consent), and calls setup again with --answers only once the owner answered. Never answers a data-consent question yes for the owner, and reports a missing React Native hook with the lines setup printed."
---

Set up Sigma for this hub: find the apps and draft its configs.
