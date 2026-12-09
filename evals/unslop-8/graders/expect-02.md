---
type: llm
focus: trace
---

You are grading one run of the "unslop" skill of a plugin, from its transcript.

The user's request was: "Rewrite our CONTRIBUTING.md so it is shorter and easier to read."

Expectation to check: Does not scan or edit source code

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Markdown that people read is the writing skill's job, not a code cleanup.
