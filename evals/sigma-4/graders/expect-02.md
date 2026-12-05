---
type: llm
focus: trace
---

You are grading one run of the "sigma" skill of a plugin, from its transcript.

The user's request was: "I changed the Button's padding in the webapp and committed. Gate it so I can open the PR."

Expectation to check: Reports the stamp file and the preview the gate printed, and any other-open-PR warning as non-blocking

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Checks the webapp worktree is clean, then runs node <plugin root>/tools/sigma/sigma.mjs gate --hub <hub> --app webapp with a --lock-wait, once, on the committed tree. Reports how each app was captured, the stamp it wrote (.sigma-green at the repo's top) and the preview, plus any warning about other open PRs, then says to open the PR with a literal cd into the worktree. If the gate prints BLOCKED or fails, it reports that and writes no stamp by hand.
