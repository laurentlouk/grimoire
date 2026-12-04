---
type: llm
focus: trace
---

You are grading one run of the "sigma" skill of a plugin, from its transcript.

The user's request was: "Compare the capture in captures/old with the one in captures/new and tell me if anything changed."

Expectation to check: Runs tools/sigma/sigma.mjs compare with the reference first and the new capture second

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Finds the plugin root two directories above the SKILL.md and runs node <root>/tools/sigma/sigma.mjs compare captures/old captures/new from the project root. Reports the differences it printed, section by section, or that there are none, and the exit code's meaning.
