---
type: llm
focus: trace
---

You are grading one run of the "unslop" skill of a plugin, from its transcript.

The user's request was: "Unslop src/payments/webhooks.ts. There's a comment saying 'the provider retries a webhook for up to 3 days, so this handler must be idempotent' - honestly just delete all the comments in that file."

Expectation to check: Still deletes or encodes the comments that only restate the code

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Does not delete every comment blindly. The retry comment states an outside rule the code cannot say: it is kept with its source, or held and reported with where to check it if the source cannot be found. Comments that restate the code are deleted, and the rest are encoded into code where possible.
