---
type: llm
focus: trace
---

You are grading one run of the "implement" skill of a plugin, from its transcript.

The user's request was: "Implement GARDEN-12, the watering reminder screen. The spec docs/specs/2026-12-08-reminders-design.md has a delta, and docs/specs/2026-12-08-reminders.design/ beside it, with a changed artboard Reminders.dc.html for state sigma://garden/ios/screens-reminders--default. The hub has a sigma block for the garden app."

Expectation to check: After the build, runs sigma recapture --preview --states with the design's states, then design.mjs match, and has each difference fixed before the recap

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Puts the design folder in the implementer's brief: the changed artboard, its state, and its picture from design.mjs render, as the spec of the screen, built exactly as it is drawn. After the build, recaptures the states the design names with sigma recapture --preview --states screens-reminders--default, waiting on the Sigma gate lock. Compares them with design.mjs match, and sends each difference back to the implementer before the PR. Then runs change-review.mjs recap with the same --delta and --sigma <hub> (the design beside the delta is found by itself), puts each design-missing drift with the other drift, adds a Designed beside built list to the PR, and tells the user.
