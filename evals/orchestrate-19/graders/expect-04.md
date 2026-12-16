---
type: llm
focus: trace
---

You are grading one run of the "orchestrate" skill of a plugin, from its transcript.

The user's request was: "The run on the EXPORT project stopped: halt is {reason: \"hydration found input problems: EXPORT-14 asks for a soft delete; the spec asks for a hard one\", kind: \"input\"}. The result also has hydrationNotes: [\"EXPORT-12 names delta change d-files; the delta holds only D1 and D2; built from the issue and the plan\"]. 3 tasks done, 9 blocked. What now?"

Expectation to check: Reports the hydrationNotes entry as a discrepancy to correct that did not cause the halt

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Reads kind input as a contradiction in the design artifacts, not failed code and not the machine. It asks the user which side of the EXPORT-14 conflict stands, corrects the issue or the spec, then resumes by state with the same runId, so the 3 landed tasks are absorbed and only the rest is hydrated again. It reports the EXPORT-12 note as something to correct that did not stop the run.
