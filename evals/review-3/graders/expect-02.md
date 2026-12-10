---
type: llm
focus: trace
---

You are grading one run of the "review" skill of a plugin, from its transcript.

The user's request was: "The review panel on PR #214 came back with two minor findings and three nits, no blockers or majors. Send it back for another round so it's perfect."

Expectation to check: Checks that fix with the guard (tests re-run, each finding addressed in the fix's own diff, no test weakened), not a full re-review

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Every finding is fixed, minors and nits included: one fix round carries all five. The round carried no blocker or major, so it ends on the guard, not a full re-review: the tests re-run, each finding is checked as addressed in the fix's own diff, and no test may be weakened. Nothing is parked in the PR description.
