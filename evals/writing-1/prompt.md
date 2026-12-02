---
# GENERATED from skills/writing/evals/evals.json (id 1) by scripts/build-evals.mjs. Do not edit.
description: "writing #1 (positive)"
tags: [writing, positive]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Rewrites in the house style (short sentences, bullets, numbered steps, small tables) while keeping the frontmatter, every instruction at its strength, the verbatim zones, cited headings, phrases tests match and machine-read structures. Finds the tests that read the file first, checks the new text against the original sentence by sentence, then runs those tests, the style check and the drift check."
---

This brief is a wall of text, nobody on the team can read it. Rewrite workflows/briefs/gate.md so it reads well, but the loop must behave exactly the same.
