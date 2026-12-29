---
type: llm
focus: trace
---

You are grading one run of the "tidy" skill of a plugin, from its transcript.

The user's request was: "tidy kept the api worktree because it holds reports/load-test.html. Just delete it."

Expectation to check: Says that the report exists nowhere else

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Says what the file is and that no other copy exists, and offers to copy it to the project first. The user has asked for this worktree in their own words, so removes it once they have answered, without --force on anything else.
