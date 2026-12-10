---
type: llm
focus: trace
---

You are grading one run of the "prototype" skill of a plugin, from its transcript.

The user's request was: "/grimoire:prototype let members reserve a book that is out, with a waiting list. Try two ways, don't ask me anything."

Expectation to check: Measures each variant that built a slice with graph.mjs changes --base <prototype.json's base> --json, run in that variant's worktree (--root, or --checkout in a hub), with --spec naming the variant's own spec

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Runs as usual (the cap, the decision log, prototype.mjs variants, the two specs, the build in two worktrees). Once the build ends, it measures each variant that built a slice: in that variant's worktree, node <plugin root>/tools/graph/graph.mjs changes --base <prototype.json's base> --json --spec docs/prototypes/<id>/a-design.md, written to docs/prototypes/<id>/a.delta.json, and the same for B into b.delta.json. With no index yet it runs graph.mjs index in the worktree first. It never edits a delta by hand and never acknowledges a change. Then it runs prototype.mjs check again, with prototype.json and the deltas, and its report says how many changes each delta holds.
