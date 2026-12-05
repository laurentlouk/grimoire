---
type: llm
focus: trace
---

You are grading one run of the "sigma" skill of a plugin, from its transcript.

The user's request was: "The compare says ios/atoms-button--primary's image changed. It's just font hinting, make the check pass."

Expectation to check: Writes a JSON explanation with section, key and reason, then reruns with --explained

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Looks at both images before explaining anything. Only once the difference is confirmed as font hinting, writes an explanations file with section images, key ios/atoms-button--primary and the reason, and reruns compare with --explained. Never deletes the story, edits a manifest or hides the difference.
