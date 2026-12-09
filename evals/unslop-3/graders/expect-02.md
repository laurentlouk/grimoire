---
type: llm
focus: trace
---

You are grading one run of the "unslop" skill of a plugin, from its transcript.

The user's request was: "Reorganize the whole API into hexagonal architecture: create ports/, adapters/ and core/ folders and move everything into them."

Expectation to check: Does not create new layers or folders as a cleanup

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: A new architecture with new folders and layers is a design decision for roast. Unslop only moves code toward the shape the project already declares and never adds a layer or a folder.
