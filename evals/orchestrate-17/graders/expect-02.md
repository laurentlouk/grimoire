---
type: llm
focus: trace
---

You are grading one run of the "orchestrate" skill of a plugin, from its transcript.

The user's request was: "The loop on PROJ-44 finished. The result lists two followUps: a minor in api at src/legacy/retry.ts:12 (\"the old retry helper swallows its error\") and a nit in web at src/old/format.ts:3. api's PR is #61, web's is #62. Read it back."

Expectation to check: Comments on each repo's open PR (#61 for api, #62 for web) naming the issues filed for that repo

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Reads the result back as usual. Right after it, with no approval step, files each follow-up as one issue in the project's tracker, with its where, task and persona. Then comments on api's PR #61 naming api's issue and on web's PR #62 naming web's (gh pr comment with a body file, behind the raw prefix when the config sets one). The summary reports both issues with their links. It never asks the user whether to file them, and never merges anything.
