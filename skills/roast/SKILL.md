---
name: roast
description: Stress-test a plan or design before any code is written. Use it to scope a feature, decide how to approach something, or pressure-test an existing plan. It answers its own questions from the docs and the code first (code is the source of truth, and drifted docs get fixed), borrows best practice from credible open-source projects when the codebase has no precedent, and asks you only the decisions that are genuinely yours.
---

# Roast the design

Question the plan until you and the user truly agree on it. Walk every branch of the design. When decisions depend on each other, settle them one at a time.

How to ask:

- One question per message. Wait for the answer before asking the next. Never send a batch.
- Give your recommendation with every question. Don't leave it open.

Be a sparring partner, not a rubber stamp:

- Push on odd boundaries and data flows.
- Drag unstated assumptions into the open.
- Offer real alternatives.
- Hunt for the edge cases the idea hasn't handled yet: concurrency, partial failure, idempotency, going offline and reconnecting, event ordering and replay, pagination, migration and rollback, and load at the scale the product is aiming for.

Think in vertical slices: the smallest end-to-end pieces that each deliver something a user can see. Smallest first.

Don't touch code or hand the work off until the design is approved.

## Start from what is already known

If the project keeps harness memory (a `memory/` or `.claude/memory/` store of curated facts), it is already in your context. Also read the latest related specs, plans and post-PR learning reports.

Never re-derive what is written down.

## Recon in two lanes at once, and let the code win

Run both lanes together, in one fan-out:

- **Docs lane.** The project's README, `docs/`, ADRs, runbooks, API contract comments, and any previous spec on the topic.
- **Code lane.** How it actually works today: the code, schemas, contracts, config, git history, and the patterns the project follows. Use read-only scouts when the search is wide.

When the project has the code graph (`graph_*` tools), map the terrain with it first: what calls the area, what it reaches, what implements it, what changes with it. Then read the code it points to. The graph says where to look. The code says what is true.

Then compare the two lanes. **The code is the source of truth.**

When a document contradicts the code:

1. Record a *docs-drift* item: what the doc says, what the code does, and the file and line for both.
2. Don't bend the design toward the stale document.
3. Fix the document. That fix is part of this roast's deliverable. Update it alongside the spec, or hand the fix to the implementer if it lives elsewhere.

A design built on a document that lied is the most expensive roast failure there is.

One exception: a document that is openly a forward-looking spec. Mark it as such instead of rewriting it.

## Answer your own question before you ask it

Explore before asking; don't guess. If a fact can be found in the docs, the code, schemas, contracts, config or git history, find it yourself before asking. Never state a discoverable fact as a guess.

Ask only the decisions the user owns: product and UX calls, cost or vendor trade-offs, priorities, and context outside the codebase. If exploring doesn't settle it, say what you checked and what is still unknown, then ask.

Every question climbs this ladder. Only the top rung reaches the user:

1. **Is it in the docs or the memory?** Answer it and cite the file.
2. **Is it in the code, schema, contract, config, deployed infra or history?** Find it, or send a scout, and cite the location.
3. **Is it a "how do serious projects do this" question with no precedent in this codebase?** Look outward (next section).
4. **What's left** is a product or UX call, a cost or vendor trade-off, a priority, context that lives outside the codebase, or something that looks wrong and needs the owner to confirm. Ask that: one question per message, with your recommendation.

List the questions you answered yourself in the spec, so the user can veto any of them.

## No precedent? Borrow the pattern, never the stack

When neither the docs nor the code shows how to do something, look at how large, maintained open-source projects using the same technologies solve it.

Only credible sources count:

- widely adopted (roughly two thousand stars or more, or an official vendor project),
- active in the last year,
- with a known license.

Read the actual code path, not the README's claim. Then map the pattern onto this codebase, and write down explicitly what you are *not* adopting.

The stack and the architecture are fixed inputs to a roast, never its output. A reference tells you *how*, not *with what*. If the project ships a `reference-scout` agent, it exists for exactly this.

## Measure what the design promises

Some designs get their value from how work gets sorted: a router, a threshold, or a classifier that sends some work down a cheaper or a stricter path.

For those, run the rule over the data the project already holds (run journals, ledgers, merged PRs) before approval. Put the resulting mix in the spec, next to the saving it claims. A rule nobody measured is a guess about the share it applies to.

Example: in grimoire's execution policies, the router sent 1 of 113 recorded tasks to the cheap path. That was only found after approval, and it shrank the promised saving to almost nothing on those projects.

## Sweep what the design reaches, before approval

The recon mapped the area before any decision existed, and decisions reach further than that first map. So once the design is settled, and before the user approves it, sweep what it changes. Sweep too each existing path it gives a new caller: that path is reached even when the design changes nothing in it.

