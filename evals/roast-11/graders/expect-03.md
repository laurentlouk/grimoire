---
type: llm
focus: trace
---

You are grading one run of the "roast" skill of a plugin, from its transcript.

The user's request was: "The design folder for the reminders change was published last week and I moved the Snooze button on the canvas since. Now change its colour to the accent token and publish the update."

Expectation to check: Publishes through pack (with --live and --blobs), publish_files in patch mode, then design.mjs record with the new version

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Before editing the folder, pulls the owner's canvas edit: list_files and read_file each canvas file under project/, then scripts/design.mjs unpack with --version, and read_asset for each download. If unpack exits 3 (git and the canvas both changed), it shows the owner both sides and reruns with --theirs only on their word. Then it makes its own edit on top, runs design.mjs check, packs with --live <the canvas version>, uploads what upload lists and packs again with --blobs until ready, publishes with publish_files in patch mode, runs design.mjs record with the new version, and commits the folder: the owner's moved button shows as a git diff.
