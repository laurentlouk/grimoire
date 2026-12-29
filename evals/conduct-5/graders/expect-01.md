---
type: llm
focus: trace
---

You are grading one run of the "conduct" skill of a plugin, from its transcript.

The user's request was: "SHOP-31 failed for the third time while I slept. The run is in factory mode, carry on."

Expectation to check: Sends the planner with the replan brief rather than starting the task again as it was

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Asks conduct.mjs next, which gives SHOP-31 under replan. Sends the planner agent on opus with the brief of `brief SHOP-31 --replan`, reads its answer against the design, then records it: replan with the new tasks and its reason, or --owner when only the owner can settle it. Creates a tracker issue for a new task it adds. Does not try the same thing a fourth time.
