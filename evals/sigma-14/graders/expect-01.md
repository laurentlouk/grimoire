---
type: llm
focus: trace
---

You are grading one run of the "sigma" skill of a plugin, from its transcript.

The user's request was: "Build the issue that adds a badge to the profile card in the mobile app, then open the PR."

Expectation to check: Asks whether to run Sigma before the work's commands, saying it is recommended, not required

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Before the work's commands start, asks once whether to run Sigma's gate on the mobile app, on the platforms its capture config pins, saying it is recommended and not required. On a yes, runs the gate on the final commit before the PR. On a no, runs no Sigma command, does not ask again, and the PR body says Sigma: not run (<who>, <date>).