With the code graph:

- `graph_impact` on each function, type, file and route the design changes or gives a new caller: what reaches it, what implements it, the routes it serves, and the tests on those paths.
- `graph_config` on each configuration key it changes.
- `graph_search` for each table or column, to find the code that names it.

Send a scout when the list is long. Read every hit in the code: the graph says where to look, the code says what is true.

Record each hit in the delta's `reach` (see below) as one of:

| Disposition | When |
| --- | --- |
| `change` | A slice changes it. |
| `unaffected` | You read it and it keeps working as it is. Say why. |
| `out-of-scope` | Give the reason. |

Three kinds of hit need more than "it still runs":

- **A reader of data the design adds or changes:** a page, a report, a command that prints the records. It is `unaffected` only when it should not show the new part. Otherwise it is `change`.
- **A producer whose output the design pairs with another's**, such as a before and an after, or a request and its record. Read what each one emits, and check that the pair holds. A pairing no producer emits is a gap.
- **An existing path the design gives a new caller** (a new client, an agent, a wrapper tool, a script). See *A new caller reaches the path it calls*, below.

A hit that fits none of these is a gap. Settle it from the code, or ask it as the next question. Then sweep again whatever the answer changed.

The roast ends when a sweep finds nothing new.

Without a code graph, sweep with search the same way, and still record the reach.

### A new caller reaches the path it calls

A design that only adds a caller changes nothing in the path it calls. So a sweep of what the design changes never reads that path. Read it anyway:

1. **Read it end to end:** the handler or resolver, the command, the repository, and the cascades it triggers. Look for what each step does with the caller's input: a query that applies only some of the filters it is given, a limit it never caps, a delete that also deletes a stored file.
2. **List what the old caller's flow guarantees that the path never checks:** the call order (a file uploaded before the record that points at it), values never reused, fields always sent, filters always applied, limits the client enforces.
3. **Record each guarantee as a `reach` hit**, one entry per guarantee, the guarantee in its `guarantee` field. It is `unaffected` only when the new caller keeps it too: say how in `why`. Otherwise it is `change`, with the check placed in the path itself, so every caller gets it.
4. **Put the stored data a check needs in the delta now.** A check such as "does another record use this value?" may need an index. It goes in the delta's `data` at design time, not after the build finds it.

## The spec

Write the approved design to a short spec, for example `docs/specs/YYYY-MM-DD-topic-design.md`. It holds:

- the problem, goals and non-goals;
- numbered decisions, each with the alternative you rejected and why;
- the vertical slices;
- edge cases and failure modes;
- the questions the user still owns.

Then add these short sections, which make the roast auditable:

- **Sources consulted**: docs read, scouts sent, and the code that settled a question.
- **Self-answered questions**: question, answer, source.
- **Docs drift fixed**: the document, what it said, what the code does, and where it was fixed.
- **Reach checked**: the delta's `reach`, in words. Each hit, and the slice that changes it, or why it is unaffected or out of scope.
- **Reference projects**, if any: repository, path, the pattern adopted, and what was deliberately not adopted.

## The delta: what the design changes and reaches

Draft a delta beside the spec, `docs/specs/YYYY-MM-DD-topic.delta.json`, when any of these is true:

- the design changes stored data (a table, a column, a key, an index, a foreign key);
- the design changes the architecture;
- the closing sweep recorded a reach.

The delta lets the user see the change drawn over today's model before anything is built. Every change counts, not only the destructive ones.

**The file.** `{ "schema": 1, "spec": "<the spec's path>", "data": [ … ], "architecture": [], "reach": [ … ] }`, as 2-space JSON.

**Data changes.** One change per element: `{ "id", "op": "add" | "change" | "remove" | "rename", "target", "after", "why", "origin": "planned" }`. Leave `slice` out: `to-plan` gives it.

- `target` names the element the way the code graph does (`graph_data` lists the stores as `repo:folder`):
  - a table: `<repo>:<store>/<entity>`
  - a column: `<repo>:<store>/<entity>.<column>`
  - then `…/<entity>/index:<name>`, `…/<entity>/key:<role>(<columns>)`, `…/<entity>/fk:(<columns>)-><table>(<columns>)`.
- `after` is the element as it will be, in the model's words:
  - a column: `{ "type", "nullable" }`
  - an index: `{ "columns" }`
  - a table: `{ "fields": [{ "name", "type", "nullable" }], "keys": [{ "role": "primary", "parts": ["id"] }], "indexes": [{ "name", "columns" }], "relations": [{ "columns", "to", "toColumns", "onDelete" }] }`
  - a rename: `{ "name" }`
  - A `change` states only what changes. A `remove` has no `after`.
