---
type: llm
focus: trace
---

You are grading one run of the "prototype" skill of a plugin, from its transcript.

The user's request was: "Prototype the team invite flow. grimoire.config.json has prototype.conversations set to true and prototype.maxMinutes set to 20. We talked about invite expiry in a session last month."

Expectation to check: Searches past conversations through a read-only codebase-scout limited to this project's own session folders, and cites each such answer with its session and its date

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Climbs the ladder; for the questions docs, code and past decisions leave open, it sends one read-only codebase-scout to search only this project's own sessions under ~/.claude/projects/, and records each answer it finds as kind conversation with the session and its date. What stays open becomes a recommendation. It builds each variant slice by slice and, before each slice, compares the variant's minutes since its first dispatch and its summed output tokens with the cap of 20 minutes and 500000 tokens. Once one is reached it starts no more slices, records stoppedBy and built out of slices in prototype.json, and reports how far each variant got.
