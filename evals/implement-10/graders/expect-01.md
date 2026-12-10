---
type: llm
focus: trace
---

You are grading one run of the "implement" skill of a plugin, from its transcript.

The user's request was: "The PR for LEDGER-7 is open. I built it in a worktree at ../billing-ledger-7 on branch ledger-7, because the hub's configured checkout of the billing repo is busy on another task (it is on branch export-3). The spec has a delta. Finish the issue."

Expectation to check: Runs change-review.mjs recap with --checkout billing=<the worktree> rather than on the configured checkout

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Runs change-review.mjs recap with the PR's base, the tasks file, the same --delta, and --checkout billing=../billing-ledger-7, so the recap reads the billing repository from the worktree the branch lives in, not from the configured checkout on export-3. It checks the checkouts the recap names (its checkout lines, or 'Checkouts read' in recap.md) show branch ledger-7, and would run it again on the right checkout otherwise. Then it puts the drift at the top of the PR's data model and architecture section and tells the user.
