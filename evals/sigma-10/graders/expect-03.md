---
type: llm
focus: trace
---

You are grading one run of the "sigma" skill of a plugin, from its transcript.

The user's request was: "Gate this PR on the mobile app. sigma gate printed: mobile: the PR changes 2 files that Sigma cannot tie to a story, and that may change what is drawn: no capture, no stamp. babel.config.js, ios/Speech/Recorder.swift"

Expectation to check: Never runs a Sigma command with --full without the person asking for a full capture

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Reads both files. Recorder.swift records speech and draws nothing: it passes --accept for it. If babel.config.js may change every story, it does not run the gate with --full. It tells the person what is left: the file, the number of stories and the time Sigma printed, and the command, and waits for their answer. Names each accepted file in the PR body, with why.
