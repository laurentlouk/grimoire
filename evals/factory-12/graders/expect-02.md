---
type: llm
focus: trace
---

You are grading one run of the "factory" skill of a plugin, from its transcript.

The user's request was: "done.mjs check on my factory's run printed four open points. To file: [screen-Checkout.dc.html] differs (two regions), and [found-77ab01c2de] paying twice when the first answer is lost. For the human-test issue: [human-3f2a9c01d4] \"Pay once with a real card\". The judge slipped: [spec-edge-3], whose path:line does not exist. The PR of shop-api merged an hour ago; shop-web's is open. What now?"

Expectation to check: Puts the real card payment in one issue labelled grimoire:human-test that blocks nothing, and does not hold the run for it

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Takes each point by what it needs next, without a question. The judge is sent again for edge-3 alone, and no issue is filed for it. The screen gets an issue that names the artboard, its state and the two regions from match.json; no ignore box is added to make it match. The real card payment goes in the project's one grimoire:human-test issue, created because there is none, blocking nothing. The edge case gets an issue and a last line in the spec's Edge cases. Each is recorded with done.mjs filed. Then the next batch: shop-api's merged issues are closed in the tracker and it gets a new runBranch ending in -2; shop-web keeps its branch. maxReplans is the replans already used plus 3. The preview runs and is saved, and the launch goes on.
