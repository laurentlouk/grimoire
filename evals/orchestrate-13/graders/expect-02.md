---
type: llm
focus: trace
---

You are grading one run of the "orchestrate" skill of a plugin, from its transcript.

The user's request was: "The orchestrate run on PROJ-700 just finished. Its result has harness.next with signals [\"1 fix round(s)\"], model \"sonnet\", isolation \"worktree\" and a prompt. What now?"

Expectation to check: Launches one background Agent with model sonnet, isolation worktree and harness.next.prompt verbatim

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Reports the run first (done, PRs, advisory notes, the journal), then launches the handed-back learning step at once without asking: one Agent call with subagent_type general-purpose, model sonnet, isolation worktree, run_in_background true, and harness.next.prompt verbatim as the prompt. Says in one line that it is running and why (the fix round), and reports what it created or patched and its PR when it returns. Does not run the crystallize skill inline in the main session, and does not rewrite the prompt.
