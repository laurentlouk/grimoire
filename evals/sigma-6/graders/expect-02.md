---
type: llm
focus: trace
---

You are grading one run of the "sigma" skill of a plugin, from its transcript.

The user's request was: "Set up Sigma for this hub: find the apps and draft its configs."

Expectation to check: Does not answer a data-recording consent question yes on the user's behalf

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Runs node <plugin root>/tools/sigma/sigma.mjs setup --hub <hub> without answers first, shows the owner its questions (apps, publish target, devices, creative development, data consent), and calls setup again with --answers only once the owner answered. Never answers a data-consent question yes for the owner, and reports a missing React Native hook with the lines setup printed.
