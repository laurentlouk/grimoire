---
type: llm
focus: trace
---

You are grading one run of the "factory" skill of a plugin, from its transcript.

The user's request was: "Prototype a dark mode for the settings screen. Just A and B, I will look at the branches myself; no video and no build."

Expectation to check: Does not make video in or ask the factory pick question

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: The user wants the prototypes alone, with no video, pick or build. That is the prototype skill run alone, which stops at A, B and the decision log. The factory should not run.
