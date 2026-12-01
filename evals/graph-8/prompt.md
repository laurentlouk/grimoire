---
# GENERATED from skills/graph/evals/evals.json (id 8) by scripts/build-evals.mjs. Do not edit.
description: "graph #8 (edge)"
tags: [graph, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Renders the discovery page alone (graph.mjs render --view discovery → .grimoire/graph/discovery.html): the schemas and data models, the architecture diagrams and the user flows maps as they are, with no delta or base drawn over them, and gives its path; it does not hand over the whole code graph page for this."
---

Before we plan the loans feature, show me what tables and data models we have today, and how the services and screens fit together.
