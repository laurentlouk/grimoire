---
# GENERATED from skills/sigma/evals/evals.json (id 5) by scripts/build-evals.mjs. Do not edit.
description: "sigma #5 (edge)"
tags: [sigma, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Explains that this is an old copy of a hook grimoire no longer ships: Sigma is recommended, never required, and the person decides. Asks which they want: run the gate now (with --lock-wait, then retry the PR once it stamped), or remove the hub's old hook and its settings entry (the hub's files, changed only on their yes). Does neither unasked, never writes .sigma-green by hand, and never opens the PR another way around the hook."
---

gh pr create said: BLOCKED by the Sigma gate: this branch changes the UI of webapp (src/components/button.tsx) ... [repo /x/webapp: no .sigma-green stamp]. Just open the PR.
