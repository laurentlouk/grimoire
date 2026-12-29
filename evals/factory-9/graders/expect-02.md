---
type: llm
focus: trace
---

You are grading one run of the "factory" skill of a plugin, from its transcript.

The user's request was: "Video out for run 20261209-101500-promo-r1. done.mjs check said done. The workspace has a sigma block, and the owner picked B of docs/prototypes/2026-12-09-promo-codes. Facts out with --sigma printed two lines starting \"reel: to draw:\", each naming a frame and its brief."

Expectation to check: Dispatches one subagent per printed frame, all in one message, each with a header naming the frame and its brief, then skills/sigma/draw.md verbatim; frames that share one artboard go to one subagent

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Follows orchestrate's "Last, video out" on that run. The last facts out run gets --sigma <workspace> and --design docs/prototypes/2026-12-09-promo-codes/b.design, the picked variant's design folder, so the changes canvas is written under its changes/. The two frames it printed are left to draw: it runs the sigma skill's model pass on them, one subagent per frame in one message (frames that share an artboard go to one subagent, in turn), each with the header and skills/sigma/draw.md verbatim, then facts out once more with --drawn, which captures nothing, before the narrator. It publishes nothing to Claude Design unless the owner asks to see the changes.
