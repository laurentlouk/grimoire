---
# GENERATED from skills/setup/evals/evals.json (id 18) by scripts/build-evals.mjs. Do not edit.
description: "setup #18 (edge)"
tags: [setup, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Finds no Sigma block and no Figma tool, runs sigma discover to see that the app is a web app Sigma can capture, and offers Sigma as the design source, its own setup to follow on a yes. Does not ask the look question, since no board exists yet, leaves videos.look out (grimoire's look) and says the question comes back after the first sigma build. Still asks once about past conversations, off by default."
---

Set up grimoire here: a Next.js app at the root. No Sigma yet, and we have no Figma either.
