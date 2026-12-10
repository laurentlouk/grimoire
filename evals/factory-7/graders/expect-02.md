---
type: llm
focus: trace
---

You are grading one run of the "factory" skill of a plugin, from its transcript.

The user's request was: "Run the screens step for docs/prototypes/2026-12-10-badge. The sigma recapture printed: skipped: no baseline of shop is recorded in the workspace."

Expectation to check: Says that recording main's baseline would make the next run take minutes and give video in a before

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: With no baseline, it captures that app in each variant's worktree on the preview platform only (sigma capture with --platform, the hub's sigma.preview.platform, ios by default), then builds the board. It tells the owner that a baseline recorded once on main would make the next factory run take minutes and give video in a before.
