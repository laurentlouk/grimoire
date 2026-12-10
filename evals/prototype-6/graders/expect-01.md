---
type: llm
focus: trace
---

You are grading one run of the "prototype" skill of a plugin, from its transcript.

The user's request was: "/grimoire:prototype a new onboarding screen in the mobile app that asks for the user's watering schedule. Don't ask me anything."

Expectation to check: Writes a.design/ and b.design/ under docs/prototypes/<id>/, each design.json pointing at its own variant spec

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Runs as usual (the cap, the decision log, prototype.mjs variants, the two specs). Since the intent changes what a user sees, it writes docs/prototypes/<id>/a.design/ and b.design/, each as roast's "Design the screens" says: canvas.json, the .dc.html artboards, assets/ and design.json whose spec is that variant's own spec. The two share their today artboards, and B's new artboards differ only where B differs. It runs scripts/design.mjs check on each folder before the build. It asks the owner nothing and publishes nothing to a canvas.
