---
type: llm
focus: trace
---

You are grading one run of the "orchestrate" skill of a plugin, from its transcript.

The user's request was: "Build the RESERVE project unattended. The spec is docs/prototypes/2026-12-12-reserve/b-design.md, and its drawn screens are in docs/prototypes/2026-12-12-reserve/b.design. RESERVE-9 is labelled grimoire:human-test."

Expectation to check: Reports humanChecks and puts them in the one grimoire:human-test issue, never in an issue of the loop

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Checks the inputs, then previews with designPath set to docs/prototypes/2026-12-12-reserve/b.design, so a missing design refuses the launch instead of being lost. The preview lists RESERVE-9 in humanIssues: the run never builds it and nothing waits for it. When the result comes back, it reports humanChecks and humanIssues apart from the open work, and adds each human check to RESERVE-9 rather than leaving an issue of the loop open for it.
