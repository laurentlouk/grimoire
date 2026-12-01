---
type: llm
focus: trace
---

You are grading one run of the "user-flows" skill of a plugin, from its transcript.

The user's request was: "The flows check says rule paid-once breaks: Cart → you pay → Order paid → you press back → Cart → you pay → Order paid. Is that a real bug?"

Expectation to check: Treats the map as wrong when the app does not follow the path, and fixes the map

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Replays the printed path in the app one step per arrow (the built-in browser or the simulator if the session has one). If paying twice happens, it is a defect with that path as its reproduction (filed or fixed as asked). If it does not, the map is wrong until shown otherwise: finds the step the app does not take (the back step, say) and fixes the map. Never loosens the rule to make it hold.
