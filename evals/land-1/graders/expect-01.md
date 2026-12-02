---
type: llm
focus: trace
---

You are grading one run of the "land" skill of a plugin, from its transcript.

The user's request was: "PR #214 passed review but CI is red and there are six unresolved comments. Get it merged."

Expectation to check: Gives each unresolved thread one action: fix, ticket, decline with a reason, or ask the user

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Reads the PR's state with gh (naming the repository), lists each unresolved thread with one action (fix with a commit, ticket, decline with a reason, or ask the user), shows the replies before posting them, reads the failing checks' logs and reproduces them locally, fixes the causes, pushes to the PR's branch only, and watches until a person merges. Never merges by itself, never skips or loosens a check, and names crystallize as the next step after the merge.
