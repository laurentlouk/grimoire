---
type: llm
focus: trace
---

You are grading one run of the "factory" skill of a plugin, from its transcript.

The user's request was: "Orchestrate the EXPORT project: the spec is docs/specs/2026-12-01-export-design.md and the plan is docs/plans/2026-12-02-export-plan.md. Preview first."

Expectation to check: Routes the request to orchestrate, preview first

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: A spec and a plan already exist and the user asks for a preview of the build loop. That is the orchestrate skill. The factory, which starts from an intent, should not run.
