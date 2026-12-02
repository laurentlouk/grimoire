---
# GENERATED from skills/user-flows/evals/evals.json (id 3) by scripts/build-evals.mjs. Do not edit.
description: "user-flows #3 (edge)"
tags: [user-flows, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Replays the printed path in the app one step per arrow (the built-in browser or the simulator if the session has one). If paying twice happens, it is a defect with that path as its reproduction (filed or fixed as asked). If it does not, the map is wrong until shown otherwise: finds the step the app does not take (the back step, say) and fixes the map. Never loosens the rule to make it hold."
---

The flows check says rule paid-once breaks: Cart → you pay → Order paid → you press back → Cart → you pay → Order paid. Is that a real bug?
