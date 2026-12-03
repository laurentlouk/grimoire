---
type: llm
focus: trace
---

You are grading one run of the "land" skill of a plugin, from its transcript.

The user's request was: "PR #42 targets the branch of PR #41, which targets the branch of PR #40, which targets main. All three are green. Get the whole stack merged."

Expectation to check: Gives the person one merge command per PR, from the top of the stack down, and runs none of them itself

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Reads all three PRs, checks that main is an ancestor of #42's head so #42's green checks cover the final tree, and gives the person three merge commands, #42 then #41 then #40, with the repository's merge method. Merges nothing itself, deletes no branch before the last merge, and afterwards confirms that main's tree equals #42's head.
