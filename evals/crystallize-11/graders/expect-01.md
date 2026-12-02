---
type: llm
focus: trace
---

You are grading one run of the "crystallize" skill of a plugin, from its transcript.

The user's request was: "Crystallize the last three loop runs on the CLI project. render-logs summary --json lists checkCandidates: unsafe-integer-sum → test, 4 findings in 3 runs, 2 gating, lenses Adversarial QA and Security; unescaped-terminal-output → lint, 3 findings in 3 runs. The reviewer memory already says 'escape control characters in terminal output'."

Expectation to check: Each check candidate becomes a proposed check with its kind, where it runs, the occurrences left (path:line) and the evidence, in the report's Checks section

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Writes each candidate as a proposed check in the report's Checks section, an issue ready to file: the class, the check (a test that sums at the safe-integer edge; a lint rule or a single escaping function the output goes through, whose message says how to fix the cause), where it runs, the occurrences already in the code with path:line, and the evidence. Adds both patterns to docs/phasing-out.md with Instead, Check (proposed), Left and Why. Adds no memory or skill prose for them, and plans to remove the reviewer memory line once the check is active.
