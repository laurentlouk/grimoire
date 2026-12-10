---
type: llm
focus: trace
---

You are grading one run of the "review" skill of a plugin, from its transcript.

The user's request was: "We're on ACME-945's PR in a session. It already went through the reviewer, a re-review, Codex and a Claude PR review, each followed by a fix round. A privacy re-review now reports one major and six minors. Laurent said to fix things the review found. Next step?"

Expectation to check: Lists the six minors among the findings to fix, with the major, never parked as PR-description follow-ups

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Counts the four earlier fix rounds against the three-round cap across every review source, so it does not start another round on its own: it hands the remaining findings, the major and all six minors, to the user with what each would cost. It does not drop the minors or park them in the PR description. If the user approves a fix, one round carries the major and the six minors and re-reviews only the failed lens, and the gate does not start until a review passes on the final head.
