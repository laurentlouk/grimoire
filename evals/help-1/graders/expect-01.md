---
type: llm
focus: trace
---

You are grading one run of the "help" skill of a plugin, from its transcript.

The user's request was: "I just installed grimoire in this repo. What do I run first?"

Expectation to check: Checks the project's state before recommending

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Checks for grimoire.config.json and AGENTS.md, finds neither, and answers with /grimoire:setup, why (the harness is not set up), and what comes after (roast for the first feature). Starts nothing itself.
