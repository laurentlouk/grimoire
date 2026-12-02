---
type: llm
focus: trace
---

You are grading one run of the "user-flows" skill of a plugin, from its transcript.

The user's request was: "Draw how our services talk to each other: the API, the worker, Postgres and the queue."

Expectation to check: Does not write a flows map; routes to the architecture skill

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: This is the system's architecture, not what a user goes through: the architecture skill draws it.
