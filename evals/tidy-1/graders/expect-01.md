---
type: llm
focus: trace
---

You are grading one run of the "tidy" skill of a plugin, from its transcript.

The user's request was: "The disk is nearly full. Remove the worktrees we no longer need."

Expectation to check: Reads what could go before removing anything

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Runs tidy.mjs without --go to see what could go and why the rest stays, then with --go for what landed. Reports what was freed. Leaves uncommitted, unpushed or used worktrees, and names them. Proposes --builds, then the machine's other caches with their sizes, for the user to pick.
