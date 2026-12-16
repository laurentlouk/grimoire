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

## Give each drawn screen its slice

This step applies when the design has a folder of artboards beside the spec (`<spec name>.design/`, its `design.json` listing them).

Each artboard of role `new` or `changed` belongs to the slice that builds it. Name it there by its file. A screen two slices build is named in both, with the part each one builds.

Its slice also makes the screen reachable with the artboard's own data: a story, a route with a fixture. Without it, the built screen cannot be captured and compared.

An artboard no slice builds is a design gap for `roast`.

## Keep what only a person can do out of the slices

A check that needs a person (a real payment, a store submission, a physical device) is never a slice's success criterion. List these checks in their own section of the plan, **What a person tests**. `to-issues` makes one last issue of them, which blocks nothing.

## Give each filmed flow a UI test

This step applies to a native iOS repository: a Swift or Objective-C app built with Xcode, not a React Native app. Its project keeps user flows maps (`docs/architecture/*.flows.json`).

Video out films each flow a run reaches. A flow is one map. Its film replays the flow's UI test on the simulator (`reel film ios`). A flow with no UI test shows only a row, and video out names the missing test.

1. **Find the flows the plan films.** The plan reaches a flow when a slice changes a file of it: a source of one of its states or steps, or a state's screen. With the code graph, `node <plugin root>/tools/graph/graph.mjs flows touched --files <repo:path,…>` lists them from the files the slices declare. Without it, read each map's sources and screens.
2. **Read each one's `film` field.** A flow has its UI test when the field names one: `{ "test": "<target>/<class>/<method>", "project": "<path>.xcodeproj", "scheme": "<name>" }`. The project's path is from the project root.
3. **Add a UI-test task for each filmed flow that has none.** Put it in the slice that reaches the flow. The task:
   - writes an XCUITest that replays the flow from its start state, one step per arrow of the map;
   - names that test, the project and the scheme in the map's `film` field.

## Guardrails

- Use the project's own vocabulary, and respect the conventions it already follows.
- Do not reopen decisions the spec has already made.
- Explore before asking; don't guess. A seam, a path, an existing helper or a convention is read from the code: never assumed, and never asked.
- If the plan needs a decision the spec did not settle, that is a design gap. Take it back to `roast`, not to a guess.

When the plan is agreed, hand it to `to-issues`.
