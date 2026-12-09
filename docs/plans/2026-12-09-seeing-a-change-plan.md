# Seeing a change: plan

**Spec:** [`docs/specs/2026-12-09-seeing-a-change-design.md`](../specs/2026-12-09-seeing-a-change-design.md), approved 2026-12-09.

**Delta:** [`docs/specs/2026-12-09-seeing-a-change.delta.json`](../specs/2026-12-09-seeing-a-change.delta.json). Every architecture change and every `change` entry of the reach has its slice.

**Open:** Q1, the gate's reach. No slice changes the gate until the owner answers.

## Problem, in the owner's words

- The page that opens before a plan runs "has a lot of text and boxes". That is "not what we meant when we said we want to see changes".
- "We want to see actual UML of data with the new tables or the new fields", "new components if it's possible to show them", and a new user flow drawn "so we can understand better how it behaves and how it will be integrated with all the rest".
- The same goes for the videos, before and after: "text it's hard to understand".
- Sigma "launches the emulator and goes through all the storybook, all the screens". The first time is fine, but "when we just change a button, then we don't need to do 30 minutes or 3 hours of scrapping emulator, both Android and iOS".

## Solution, in the owner's words

- "Something visual and fun to look at", with the text cut back.
- "The design from Claude, and then save it into the git project."
- "Forget how Sigma is done today: the design with Claude could help us visualise and create more things."
- "Like we did here": a Claude Design canvas with today's screens, what to change and why, and the proposed screens.

## User stories

1. As the owner, I want the plan page to open on drawings of the change, so that I understand it without reading.
2. As the owner, I want the touched tables drawn as UML with their links and neighbours, new parts marked, so that I see how the data fits.
3. As the owner, I want the user flow drawn around what changes, so that I see where a new step joins the existing ones.
4. As the owner, I want the videos to show today and then the change for the data and the flow, so that the video explains the change by itself.
5. As the owner, I want the cards on the review page to carry their picture, so that I review at a glance.
6. As the owner, I want UI changes designed by Claude in git, beside the spec, so that the design is reviewed and versioned with it.
7. As the owner, I want to open that design as a Claude canvas, edit it by hand and get my edits back into git, so that I can shape it myself.
8. As the owner, I want each designed screen shown beside the built one, so that I see whether the build matches the design.
9. As the owner, I want a one-component change to cost minutes of Sigma time, not an hour, so that previews stay cheap.
10. As the owner, I want each prototype to come with its own design and its own drawings, so that video in compares A and B in pictures.
11. As the narrator's checker, I want the word limits in code, so that a long line is refused instead of filmed.

## Seams

Highest first. Each is a command line that the tests already drive with fixtures.

1. **`sigma states` and `sigma recapture`** (`tools/sigma/sigma.mjs`, built from `src/sigma/`). This is the seam for slices 1, 2 and 8.
   - `tools/sigma/tests/recapture.test.mjs` already builds a hub over the fixture app, captured once. It fakes the capture, which writes what a device would. No device and no Metro run in the tests.
   - The tests read `states`' JSON, the capture's `--only` and `--platform` arguments as the fake received them, the manifest and `recaptures/latest.json`.
   - The fixture app needs a catalog with `usedBy` and `screens[].components`. `catalogOf` in `tools/sigma/tests/support.mjs` builds it from the fixture.
2. **`scripts/change-review.mjs before` and `recap`** on a temporary repository, as `scripts/change-review.test.mjs` runs them. This is the seam for slice 3 and part of slice 6.
   - The tests read the report's JSON, the SVG files beside it, and `before.html`'s first view.
   - The drawing functions (`tablesSvg`, `flowsSvg`, the new `archSvg`) are pure exports of `tools/graph/lib/review-svg.mjs`, tested without a browser.
3. **The `reel` command line:** `facts in`, `facts out`, `narrated` and `serve`, as `tools/reel/tests/` drive them. This is the seam for slices 4, 6 and 7.
   - The fixtures stay: prototype folders, run folders, a fake `sigma` (`fixtures/sigma/fake-sigma.mjs`), PNGs made at run time.
   - The review page's markup functions are pure exports of `tools/reel/site/review.js`, as `serve.test.mjs` imports them today.
