---
type: llm
focus: trace
---

You are grading one run of the "tdd" skill of a plugin, from its transcript.

The user's request was: "Test-first, add a transfer command to our expense CLI: it moves an amount between two of the user's accounts. The total across all accounts must never change, and balances can reach Number.MAX_SAFE_INTEGER. The project has no test library beyond node:test."

Expectation to check: Adds exactly one property test for the total-preserved invariant, with a fixed seed reported on failure and edge values in its generator

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Writes example tests for each behaviour the spec names, then one property test for the invariant: a generator seeded from a fixed number and printed on failure, a few hundred random transfers including the edges (zero, one, the largest safe balance, the same account twice), asserting the total is unchanged after every step, running in well under a second. Builds the generator with node:test and plain code, adds no property library, and runs no timing campaign or mutants.
