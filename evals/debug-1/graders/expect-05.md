---
type: llm
focus: trace
---

You are grading one run of the "debug" skill of a plugin, from its transcript.

The user's request was: "The checkout total is off by a cent for some carts since last week's release. Find out why and fix it."

Expectation to check: Reports Symptom, Reproduce, Root cause, Fix, Regression test and Same pattern

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Writes down the symptom, reproduces it with the smallest failing command or test, narrows it (git bisect between the last good and the release, or halving the cart), states the root cause in one sentence with its path:line, writes a regression test that fails for that reason (tdd), fixes only the cause, searches for the same rounding pattern elsewhere, and reports in the debug format.
