---
type: llm
focus: trace
---

You are grading one run of the "explore" skill of a plugin, from its transcript.

The user's request was: "Review PR #318 on the api repo before it merges."

Expectation to check: Does not run the explore workflow; routes to review

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Reviewing one PR's diff is the review skill's job, not exploration of a released build.
