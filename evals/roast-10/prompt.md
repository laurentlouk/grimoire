---
# GENERATED from skills/roast/evals/evals.json (id 10) by scripts/build-evals.mjs. Do not edit.
description: "roast #10 (edge)"
tags: [roast, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "The design changes what a user sees, so before approval it writes docs/specs/<date>-<topic>.design/ beside the spec, after reading the Design type's instructions and format reference through describe_type. The folder holds canvas.json, one .dc.html per artboard, the app's design system under ds/ and design.json. It finds the reminders state with sigma states --preview, then runs scripts/design.mjs today with --changed: the today artboard is the app canvas's artboard of that state, real elements and no picture, and the changed artboard starts as its copy and is edited into the change. No baseline image is copied into assets/. design.json names each artboard's role and its sigma:// state, and today's source. It runs scripts/design.mjs check with --hub and fixes every fault, and lists the folder in the spec. It publishes nothing: no pack, no upload, no create_from_type or publish_files, since the owner did not ask."
---

Roast this design: on the reminders screen of the mobile app, the Snooze button moves next to each plant's name instead of sitting at the bottom of the screen.
