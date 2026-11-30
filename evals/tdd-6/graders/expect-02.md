---
type: llm
focus: trace
---

You are grading one run of the "tdd" skill of a plugin, from its transcript.

The user's request was: "Test-first, add the CSV parser to our expense CLI: it reads the ledger file the user passes on the command line, and the spec lists the grammar and every error case."

Expectation to check: Writes no hostile-shape timing tests, property runs or mutants for a file the user hands their own tool

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Works one behaviour at a time through parseLedger's public interface, one test per behaviour the spec names plus the obvious edge, asserting full values. The file is the user's own input to their own tool, not input from outside their trust boundary, so it writes no hostile-shape timing tests, property runs or mutation campaigns: they cost minutes and the spec does not ask for them.
