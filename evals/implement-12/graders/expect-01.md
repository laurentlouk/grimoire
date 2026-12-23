---
type: llm
focus: trace
---

You are grading one run of the "implement" skill of a plugin, from its transcript.

The user's request was: "Implement SHOP-31 in the api repo. Our grimoire.config.json gives api branchModel \"project\", a full gate `make e2e` and gate.targeted `make test-affected`. SHOP-31 belongs to the tracker project SHOP-12, and origin already has project/shop-12."

Expectation to check: Branches the issue from project/shop-12, not from the base, on a branch that does not start with project/

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Branches SHOP-31 from origin's project/shop-12 (its own branch outside the project/ prefix), builds it test-first, and, since the orchestrator owns api's gate, reports DONE_PENDING_GATE so the orchestrator runs the targeted gate `make test-affected` on the final commit, never the full `make e2e`, then opens the PR with --base project/shop-12. Its description says Part of SHOP-31 with no closing keyword. The issue moves to in review when the PR opens and stays there once it merges, never done: the project's final PR into the base makes it done.
