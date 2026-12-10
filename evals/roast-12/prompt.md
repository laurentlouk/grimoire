---
# GENERATED from skills/roast/evals/evals.json (id 12) by scripts/build-evals.mjs. Do not edit.
description: "roast #12 (edge)"
tags: [roast, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Does not take 'nothing on the server changes' as a reason to skip the server. A new caller of an existing path reaches that path, so the closing sweep reads the create and delete endpoints end to end: handler, command, repository, and the cascade that deletes the receipt file. It lists what the web app's flow guarantees that the server never checks: a fresh upload before each create, a receipt key never reused. The tool may break both, and a shared receipt would vanish from the expense that stays when the other is deleted. Each guarantee is its own reach entry, stated in its guarantee field, change rather than unaffected, with the check placed in the server path so every caller gets it. A check that needs stored data (an index to answer whether another expense already uses this receipt key) goes in the delta's data at design time, so the design does have a stored-data change."
---

Roast this design: a command-line tool lets an accountant file expenses in bulk by calling our existing create-expense and delete-expense endpoints, with a receipt key the tool passes in. The server's rules apply unchanged, so nothing on the server changes and there is no stored-data change. Today the web app uploads a fresh receipt before every create and never reuses a receipt key, and deleting an expense deletes its receipt file.
