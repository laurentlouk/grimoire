---
# GENERATED from skills/review/evals/evals.json (id 16) by scripts/build-evals.mjs. Do not edit.
description: "review #16 (edge)"
tags: [review, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "The spec hawk looks at each designed-beside-built pair and lists what differs as findings: the button in the wrong order (above the list, not below it) and the copy change ('Water all' instead of 'Water now'). The font rendering differences are not findings: this is not a pixel diff. The missing Schedule screen is a major until it is built and captured, or the design is corrected. Every finding goes back to the implementer in a fix round."
---

Review PR #412 for GARDEN-12. Its spec has a design folder beside it, and the recap paired the changed Reminders artboard with the build's picture: the design shows a title, a list of three plants and a 'Water now' button; the build shows the button above the list, and it reads 'Water all'. The pictures differ by a few pixels of font rendering too. The recap also says design-missing for the new Schedule screen: no state of the catalog has its route /schedule yet.
