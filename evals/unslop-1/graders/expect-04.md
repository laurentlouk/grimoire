---
type: llm
focus: trace
---

You are grading one run of the "unslop" skill of a plugin, from its transcript.

The user's request was: "Our backend has comments everywhere and half of them just repeat the code. Clean up services/billing so the code explains itself."

Expectation to check: Turns at least one comment into code (a rename, a named type, an extracted function, an assert or a test) instead of deleting it

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Runs scripts/unslop-scan.mjs on services/billing, reads the declared architecture and conventions and writes the shape note before any edit, gives each comment one verdict (delete only what the code beside it already says, encode units, ranges and rules into names, types, asserts or tests, keep outside rules and public contracts, hold what it could not check), runs the module's tests, type check and lint after each batch, has the independent reviewer review the diff with the slop lens, and reports in the unslop format.
