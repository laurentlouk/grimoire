# Seeing a change: Claude's designs in git, drawings of the delta, and Sigma that captures only what a change touches: design

**Status:** approved 2026-12-09. Roasted with the owner: five messages (M1 to M5), and one question still open (Q1, the gate's reach). Until it is answered, the gate keeps today's reach.

**Plan:** `docs/plans/2026-12-09-seeing-a-change-plan.md`.

**Builds on:**
- `docs/specs/2026-12-04-sigma-design.md` (D2, D4, D12);
- `docs/specs/2026-12-05-dark-factory-videos-design.md` (D8, D10, D12, D15);
- `docs/specs/2026-12-06-styled-reels-design.md` (D4, D5, D10).

**Delta:** `docs/specs/2026-12-09-seeing-a-change.delta.json`.

## Problem

The owner, in their own words (M1): the page that opens before a plan runs "has a lot of text and boxes". What they want instead:

- the data as UML, with the new tables and fields;
- the new components;
- the new user flow, drawn into the flow as it stands.

The same applies to the videos, before and after: "text it's hard to understand".

What the code does today:

- **The plan page** (`scripts/change-review.mjs before`) opens on "The plan, batch by batch", a text list (`tools/graph/lib/render.mjs:91`).
  - The drawings sit behind tabs.
  - They show the whole model with the delta laid over it (`render.mjs:739`, `flows-change.mjs:198`).
  - The tables drawing has no foreign key lines and no neighbours (`review-svg.mjs:88`).
  - Nothing draws a component or a screen.
- **The videos** never read the delta (`src/reel/facts-in.ts`, `facts-out.ts`).
  - Their review page draws text cards only, though the cards hold screen data (`tools/reel/site/review.js:65-77`).
  - The narrator's word limits live in its brief only. No code checks them (`skills/factory/narrate.md:22-30`, `src/reel/narrated.ts`).
- **Prototypes** write no delta and no design (`skills/prototype/SKILL.md`, `scripts/prototype.mjs`).

Sigma is too slow for anything but a first capture (M2): "when we just change a button, we don't need 30 minutes or 3 hours of scraping emulator". The numbers below come from a React Native app with 800 stories per platform:

- **A whole capture costs about 80 minutes of device time.** That is 32 minutes on iOS and 38 on Android, a median of 2.2 s and 1.3 s per story, plus 9 minutes of clips and two cold Metro starts. The source is the manifest's `durationMs` and `platforms[].seconds`.
- **The factory captures each prototype whole** (`skills/factory/SKILL.md:43-47`), A then B, on both platforms.
- **Reach follows file imports.** It keeps no distance, reads no symbol, and resolves no barrel file (`src/sigma/reach.ts:11-12, 167-181`). Measured with `sigma states --files`, one component file at a time:

| Changed file | States reached today (×2 platforms) | Its own stories | Screens that render it (catalog) |
| --- | --- | --- | --- |
| a text atom | 741 | 7 | 53 |
| a button | 184 | 4 | 35 |
| a gradient card | 376 | 15 | 25 |
| an avatar with a badge | 56 | 7 | 7 |
| a split layout | 35 | 3 | 3 |
| a location icon | 570 | 0 | 7 |

- **A video shows only a few of those states.** Video in shows at most 3 pairs (`facts-in.ts:98`), and video out at most 6 states (`sigma-screens.ts:43`).
- **The catalog already knows what renders what.** It resolves each component's users through barrels, symbol by symbol (`src/sigma/catalog/usage.ts:5-24`, `types.ts:101-127`). Reach does not read it (`reach.ts:184-188`).

The owner then changed the frame (M3, M4, M5). Their question: "why couldn't we have the design from Claude, and then save it into the git project?" And then: "forget how Sigma is done today, the design with Claude could help us visualise and create more things." They answered "yes, like we did here", pointing at a Claude Design canvas they made earlier. That canvas puts today's screens, as Sigma captured them, beside an audit of what to change and why, and beside Claude's proposed screens as clickable phone artboards.

## Goals

- **A change is a picture first.** Designed screens, the user flow, the data and the architecture are drawn. Words are one-line captions.
- **Claude designs UI changes first, and the design lives in git.** It is reviewed in the PR with the spec. It opens as a Claude Design canvas to look at, edit by hand and comment on.
- **What exists today is captured, never redrawn.** Sigma's baseline gives the "before".
- **What was built is checked against the design.** A small capture shows the states the change touched, designed beside built.
- **A UI preview costs minutes, not hours.** The factory and the videos capture at most a dozen states on one device.
- **One drawing code** serves the plan page, the recap, the videos and their review page.

## Non-goals

- **Redrawing the whole app as a design.** Only the screens a change touches are designed. The living board of today's app stays Sigma's capture.
- **Committing Sigma's captures to git.** A baseline is 1,600 PNGs that change with every UI merge. Only the few pictures a design uses are copied into it.
- **A pixel diff between a design and a capture.** A Claude design is a mock, not the app. They are shown side by side, and the reviewer names what differs.
- **Interactive designs in the videos.** A design is filmed in its first state. Clicking through stays on the canvas.
- **A Sigma daemon that keeps Metro and the devices warm.** Deferred until D16's timing says Metro's start is worth it.
- **Changing the PR gate's reach** before Q1 is answered.
- **Motion on diagrams beyond styled reels' D4.** A diagram stays still, and each beat fades in once.

## Decisions

**D1. A change is shown as pictures, in one order: screens, flow, data, architecture.** *(owner, M1)*
- **Screens:** the designed screens (D2), each beside today's capture when one exists (D4).
- **Flow:** the user flow around what changes. That is each changed state and step, one step either side, and the states it leaves.
- **Data:** the touched tables as UML boxes, with their foreign key lines and one hop of neighbours.
- **Architecture:** drawn only when it changes.
- **One colour code everywhere:** green is new, amber is changed, red is removed, gray is today. Each colour also has a shape, so it does not rely on colour alone: a solid border for new, a dot for changed, a strike-through for removed.
- Rejected:
  - **Tabs over the whole model, as today.** The change is lost in it.
  - **A text list with "see it drawn" links.** This is what M1 asked to remove.

**D2. Claude designs the UI change first, in the Design canvas's own files, saved in git beside the spec.** *(owner, M3 to M5)*
- **Where:** `docs/specs/<date>-<topic>.design/`, next to the spec and its delta.
- **What it holds:**
  - the canvas's own files, unchanged: `canvas.json` and one `<Name>.dc.html` per artboard;
  - `assets/`, the pictures and fonts the artboards use;
  - `design.json`, grimoire's own sidecar.
- **`design.json`:** `{ "schema": 1, "spec", "canvas": { "slug", "version" } | null, "assets": { "<file>": "<blob id>" }, "boards": { "<Name>.dc.html": { "role": "today" | "new" | "changed", "state": "sigma://<app>/<platform>/<state>" | null, "route": "<route>" | null } } }`.
  - `role` says whether the artboard shows today's app, a new screen, or a changed one.
  - `state` or `route` ties it to what Sigma captures, so the build is checked against it (D9). A new screen has no state yet. It names the route it will have.
- **The design is the spec of the screen.** `implement` builds to it, and `review` checks against it (D9).
- **Who writes it:** `roast` and `prototype`, whenever a design changes what a user sees. Each prototype variant gets its own folder (D11).
- Rejected:
  - **A format of grimoire's own.** A hand edit on the canvas would not come back to git losslessly.
  - **The hosted canvas alone.** It is not in the PR, not in git's history, and not available offline to the videos.
  - **Drawing whole screens from scratch with no "today".** It invents a look. The design starts from today's capture and the project's look tokens (sigma D14).

**D3. Git is the record. The canvas is where people look, edit and comment.**
- **Publish:** `node <plugin root>/scripts/design.mjs pack <folder> <out>` writes a copy ready to publish. The session then uploads each asset, records the returned blob ids in `design.json`, rewrites each `src` in the copy to its blob, and publishes it with `create_from_type` or `publish_files`. The files in git keep their relative paths.
- **Pull:** the session reads the canvas's files with `read_file`, then `design.mjs unpack` writes them back into the folder.
  - Blob addresses go back to file paths through `design.json`.
  - A blob the canvas added since the last sync is saved into `assets/`.
- **Only a session does the MCP calls.** Scripts cannot reach them. An unattended loop publishes nothing.
- **A conflict is refused, never merged silently.** When the canvas's live version is not the one `design.json` records, and git changed too, pull first, then edit.
- **Publishing sends screenshots and copy to the owner's Claude account.** The canvas starts private to the owner. Publishing happens only when the owner asks, or when `factory` or `roast` is run by them in a session.

**D4. Today's screens come from Sigma's baseline, never redrawn.**
> Replaced on 2026-12-10 by `docs/specs/2026-12-10-sigma-canvas-design.md` D1, D7 and D8: today's screens come from the app's canvas, which Sigma generates from the code, and no picture is kept.

- A design's `today` artboards show the baseline image of the state they stand for.
- That image is copied into `assets/` (a few files, not the board).
- With no baseline, or an app Sigma cannot capture (kind `none`), the design has no "today" artboard. The picture says why.

**D5. Grimoire renders the designs itself, offline, for still pictures.**
- **A small runtime of grimoire's own** implements the format's documented syntax:
  - holes and attributes;
  - `<sc-if>`, `<sc-for>` and `<dc-import>`;
  - `DCLogic` with `props` at their defaults, and `state` at its initial value.
- **It runs in the reel's offline Chrome** (`src/reel/chrome.ts`) and shoots each artboard at its frame size into a PNG. The plan page, the recap and the videos use those PNGs.
- **Interaction is not rendered.** Handlers are bound but never fired.
- **An artboard it cannot render is shown as a card with the canvas link, never faked.** That covers an unknown tag, a script error, a font fetched from the network, or a blob not mapped to a file.
- **Fonts:** a font the design names must be in `assets/`, or the look's own fonts are used. A fallback is noted on the picture.
- **Tests pin the runtime** on the syntax card's own examples, and on one artboard of each documented kind.
- Rejected:
  - **Loading the canvas's own runtime.** It is the type publisher's file, not ours (build our own), and it expects its host.
  - **Screenshots of the hosted canvas through a browser.** That needs a sign-in, and an unattended run has none.

**D6. One focused drawing per part, from the delta, shared by every page.**
- **The tables:** `tablesSvg` (`tools/graph/lib/review-svg.mjs:88`) is laid out with `layoutErd` (`tools/graph/lib/data/layout.mjs:102`).
  - It draws the touched tables plus one hop of foreign key neighbours, gray.
  - Foreign key lines are drawn as the Data tab draws them (`data-view.mjs:456`).
- **The flow:** `flowsSvg` gains a focus. It draws each changed state and step, one step either side, and the states it leaves. The rest of the map is left out, with a "+N states" mark.
- **The architecture:** an `archSvg` with the same focus, drawn only when the delta has architecture changes.
- **The screens:** a sheet of the designed screens (D5), each beside its "today" (D4).
- **Each drawing has two forms:** today, and with the change. The videos use both (D8).
- **The 128 KB limit of one SVG stays** (`review-svg.mjs:14`). A drawing over it drops its neighbours first, then names what it left out.

**D7. The plan page and the recap open on the picture.**
- **"Before it runs"** opens on D1's four drawings. The batch-by-batch list folds under them. The Data, Architecture and User flows tabs stay for exploring.
- **The recap** opens on "designed beside built" (D9), then planned against built for data and flows, with the drift first, as today.

**D8. The videos show the drawings as two still beats: today, then the change.**
- **The facts write the drawings** as `html` scenes (`src/reel/types.ts:53`), with the SVG inline. The narrator adds words only, as today.
- **Each drawing is two beats.** Today comes first, then the change. Each beat fades in once, so styled reels' D4 holds.
- **Video in:**
  - the shared chapter shows the data and flow drawings both variants share;
  - the A and B chapters each show their designed screens and their own drawings;
  - side by side shows A's screens beside B's.
- **Video out:** "what changed on screen" shows designed beside built (D9). "How it's built" shows the data and flow drawings, planned against built.

**D9. The build is checked against the design: designed beside built.**
- **After the build,** Sigma recaptures each state the design names (`design.json` `boards[].state` and `route`), using the preview capture (D12).
- **The recap and video out** show each design artboard beside its capture.
- **The reviewer** looks at each pair, and lists what differs as findings: a missing element, a wrong order, a copy change. It is not a pixel diff.
- **A designed state the capture does not find** is shown missing, as the gate shows one today.

**D10. Words are captions, and the code holds the limits.**
- **`narrated` checks the brief's limits** (`skills/factory/narrate.md:22-30`): `say` at most 35 words, `heading` at most 8, `label` at most 3. Over the limit is a narration change: the narrator is sent again, as today.
- **A card on the review page** carries its picture when it has one (a screen pair, a drawing). Its text stays at most one line (`IN_ROW_TEXT`, `facts-in.ts:102`).
- **A chapter that has a picture shows it first.**

**D11. Each prototype gets its own design and a measured delta.**
- **Each variant's design** is a folder beside its spec: `docs/prototypes/<id>/<a|b>.design/`.
- **Its delta is measured from its branch.** That is `graph changes --base <prototype base>` on the variant's worktree, written as a delta with `origin: "measured"`. The code graph already lists a branch's data, architecture and flows changes against a base with no delta (`tools/graph/lib/commands.mjs:198-201`). It gains a JSON form of that answer.
- **Video in draws A against B** from those deltas and designs.

**D12. Sigma's preview capture: the changed components first, a cap, one device.** *(owner, M2; measured above)*
- **Who uses it:** a design's "today" pictures, the factory, the videos, and the designed-beside-built check. The PR gate does not (Q1).
- **`sigma states --preview` and `sigma recapture --preview`:**
  1. The changed components' own stories, from the catalog's `components[].variants`.
  2. For each screen the catalog says renders a changed component (`screens[].components`), its first state.
  3. The states a design names (D9).
  4. Each changed file the catalog cannot place falls back to today's file reach (`reach.ts`).
- **Capped at `sigma.preview.max`** (default 12), in that order. The rest is listed as "reached, not shown: checked at the gate".
- **One platform:** `sigma.preview.platform` (default `ios`). `--platform` overrides it. `states` and `recapture` gain that flag.
- **Token files** (the Tailwind config, a theme) still reach every state. In preview, they are capped like the rest.
- **A catalog older than the code** is rebuilt from the code first, since the catalog is built without a device (`build-catalog.ts`). If it cannot be rebuilt, file reach is used, and the preview says so.

**D13. The factory and the videos never capture an app whole after the first time.**
- **The factory's step 2** recaptures each variant with `--preview --since <prototype base>` over main's baseline, instead of `sigma capture` (`skills/factory/SKILL.md:43-47`).
- **Video out's `--sigma`** recaptures with `--preview` (`skills/orchestrate/SKILL.md:454-455`, `src/reel/sigma-screens.ts`).
- **With no baseline,** the factory captures only the preview set: `capture --only <its ids> --platform <preview platform>`. It says that a baseline would give the before.

**D14. Metro's cache is cleared only when it must be.**
- Today every run starts `expo start --clear` (`src/sigma/drivers/rn/metro.ts:167-169`), which "takes a minute".
- Sigma clears the cache only when one of these changed since the last run:
  - its override config;
  - the app's lockfile;
  - the Metro config's hash.
- It keeps the hashes in its cache directory.

**D15. Sigma records where a run's time goes.**
- The manifest and the recapture record gain the run's total seconds, Metro's start, the device preparation, and per state.
- `sigma status` prints the last run's figures.
- The warm daemon (non-goal) and D16 are decided on these figures, not on guesses.

**D16. Later, and only if D15's figures justify it: skip a state whose element tree has not changed.**
- Read the tree before the settle loop. If it is the same as the baseline's, keep the baseline image.
- Only for changes the reach marks as code. An image, a font or a native file always shoots.

## Vertical slices

Order as the owner agreed: Sigma first, then the pictures, then the designs.

1. **S1, preview reach (D12, D15).** `sigma states --preview` and `recapture --preview --platform`, catalog-first, capped, with timing recorded. *Visible:* `sigma states --preview --files <a button>` lists at most 12 states on one platform, and `sigma status` prints the run's time.
2. **S2, the factory and video out use the preview (D13).** *Visible:* a factory run on a one-component change spends minutes on Sigma, not an hour.
3. **S3, focused drawings on the plan page (D6, D7).** *Visible:* "Before it runs" opens on the tables with their foreign key lines and the flow around the change.
4. **S4, drawings in the videos and on their review page (D8, D10).** *Visible:* video out shows today and then the change for the data and the flow. The review page's cards show their pictures, and `narrated` refuses a 50-word line.
5. **S5, designs in git (D2, D3, D4).** `scripts/design.mjs` `check`, `pack` and `unpack`, plus roast's and prototype's steps to write a design and publish it on request. *Visible:* a roast of a UI change leaves a `.design/` folder in the PR and a canvas link.
6. **S6, the offline renderer and designed beside built (D5, D9).** *Visible:* the plan page and video in show the designed screens, and the recap and video out show each one beside its capture.
7. **S7, prototypes' designs and measured deltas (D11).** *Visible:* video in draws A's data and flow against B's.
8. **S8, Metro's cache (D14),** and D16 if D15's figures call for it.

## Edge cases and failure modes

- **The canvas and git both changed.** D3 refuses to publish. The session pulls, shows the owner the hand edits, and redoes its own change on top.
- **A blob the canvas uses is not in `design.json`.** Pull downloads it into `assets/`. If the download is refused, the artboard renders as a link card (D5).
- **A design names a state that no longer exists.** The check (D9) shows it missing. `design.mjs check` warns before the build.
- **A design for a web page** (`expand: "fill"`) is shot at its `w` and its height at that width.
- **The cap hides a changed screen.** The preview lists what it left out, and the gate still captures it before merge.
- **Android differs from iOS.** The preview shows one platform. Both are captured at the gate.
- **The catalog cannot be rebuilt** (a type error in the app). The preview falls back to file reach, capped. It says so.
- **No Sigma in the project.** Designs still work. They have no "today" artboards and no designed-beside-built check, and the pictures say why.
- **A shared machine.** Preview captures take the same gate lock as today (`/tmp/grimoire-sigma-gate.lock`). One capture runs at a time.
- **A design with secrets or personal data in its copy.** `design.mjs check` runs the same scan as the run records (`docs/specs/2026-12-06-secrets-in-run-records-design.md`) before a pack.
- **The Design format changes** (its contract moves past the version tested). The renderer refuses an artboard it does not know, and shows the link card. Nothing is guessed.

## Questions still owned by the owner

- **Q1. Should the PR gate trust the catalog too?** Asked, and not answered: the owner replied with M3 instead.
  - *My recommendation:* catalog first, with today's file reach as the fallback for any file the catalog cannot place.
  - *Until answered:* the gate keeps today's file reach. Only previews change.

## Data model and architecture delta

**Delta:** `docs/specs/2026-12-09-seeing-a-change.delta.json`.

- **No data change.** `design.json`, the manifest's timing fields and the preview flags are files and options, not tables the code graph models.
- **Architecture:**
  - a new `design` component (`scripts/design.mjs`, the offline renderer under `src/design/`), joined to the page, the reel and Sigma;
  - the `sigma` component, which the saved diagram is missing (docs drift, below).
- **No user flows change.** Grimoire keeps no user flows map.
- **Reach:** 27 entries, 24 changed by a slice and 3 unaffected, listed under "Reach checked".
- **Checked:** `graph.mjs changes --delta <file> --base origin/main` reports the 7 architecture changes and the 24 changed entries pending, and the 3 unaffected entries as planned.

## Sources consulted

- **The owner's messages** M1 to M5 in this session, and the earlier canvas they pointed to. I read its index and one artboard: what it lays out, not its domain.
- **Memory:** *build our own, don't adopt*, *grimoire stays project-agnostic*, *shared machine: no CPU stress*, *built-in browser for visual checks*, *dark factory brainstorm*.
- **Docs:** the three specs this one builds on; `skills/factory/SKILL.md`; `skills/sigma/SKILL.md`; `skills/roast/SKILL.md`; `skills/orchestrate/SKILL.md:224, 353, 454`; `skills/prototype/SKILL.md`; `skills/factory/narrate.md`; `docs/architecture/grimoire.architecture.json`.
- **The Design type's own instructions and its format reference,** read through `describe_type`.
- **Three read-only scouts:**
  - Sigma's capture, reach, catalog and callers;
  - the reel's scenes, facts, review page and the prototype folder;
  - the change review, its drawings and the graph's change answers.
- **Code read directly:** `tools/reel/site/review.js:1-60`, `tools/graph/lib/review-view.mjs:1-30`, `tools/graph/lib/review-svg.mjs:1-12`, `scripts/change-review.mjs:1-40`, `src/sigma/drivers/rn/run.ts:1-60`, `src/sigma/reach.ts:1-40`.
- **Measured:**
  - per-state times from a real capture's manifest (800 stories per platform);
  - `sigma states --files` for six component files;
  - the catalog's components and screens for the same files.
- **Code graph:** unavailable in this session (the MCP server did not connect). Every edge came from search and reading.

## Self-answered questions

| Question | Answer | Source |
| --- | --- | --- |
| Which page is "the page that opens to see the plans before"? | `change-review.mjs before`'s page, which grimoire-live pops up. | `scripts/change-review.mjs:1-31`, `render.mjs:91` |
| Do diagrams that build up break styled reels' still diagrams? | No: two beats, each fading in once, is what D4 allows. | `docs/specs/2026-12-06-styled-reels-design.md:80-84` |
| Can the ERD draw a subset with foreign key lines? | Yes: `layoutErd` takes any list of tables, and the Data tab draws one hop and the lines. | `data/layout.mjs:102`, `data-view.mjs:153-174, 456` |
| Can a delta be measured from a branch? | The graph lists a branch's changes against a base with no delta. It needs a JSON form. | `tools/graph/lib/commands.mjs:198-201` |
| Is "screens that render a component" known? | Yes: the catalog's `usedBy` and `screens[].components`, resolved through barrels. | `src/sigma/catalog/types.ts:101-127`, `catalog/usage.ts:5-24` |
| Does a capture reinstall the app or boot devices? | No: it relaunches the dev client by deep link, on devices already running. | `src/sigma/drivers/rn/launch.ts:21-41`, `run.ts:186, 196` |
| Where does a design live? | Beside the spec, so it is reviewed with it. Per variant for a prototype. | D2 |
| Can scripts publish to the canvas? | No: MCP tools are the session's. Scripts pack and unpack; the session publishes. | D3 |
| How is a design shown offline? | Grimoire's own runtime for the documented syntax, in the reel's offline Chrome. | Design format reference; `src/reel/chrome.ts:82-87` |
| How big is the preview cap? | 12. A video shows 3 to 6 states, so 12 leaves room for the design's own states. | `facts-in.ts:98`, `sigma-screens.ts:43` |
| Which platform for previews? | iOS by default, set in config. | the owner's earlier canvas used iOS captures |
| Is the owner's "yes" (M5) design first? | Taken so: the canvas they pointed to proposes the screens before the build. | M5. The owner may veto. |

## Docs drift fixed

- **`docs/architecture/grimoire.architecture.json` has no Sigma component,** though `tools/sigma` and `src/sigma` ship and the reel calls it. The delta adds it as an architecture change. The diagram is updated with S1.
- **The narrator's word limits live only in its brief.** This is a gap, not drift: `narrated` checks non-empty text only. D10 moves the limits into the code.

## Reach checked

The graph was unavailable, so the sweep was done with search and the scouts' reads. Each entry is in the delta.

- **Change:**
  - S1: `src/sigma/reach.ts`, `src/sigma/recapture.ts`, `src/sigma/cli.ts`, `src/sigma/capture/manifest.ts`, `skills/sigma/SKILL.md`;
  - S2: `skills/factory/SKILL.md`, `skills/orchestrate/SKILL.md`, `src/reel/sigma-screens.ts`;
  - S3: `tools/graph/lib/review-svg.mjs`, `tools/graph/lib/review-view.mjs`, `tools/graph/lib/render.mjs`, `scripts/change-review.mjs`;
  - S4: `src/reel/facts-in.ts`, `src/reel/facts-out.ts`, `src/reel/narrated.ts`, `tools/reel/site/review.js`, `src/reel/serve.ts`;
  - S5: `skills/roast/SKILL.md`, `skills/prototype/SKILL.md`, `scripts/prototype.mjs`, and the new `scripts/design.mjs`;
  - S6: `skills/implement/SKILL.md` and `skills/review/SKILL.md` (build to the design, check against it);
  - S7: `tools/graph/lib/commands.mjs`;
  - S8: `src/sigma/drivers/rn/metro.ts`.
- **Unaffected:**
  - `src/sigma/gate/gate.ts`: Q1 holds it;
  - `src/reel/scenes.ts`: the `html` kind already draws inline SVG;
  - `src/reel/timing.ts`: the diagram kinds keep their still fade.
- **Out of scope:** the built bundles `tools/sigma/sigma.mjs` and `tools/reel/reel.mjs`. They are rebuilt from the sources, never edited.

## Reference projects

None. Every pattern here has a precedent in this codebase or in the Design type's own reference.
