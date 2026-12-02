---
name: roast
description: Stress-test a plan or design before any code is written. Use it to scope a feature, decide how to approach something, or pressure-test an existing plan. It answers its own questions from the docs and the code first (code is the source of truth, and drifted docs get fixed), borrows best practice from credible open-source projects when the codebase has no precedent, and asks you only the decisions that are genuinely yours.
---

# Roast the design

Interrogate the plan until you and the user genuinely agree on it. Walk every branch of the design, and settle the decisions that depend on each other one at a time. Ask one question per message and wait for the answer before the next one; never send a batch. For each question, say what you would recommend rather than leaving it open.

Be a sparring partner, not a rubber stamp. Push on odd boundaries and data flows, drag unstated assumptions into the open, offer real alternatives, and go looking for the edge cases the idea has not handled yet: concurrency, partial failure, idempotency, going offline and reconnecting, event ordering and replay, pagination, migration and rollback, load at the scale the product is aiming for. Think in vertical slices, the smallest end-to-end pieces that each deliver something a user can see, smallest first. Do not touch code or hand the work off until the design is approved.

## Start from what is already known

If the project keeps harness memory (a `memory/` or `.claude/memory/` store of curated facts) it is already in your context; read the latest related specs, plans and post-PR learning reports too. Never re-derive what is written down.

## Recon in two lanes at once, and let the code win

Run both lanes together, in one fan-out:

- **Docs lane.** The project's README, `docs/`, ADRs, runbooks, API contract comments, and any previous spec on the topic.
- **Code lane.** How it actually works today: the code, schemas, contracts, config, git history, and the patterns the project follows. Use read-only scouts when the search is wide. When the project has the code graph (`graph_*` tools), map the terrain with it first (what calls the area, what it reaches, what implements it, what changes with it) and then read the code it points to: the graph says where to look, the code says what is true.

Then diff the two. The code is the source of truth. Where a document contradicts the code, record a *docs-drift* item (what the doc says, what the code does, file and line for both) and do not bend the design toward the stale document. Fixing that document is part of this roast's deliverable: update it alongside the spec, or hand the fix to the implementer if it lives elsewhere. A design built on a document that lied is the most expensive roast failure there is. The one exception is a document that is openly a forward-looking spec; mark it as such instead of rewriting it.

## Answer your own question before you ask it

Explore before asking; don't guess. If a fact is discoverable in the docs, the code, schemas, contracts, config or git history, find it yourself before asking, and never state a discoverable fact as a guess. Ask only decisions the user owns: product/UX calls, cost or vendor trade-offs, priorities, context outside the codebase. When exploration is inconclusive, say what you checked and what is still unknown, then ask. Every question climbs this ladder, and only the top rung reaches the user:

1. Is it in the docs or the memory? Answer it and cite the file.
2. Is it in the code, schema, contract, config, deployed infra or history? Find it, or send a scout, and cite the location.
3. Is it a "how do serious projects do this" question with no precedent in this codebase? Look outward (next section).
4. What remains is a product or UX call, a cost or vendor trade-off, a priority, context that lives outside the codebase, or something that looks wrong and needs the owner's confirmation. Ask that, one question per message, with your recommendation.

List the questions you answered yourself in the spec so the user can veto any of them.

## No precedent? Borrow the pattern, never the stack

When neither the docs nor the code shows how to do something, look at how large, maintained open-source projects that use the same technologies solve it. Only credible sources count: widely adopted repositories (roughly two thousand stars or more, or an official vendor project), active in the last year, with a known license. Read the actual code path, not the README's claim. Then map the pattern onto this codebase and write down explicitly what you are *not* adopting. The stack and the architecture are fixed inputs to a roast, never its output: a reference tells you *how*, not *with what*. A `reference-scout` agent exists for exactly this if the project ships one.

## Measure what the design promises

When a design's value rests on how work will be sorted (a router, a threshold, a classifier that sends some of it down a cheaper or a stricter path), run that rule over the data the project already holds (run journals, ledgers, merged PRs) before approval, and put the resulting mix in the spec next to the saving it claims. A rule nobody measured is a guess about the share it applies to. In grimoire's execution policies, the router sent 1 of 113 recorded tasks to the cheap path; that was found only after approval, and it shrank the promised saving to almost nothing on those projects.

## Sweep what the design reaches, before approval

The recon mapped the area before any decision existed, and decisions reach further than the first map. When the design is settled and before the user approves it, sweep what it changes, when the project has the code graph: `graph_impact` on each function, type, file and route the design changes (what reaches it, what implements it, the routes it serves, the tests on those paths), `graph_config` on each configuration key it changes, and `graph_search` for each table or column, to find the code that names it. Send a scout when the list is long. Read every hit in the code: the graph says where to look, the code says what is true. Record each hit in the delta's `reach` (below): `change` when a slice changes it, `unaffected` when you read it and it keeps working as it is (say why), `out-of-scope` with the reason. A hit that fits none is a gap: settle it from the code, or ask it as the next question, then sweep again what the answer changed. The roast ends when a sweep finds nothing new. Without a code graph, sweep with search the same way and still record the reach.

