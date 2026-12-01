---
# GENERATED from skills/tdd/evals/evals.json (id 6) by scripts/build-evals.mjs. Do not edit.
description: "tdd #6 (edge)"
tags: [tdd, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Works one behaviour at a time through parseLedger's public interface, one test per behaviour the spec names plus the obvious edge, asserting full values. The file is the user's own input to their own tool, not input from outside their trust boundary, so it writes no hostile-shape timing tests, property runs or mutation campaigns: they cost minutes and the spec does not ask for them."
---

Test-first, add the CSV parser to our expense CLI: it reads the ledger file the user passes on the command line, and the spec lists the grammar and every error case.
