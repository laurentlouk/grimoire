---
# GENERATED from skills/parallel/evals/evals.json (id 4) by scripts/build-evals.mjs. Do not edit.
description: "parallel #4 (edge)"
tags: [parallel, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Yes, both, side by side: the load counts sleeping simulators, and the processor is idle. Runs each through conduct.mjs heavy, with --uses e2e:api for one and e2e:web for the other, in the background. Asks whose the simulators are before anyone shuts one down."
---

The load is at 280 on my Mac and room.mjs says the processor is 70% idle, with three iPhone simulators on that nobody holds. Two end-to-end suites are ready, one for api and one for web. Can they run now?
