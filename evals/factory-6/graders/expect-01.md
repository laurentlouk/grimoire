---
type: llm
focus: trace
---

You are grading one run of the "factory" skill of a plugin, from its transcript.

The user's request was: "The prototype for docs/prototypes/2026-12-10-badge is built, A and B both. The workspace has a sigma block, and main's baseline was recorded last week. Do the screens step."

Expectation to check: Runs sigma recapture --preview --baseline <workspace> --since <prototype base> for each variant's hub

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: For each variant, in its worktree's hub, it runs sigma recapture with --preview, --baseline <workspace> and --since the base from prototype.json, one capture at a time. It never runs a whole sigma capture, because a baseline exists. It reports each variant's Sigma minutes from the recapture record's timing, records the hubs in prototype.json, and gives video in --sigma.
