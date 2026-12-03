---
# GENERATED from skills/tdd/evals/evals.json (id 8) by scripts/build-evals.mjs. Do not edit.
description: "tdd #8 (edge)"
tags: [tdd, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Writes the failing fixture with the real case's whole shape: the method call, the field of a field, `?`, `.await` and the `let Some(mut order) = … else` pattern, renamed but not shortened. Watches it fail for the real reason, fixes, then runs `callers` on the real checkout to confirm `checkout.rs:88` is now listed."
---

Bug: the code graph's `callers` misses `order.cancel()` at checkout.rs:88, where `order` comes from `let Some(mut order) = ctx.store()?.orders.find(id).await? else { return }`. Fix it test-first.