## The spec

Write the approved design to a short spec, for example `docs/specs/YYYY-MM-DD-topic-design.md`, with: the problem, goals and non-goals; numbered decisions, each with the alternative rejected and why; the vertical slices; edge cases and failure modes; the questions still owned by the user. Add four short sections that make the roast auditable: **Sources consulted** (docs read, scouts sent, code that settled a question), **Self-answered questions** (question, answer, source), **Docs drift fixed** (document, what it said, what the code does, where it was fixed), **Reach checked** (the delta's `reach`, in words: each hit, the slice that changes it, or why it is unaffected or out of scope), and **Reference projects** if any (repository, path, pattern adopted, what was deliberately not adopted).

## The delta: what the design changes and reaches

When the design changes stored data (a table, a column, a key, an index, a foreign key) or the architecture, or the closing sweep recorded a reach, draft its delta beside the spec, `docs/specs/YYYY-MM-DD-topic.delta.json`, so the user can see the change drawn over today's model before anything is built. Every change counts, not only the destructive ones.

- The file: `{ "schema": 1, "spec": "<the spec's path>", "data": [ … ], "architecture": [], "reach": [ … ] }`, 2-space JSON. One change per element: `{ "id", "op": "add" | "change" | "remove" | "rename", "target", "after", "why", "origin": "planned" }`. Leave `slice` out: `to-plan` gives it.
- `target` names the element as the code graph does (`graph_data` lists the stores as `repo:folder`): `<repo>:<store>/<entity>` for a table, `<repo>:<store>/<entity>.<column>` for a column, then `…/<entity>/index:<name>`, `…/<entity>/key:<role>(<columns>)`, `…/<entity>/fk:(<columns>)-><table>(<columns>)`.
- `after` is the element as it will be, in the model's words: a column `{ "type", "nullable" }`, an index `{ "columns" }`, a table `{ "fields": [{ "name", "type", "nullable" }], "keys": [{ "role": "primary", "parts": ["id"] }], "indexes": [{ "name", "columns" }], "relations": [{ "columns", "to", "toColumns", "onDelete" }] }`, a rename `{ "name" }`; a `change` states only what changes, a `remove` has none. A new table states every key, index and foreign key it will have: what the code builds on it beyond its `add` reads as unplanned. `why` says why in one sentence.
- Architecture changes go in `architecture`, targets naming the elements of the saved diagrams (`docs/architecture/*.architecture.json`): `component:<id>`, `connection:<from>-><to>` (`#<label>` after them for one of several lines joining the same two components), `boundary:<label>`. Their `after` is in the diagram's words: a component `{ "label", "type", "paths" }`, a connection `{ "label", "via" }`, a boundary `{ "kind", "wraps" }`; a rename names a component's new `{ "id" }` or a boundary's new `{ "label" }`. Ids are unique across every list.
- User flows changes go in `flows` when the design changes what a user goes through (a screen, a step, an outcome or error they see) and the project keeps user flows maps (`docs/architecture/*.flows.json`, `/grimoire:user-flows`): targets `state:<id>`, `step:<from>-><to>` (`#<label>` for one of several), `rule:<id>`, each prefixed `<map>/` when the project has more than one map; their `after` in the map's words: a state `{ "label", "end"?, "screen"?, "feature"? }`, a step `{ "label", "when"? }`, a rule `{ "says", "never" | "always" | "after" }`. A design that changes a flow with no map yet: say so, and offer to draw one first.
- The reach goes in `reach`, one entry per hit of the closing sweep: `{ "id", "target", "disposition": "change" | "unaffected" | "out-of-scope", "why", "origin": "planned" }`; leave `slice` out here too (`to-plan` gives each `change` entry its slice). `target` names a definition or a file as the graph prints them: `def:<path>#<qualified name>` (`def:api/src/session.ts#Session.refresh`) or `file:<path>`. A route or a configuration key is recorded as the definition or the file that holds it: those are what a diff changes. `why` says what the design does with it: the slice that changes it, or why it is unaffected or out of scope.
- Check it: `node <plugin root>/tools/graph/graph.mjs changes --delta <file>` validates it and gives each change its state against the code. At design time each change should be pending, each `change` entry of the reach pending and each other entry built as planned; one already built, or a warning that a target is not in the model, is a finding to settle before approval.
- Ask the user to validate it visually and acknowledge it change by change: `node <plugin root>/tools/graph/graph.mjs serve`, the Data tab's **Delta** (and the Architecture tab's, for the architecture changes). An acknowledgement records who and when, and goes stale when the change is edited afterwards: a change re-roasted is acknowledged again.
- List the delta in the spec (its path, beside the decisions that make each change).

## Loop, do not run once

When planning or building later surfaces a design question the spec did not settle, come back here, roast the gap, update the spec, and revise the plan. Leave the loop only when it stops producing new design questions. Then pass the spec to `to-plan`.
