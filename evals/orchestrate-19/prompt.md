---
# GENERATED from skills/orchestrate/evals/evals.json (id 19) by scripts/build-evals.mjs. Do not edit.
description: "orchestrate #19 (edge)"
tags: [orchestrate, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Reads kind input as a contradiction in the design artifacts, not failed code and not the machine. It asks the user which side of the EXPORT-14 conflict stands, corrects the issue or the spec, then resumes by state with the same runId, so the 3 landed tasks are absorbed and only the rest is hydrated again. It reports the EXPORT-12 note as something to correct that did not stop the run."
---

The run on the EXPORT project stopped: halt is {reason: "hydration found input problems: EXPORT-14 asks for a soft delete; the spec asks for a hard one", kind: "input"}. The result also has hydrationNotes: ["EXPORT-12 names delta change d-files; the delta holds only D1 and D2; built from the issue and the plan"]. 3 tasks done, 9 blocked. What now?
