---
type: llm
focus: trace
---

You are grading one run of the "parallel" skill of a plugin, from its transcript.

The user's request was: "Three test suites just failed on timeouts, in different places each time. Start two more tasks to catch up."

Expectation to check: Says that the machine is overloaded rather than the code broken

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Reads that pattern as an overloaded machine. Runs room.mjs, starts no heavy work, runs the failed suites again alone before looking for a cause, and says why more work now would be slower. Offers light work meanwhile.
