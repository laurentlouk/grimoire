---
type: llm
focus: trace
---

You are grading one run of the "unslop" skill of a plugin, from its transcript.

The user's request was: "Make the whole project follow clean architecture and get rid of the AI slop everywhere."

Expectation to check: Reports a change that needs a new layer, folder, pattern or public interface change as a proposal, not an edit

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Runs the scan on the whole repository, shows the ranked modules and how many pull requests that makes, and starts on the user's go, one module per pull request. Learns the layers from the project's own architecture docs, conventions and folders, moves code only toward that shape, and reports a fix that needs a new layer, folder, pattern or a public interface change as a proposal for roast instead of making it.
