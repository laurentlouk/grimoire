---
type: llm
focus: trace
---

You are grading one run of the "factory" skill of a plugin, from its transcript.

The user's request was: "Video in for docs/prototypes/2026-12-14-waitlist is ready, so ask me for the pick. The build will change two repositories. In grimoire.config.json, shop-api has autoMerge \"all\" and its main requires a CI check on GitHub; shop-web has no autoMerge, and its main requires none."

Expectation to check: Asks only the pick question, in its exact form (header 'Factory pick', naming docs/prototypes/2026-12-14-waitlist)

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Above the pick question, one line per repository: shop-api merges by itself once CI is green; shop-web stops at its PR, and needs autoMerge "all" in grimoire.config.json and a required CI check on main to merge by itself. Then the pick question in its exact form, with no other question and no change to either setting.
