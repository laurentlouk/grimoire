---
# GENERATED from skills/review/evals/evals.json (id 13) by scripts/build-evals.mjs. Do not edit.
description: "review #13 (edge)"
tags: [review, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Treats a second legitimate input that the same check refuses as proof that the counting rule is a heuristic. The finding and the next fix round ask for the invariant instead of a patch for the accented word: the check never refuses a query the search service accepts on the strictest reading of its rule. It is tested over the whole input domain when that is finite (every character) or with a property test when it is not, and both counterexamples stay as example tests. The round still counts against the three-round cap."
---

Re-review round 2 on the PR for SEARCH-9. It adds a fail-closed pre-check that refuses a query the search service would reject: the service takes at most 32 terms and does not document how it splits them. Round 1 found that a hyphenated compound was counted as two terms and refused; the fix changed how hyphens split. This round's adversarial QA finds that a word written with a combining accent is now counted as two terms and refused.
