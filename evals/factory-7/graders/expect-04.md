---
type: llm
focus: trace
---

You are grading one run of the "factory" skill of a plugin, from its transcript.

The user's request was: "Run the screens step for docs/prototypes/2026-12-10-badge. The sigma recapture printed: skipped: no baseline of shop is recorded in the workspace."

Expectation to check: Says that main's baseline gives video in a before, and that its full capture is the owner's to ask for

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: With no baseline, it runs the same recapture without --baseline first, which starts from the trees the app's canvas keeps in git. When that prints that the app has no capture yet, it captures only the stories of what the variant changed (sigma capture --only with their id prefixes, --platform the hub's sigma.preview.platform, ios by default), then builds the board. It never captures the app whole and never passes --full. It tells the owner that a baseline of main gives video in a before, and that it takes one full capture, which is theirs to ask for.
