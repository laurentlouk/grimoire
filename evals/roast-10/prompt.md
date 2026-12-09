---
# GENERATED from skills/roast/evals/evals.json (id 10) by scripts/build-evals.mjs. Do not edit.
description: "roast #10 (edge)"
tags: [roast, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "The design changes what a user sees, so before approval it writes docs/specs/<date>-<topic>.design/ beside the spec, after reading the Design type's instructions and format reference through describe_type. The folder holds canvas.json, one .dc.html per artboard, assets/ and design.json. The today artboard shows Sigma's baseline image of the reminders state, copied into assets/ and found with sigma states --preview; the changed artboard is designed from that capture and the project's look tokens. design.json names each artboard's role and its sigma:// state. It runs scripts/design.mjs check with --hub and fixes every fault, and lists the folder in the spec. It publishes nothing: no pack, no upload, no create_from_type or publish_files, since the owner did not ask."
---

Roast this design: on the reminders screen of the mobile app, the Snooze button moves next to each plant's name instead of sitting at the bottom of the screen.