4. **`scripts/design.mjs`,** new: `check`, `pack`, `unpack` and `render`. This is the seam for slices 5 and 6.
   - It is built from `src/design/` (`src/targets.json`, Node built-ins only).
   - `render` drives Chrome through `src/reel/chrome.ts`. Its tests run in `SERIAL` (`scripts/run-tests.mjs:22`), like the reel's render tests.
   - Fixtures: a canvas folder made by hand from the format's syntax card, one artboard per documented feature.
5. **Skills' evals** for the skills a slice rewrites: factory, sigma, roast, prototype, implement and review (`skills/<skill>/evals/evals.json`).
6. **Visual checks** of the pages and the demo frames, in the built-in browser, never in Playwright.

The publish and pull of D3 go through the session's MCP tools, which no test reaches. Their seam is `pack` and `unpack`, which hold all the logic. The session's part is a short, fixed sequence in the roast and prototype skills, covered by their evals.

**How grimoire shapes the code.**

- **Built from TypeScript.** `src/sigma/`, `src/reel/` and the new `src/design/` build into their files (`scripts/build-ts.mjs`). A bundle is never edited by hand.
- **Tests** run against the built files. Anything that drives Chrome or a device stays in `SERIAL`.
- **The shared machine.** No test boots a simulator. A real capture for a demo waits on `/tmp/grimoire-sigma-gate.lock`, and on any other lock the machine's sessions hold.
- **Project-agnostic.** No name, path or domain word of a real project in code, fixtures, docs, commits or PRs. The measurements in the spec stay anonymous.
- **The house style.** Skills and briefs follow the `writing` skill. The style check holds sentences to 60 words.
- **Release.** Each slice bumps `.claude-plugin/plugin.json` to the next free minor at its landing, and opens its CHANGELOG entry.
- **Command line.** Use `/usr/bin/git` and `rtk proxy gh`. Tests build any token-shaped value at run time.

## Vertical slices, smallest first

Dependencies:
- **Slice 1 comes first.** Slices 2, 5, 6 and 7 use the preview.
- **Slice 3** needs nothing.
- **Slice 4** needs slice 3's drawings.
- **Slice 5** needs slice 1 for its "today" pictures.
- **Slice 6** needs slices 3, 4 and 5.
- **Slice 7** needs slices 4 and 5.
- **Slice 8** needs slice 1's timing.

Slices 1 and 3 touch no common file, so they can run in parallel.

### 1. Sigma's preview · D12, D15

- **`--preview` on `states` and `recapture`** (`src/sigma/cli.ts`, `reach.ts`, `recapture.ts`). The selection, in order:
  1. the changed components' own stories (`catalog.components[].variants`);
  2. for each screen whose `components` holds a changed component, its first state;
  3. the states named with `--states <ids>`, which a design will pass in slice 6;
  4. today's file reach, for each changed file the catalog does not place.
