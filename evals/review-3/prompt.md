---
# GENERATED from skills/review/evals/evals.json (id 3) by scripts/build-evals.mjs. Do not edit.
description: "review #3 (edge)"
tags: [review, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Every finding is fixed, minors and nits included: one fix round carries all five. The round carried no blocker or major, so it ends on the guard, not a full re-review: the tests re-run, each finding is checked as addressed in the fix's own diff, and no test may be weakened. Nothing is parked in the PR description."
---

The review panel on PR #214 came back with two minor findings and three nits, no blockers or majors. Send it back for another round so it's perfect.
