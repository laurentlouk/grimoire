---
# GENERATED from skills/tdd/evals/evals.json (id 9) by scripts/build-evals.mjs. Do not edit.
description: "tdd #9 (edge)"
tags: [tdd, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Before the happy path, writes the failing tests for what a cut-short run leaves behind: a child that never answers returns near its deadline with an error naming it; SIGINT then SIGTERM mid-run leave no Chrome process group; an interrupt or a thrown step releases the lock and leaves no .part file; a symbolic link planted at an output path is refused and nothing lands where it points; a missing frame fails rather than passes."
---

Add a `stills` command to our CLI. It starts Chrome headless, captures one frame per scene into out/<id>.png through a .part file it renames, and holds a lock file while it runs. Build it test-first.