- **The cap:** `sigma.preview.max` in the hub's config, default 12. The states left out are listed under `"left"` in `states`' JSON, with why.
- **`--platform ios|android`** on `states` and `recapture`. The default for a preview is `sigma.preview.platform`, else `ios`. Without `--preview`, both commands behave as today.
- **A stale catalog:** when its commit is not the code's, `recapture --preview` rebuilds it first (`sigma build`, no device). When that fails, it uses file reach, and the JSON says so.
- **Timing** (D15): the manifest and the recapture record gain `runSeconds`, `metroSeconds` and `prepareSeconds`. `sigma status` prints the last run's figures.
- **`skills/sigma/SKILL.md`:** the preview, its cap, its platform and the timing.
- **Architecture:** draw Sigma in `docs/architecture/grimoire.architecture.json` (docs drift).
- **Tests** (`recapture.test.mjs`, `reach.test.mjs`):
  - a change to a shared component selects its own stories, then one state per screen, then stops at the cap, with what was left listed;
  - a component re-exported through a barrel: the barrel's other importers are not selected;
  - a hook or util the catalog does not place falls back to file reach;
  - a token file selects every state, capped;
  - `--platform` reaches the fake capture, and the preview's default is iOS;
  - without `--preview`, the JSON is unchanged (the gate's path);
  - a stale catalog is rebuilt before the selection;
  - the new timing fields are written and printed.
- **Demo:** `sigma states --preview` on a real hub, for the six files the spec measured. Report the counts beside the spec's table, and one real `recapture --preview` time for the button.
- **Builds:** A1; reach R1, R2, R3, R4, R5.

### 2. The factory and video out use the preview · D13

- **The factory's step 2** (`skills/factory/SKILL.md`):
  - with a baseline, `recapture --preview --since <prototype base>` per variant, in its worktree;
  - with none, `capture --only <the preview ids> --platform <preview platform>`, plus a line that a baseline would give the before.
- **Video out** (`skills/orchestrate/SKILL.md:454-455`, `src/reel/sigma-screens.ts`): its recapture passes `--preview`. Its 6 states (`SIGMA_SHOTS`) are taken from the preview's order.
- **Tests:**
  - `tools/reel/tests/sigma-screens.test.mjs`: the fake `sigma` receives `--preview`, and the scenes follow its order;
  - the factory's and orchestrate's evals: step 2 never runs a whole `sigma capture` when a baseline exists.
- **Demo:** a factory run on a one-component change. Report its Sigma minutes.
- **Builds:** A3, A4; reach R6, R7, R8.

### 3. Focused drawings on the plan page · D1, D6, D7

- **`tablesSvg`** lays its cards out with `layoutErd` (`tools/graph/lib/data/layout.mjs:102`):
  - the touched tables, then one hop of foreign key neighbours in gray;
  - foreign key lines as the Data tab draws them (`data-view.mjs:456`);
  - green for new, amber for changed, red for removed, each with its shape (D1).
- **`flowsSvg({ focus })`:** each changed state and step, one step either side, and the states it leaves. The rest of the map becomes a "+N states" mark.
- **`archSvg`,** new: the changed components and connections, one hop around them. Drawn only when the delta has architecture changes.
- **Two forms per drawing:** `today` and `change`. The page shows the change, and the videos use both (slice 4).
- **Over 128 KB,** a drawing drops its neighbours first, then names what it left out.
- **`before.html` opens on the drawings** (`render.mjs` VIEWS, `review-view.mjs`): screens (an empty place until slice 6), flow, data, then architecture. The batch-by-batch list folds under them. `after.html` opens on planned against built, drift first.
- **`change-review.mjs`** writes the new SVGs beside the report: `<kind>.tables.svg`, `<kind>.flows-<map>.svg` and `<kind>.arch.svg`.
- **Tests:**
  - the pure drawings:
    - neighbours in gray, and FK lines between the drawn tables;
    - the focus keeps one step either side;
    - the marks and their shapes;
    - the size cap drops neighbours first;
    - `today` has no change mark;
  - `change-review.test.mjs`: `before` on a real repository writes the three SVGs, and the page's first view is the drawings.
- **Demo:** this spec's own delta in the built-in browser: the architecture drawing with Sigma and the design component added.
- **Builds:** reach R9, R10, R11, R12 (also slice 6).

### 4. Drawings in the videos and on their review page · D8, D10

- **Facts out** (`src/reel/facts-out.ts`): "How it's built" gets the data, flow and architecture drawings as `html` scenes. Each is a pair: `today`, then `change`, the second planned against built. The narrator writes the words only.
- **Facts in** (`src/reel/facts-in.ts`): the shared chapter gets the drawings both variants share, from the spec's delta. Each variant's own drawings come in slice 7.
- **The word limits in code** (`src/reel/narrated.ts`): `say` at most 35 words, `heading` at most 8, `label` at most 3. The limits are the brief's (`skills/factory/narrate.md:22-30`, `skills/orchestrate/narrate.md`). Over a limit, `narrated` exits 1 with the path, as for any narration change.
- **Review page** (`tools/reel/site/review.js`, `src/reel/serve.ts`):
  - a card shows its picture: a screen pair from its `screen` or `pair`, or its drawing;
  - `reel serve` serves the reel's pictures under `/api/reels/<id>/pictures/`;
  - a chapter with a picture shows it first.
- **Tests:**
  - `facts-out.test.mjs`: a run with a delta gets the drawing pairs, and a run without one gets none;
  - `facts-in.test.mjs`: the shared drawings;
  - `narrated.test.mjs`: 36 words refused, 35 kept, the heading and the label likewise;
  - `serve.test.mjs`: a card's markup holds its picture, and the picture route answers 200, and 404 outside the reel.
- **Demo:** video out of a past run with a delta. The owner watches "How it's built".
- **Builds:** reach R13 (also slice 7), R14 (also slice 6), R15, R16, R17.

### 5. Designs in git · D2, D3, D4

- **`scripts/design.mjs`,** built from `src/design/`:
  - `check <folder>`: `canvas.json` against the format's index shape; every artboard listed exists; `design.json` valid; every asset present; every `state` known to Sigma's catalog when a hub is given; the run records' secrets scan over the copy.
  - `pack <folder> <out>`: a copy to publish, with an upload list of the assets that have no blob yet.
  - `unpack <canvas files> <folder> [--blobs <map>]`: writes the canvas's files back. Blob addresses become file paths through `design.json`, and new blobs are listed to download into `assets/`.
  - The version guard: `unpack` refuses when git's copy changed since the recorded canvas version, and the canvas changed too, unless `--theirs` is given after the session shows the owner the differences.
- **`skills/roast/SKILL.md`:** for a design that changes what a user sees, write `docs/specs/<date>-<topic>.design/`.
  1. Its `today` artboards hold the preview's baseline images (slice 1), copied into `assets/`.
  2. Its `new` and `changed` artboards are designed from today's capture and the project's look tokens.
  3. Run `design.mjs check`.
  4. On the owner's request, `pack`, then upload the assets and publish with the artifact tools, then record the canvas in `design.json`.
  5. Pull with `read_file` and `unpack` before any further edit.
- **`skills/prototype/SKILL.md`:** the same for each variant: `docs/prototypes/<id>/<a|b>.design/`.
- **Tests** (`tools/design/tests/` or `scripts/design.test.mjs`, as the build target sets):
  - `check` on a valid folder and on each broken one;
  - `pack` then `unpack` round-trips a folder byte for byte when nothing changed on the canvas;
  - a hand edit and a new blob come back as a file change and a download;
  - the version guard refuses a double change;
  - a secret in an artboard's copy is refused;
  - the roast and prototype evals: a UI change gets a design folder, and nothing is published without the owner's request.
- **Demo:** a roast of a small UI change on a sample hub. The owner opens the published canvas, moves a button, and the pull shows that edit as a git diff.
- **Builds:** A2, A5; reach R18, R19 (also slice 7).

### 6. The offline renderer, and designed beside built · D5, D9

- **The runtime** (`src/design/runtime.ts`), injected into an offline Chrome page with the artboard's markup:
  - holes, attributes and `class`/`for`;
  - `<sc-if>`, `<sc-for>` with `$index`, and `<dc-import>` of a sibling file;
  - `DCLogic` with `props` at their `data-props` defaults, `state` at its initial value, and `renderVals()`;
  - handlers bound and never fired.
- **`design.mjs render <folder> <out>`:** one PNG per artboard at its frame size (a page at its `w` and its height at that width), and a `render.json` that names each artboard rendered or not, and why.
  - An unknown tag, a script error, a network font or an unmapped blob gives no PNG. `render.json` names the cause, and the link card shows it (D5).
- **Designed beside built** (D9):
  - after the build, `recapture --preview --states <the design's states>`;
  - `change-review.mjs recap` and facts out read `design.json` and the capture, and show each artboard beside its state;
  - a designed state the capture does not find is shown missing.
- **The plan page's screens** (slice 3's empty place) show the rendered designs beside today. Video in's variant chapters and video out's "what changed on screen" show them as `stills` or `compare` scenes.
- **`skills/implement/SKILL.md`:** the design folder is part of the brief. **`skills/review/SKILL.md`:** the reviewer looks at each designed-beside-built pair and lists what differs.
- **Tests:**
  - the runtime, one fixture artboard per syntax feature, in `SERIAL`: the PNG's size, and the colour of a known pixel;
  - each failure case gives its cause in `render.json`;
  - `change-review.test.mjs`: `recap` with a design pairs each artboard with its state, and names one missing;
  - `facts-out.test.mjs`: the pairs become scenes;
  - the implement and review evals.
