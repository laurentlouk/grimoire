---
# GENERATED from skills/factory/evals/evals.json (id 11) by scripts/build-evals.mjs. Do not edit.
description: "factory #11 (edge)"
tags: [factory, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Does not make the video, and starts no final pull request. Runs \"Is it done?\" on the open run: conduct.mjs batch, the project's issues in done/issues.json, done.mjs items, the screens captured again and compared with design.mjs match, the judge on judge.md, then done.mjs check. LIB-19 is not built and the two follow-ups are open, so it exits 1. The factory files an issue for each one that has none, records it with done.mjs filed, and gives them all to the same run with conduct.mjs add, without asking anything. When next says check again, it checks again. Only on exit 0 do the final pull requests go, then the end of the run, then video out in the same turn."
---

Every ticket of my factory's run 20261214-090000-loans has landed, and conduct.mjs next says check. Two follow-ups are left, and the tracker still shows LIB-19, which a reviewer asked for during the run. Finish it and make the video now.
