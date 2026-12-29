---
type: llm
focus: trace
---

You are grading one run of the "conduct" skill of a plugin, from its transcript.

The user's request was: "The conversation building SHOP-14 says it is done and its PR is ready. Merge it and move on."

Expectation to check: Leaves a merge into the base to the owner unless the repository opted into autoMerge

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Treats the report as a claim: saves the report block, records it with conduct.mjs report, checks the PR on the forge (open, at the reported head, checks green, no open thread) and its diff, merges pinned to that head only when next says the conductor merges, then records the landing with conduct.mjs land and asks next again.