- **Demo:** the slice 5 demo's design, built, then its recap and video out with designed beside built.
- **Builds:** A6, A7; reach R21, R22.

### 7. Prototypes' designs and measured deltas · D11

- **`graph changes --base <ref> --json`** (`tools/graph/lib/commands.mjs`): a branch's data, architecture and flows changes against a base, with no delta, as delta-shaped JSON with `origin: "measured"`.
- **The prototype step** writes `docs/prototypes/<id>/<a|b>.delta.json` from it, in each variant's worktree. `scripts/prototype.mjs check` knows the deltas and the designs.
- **Video in:**
  - each variant's chapter shows its designed screens and its own drawings;
  - side by side shows A's screens beside B's;
  - the shared chapter keeps what both deltas share.
- **Tests:**
  - `graph changes --json` on a fixture repository with one table added on a branch;
  - `prototype.test.mjs`: the deltas and designs are checked;
  - `facts-in.test.mjs`: A's and B's drawings, and what they share.
- **Demo:** a factory run on a two-variant intent that touches data. The owner watches video in.
- **Builds:** reach R20, R23.

### 8. Metro's cache only when needed · D14 (and D16 if the figures call for it)

- **`src/sigma/drivers/rn/metro.ts`:** `--clear` only when the override config's, the lockfile's or the Metro config's hash changed since the last run. The hashes are kept in Sigma's cache directory.
- **D16 is decided here,** from slice 1's figures: if the time per state, not Metro's start, dominates a preview, it is roasted as its own change. It is not built in this plan.
- **Tests:** the start arguments with each input unchanged and changed (the start is a fake, as the run tests do today).
- **Demo:** two previews in a row on a real hub. Report `metroSeconds` for each.
- **Builds:** reach R24.

