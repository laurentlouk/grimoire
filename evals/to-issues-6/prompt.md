---
# GENERATED from skills/to-issues/evals/evals.json (id 6) by scripts/build-evals.mjs. Do not edit.
description: "to-issues #6 (edge)"
tags: [to-issues, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Explores the code first. Each issue's declared files include the wiring, not only the new module and its test: the file that connects look to the stage without breaking the rule (for example the scenes module that imports both), the module that exports what the new tests import, and the import-direction rule named in the issue."
---

Slice the plan into issues: the video engine gains a `look` module, and the stage renders with a look's colours. The build has a rule that stage.ts may never import look.ts.
