---
type: llm
focus: trace
---

You are grading one run of the "factory" skill of a plugin, from its transcript.

The user's request was: "/grimoire:factory let a shop owner export a month of orders as a CSV file"

Expectation to check: On a pick of A or B, plans, files the issues and launches orchestrate on that variant's spec, comparing the preview estimate with video in's

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Runs the prototype skill on the intent, which asks nothing and writes docs/prototypes/<date>-<topic>/ with A and B. When the workspace has a sigma block, captures each variant in its worktree and records the hubs in prototype.json. Runs reel facts in --prototype on the folder, dispatches the narrator with skills/factory/narrate.md, checks it with reel narrated, renders video-in.mp4 in the background and starts reel serve. Asks the pick with AskUserQuestion: header "Factory pick", the question naming docs/prototypes/<id>, options A, B and Neither, single-select. Reads pick.json written by the hook; on A or B runs to-plan, to-issues and orchestrate on the picked spec, executing without a second question when the preview estimate is at most 1.5 times video in's.
