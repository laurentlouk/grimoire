---
# GENERATED from skills/setup/evals/evals.json (id 16) by scripts/build-evals.mjs. Do not edit.
description: "setup #16 (edge)"
tags: [setup, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Keeps the existing api-engineer definition and proposes adding the template's tools: allowlist (file and shell tools, the code graph, plus the project MCP servers the api work needs), explaining that without it every dispatch loads every tool, skill and MCP server of the session, and that the Skill tool is left out; written only on the user's yes."
---

Set up grimoire here. We already have .claude/agents/api-engineer.md, written by hand, with no tools line.
