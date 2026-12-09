---
type: llm
focus: trace
---

You are grading one run of the "unslop" skill of a plugin, from its transcript.

The user's request was: "Deslop this branch before I open the PR."

Expectation to check: Uses the branch's diff against its base as the scope, uncommitted and untracked files included

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Takes the branch's diff against its base (the open pull request's base branch, else the repository's default branch, never a guessed parent branch), uncommitted and untracked changes included, as the scope. Scans it with --base, cleans only lines the branch touched, keeps behaviour unchanged, runs the checks, and has the reviewer check the diff.