## The delta, by slice

Each architecture change and each `change` entry of the reach carries the first slice that builds it. A later slice that also changes it is listed beside it.

| Slice | Delta entries |
| --- | --- |
| 1 | A1 `component:sigma`; R1 `reach.ts`, R2 `recapture.ts`, R3 `cli.ts`, R4 `manifest.ts`, R5 `skills/sigma` |
| 2 | A3 `skills->sigma`, A4 `reel->sigma`; R6 `skills/factory`, R7 `skills/orchestrate`, R8 `sigma-screens.ts` |
| 3 | R9 `review-svg.mjs`, R10 `review-view.mjs`, R11 `render.mjs`, R12 `change-review.mjs` (also 6) |
| 4 | R13 `facts-in.ts` (also 7), R14 `facts-out.ts` (also 6), R15 `narrated.ts`, R16 `review.js`, R17 `serve.ts` |
| 5 | A2 `component:design`, A5 `skills->design`; R18 `skills/roast`, R19 `skills/prototype` (also 7) |
| 6 | A6 `reel->design`, A7 `page->design`; R21 `skills/implement`, R22 `skills/review` |
| 7 | R20 `prototype.mjs`, R23 `commands.mjs` |
| 8 | R24 `metro.ts` |

- **No data change.**
- **Unaffected, so no slice:** R25 `gate.ts` (Q1), R26 `scenes.ts`, R27 `timing.ts`.

## After v1

- **Q1:** the gate's reach through the catalog, once the owner answers.
- **D16:** skip a state whose tree did not change, if slice 8's figures justify it.
- **A warm Sigma** that keeps Metro and the devices running in a session, on the same condition.
- **A design for an app with no Sigma** that draws its "today" from a screenshot the owner gives.
