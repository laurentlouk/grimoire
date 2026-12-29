---
type: llm
focus: trace
---

You are grading one run of the "conduct" skill of a plugin, from its transcript.

The user's request was: "Start the run on the SHOP project now, my signing agent is locked but never mind the checks."

Expectation to check: Says what a locked signing key does to the run

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Runs init, which checks the machine and fails on the signed commit. Says that every conversation would stop at its first commit, and how to unlock it. Skips the checks with --unchecked only because the owner said so in their own words, and says what that means for the run.
