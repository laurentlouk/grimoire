---
type: llm
focus: trace
---

You are grading one run of the "prototype" skill of a plugin, from its transcript.

The user's request was: "Roast the CSV export design with me. I want to answer the open questions myself, one at a time."

Expectation to check: Does not start the prototype skill or build any prototype

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: The owner wants to answer the questions; that is roast, which asks the owner's decisions one per message. The prototype skill answers them itself and asks nothing, so it should not run.
