---
type: llm
focus: trace
---

You are grading one run of the "tidy" skill of a plugin, from its transcript.

The user's request was: "Clean up this function, it reads badly."

Expectation to check: Does not run tidy

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Cleaning code is unslop, not tidy.
