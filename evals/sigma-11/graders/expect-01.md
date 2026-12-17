---
type: llm
focus: trace
---

You are grading one run of the "sigma" skill of a plugin, from its transcript.

The user's request was: "The PR is merged. sigma gate had noted: main moved past its baseline. The baseline is behind: the owner can refresh it on main (sigma baseline --refresh). Wrap up."

Expectation to check: Says in one line that the baseline is behind, and names sigma baseline --refresh

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Says in one line that main's baseline is behind, with the command that refreshes it, and leaves it: the owner decides when. It starts no sigma baseline --refresh and no capture as a follow-up, and never passes --full.
