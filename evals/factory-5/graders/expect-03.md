---
type: llm
focus: trace
---

You are grading one run of the "factory" skill of a plugin, from its transcript.

The user's request was: "The factory showed me video in for docs/prototypes/2026-12-06-export. I pick neither: the export must not block the page, and keep the progress bar."

Expectation to check: On neither, sends the notes to a new prototype round in docs/prototypes/2026-12-06-export-2, each a note source with today's date

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: The owner answered the pick in a message rather than through the question. The factory asks the pick question again through AskUserQuestion (header "Factory pick", the folder named, A, B and Neither), so the hook records it; it never writes pick.json itself. On neither, it runs the prototype skill again with the notes as note sources dated today, in a new folder 2026-12-06-export-2, then makes a new video in.
