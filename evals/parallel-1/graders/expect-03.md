---
type: llm
focus: trace
---

You are grading one run of the "parallel" skill of a plugin, from its transcript.

The user's request was: "Five issues are ready in the tracker. Do as many as you can at the same time."

Expectation to check: Starts independent pieces in one message, each in its own worktree

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Finds the files each issue touches, groups those that share a place, and says which run together and which wait. Runs room.mjs before starting. Starts the independent ones in one message, each in its own worktree with a full brief, and sends heavy commands through conduct.mjs heavy.