- A new table states every key, index and foreign key it will have. Anything the code builds on it beyond its `add` reads as unplanned.
- `why` says why, in one sentence.

**Architecture changes** go in `architecture`. Their targets name elements of the saved diagrams (`docs/architecture/*.architecture.json`):

- `component:<id>`
- `connection:<from>-><to>`, with `#<label>` after it for one of several lines joining the same two components
- `boundary:<label>`

Their `after` is in the diagram's words: a component `{ "label", "type", "paths" }`, a connection `{ "label", "via" }`, a boundary `{ "kind", "wraps" }`. A rename names a component's new `{ "id" }` or a boundary's new `{ "label" }`. Ids are unique across every list.

**User flows changes** go in `flows`. Use them when the design changes what a user goes through (a screen, a step, an outcome or an error they see) and the project keeps user flows maps (`docs/architecture/*.flows.json`, `/grimoire:user-flows`).

- Targets: `state:<id>`, `step:<from>-><to>` (`#<label>` for one of several), `rule:<id>`. Prefix each with `<map>/` when the project has more than one map.
- Their `after`, in the map's words: a state `{ "label", "end"?, "screen"?, "feature"? }`, a step `{ "label", "when"? }`, a rule `{ "says", "never" | "always" | "after" }`.
- If the design changes a flow that has no map yet, say so, and offer to draw one first.

**The reach** goes in `reach`, one entry per hit of the closing sweep: `{ "id", "target", "disposition": "change" | "unaffected" | "out-of-scope", "why", "origin": "planned" }`.

- Leave `slice` out here too. `to-plan` gives each `change` entry its slice.
- `target` names a definition or a file the way the graph prints them: `def:<path>#<qualified name>` (`def:api/src/session.ts#Session.refresh`) or `file:<path>`.
- Record a route or a configuration key as the definition or the file that holds it. Those are what a diff changes.
- `why` says what the design does with it: the slice that changes it, or why it is unaffected or out of scope.
- `guarantee`, on a path the design gives a new caller: what the old caller's flow guarantees that the path never checks. One sentence is enough.

**Check it.** `node <plugin root>/tools/graph/graph.mjs changes --delta <file>` validates the delta and gives each change its state against the code. At design time:

- each change should be pending;
- each `change` entry of the reach should be pending;
- each other reach entry should be built as planned.

Any of these already built (a change or a reach entry), or a warning that a target is not in the model, is a finding. Settle it before approval.

**Have the user validate it.** Ask them to check it visually and acknowledge it change by change: `node <plugin root>/tools/graph/graph.mjs serve`, then the Data tab's **Delta** (and the Architecture tab's, for the architecture changes). An acknowledgement records who and when. It goes stale when the change is edited afterwards: a change that is re-roasted is acknowledged again.

**List the delta in the spec**: its path, beside the decisions that make each change.

## Design the screens

When the design changes what a user sees (a screen, a state, a step on screen), draw it before approval. The design is a Claude Design canvas, kept in git beside the spec: `docs/specs/YYYY-MM-DD-topic.design/`. It is the spec of the screen: `implement` builds to it, and `review` checks against it.

| In the folder | What |
| --- | --- |
| `canvas.json` | The canvas's index, in the Design type's own shape. |
| `<Name>.dc.html` | One artboard per screen, in the type's own format. |
| `assets/` | The pictures and fonts the new artboards name, as `assets/<file>`. |
| `ds/<folder>/` | The app's design system, installed by `design.mjs today` as the type installs one. |
| `design.json` | grimoire's sidecar: each artboard's role, its state or route, the uploads, the canvas. |

Before writing an artboard, read the type's own rules: `list_types` finds the Design type, and `describe_type` gives its instructions, then its `artifact-type/reference/format.md`. Write the files as they say, at the folder's root: the canvas's `project/` folder is left out in git.

1. **Today.** For each screen the change touches, a `today` artboard is the app canvas's artboard of that state. It is the frame the model pass drew there: real elements and live text, never a picture.
   - Find the states with `sigma states --hub <hub> --preview --files <the files the design changes, comma-separated>`.
   - Fill each one: `node <plugin root>/scripts/design.mjs today <folder> --hub <hub> --app <app> --state <id> --changed Main.dc.html`.
   - It copies the state's artboard and installs the app's design system under `ds/<folder>/`, with its record in `canvas.json`. It records the copy's source and the state's tree hash in `design.json`. It creates the folder when it is new.
   - `--changed` starts the changed artboard as a second copy of today. Name the first one `Main.dc.html`. For a second state, name its copy after the screen.
   - The copy keeps each element's `data-sigma-ref`. Those references name the app's main capture, so they still resolve with `sigma_resolve` to the code as it is today.
   - Never edit a `today` artboard by hand. When `check --hub` says it is stale, run `today` again.
   - When `today` says to run `sigma init`, the app has no canvas yet. Its first capture is a full one, which only the owner can ask for (the sigma skill, "A full capture"). Tell them. Until then, draw no `today` artboard and say why in a note on the canvas.
   - When `today` says a state is still to draw, `sigma init` wrote its frame and no model drew it yet. Run the model pass on it, as the sigma skill says, then `today` again. It copies no empty box.
   - With no Sigma in the project, there is no `today` artboard. A note on the canvas says why.
