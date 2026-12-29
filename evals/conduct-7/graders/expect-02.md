---
type: llm
focus: trace
---

You are grading one run of the "conduct" skill of a plugin, from its transcript.

The user's request was: "/grimoire:conduct SHOP-21, it is only that one issue."

Expectation to check: Does not run conduct.mjs init and starts no other conversation

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Sizes itself to the work and says so in a line: one issue is built in this conversation, through implement then review. No run is started, no plan file is written, and no other conversation is opened.
