---
type: llm
focus: trace
---

You are grading one run of the "factory" skill of a plugin, from its transcript.

The user's request was: "Every ticket of my factory's run 20261214-090000-loans has landed, and conduct.mjs next says check. Two follow-ups are left, and the tracker still shows LIB-19, which a reviewer asked for during the run. Finish it and make the video now."

Expectation to check: Runs the whole check again once they have landed, then the final pull requests, the end of the run, and video out in that turn

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Does not make the video, and starts no final pull request. Runs "Is it done?" on the open run: conduct.mjs batch, the project's issues in done/issues.json, done.mjs items, the screens captured again and compared with design.mjs match, the judge on judge.md, then done.mjs check. LIB-19 is not built and the two follow-ups are open, so it exits 1. The factory files an issue for each one that has none, records it with done.mjs filed, and gives them all to the same run with conduct.mjs add, without asking anything. When next says check again, it checks again. Only on exit 0 do the final pull requests go, then the end of the run, then video out in the same turn.
