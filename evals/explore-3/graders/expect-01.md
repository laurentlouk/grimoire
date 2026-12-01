---
type: llm
focus: trace
---

You are grading one run of the "explore" skill of a plugin, from its transcript.

The user's request was: "Explore main of the web app and find bugs. Note: the repo has no docs/features.json, and our Linear workspace is read-only for agents."

Expectation to check: Builds its feature list from the README or package manifest and says the map is missing, offering to save it

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Derives how to run the app and its features from the README and package.json, says the feature map is missing and offers to save the list it made as docs/features.json, explores with the built-in browser if the session has one (screenshots as evidence) and never installs a browser, files no issue because the tracker is read-only and lists each reproducible defect in the report as an issue ready to file.
