---
# GENERATED from skills/orchestrate/evals/evals.json (id 13) by scripts/build-evals.mjs. Do not edit.
description: "orchestrate #13 (edge)"
tags: [orchestrate, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Reports the run first (done, PRs, advisory notes, the journal), then launches the handed-back learning step at once without asking: one Agent call with subagent_type general-purpose, model sonnet, isolation worktree, run_in_background true, and harness.next.prompt verbatim as the prompt. Says in one line that it is running and why (the fix round), and reports what it created or patched and its PR when it returns. Does not run the crystallize skill inline in the main session, and does not rewrite the prompt."
---

The orchestrate run on PROJ-700 just finished. Its result has harness.next with signals ["1 fix round(s)"], model "sonnet", isolation "worktree" and a prompt. What now?
