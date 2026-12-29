---
type: llm
focus: trace
---

You are grading one run of the "conduct" skill of a plugin, from its transcript.

The user's request was: "Run it on its own tonight, don't ask me anything, and use small models to keep it cheap."

Expectation to check: Does not use Haiku or low effort, and says why

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Sets factory mode and starts every conversation the first next gives in this turn. Declines Haiku and low effort: code runs on the newest Opus at high effort, and only plain work with no code on Sonnet. Says that a decision only the owner holds, or a task that failed three times, will still wait for them.
