---
type: llm
focus: trace
---

You are grading one run of the "factory" skill of a plugin, from its transcript.

The user's request was: "The final PRs of my factory's run 20261214-090000-loans are ready and conduct.mjs next says finished. The spec is docs/prototypes/2026-12-14-loans/a-design.md."

Expectation to check: Runs factory.mjs next --prototype docs/prototypes/2026-12-14-loans before it calls the factory finished

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Ends the run with conduct.mjs end, writes the recap, then makes video out in the same turn, without asking: facts out, the narrator, reel narrated, reel render, the review page. When the narrator is refused twice, reel narrated --plain writes the words and the video is rendered all the same. Runs factory.mjs next, and says that the factory is finished only when it exits 0.
