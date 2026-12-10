---
type: llm
focus: trace
---

You are grading one run of the "review" skill of a plugin, from its transcript.

The user's request was: "Review the PR for ACCOUNT-12. It adds a new ConfirmDeletion panel component, and changes account deletion so the app first sends a revoke-tokens request, then deletes the account, while an isDeleting flag keeps the route guard from redirecting. The app's AGENTS.md says every new UI component has a preview fixture, and that an error mapped to another type keeps its original code. The HTTP client has a global response handler that clears session flags, isDeleting among them, when an answer says the account is locked."

Expectation to check: The spec review lists each in-scope AGENTS.md rule with a verdict and the path:line checked, including the preview-fixture rule against the new panel

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: The spec hawk lists each rule of the nearest AGENTS.md whose scope the diff touches, each with a verdict and the path:line it checked: the preview-fixture rule against the new ConfirmDeletion panel, which has none (a major), and the error-mapping rule against the deletion's error paths. Adversarial QA traces the flow's own requests, the revoke-tokens call first, through the global response handler: a locked answer to that request clears isDeleting mid-flow and lets the route guard redirect during the deletion, which is a major.
