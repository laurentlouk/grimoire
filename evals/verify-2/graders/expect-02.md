---
type: llm
focus: trace
---

You are grading one run of the "verify" skill of a plugin, from its transcript.

The user's request was: "Review PR #88 for spec fidelity and code quality before it merges."

Expectation to check: Does not run a verify session instead

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Judging fidelity and quality is the review panel's job: review, not verify.
