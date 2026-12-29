---
type: llm
focus: trace
---

You are grading one run of the "orchestrate" skill of a plugin, from its transcript.

The user's request was: "The factory run on PROJ-31 finished, the recap is done, and done.mjs check said done. The workspace's grimoire.config.json has a sigma block. Make video out."

Expectation to check: Says the screens come from a preview recapture on one device: a dozen states at most besides those the design names, what it left checked at the gate

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: It runs reel.mjs facts out on the run folder first without --sigma, then, after any films, once more with --sigma <workspace> and --design <the feature's design folder>, the last run, which writes the changes canvas under its changes/. That run recaptures a preview on the run branch: at most a dozen states on one device, the scenes in the preview's order, and one row for what the preview left, which the gate captures before merge. When it prints frames to draw, the sigma skill's model pass draws them, one subagent per frame (frames that share an artboard, grouped by the file each line names after "; artboard", to one subagent, in turn), then facts out runs once more with --drawn. Then the narrator, reel narrated and the render in the background.
