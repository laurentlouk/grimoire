---
type: llm
focus: trace
---

You are grading one run of the "parallel" skill of a plugin, from its transcript.

The user's request was: "The load is at 280 on my Mac and room.mjs says the processor is 70% idle, with three iPhone simulators on that nobody holds. Two end-to-end suites are ready, one for api and one for web. Can they run now?"

Expectation to check: Runs both through conduct.mjs heavy, each with its own --uses name

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Yes, both, side by side: the load counts sleeping simulators, and the processor is idle. Runs each through conduct.mjs heavy, with --uses e2e:api for one and e2e:web for the other, in the background. Asks whose the simulators are before anyone shuts one down.
