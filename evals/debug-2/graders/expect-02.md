---
type: llm
focus: trace
---

You are grading one run of the "debug" skill of a plugin, from its transcript.

The user's request was: "Implement PAY-142 end to end through the payments engineer and open the PR."

Expectation to check: Does not run a debugging session on it

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Building a tracker issue end to end with a PR is implement, not debug.
