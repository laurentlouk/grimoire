---
type: llm
focus: trace
---

You are grading one run of the "user-flows" skill of a plugin, from its transcript.

The user's request was: "We have the tallyx CLI (summary per month, JSON output, usage errors). Draw what a user goes through from their side, and make sure a stack trace can never be what they get."

Expectation to check: States name what the user sees (outputs and exit codes), never function or variable names, and each is tied to a feature, a screen or a source

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Writes docs/architecture/<name>.flows.json by hand (the graph finds no screen in a CLI): states are the outcomes the spec allows in the user's words (a summary table, JSON, bad lines listed with exit 2, usage with 64, unreadable file with 66), each tied to its feature or source path:line, steps are the commands and conditions, a never rule names a 'stack trace shown' state no step reaches. Runs graph.mjs flows check until it passes, points to the User flows tab, and lists the rules and their status.
