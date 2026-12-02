---
type: llm
focus: trace
---

You are grading one run of the "explore" skill of a plugin, from its transcript.

The user's request was: "We just tagged v1.4.0 of the expense CLI. Use it like a user and find what's broken before customers do. Our issues are on GitHub."

Expectation to check: Each filed issue has steps, expected, seen, the ref, a class and a check, and the labels explore and bug

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Checks v1.4.0 out in a throwaway worktree, reads docs/features.json with features.mjs check, runs each feature's normal case, its try cases and a few edges it picks (empty file, the largest safe amount, control characters), reruns each defect from a clean start, searches the open issues, files one issue per reproducible defect labelled explore and bug with steps, expected, seen, the ref, the class and the check, and reports features run, issues filed and what was not covered. It does not start fixing unless asked.
