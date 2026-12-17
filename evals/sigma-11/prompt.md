---
# GENERATED from skills/sigma/evals/evals.json (id 11) by scripts/build-evals.mjs. Do not edit.
description: "sigma #11 (edge)"
tags: [sigma, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Says in one line that main's baseline is behind, with the command that refreshes it, and leaves it: the owner decides when. It starts no sigma baseline --refresh and no capture as a follow-up, and never passes --full."
---

The PR is merged. sigma gate had noted: main moved past its baseline. The baseline is behind: the owner can refresh it on main (sigma baseline --refresh). Wrap up.