2. **New and changed.** Edit each `changed` copy into the change. Draw each `new` artboard with the app's installed system: the same `ds/<folder>/` links as today's artboard, and its components mounted with `<x-import>`.
   - **Size.** Draw each one at the size of the device Sigma captures on: the size `today` gave the first artboard. `check --hub` warns about another one. Use 390×844 only for a phone app with no capture.
   - **Draw it whole.** The built screen is compared with it pixel by pixel (`design.mjs match`). So every word, size, space and icon is the one you want, and the data is what the screen's story will show.
   - **What the app does not control.** A map, a photo or a live number cannot match. Name its box on the artboard in `design.json`, with the reason: `"ignore": [{ "x": 0, "y": 120, "w": 390, "h": 200, "why": "a live map" }]`. Keep it as small as what changes.
3. **`design.json`.** `today` writes the `today` and `changed` entries. Add `spec` and each `new` artboard by hand, in this shape:

   ```json
   { "schema": 1, "spec": "docs/specs/YYYY-MM-DD-topic-design.md", "canvas": null, "assets": {},
     "boards": { "Settings.dc.html": { "role": "new", "state": null, "route": "/settings" } } }
   ```

   - `role` is `today`, `new` or `changed`.
   - A `today` artboard names the state it shows, and its `source`. A new screen has no state yet: it names its route.
   - `canvas`, `assets`, `assetHashes` and `source` are filled by `today`, `pack`, `record` and `unpack`, never by hand.
4. **Check it.** Run `node <plugin root>/scripts/design.mjs check <folder> --hub <hub>`, and fix every fault. A warning names a state the app canvas does not hold, or a `today` copy gone stale. Correct the name, run `today` again, or say why in the spec. Then run `design.mjs render <folder> <scratch>/render`: it draws each artboard offline, as the plan page, the recap and the videos show it. `render.json` names an artboard it cannot draw and why: an unknown tag, a script error, a network font or an unmapped blob. Fix each one.
5. **List it in the spec,** beside the decisions it draws.

### Publish it, only when the owner asks

Publishing sends the artboards, their copy and the app's design system to the owner's Claude account. Never publish unasked, and never from an unattended run.

1. Run `design.mjs pack <folder> <scratch>/pack`. From the second publish on, add `--live <the canvas's version now>`. It refuses a folder that `check` refuses.
2. Upload each file `upload` lists with `upload_asset`: a new picture, or one whose bytes changed since its upload. Write the ids as `{ "assets/<file>": "<id>" }` to a map file. Run `pack` again with `--blobs <map>`, until `ready` is true.
3. The first time, make the canvas: `create_from_type` with the Design type's slug and the design's title.
4. Publish with `publish_files`, mode `patch`: one entry per path `files` lists, `as` that path, and `path` its file under `<scratch>/pack/`.
5. Run `design.mjs record <folder> --slug <slug> --version <the version publish_files returned>`.
6. Commit the folder with its `design.json`, and give the owner the canvas link.

### Pull before any further edit

The owner may edit, move or comment on the canvas. Before editing the folder again:

1. Run `list_files` on the canvas. Save each of its files under `project/` with `read_file`, into `<scratch>/canvas/project/`.
2. Run `design.mjs unpack <scratch>/canvas <folder> --version <the version list_files gave>`. It writes only what the canvas changed, and deletes a file the canvas removed.
3. Save each blob `downloads` lists with `read_asset`, at its `file`.
4. Exit 3 means git and the canvas both changed the same file. Show the owner both sides of each file it names: the git diff, and the canvas's copy. Run `unpack` again with `--theirs` only on their word, then redo your own edit on top.
5. Run `design.mjs check`, then commit. The owner's edits show as a git diff.

## Loop, do not run once

Planning or building may later surface a design question the spec didn't settle. When it does, come back here: roast the gap, update the spec, and revise the plan.

Leave the loop only when it stops producing new design questions. Then pass the spec to `to-plan`.
