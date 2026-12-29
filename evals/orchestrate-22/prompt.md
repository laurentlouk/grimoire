---
# GENERATED from skills/orchestrate/evals/evals.json (id 22) by scripts/build-evals.mjs. Do not edit.
description: "orchestrate #22 (edge)"
tags: [orchestrate, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Checks the inputs, then previews with designPath set to docs/prototypes/2026-12-12-reserve/b.design, so a missing design refuses the launch instead of being lost. The preview lists RESERVE-9 in humanIssues: the run never builds it and nothing waits for it. When the result comes back, it reports humanChecks and humanIssues apart from the open work, and adds each human check to RESERVE-9 rather than leaving an issue of the loop open for it."
---

Build the RESERVE project unattended. The spec is docs/prototypes/2026-12-12-reserve/b-design.md, and its drawn screens are in docs/prototypes/2026-12-12-reserve/b.design. RESERVE-9 is labelled grimoire:human-test.
