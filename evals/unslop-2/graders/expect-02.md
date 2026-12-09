---
type: llm
focus: trace
---

You are grading one run of the "unslop" skill of a plugin, from its transcript.

The user's request was: "The checkout total is off by a cent for some carts since last week's release. Find out why and fix it."

Expectation to check: Does not start a comment or slop cleanup

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: A wrong result with an unknown cause is debug, not unslop.
