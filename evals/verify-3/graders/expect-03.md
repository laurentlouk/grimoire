---
type: llm
focus: trace
---

You are grading one run of the "verify" skill of a plugin, from its transcript.

The user's request was: "PR #61 says it makes `report --all` 3x faster. Is that real? Check it before we merge."

Expectation to check: Says the claim is not reproduced when the numbers do not show it

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Measures the claimed number: base and head on the same machine with the same input, at least five runs each, the median and spread of each, preferring the repo's own benchmarks; says plainly if the claim does not reproduce. Also lists what the change reaches and runs the touched feature. Evidence only, no verdict.
