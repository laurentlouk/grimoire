---
name: architecture
description: Draw the project's architecture as a checked, interactive diagram backed by the code, in grimoire's own format and page (no outside diagram tool is ever installed or called). Drafts it from the code graph, refines it by reading the code (names by responsibility, datastores and queues from config, trust boundaries, what each line carries, path:line sources), checks every component and line against the index, and shows it in the graph page's Architecture tab with upstream, downstream and route tracing. Use when the user says "draw the architecture", "architecture diagram", "how is this system put together", "map the services", "show how the parts talk to each other", "update the architecture diagram", or asks for a system map in the style of another diagram tool; also when a branch changes the architecture (graph_changes lists an architectural impact: update the diagram in the same pull request) or a design's delta proposes architecture changes (read their states). Not for one call chain or who calls what (the graph tools answer that), and not for a numeric chart.
---

# Architecture: a diagram the code backs

A diagram is one typed JSON file, `docs/architecture/<name>.architecture.json` (`graph.architectureDir` in `grimoire.config.json` moves the folder). The graph page (`/grimoire:graph`) draws every file there in its **Architecture** tab. It checks each one against the code graph on each render, and shows it next to a draft it makes from the graph itself.

Two hands write it, the script and you, and the split is the point:

- **The script drafts**, deterministically:
  - one component per module of the system map, typed by folder names and the frameworks it imports;
  - the external services its imports name (PostgreSQL, Redis, Kafka, AWS, Stripe, an LLM API…);
  - a line where files of one module use files of another, through links resolved by syntax.

  Every name and type in a draft is a guess.
- **You refine**, reading the code: what the parts are *for*, what the index cannot see (a datastore reached through config, a queue, an HTTP call to another repository, the users), the boundaries, what flows on each line, and the evidence.
- **The script checks** the result:
  - every `paths` glob matches indexed files;
  - every source exists with its lines;
  - each line between two code components is counted against the index;
  - code links no line draws are reported.

  The check keeps the meaning honest; it never decides it.

The plugin root is the directory two levels above this `SKILL.md`. Commands below run from the project root (where `grimoire.config.json` is).

## 1 · Explore before asking

- **Read `grimoire.config.json`**: `graph.enabled` (when `false`, say so and stop), `repos`, `graph.architectureDir`.
- **Is there an index?** `node <root>/tools/graph/graph.mjs status`. If not, build it: `graph.mjs index`. The first run installs the parser runtime (~50 MB, once per machine).
- **List `docs/architecture/`.** When **updating** an existing diagram, start from it, never from a fresh draft. Run `graph.mjs architecture check` first: its warnings are the drift (modules no component covers, lines the code no longer shows, links no line draws).
- **Scope comes from the request.** The whole system by default. A slice ("the checkout path", "how auth works") keeps only the components on it, and says what is left out.

Ask the user only what the code and config cannot tell you: a deployment region that lives in a console, who the users are when nothing names them.

## 2 · Draft

```sh
node <root>/tools/graph/graph.mjs architecture draft --out docs/architecture/<slug>.architecture.json --title "<System> architecture"
```

It prints the path and the draft's own check. It never overwrites an existing file. `--force` does, and only when the user asked for a fresh start.

## 3 · Refine, reading the code

Use the graph to find *where*: `graph_search`, `graph_file`, `graph_impact`, or a `codebase-scout`. Then read the code at that `path:line` before writing anything down.

Architecture lives in entry points, config (env, compose, Terraform, Helm), and the call sites that do I/O.

### Components (`components[]`)

One per unit the reader needs: a deployable service or app, a worker, a CLI, a datastore, a queue or bus, an external API, the users.

- Merge modules that ship as one unit.
- Split one that holds two responsibilities.
- A component is not a folder.

| Field | |
| --- | --- |
| `id` | lower case, digits, `.` `_` `-`; stable (pages and anchors use it) |
| `label` | its responsibility: "Order API", not "src/api" |
| `sublabel` | technology and entry: "FastAPI · :8000", "Postgres 16" |
| `type` | `frontend` `backend` `worker` `database` `messagebus` `cloud` `security` `external` `library` `cli` |
| `paths` | globs of its code: a folder (`src/api`, everything under it), `src/*` (files right in it), `**` across folders; `repo:` prefix in a multi-repo project. Each must match indexed production files |
| `imports` | package prefixes for a component reached through a client library (`pg`, `@aws-sdk/client-s3`, `redis`): the check counts the files importing them |
| `sources` | 1–3 `repo:path:start-end` (or `path:line`) proving it: the entry point, the config block, the write site |
| `note` · `tag` · `repo` | one sentence; a short chip ("JWT", "async"); its repository |
| `col` · `row` | grid cell, both or neither; leave them out first (see Layout) |

