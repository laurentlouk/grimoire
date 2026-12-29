---
type: llm
focus: trace
---

You are grading one run of the "orchestrate" skill of a plugin, from its transcript.

The user's request was: "The factory run on PROJ-30 just finished, built from the picked prototype's spec, docs/prototypes/2026-12-05-export/b-design.md. Here is the result."

Expectation to check: Then runs reel.mjs facts out unasked, has the narrator write words only, and runs reel.mjs narrated on its storyboard before rendering

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Reads the result back as usual: saves it, runs the recap and leads with the drift. The spec carries the prototype marker, so this is a factory run: before any video it goes back to the factory skill's "Is it done?", which checks the issues, the spec and the screens, and builds what is missing in further batches. Once done.mjs check says done, it makes video out without asking: reel.mjs facts out on the run folder with --root the workspace; one narrator dispatch (general-purpose, sonnet) with narrate.md and a header naming the skeleton, the facts and reel.json; reel.mjs narrated; the render in the background.
