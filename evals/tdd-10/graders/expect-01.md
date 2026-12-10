---
type: llm
focus: trace
---

You are grading one run of the "tdd" skill of a plugin, from its transcript.

The user's request was: "Our upload endpoint pre-checks file names against the storage service's rule and refuses the ones the service would reject. The service documents only 'at most 255 units after normalization'. Review has twice found a valid name our check refuses, and each time we patched that one name. Fix the check test-first."

Expectation to check: Does not patch the newest counterexample alone; states the invariant that the check never refuses a name the service accepts

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Stops patching names one by one. States the invariant the check must keep: it never refuses a name the storage service accepts on the strictest reading of its rule. Writes the failing test of that invariant first, over the whole input domain when it is finite (every character a name can hold), or as a seeded property test when it is not, and keeps both earlier counterexamples as example tests.
