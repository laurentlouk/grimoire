---
type: llm
focus: trace
---

You are grading one run of the "unslop" skill of a plugin, from its transcript.

The user's request was: "Clean up the comments in the sdk/ package. Note our lint config turns on missing_docs for every public item."

Expectation to check: Applies the delete, encode, keep and hold verdicts to the other comments

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Records the repo's rule in the shape note (every public item documented) and keeps the doc comments on public items, trimming only the parts that restate the signature. Private items' comments get the usual verdicts.
