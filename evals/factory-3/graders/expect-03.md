---
type: llm
focus: trace
---

You are grading one run of the "factory" skill of a plugin, from its transcript.

The user's request was: "Video out for run 20261205-141200-export-r2, please. It finished an hour ago."

Expectation to check: Offers the review page (reel serve) and routes the notes by size: cosmetic or functional to an issue, architectural to a roast

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Starts at the factory's "Is it done?" for that run, because it is a factory's run: keeps what the batch left (done.mjs items), compares the designed screens, lists the project's issues, sends the judge and runs done.mjs check. Only on exit 0 does it follow orchestrate's "Last, video out" section on <telemetry.dir>/20261205-141200-export-r2: reel facts out after the recap, the narrator, reel narrated and reel render, then the review page with reel serve. On exit 1 it builds the next batch first, and says so. It does not prototype, and asks no pick.
