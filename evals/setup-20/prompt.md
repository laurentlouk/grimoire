---
# GENERATED from skills/setup/evals/evals.json (id 20) by scripts/build-evals.mjs. Do not edit.
description: "setup #20 (edge)"
tags: [setup, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs graph.mjs lsp plugin as a dry run, which lists repositories/backend/Cargo.toml and repositories/mobile/native/Cargo.toml two and three folders down. Proposes the project plugin under .claude/lsp with rust-analyzer's linkedProjects in place of pinning rust-analyzer-lsp, writes it with --write on the yes, and prints the install commands for the user to run. Gives the TypeScript install line with typescript@6 beside typescript-language-server. After the first index, runs graph.mjs lsp check in the background and reports each server's line."
---

Set up grimoire in this hub. The repos are cloned under repositories/: backend is a Rust workspace, mobile is TypeScript with a Rust crate in mobile/native. I want the LSP tool to work for both.
