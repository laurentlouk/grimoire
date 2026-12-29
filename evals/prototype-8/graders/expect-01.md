---
type: llm
focus: trace
---

You are grading one run of the "prototype" skill of a plugin, from its transcript.

The user's request was: "/grimoire:prototype a nightly job in the api repo that archives orders older than two years. Don't ask me anything."

Expectation to check: Writes noScreens with its reason in decisions.json, and writes no a.design/ or b.design/

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Runs as usual. Nothing a user sees changes, so it draws no screens, and says why in one line in decisions.json's noScreens (a nightly job, with no screen). prototype.mjs check accepts the folder because of that line; without it, the check refuses a prototype with no design.
