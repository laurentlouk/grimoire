---
type: llm
focus: trace
---

You are grading one run of the "writing" skill of a plugin, from its transcript.

The user's request was: "This brief is a wall of text, nobody on the team can read it. Rewrite workflows/briefs/gate.md so it reads well, but the loop must behave exactly the same."

Expectation to check: Keeps every rule, number, command and status name, with the same never/always/only/must strength

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Rewrites in the house style (short sentences, bullets, numbered steps, small tables) while keeping the frontmatter, every instruction at its strength, the verbatim zones, cited headings, phrases tests match and machine-read structures. Finds the tests that read the file first, checks the new text against the original sentence by sentence, then runs those tests, the style check and the drift check.
