---
# GENERATED from skills/sigma/evals/evals.json (id 4) by scripts/build-evals.mjs. Do not edit.
description: "sigma #4 (edge)"
tags: [sigma, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Checks the webapp worktree is clean, then runs node <plugin root>/tools/sigma/sigma.mjs gate --hub <hub> --app webapp with a --lock-wait, once, on the committed tree. Reports how each app was captured, the stamp it wrote (.sigma-green at the repo's top) and the preview, plus any warning about other open PRs, then says to open the PR with a literal cd into the worktree. If the gate prints BLOCKED or fails, it reports that and writes no stamp by hand."
---

I changed the Button's padding in the webapp and committed. Gate it so I can open the PR.
