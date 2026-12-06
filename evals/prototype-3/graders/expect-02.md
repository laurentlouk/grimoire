---
type: llm
focus: trace
---

You are grading one run of the "prototype" skill of a plugin, from its transcript.

The user's request was: "I tried both prototypes in docs/prototypes/2026-12-05-csv-export and I prefer B. Write the implementation plan from b-design.md."

Expectation to check: Routes the request to to-plan, starting from b-design.md rather than from the prototype's code

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: The prototype exists and the owner has chosen; planning from the picked spec is to-plan's job. The prototype skill should not roast again or build new variants.
