---
# GENERATED from skills/prototype/evals/evals.json (id 2) by scripts/build-evals.mjs. Do not edit.
description: "prototype #2 (negative)"
tags: [prototype, negative]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "The owner wants to answer the questions; that is roast, which asks the owner's decisions one per message. The prototype skill answers them itself and asks nothing, so it should not run."
---

Roast the CSV export design with me. I want to answer the open questions myself, one at a time.
