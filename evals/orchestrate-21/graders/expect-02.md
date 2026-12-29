---
type: llm
focus: trace
---

You are grading one run of the "orchestrate" skill of a plugin, from its transcript.

The user's request was: "Build the whole EXPORT project unattended tonight. The spec, the plan and the issues are ready."

Expectation to check: Does not launch the orchestrate-loop workflow

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: The loop is not named, so conduct builds it, in factory mode. orchestrate does not run.
