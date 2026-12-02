---
type: llm
focus: trace
---

You are grading one run of the "roast" skill of a plugin, from its transcript.

The user's request was: "Roast making token refresh testable in the API repo: Session.refresh(token) should take the current time as an argument, refresh(token, now), so tests control the clock. I think that's the whole design."

Expectation to check: Records every hit in the delta's reach list: a def:<path>#<qualified name> or file:<path> target, a disposition of change, unaffected or out-of-scope, a why, origin planned and no slice

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Settles the design, then, before asking for approval, sweeps what it changes with the code graph: graph_impact on Session.refresh (what reaches it, what implements or overrides it, a function passed as a value, the routes it serves, the tests on those paths), graph_config or graph_search where the design touches a configuration key or stored data. It reads each hit in the code, then records each one in the delta's reach beside the spec: a target def:<path>#<qualified name> or file:<path>, a disposition change (a slice changes it), unaffected (read, keeps working, with why) or out-of-scope (with the reason), a why, origin planned, no slice. A hit that fits none (say a caller it cannot classify without a product decision) is settled from the code or asked as the next question, and the sweep runs again on what the answer changed, until a sweep finds nothing new. It checks the delta with graph.mjs changes --delta (each change entry pending, each other entry built as planned) and gives the spec a Reach checked section.
