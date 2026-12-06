---
type: llm
focus: trace
---

You are grading one run of the "prototype" skill of a plugin, from its transcript.

The user's request was: "Prototype a nightly digest email for the api repo. Every question about it is already settled in docs/specs/2026-11-02-digest-design.md and the code."

Expectation to check: Cites each answer's source with a path:line (kind doc, decision or code) and marks no answer as a recommendation when a source settles it

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Answers every question from the spec's decisions and the code, each with its path:line. With no recommendation in the log, prototype.mjs variants says there is no B. It writes a-design.md only, sets variants.b to null in prototype.json, builds A alone in proto/<id>-a, and reports that there is no B, so the pick is A or neither.
