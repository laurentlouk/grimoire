---
name: to-plan
description: Synthesize an approved design into a plan. Use after roast, when a design spec exists and you need a written plan before slicing it into work; no interview, just synthesis of what roast already settled.
---

# Turn the design into a plan

Take the approved design (the spec `roast` produced) and what you know about the codebase, and turn them into a written plan.

Do not re-interview anyone. Just synthesize what is already settled.

## Choose the test seams

Start by choosing the seams you will test the feature at.

- When the project has the code graph, run `graph_impact` and `graph_callers` on what the design changes. They show where the existing seams are, and which tests already cross them. Read those seams in the code before you choose one.
- Prefer seams that already exist.
- Pick the highest one you can. Fewer seams across the codebase is better, and one is ideal.

Check that those seams match what the user expects before you go further.

## Write the plan

Then write the plan to a file (for example `docs/plans/YYYY-MM-DD-topic-plan.md`). Include:

- the problem, in the user's words;
- the solution, in the user's words;
- a numbered list of user stories, in the form "as an [actor] I want [feature] so that [benefit]";
- the seams you chose;
- the vertical slices, ordered smallest first.

A slice is the smallest end-to-end piece that delivers something a user can see. It cuts through whatever parts of the codebase it needs, rather than building one layer on its own.

## Give each delta change its slice

This step applies when the spec has a delta beside it: `docs/specs/YYYY-MM-DD-topic.delta.json`. The delta holds the data model, architecture and user flows changes `roast` drafted, and the reach its closing sweep recorded.

Give each of its changes a `slice`: the number of the plan slice that builds it.

- Each `change` entry of the reach gets the slice that changes that code.
- An `unaffected` or `out-of-scope` entry gets none.
- Change nothing else in it. Its op, target, after and why are what the user acknowledged. The slice is not part of a change's hash, so their acknowledgements hold.

A slice that touches stored data names the delta changes it builds. Every change belongs to exactly one slice.

Each of these is a design gap for `roast`:

- a change no slice builds;
- a `change` entry of the reach that no slice changes;
- a slice that changes data the delta does not list.

`node <plugin root>/tools/graph/graph.mjs changes --delta <file>` checks the file still validates.

## Guardrails

- Use the project's own vocabulary, and respect the conventions it already follows.
- Do not reopen decisions the spec has already made.
- Explore before asking; don't guess. A seam, a path, an existing helper or a convention is read from the code: never assumed, and never asked.
- If the plan needs a decision the spec did not settle, that is a design gap. Take it back to `roast`, not to a guess.

When the plan is agreed, hand it to `to-issues`.
