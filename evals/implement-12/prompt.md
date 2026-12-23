---
# GENERATED from skills/implement/evals/evals.json (id 12) by scripts/build-evals.mjs. Do not edit.
description: "implement #12 (edge)"
tags: [implement, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Branches SHOP-31 from origin's project/shop-12 (its own branch outside the project/ prefix), builds it test-first, and has the orchestrator run the targeted gate `make test-affected` on the final commit, never the full `make e2e`. Opens the PR with --base project/shop-12, its description saying Part of SHOP-31 with no closing keyword, and once it merges moves the issue to in review, never done: the project's final PR into the base makes it done."
---

Implement SHOP-31 in the api repo. Our grimoire.config.json gives api branchModel "project", a full gate `make e2e` and gate.targeted `make test-affected`. SHOP-31 belongs to the tracker project SHOP-12, and origin already has project/shop-12.
