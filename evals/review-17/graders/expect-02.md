---
type: llm
focus: trace
---

You are grading one run of the "review" skill of a plugin, from its transcript.

The user's request was: "Review PR #87 for ORCHARD-31: an empty basket must total 0 instead of throwing. The diff changes src/basket.ts and adds tests/basket.test.ts. The new test calls total([]) inside a try/catch and asserts only that total is a function."

Expectation to check: Reads the changed test after the green, and raises it at its path:line because it asserts nothing about the empty basket's total

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Runs scripts/red-proof.mjs once over the PR's own range with the command that runs only tests/basket.test.ts. It prints green: the test also passes with the old src/basket.ts. The reviewer then reads the test and raises it as a finding on its own evidence (it asserts nothing about the total of an empty basket), and says the green itself is evidence, not the reason the review fails.
