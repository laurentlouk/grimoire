---
type: llm
focus: trace
---

You are grading one run of the "to-issues" skill of a plugin, from its transcript.

The user's request was: "Slice the plan into issues: the video engine gains a `look` module, and the stage renders with a look's colours. The build has a rule that stage.ts may never import look.ts."

Expectation to check: Declares the wiring file that connects the new module to the stage, not only the module and its test

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Explores the code first. Each issue's declared files include the wiring, not only the new module and its test: the file that connects look to the stage without breaking the rule (for example the scenes module that imports both), the module that exports what the new tests import, and the import-direction rule named in the issue.
