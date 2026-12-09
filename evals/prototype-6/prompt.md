---
# GENERATED from skills/prototype/evals/evals.json (id 6) by scripts/build-evals.mjs. Do not edit.
description: "prototype #6 (edge)"
tags: [prototype, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "Runs as usual (the cap, the decision log, prototype.mjs variants, the two specs). Since the intent changes what a user sees, it writes docs/prototypes/<id>/a.design/ and b.design/, each as roast's \"Design the screens\" says: canvas.json, the .dc.html artboards, assets/ and design.json whose spec is that variant's own spec. The two share their today artboards, and B's new artboards differ only where B differs. It runs scripts/design.mjs check on each folder before the build. It asks the owner nothing and publishes nothing to a canvas."
---

/grimoire:prototype a new onboarding screen in the mobile app that asks for the user's watering schedule. Don't ask me anything.
