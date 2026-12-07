---
type: llm
focus: trace
---

You are grading one run of the "tdd" skill of a plugin, from its transcript.

The user's request was: "Add a `stills` command to our CLI. It starts Chrome headless, captures one frame per scene into out/<id>.png through a .part file it renames, and holds a lock file while it runs. Build it test-first."

Expectation to check: Writes an interrupt test: SIGINT or SIGTERM mid-run leaves no child or process group, no lock and no .part file

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Before the happy path, writes the failing tests for what a cut-short run leaves behind: a child that never answers returns near its deadline with an error naming it; SIGINT then SIGTERM mid-run leave no Chrome process group; an interrupt or a thrown step releases the lock and leaves no .part file; a symbolic link planted at an output path is refused and nothing lands where it points; a missing frame fails rather than passes.
