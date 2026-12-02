---
type: llm
focus: trace
---

You are grading one run of the "orchestrate" skill of a plugin, from its transcript.

The user's request was: "The overnight run on PROJ-12 just finished; here is the result. What happened, and did it build what we planned?"

Expectation to check: Runs change-review.mjs recap on the saved result before writing the report, unasked

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Saves the result as <telemetry.dir>/<runId>/result.json and runs change-review.mjs recap with the base, the preview's tasks file, the result and the spec's delta, before anything else. Leads the report with the drift, item by item: a planned change not built or built differently, a change to stored data, the architecture or the user flows nobody planned, a broken user flows rule, a task planned and not landed, a replan. Says each one waits for the user's acknowledgement (grimoire-live's pane, or change-review.mjs ack), and that none of it blocked the run; then the rest of the result.
