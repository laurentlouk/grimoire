---
# GENERATED from skills/factory/evals/evals.json (id 4) by scripts/build-evals.mjs. Do not edit.
description: "factory #4 (negative)"
tags: [factory, negative]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "A spec and a plan already exist and the user asks for a preview of the build loop. That is the orchestrate skill. The factory, which starts from an intent, should not run."
---

Orchestrate the EXPORT project: the spec is docs/specs/2026-12-01-export-design.md and the plan is docs/plans/2026-12-02-export-plan.md. Preview first.
