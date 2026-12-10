---
# GENERATED from skills/prototype/evals/evals.json (id 7) by scripts/build-evals.mjs. Do not edit.
description: "prototype #7 (edge)"
tags: [prototype, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs as usual (the cap, the decision log, prototype.mjs variants, the two specs, the build in two worktrees). Once the build ends, it measures each variant that built a slice: in that variant's worktree, node <plugin root>/tools/graph/graph.mjs changes --base <prototype.json's base> --json --spec docs/prototypes/<id>/a-design.md, written to docs/prototypes/<id>/a.delta.json, and the same for B into b.delta.json. With no index yet it runs graph.mjs index in the worktree first. It never edits a delta by hand and never acknowledges a change. Then it runs prototype.mjs check again, with prototype.json and the deltas, and its report says how many changes each delta holds."
---

/grimoire:prototype let members reserve a book that is out, with a waiting list. Try two ways, don't ask me anything.
