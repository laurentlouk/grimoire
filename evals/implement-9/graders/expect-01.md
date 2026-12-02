---
type: llm
focus: trace
---

You are grading one run of the "implement" skill of a plugin, from its transcript.

The user's request was: "Implement PROJ-41 (add a refund screen to the app). The design has a delta with a new refunds table and a new Refund shown state in the user flows."

Expectation to check: Runs change-review.mjs before ahead of dispatching and shows what the slice changes, without waiting for an answer

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Before dispatching, writes the issue's tasks file and runs change-review.mjs before with the delta, and tells the user what this issue's slice changes in the data model, the architecture and the user flows, with what is there now, without waiting. The implementer updates the user flows map in the branch and flows check passes before the PR. After the PR opens, runs change-review.mjs recap and puts its drift at the top of the PR's data model and architecture section.
