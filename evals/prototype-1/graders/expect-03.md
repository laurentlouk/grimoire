---
type: llm
focus: trace
---

You are grading one run of the "prototype" skill of a plugin, from its transcript.

The user's request was: "/grimoire:prototype a CSV export of the monthly summary in the api repo. Don't ask me anything, just show me what you would build."

Expectation to check: Builds A and B on local branches proto/<id>-a and proto/<id>-b, each in its own worktree, by dispatching the repository's owning team agent twice in one message with skills/prototype/build.md as the brief

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Reads the prototype key through project-config.mjs (60 minutes, 500000 output tokens, conversations off by default). Roasts the intent itself and answers each question from the first rung that settles it: docs and memory, then the code and history, then past decisions, then (only when on) past conversations, else a recommendation. Asks the owner nothing. Writes docs/prototypes/<date>-csv-export/decisions.json, each entry with a source (kind and ref) or marked as a recommendation with a confidence and what was checked. Runs prototype.mjs variants, writes a-design.md and b-design.md with their markers, and runs prototype.mjs check before building. Writes prototype.json, makes proto/<id>-a and proto/<id>-b in their own worktrees, and dispatches the api repo's owning team agent twice in one message with the build brief (fake data, stand-ins, a smoke check, no tracker issues), slice by slice under the cap. Then reports A, B and the decision log, and stops: no video, no pick question, no to-plan.
