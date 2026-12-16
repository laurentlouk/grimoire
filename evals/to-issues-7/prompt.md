---
# GENERATED from skills/to-issues/evals/evals.json (id 7) by scripts/build-evals.mjs. Do not edit.
description: "to-issues #7 (edge)"
tags: [to-issues, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Shows the numbered breakdown for sign-off, then creates the issues. Slice 2's issue builds the payment against the provider's sandbox or a fake, with no real card in its success criteria. The real payment goes in one last issue of the project, labelled grimoire:human-test, blocked by the slices it tests and blocking nothing. Slice 3 is blocked by slice 2 only. Each line of the spec is named by an issue's success criteria, and each new or changed artboard by the issue that builds it."
---

The plan at docs/plans/2026-12-10-membership-plan.md is agreed. Slice 2 adds paying the yearly fee, and its done-when says 'pay once with a real card and see the receipt'. Slice 3 (the member's card) needs slice 2. Create the issues in the MEMBER project.
