---
type: llm
focus: trace
---

You are grading one run of the "factory" skill of a plugin, from its transcript.

The user's request was: "Run 20261214-090000-loans of my factory just ended: every ticket landed and its PR is ready. Two review notes are left, and the tracker still shows LIB-19, which a reviewer asked for during the run. Make the video now."

Expectation to check: Launches another batch on the same project with the same runId and a fresh resumeState, so LIB-19 and the new issues are built

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Does not make the video. Runs "Is it done?" on the run: saves the result and the recap, the project's issues in done/issues.json, done.mjs items, the screens captured again and compared with design.mjs match, the judge on judge.md, then done.mjs check. LIB-19 is not built and the two notes are open, so it exits 1. The factory files an issue for each note that has none, records it with done.mjs filed, and launches the next batch on the same project with the same runId, a fresh resumeState and the same designPath, without asking anything. It checks again after that batch, and makes video out only on exit 0.
