---
type: llm
focus: trace
---

You are grading one run of the "sigma" skill of a plugin, from its transcript.

The user's request was: "sigma gate on my PR printed: mobile: 214 states use what changed, and none was captured again: choose which to check. The button's two variants changed: box height 40 → 44. At risk: toolbar, list row, settings screen, and 58 more files. Finish the gate."

Expectation to check: Reads the code of places that use the button, and picks states whose layout the height can break

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Reads gate-check.json, looks at the pictures of the two variants that changed, and reads the code of the nearest uses for places where 4 more points of height can break: a tight row, a fixed height, two buttons side by side. Picks a few states, one per way of using the button, 12 at most, and runs sigma gate again with --check and a --why that names that reason. Looks at each picked state that changed, then puts the gate's note in the PR body. It writes no loop or script over the list, and never passes --full.
