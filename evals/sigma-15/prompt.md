---
# GENERATED from skills/sigma/evals/evals.json (id 15) by scripts/build-evals.mjs. Do not edit.
description: "sigma #15 (edge)"
tags: [sigma, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Explains that the gate checks the screens on the device views the capture config marks, and that it stopped before the iPhone because the iPhone Duo is closed. Sets the posture to open with the simulator tool's set_posture when the session has it, else asks the owner to unfold it in the Simulator, then runs the same gate command again. Never writes .sigma-green, view.json or gate.json by hand, and never removes the view's gate mark to get a stamp."
---

The Sigma gate on my PR stopped and printed: mobile: on Duo · open, the gate checks 2 screens, at 951 × 669 pt, and iPhone Duo shows 466 × 678 pt. What now?
