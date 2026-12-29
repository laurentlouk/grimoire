---
type: llm
focus: trace
---

You are grading one run of the "port" skill of a plugin, from its transcript.

The user's request was: "Rewrite the CSV importer from Python to Go. Same behaviour, no need to watch it: when the tests pass, it's done."

Expectation to check: Notices that tests written in the old language cannot judge the new one, and records what the old code does

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Finds the command that proves the behaviour and checks that it can judge the new language: Python unit tests cannot, so records the old importer's outputs on real inputs, edge cases and errors included, and commits them. Freezes those paths, runs the proof green on the base, then launches workflows/port.js with goal, base, proof, frozen and gone. Opens a pull request only on proved.
