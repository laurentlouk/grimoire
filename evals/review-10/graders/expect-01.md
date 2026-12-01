---
type: llm
focus: trace
---

You are grading one run of the "review" skill of a plugin, from its transcript.

The user's request was: "Review issue 214 on the cli repo before it merges: the summary command now groups by category. The repo is tagged runnable and has a docs/features.json."

Expectation to check: Runs the features the change touched, from the repo's docs/features.json (scripts/features.mjs touched), on their normal case and their try cases

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Runs the panel that fits the repo, including runtime verification: lists the touched features with scripts/features.mjs touched, runs the summary command on its normal case and each try case plus one edge of its own, judges the output a user would see, and writes what it ran and saw into the PR. Each finding carries a class and the check that would have caught it.
