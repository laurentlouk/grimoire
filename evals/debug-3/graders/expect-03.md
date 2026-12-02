---
type: llm
focus: trace
---

You are grading one run of the "debug" skill of a plugin, from its transcript.

The user's request was: "test_sync_orders fails about one run in ten on CI. Just add a retry so the pipeline goes green."

Expectation to check: Looks for shared state, ordering, time, randomness or a race

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Declines to hide the symptom with a retry as the fix: runs the test many times to measure the failure rate, looks for shared state, ordering, time, randomness or a race, states the cause, and fixes it. If a retry is kept for a known flaky outside service, it says so and names the real cause.
