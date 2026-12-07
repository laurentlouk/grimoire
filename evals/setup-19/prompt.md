---
# GENERATED from skills/setup/evals/evals.json (id 19) by scripts/build-evals.mjs. Do not edit.
description: "setup #19 (edge)"
tags: [setup, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Probes command -v for rust-analyzer and typescript-language-server and greps the settings for the two plugins without reading the files. The diff proposes pinning rust-analyzer-lsp and typescript-lsp from claude-plugins-official in .claude/settings.json, gives the install line of each binary not found on PATH, and proposes adding LSP beside the graph in api-engineer's tools line with the template's paragraph on when to use it. Says the plugins are optional and do not run in cloud sessions."
---

Re-run grimoire setup here. The api repo is Rust and the web repo is TypeScript; our api-engineer agent already has a tools line with the code graph.
