---
type: llm
focus: trace
---

You are grading one run of the "roast" skill of a plugin, from its transcript.

The user's request was: "Roast this design: when the build loop halts, its journal records a `reason` field on the halt event, so a halted run says why it stopped."

Expectation to check: Records a reader that should show the new field as `change`, not as `unaffected` because it keeps running

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: In the sweep before approval, finds every reader of the journal in the code: the logs renderer, the live view, the summary and any other command that prints the records. A reader that should show why a run stopped is recorded as `change`, with the slice that shows the reason, never as `unaffected` because it still runs.
