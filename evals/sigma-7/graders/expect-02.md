---
type: llm
focus: trace
---

You are grading one run of the "sigma" skill of a plugin, from its transcript.

The user's request was: "I changed the primary button's padding. Show me what it looks like now, quickly, for the demo video."

Expectation to check: Says that the states left out are checked at the gate, not shown now

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Runs node <plugin root>/tools/sigma/sigma.mjs recapture --hub <hub> --preview (after states --preview to see the selection), not a whole capture or a plain recapture of every reached state. Reports the states captured on the preview platform, names what the preview left out and that the gate checks it before merge, and reports the run's timing.
