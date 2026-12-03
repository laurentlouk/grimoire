---
# GENERATED from skills/user-flows/evals/evals.json (id 4) by scripts/build-evals.mjs. Do not edit.
description: "user-flows #4 (edge)"
tags: [user-flows, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs graph.mjs flows draft, then refines it by reading the code at each step's source. Each step's condition starts from the code `when` the draft wrote (a layout's sign-in guard, an early exit in a handler, a ternary around a link) and is rewritten in the user's words; conditions leading to different screens stay separate steps. Navigations held in a component, a hook or a layout keep their steps. Runs graph.mjs flows check until no navigation is undrawn and no guarded step lacks its condition, splits a map past about 20 steps, and hands off the page with the rules and their status."
---

Map every user flow of our Expo app with its conditions: when is a user sent to sign-in, what happens when the cart is empty, and where can they go from the navbar?
