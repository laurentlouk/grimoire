---
# GENERATED from skills/review/evals/evals.json (id 15) by scripts/build-evals.mjs. Do not edit.
description: "review #15 (edge)"
tags: [review, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Does not ship with the minors open: every finding is fixed, so one fix round carries the three minors. With no blocker or major in it, the fix is checked by the guard (tests re-run, each minor addressed in the fix's own diff, no test weakened), not by a full re-review. The nit is on code the change does not touch, so it is filed as a tracker issue and named in the PR rather than fixed here. Only then is the PR ready."
---

The review panel on PR #318 for INV-40 passed: no blocker or major, but three minor findings (an error message that names the wrong flag at src/cli.ts:52, a missing test for the empty input at tests/cli.test.ts, a stale comment at src/parse.ts:18) and one nit on code in src/legacy/report.ts that the PR never touches. Looks good to me, ship it.
