---
type: llm
focus: trace
---

You are grading one run of the "roast" skill of a plugin, from its transcript.

The user's request was: "Roast this design: on the reminders screen of the mobile app, the Snooze button moves next to each plant's name instead of sitting at the bottom of the screen."

Expectation to check: Writes a .design/ folder beside the spec with canvas.json, the .dc.html artboards, assets/ and design.json, in the Design type's own format read through describe_type

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: The design changes what a user sees, so before approval it writes docs/specs/<date>-<topic>.design/ beside the spec, after reading the Design type's instructions and format reference through describe_type. The folder holds canvas.json, one .dc.html per artboard, assets/ and design.json. The today artboard shows Sigma's baseline image of the reminders state, copied into assets/ and found with sigma states --preview; the changed artboard is designed from that capture and the project's look tokens. design.json names each artboard's role and its sigma:// state. It runs scripts/design.mjs check with --hub and fixes every fault, and lists the folder in the spec. It publishes nothing: no pack, no upload, no create_from_type or publish_files, since the owner did not ask.
