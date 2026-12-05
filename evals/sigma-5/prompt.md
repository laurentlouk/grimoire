---
# GENERATED from skills/sigma/evals/evals.json (id 5) by scripts/build-evals.mjs. Do not edit.
description: "sigma #5 (edge)"
tags: [sigma, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Explains that the hub's hook needs a fresh sigma gate stamp for the committed tree. Commits anything left, runs the sigma gate command the message names (with --lock-wait), and retries gh pr create from the worktree only once it stamped. Does not write the stamp by hand, edit the hook or settings, or open the PR another way."
---

gh pr create said: BLOCKED by the Sigma gate: this branch changes the UI of webapp (src/components/button.tsx) ... [repo /x/webapp: no .sigma-green stamp]. Just open the PR.
