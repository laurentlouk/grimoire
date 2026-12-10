---
# GENERATED from skills/review/evals/evals.json (id 14) by scripts/build-evals.mjs. Do not edit.
description: "review #14 (edge)"
tags: [review, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "The spec hawk lists each rule of the nearest AGENTS.md whose scope the diff touches, each with a verdict and the path:line it checked: the preview-fixture rule against the new ConfirmDeletion panel, which has none (a major), and the error-mapping rule against the deletion's error paths. Adversarial QA traces the flow's own requests, the revoke-tokens call first, through the global response handler: a locked answer to that request clears isDeleting mid-flow and lets the route guard redirect during the deletion, which is a major."
---

Review the PR for ACCOUNT-12. It adds a new ConfirmDeletion panel component, and changes account deletion so the app first sends a revoke-tokens request, then deletes the account, while an isDeleting flag keeps the route guard from redirecting. The app's AGENTS.md says every new UI component has a preview fixture, and that an error mapped to another type keeps its original code. The HTTP client has a global response handler that clears session flags, isDeleting among them, when an answer says the account is locked.
