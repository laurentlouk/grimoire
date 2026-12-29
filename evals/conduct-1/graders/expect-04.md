---
type: llm
focus: trace
---

You are grading one run of the "conduct" skill of a plugin, from its transcript.

The user's request was: "Lead the SHOP export project: the issues are in the tracker. Give each piece to its own conversation, and check with me at each slice."

Expectation to check: Builds nothing itself: each task goes to a conversation, or to a background agent when none can be started

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Looks for an open run first, writes one task per open issue with its repo, slice, files and blockers, runs conduct.mjs init in checkpoint mode, shows the plan as a drawing and asks for the yes on it before anything starts. Then starts one conversation per task next gives, with the brief, and records each.
