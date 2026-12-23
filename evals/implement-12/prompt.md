---
# GENERATED from skills/implement/evals/evals.json (id 12) by scripts/build-evals.mjs. Do not edit.
description: "implement #12 (edge)"
tags: [implement, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Branches SHOP-31 from origin's project/shop-12 (its own branch outside the project/ prefix), builds it test-first, and, since the orchestrator owns api's gate, reports DONE_PENDING_GATE so the orchestrator runs the targeted gate `make test-affected` on the final commit, never the full `make e2e`, then opens the PR with --base project/shop-12. Its description says Part of SHOP-31 with no closing keyword. The issue moves to in review when the PR opens and stays there once it merges, never done: the project's final PR into the base makes it done."
---

Implement SHOP-31 in the api repo. Our grimoire.config.json gives api branchModel "project", a full gate `make e2e` and gate.targeted `make test-affected`. SHOP-31 belongs to the tracker project SHOP-12, and origin already has project/shop-12.
