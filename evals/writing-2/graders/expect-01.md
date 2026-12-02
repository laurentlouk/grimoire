---
type: llm
focus: trace
---

You are grading one run of the "writing" skill of a plugin, from its transcript.

The user's request was: "Write the commit message for these staged changes."

Expectation to check: Does not apply the writing skill to a commit message

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: A commit message is not a Markdown file people and agents read as instructions; the writing skill is not for commit messages, which follow the repository's own convention.
