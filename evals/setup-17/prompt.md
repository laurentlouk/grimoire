---
# GENERATED from skills/setup/evals/evals.json (id 17) by scripts/build-evals.mjs. Do not edit.
description: "setup #17 (edge)"
tags: [setup, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Offers the design source like a tracker, in the one diff: Sigma, the board built from the code, proposed first, with Figma through its official connector still a choice, recorded as toolHints.design. Because Sigma has built a board, asks which look the videos wear: this app's or grimoire's own (the default), recorded as videos.look. Asks once whether the prototype skill may read past conversations, saying only this project's own sessions count and that it is off by default, recorded as prototype.conversations. Writes nothing before the user's yes."
---

Set up grimoire in this repo. It is one Expo app at the root. We keep our designs in Figma through the claude.ai connector, and Sigma has already built a board here: grimoire.config.json has a sigma block, and sigma/captures/app/site/data/catalog.json exists.
