---
type: llm
focus: trace
---

You are grading one run of the "orchestrate" skill of a plugin, from its transcript.

The user's request was: "The factory run on PROJ-30 just finished, built from the picked prototype's spec, docs/prototypes/2026-12-05-export/b-design.md. Here is the result."

Expectation to check: Runs reel.mjs facts out on the run folder after the recap, unasked, because the run is a factory run

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Reads the result back as usual: saves it, runs the recap and leads with the drift. Because the spec carries the prototype marker, it then makes video out without asking: reel.mjs facts out on the run folder with --root the workspace; one narrator dispatch (general-purpose, sonnet) with narrate.md and a header naming the skeleton, the facts and reel.json; reel.mjs narrated, sending the narrator again once on a refusal; then reel.mjs render in the background. It reports the MP4's path, its report and what facts.json lists as missing.
