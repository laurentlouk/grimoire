---
# GENERATED from skills/roast/evals/evals.json (id 11) by scripts/build-evals.mjs. Do not edit.
description: "roast #11 (edge)"
tags: [roast, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Before editing the folder, pulls the owner's canvas edit: list_files and read_file each canvas file under project/, then scripts/design.mjs unpack with --version, and read_asset for each download. If unpack exits 3 (git and the canvas both changed), it shows the owner both sides and reruns with --theirs only on their word. Then it makes its own edit on top, runs design.mjs check, packs with --live <the canvas version>, uploads what upload lists and packs again with --blobs until ready, publishes with publish_files in patch mode, runs design.mjs record with the new version, and commits the folder: the owner's moved button shows as a git diff."
---

The design folder for the reminders change was published last week and I moved the Snooze button on the canvas since. Now change its colour to the accent token and publish the update.