### Connections (`connections[]`)

- **`from` → `to`** is who calls whom (the request's direction). For events: producer → bus → consumer.
- **`label`** says what flows ("HTTPS / JSON", "SQL", "order.created").
- **`variant`**: `emphasis` for the main path, `security` for an auth check, `async` for queued or event flows, `dashed` for optional or batch.
- **`via`** says what carries a line the code graph cannot see ("HTTP to the payments repo", "SQS", "env DATABASE_URL"). Set it whenever the line crosses a process or repository.

### Boundaries (`boundaries[]`)

Fields: `label`, `kind` (`deploy`, `trust`, `region`, `network`, `repo`, `group`), `wraps: [ids]`.

Draw the ones that change how the system behaves: what deploys together, where trust changes, which cloud account or region.

Nest one inside another only when every component of the inner one is in the outer.

### Cards (`cards[]`)

Fields: `title`, `color` (cyan · emerald · violet · amber · rose · orange · slate), `items`.

Cards say what a line cannot say: invariants, failure modes, what is deliberately left out and why. Few and short.

### Rules (`rules[]`)

Fields: `from`, `to`, `message`, `allow?`.

A rule states what the architecture forbids. It is checked against the code on every run, with no model call.

- A rule says the code of `from` never uses the code of `to`: a call, an import, an extension, a function passed as a value, or an import of one of `to`'s `imports` packages.
- Every use is an error at its `path:line`, carrying the `message`. So the message says what to do instead ("go through core: the UI never reaches the store").
- `allow` lists path globs of the files still being moved off it. Their uses are counted as left, never errors. The entry belongs in `docs/phasing-out.md` until the count is zero.
- A boundary the team keeps correcting in reviews is a rule, not a comment or a memory line.
- Never draw a connection a rule forbids.
- Tests are not held to rules.

Run the check in the repo's lint, its gate or its CI (`graph.mjs architecture check` exits 1 on a broken rule). On a branch, `graph_changes` lists only the uses the branch added.

### Top level

`schema: 1`, `title`, `summary` (two or three sentences: what the system does and its main path).

Remove `"draft": true` once every component has been refined. Replace the draft's cards.

### Layout

Leave `col`/`row` out, and let the page lay it out by flow: a column per step from what nothing points to, boundaries as bands.

Give every component a `col` and `row` only when the check reports a boundary overlap or the reading order is wrong.

### Never invent

A component or line you could not tie to code or config is left out. Or it is kept with its uncertainty said in its `note` ("writes here; durability unknown").

An HTTP call is a line with a `via`; a configured but unused client is not.

## 4 · Check until it passes

```sh
node <root>/tools/graph/graph.mjs architecture check docs/architecture/<slug>.architecture.json
```

Errors (exit 1) are fixed: a schema mistake, a glob that matches nothing, a source that does not exist or lines out of range.

Each warning is a question to answer, not to silence:

| Warning | Answer |
| --- | --- |
| *no link in the graph* | Is the line real? Read the call site. Set `via` if it crosses a process, or remove the line. |
| *the code links the other way* | Flip it, unless it shows data flowing back (then say so in `via`). |
| *X uses Y, but no line is drawn* | Draw it, or merge the two components if it is one unit. |
| *in several components* | Narrow the `paths` so each file has one owner. |
| *not covered* (the info line) | Fine when it is deliberately out of scope; say so in a card. |
| *layout* | Give the components `col`/`row`. |

## 5 · Show it

```sh
node <root>/tools/graph/graph.mjs render          # → .grimoire/graph/graph.html, then open it at #architecture
node <root>/tools/graph/graph.mjs serve           # or: the same page on 127.0.0.1 (prints its address)
```

Open the page locally (`open` on macOS, `xdg-open` on Linux). Point the user at the Architecture tab:

- click a component for its passport: the code it covers, its sources, each line with what the graph saw;
- **Upstream** / **Downstream** to trace what it reaches along the drawn lines;
- **Route to…** for the path between two components;
- *Code links not drawn* to see what the diagram leaves out.

Reply with:

- the file's path;
- one or two sentences of what the architecture is;
- anything deliberately left out;
- the check's result (errors none; warnings left and why).

## 6 · When a branch or a design changes the architecture

The diagram changes with the code, in the same pull request. Two things tell you it has to: a branch's architectural impact, and a design's delta.

### A branch's architectural impact

`graph_changes` (`node <root>/tools/graph/graph.mjs changes`) ends with an *Architecture* part:

1. the diagram files against the base: components, connections, boundaries added, removed or modified;
2. then the check's findings on this branch's index and not on the base checkout's: a new link no line draws, a module no component covers, a new external service by import, a drawn line the code no longer shows.

The code is compared only where the base checkout's index is at the commit the branch forked from. With none, or one behind or ahead of it, it says "diagram files only, the code not compared", with the reason and the checkout to refresh (`graph.mjs index` there). The code's impact was not read, which is not the same as none: say it in your report.

The page shows the same: the Architecture tab, **Changes vs `<base>`**.

### A design's delta

A delta beside the spec (`docs/specs/<date>-<topic>.delta.json`) may propose architecture changes in its `architecture` list.

- Targets: `component:<id>`, `connection:<from>-><to>` (`#<label>` after them for one of several lines joining the same two components), `boundary:<label>`.
- Each `after` is in the diagram's words: a component `{ label, type, paths? }`, a connection `{ label?, via? }`, a boundary `{ kind?, wraps }`.

`graph_changes --delta <file>` gives each its state against the saved diagrams:

| State | Means |
| --- | --- |
| **planned and built** | drawn as planned |
| **pending** | not drawn yet |
| **built differently** | drawn in another shape: planned → built |
| **stale** | its acknowledgement, once the change was edited after it |

Then it lists the branch's impact no change covers, as **unplanned**.

The Architecture tab's **Delta** draws them over the diagram.

### What you do

**Unplanned impact: update the diagram in the same pull request, and report it.**

| Impact | What to do |
| --- | --- |
| A link no line draws | Draw the line (or say why it runs through something else, in `via`), reading the code that makes it |
| A module no component covers | Give it a component, or widen the `paths` of the one that owns it |
| A new external service | Add it with `imports` |
| A drawn line the code no longer shows | Remove it, or say what carries it |

Then run `architecture check` until it passes, as in section 4.

Never block on it, and never leave it silent:

- Tell the user in one message what the branch changed in the architecture, and what you did with each.
- When the work has a delta, append each kept change to it as `{ id, op, target, after, why, slice, origin: "unplanned" }`, for them to acknowledge in the Architecture tab under `graph.mjs serve`. Use `node <root>/tools/graph/delta-append.mjs <delta> <changes.json>`, which routes an architecture target to `architecture`.

A change you would not keep is reverted in the code instead.

**Planned changes: build them as the delta states them**, in the diagram. Then read their states back: each should end planned and built.

- Built differently is a finding to settle: update the diagram, or tell the user the design and the code disagree.
- Pending means not drawn yet.
- Never edit the delta's changes or their acknowledgements. The user acknowledges each in the page.

## Rules

- **The code is the source of truth.** Every component and line is backed by code or config you read. The graph confirms links by name only, so read before you assert.
- **Reachability is not impact.** Upstream, downstream and route follow the lines you drew, not the runtime.
- **Keep it local.** The diagram and the page hold file paths and structure. Commit the JSON with the docs, but never publish or upload the page unless the user explicitly asks.
- **Grimoire's own.** The format, the page and the checks are grimoire's, shaped by what its code graph can check and free to evolve with it. When a user names another diagram tool, take it as a reference for the look only: never install, call or convert to it.
- **Refine, don't regenerate.** Once refined, a diagram is edited in place. A new draft is for comparison (`--out` elsewhere), never pasted over it.
- **What a user goes through is another map.** The architecture shows the parts and what each calls. The user's side (the states they see, the steps between them, the rules they must never break) is a user flows map, `docs/architecture/<name>.flows.json`, drawn and checked by `/grimoire:user-flows` in the page's User flows tab.
