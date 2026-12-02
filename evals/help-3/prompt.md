---
# GENERATED from skills/help/evals/evals.json (id 3) by scripts/build-evals.mjs. Do not edit.
description: "help #3 (edge)"
tags: [help, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Reads docs/specs and docs/plans, sees no plan cites the billing spec, and recommends /grimoire:to-plan, with to-issues after it. One recommendation, read-only."
---

We have docs/specs/2026-11-20-billing-design.md approved. Which skill now?
