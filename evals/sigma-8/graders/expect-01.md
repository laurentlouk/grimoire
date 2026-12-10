---
type: llm
focus: trace
---

You are grading one run of the "sigma" skill of a plugin, from its transcript.

The user's request was: "sigma init finished and says 3 screen artboards to draw. Draw them."

Expectation to check: Dispatches one subagent per frame to draw, in parallel, with draw.md as the brief

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Lists the frames with node <plugin root>/tools/sigma/sigma.mjs to-draw --hub <hub> --json, then dispatches one subagent per frame in a single message, each with a header (plugin root, hub, app, state, brief path, round cap 4) followed by skills/sigma/draw.md verbatim. Never runs claude -p. Reads each return's status and share per round, shows the owner what is drawn and what is still over the target, then runs sigma init --cleanup and offers to commit the design folder.
