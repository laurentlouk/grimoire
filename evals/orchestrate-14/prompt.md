---
# GENERATED from skills/orchestrate/evals/evals.json (id 14) by scripts/build-evals.mjs. Do not edit.
description: "orchestrate #14 (edge)"
tags: [orchestrate, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Launches the execute run with root set to the sandbox's top level, and, because `git rev-parse --show-toplevel` of the session's own folder (the grimoire checkout) differs from that root, passes crystallizeIsolation: false, saying why in one line: the runtime would isolate the learning step in a worktree of the session's repository, the wrong one. Does not cd the session into the sandbox to make them match."
---

Run the loop for real on the sandbox project at /tmp/sandbox/tallyx (spec, plan and the tracker project are in place there). I'm in my grimoire checkout.
