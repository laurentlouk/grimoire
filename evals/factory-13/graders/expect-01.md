---
type: llm
focus: trace
---

You are grading one run of the "factory" skill of a plugin, from its transcript.

The user's request was: "done.mjs check on my factory's run exits 3. Stuck after three batches: [screen-Receipt.dc.html] the total is drawn in a font the app cannot load, and [note-5c1d7a90be] a refund is not retried. And [issue-shop-31] someone else has started it (sam)."

Expectation to check: Asks the owner about the stuck points in one go, with a recommendation for each, and launches no batch before the answers

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Launches nothing. Asks the owner once, with AskUserQuestion, one question per point: what it is, what was tried, and a recommendation, with the answers build it another way, leave it out, or I will do it. For shop-31 it asks whether to wait for sam or take it over. It then does what each answer says: "leave it out" is written in the spec's Non-goals with the date, the screen's artboard is corrected, its issue is cancelled naming that line, and the judge is sent again for those ids before the check; "I will do it" becomes a step of the grimoire:human-test issue, recorded with done.mjs filed. No issue is cancelled before the owner answers, and no ignore box is added.
