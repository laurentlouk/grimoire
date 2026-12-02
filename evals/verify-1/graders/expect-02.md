---
type: llm
focus: trace
---

You are grading one run of the "verify" skill of a plugin, from its transcript.

The user's request was: "Before I ask for review, verify my branch feat/monthly-export on the real app. The CLI has a docs/features.json."

Expectation to check: Lists the touched features with features.mjs touched against the base, and the impact with graph_diff

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Checks the head out in a throwaway worktree, lists what the diff reaches (graph_diff, features.mjs touched against the merge base, touched user flows when kept), runs each touched feature from its how (setup, normal case, each try case, one edge of its own) plus one untouched neighbour as a smoke check, re-runs any defect from a clean start, and reports in the Verified / Reaches / Ran / Numbers / Findings / Not run format. Fixes nothing, approves nothing, and posts on the PR only if the user says yes.
