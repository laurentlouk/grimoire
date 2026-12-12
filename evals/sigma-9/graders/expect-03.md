---
type: llm
focus: trace
---

You are grading one run of the "sigma" skill of a plugin, from its transcript.

The user's request was: "We merged a PR that changes the secondary button's colour in the mobile app. Bring the design up to date."

Expectation to check: Goes on with publish after the update, sending only what changed

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: With the app repo on main, clean, reads sigma init --status --json, whose next step is update, then runs node <plugin root>/tools/sigma/sigma.mjs update --hub <hub> --app <name> (with --dry-run first to show the states it would capture). Never runs a whole sigma init. Reports the drawings corrected with no model and those left to draw with why, runs the model pass on those left only, then publishes what changed and commits the design folder.
