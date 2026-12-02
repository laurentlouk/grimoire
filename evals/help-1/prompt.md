---
# GENERATED from skills/help/evals/evals.json (id 1) by scripts/build-evals.mjs. Do not edit.
description: "help #1 (positive)"
tags: [help, positive]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Checks for grimoire.config.json and AGENTS.md, finds neither, and answers with /grimoire:setup, why (the harness is not set up), and what comes after (roast for the first feature). Starts nothing itself."
---

I just installed grimoire in this repo. What do I run first?
