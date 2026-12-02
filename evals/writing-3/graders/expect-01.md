---
type: llm
focus: trace
---

You are grading one run of the "writing" skill of a plugin, from its transcript.

The user's request was: "Crystallize wants to add a new skill for our deploy runbook. Draft its SKILL.md."

Expectation to check: Gives the frontmatter a name matching the directory and a description with what, when and when not

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Drafts the skill in the house style: frontmatter with name equal to the directory and a description saying what, when and when not; a one-to-three sentence summary; numbered steps with bold names; rules as bullets; the output format in a fenced block; and an evals/evals.json with at least three cases (one that triggers, one that does not, one edge case). No sentence over 60 words.
