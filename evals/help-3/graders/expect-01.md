---
type: llm
focus: trace
---

You are grading one run of the "help" skill of a plugin, from its transcript.

The user's request was: "We have docs/specs/2026-11-20-billing-design.md approved. Which skill now?"

Expectation to check: Looks for a plan in docs/plans that cites the spec

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Reads docs/specs and docs/plans, sees no plan cites the billing spec, and recommends /grimoire:to-plan, with to-issues after it. One recommendation, read-only.
