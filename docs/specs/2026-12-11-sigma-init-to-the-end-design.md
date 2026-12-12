# Sigma init runs to the end: drawn, published, cleaned

*Decided with the owner on 2026-12-11 (D1, D2's scope, D4, D5). It amends `2026-12-10-sigma-canvas-design.md` (D2's model pass, D5's "publishes nothing unasked") for `sigma init`.*

## The problem

`sigma init` stops halfway. It captures each app and writes its Design System and its screens canvas, but every frame in them is a dashed box "to draw". The model pass, publishing to Claude Design and the cleanup are three more steps that the session must know to run.

The owner ran init on a real app and published the result. Of 82 screens, 81 were empty boxes, the Design System was not on Claude, and 811 screenshots were left on disk. The owner's words: "Sigma should turn the photos into elements by itself after the screenshots, and it should also save the design system and show it in the canvas. All these canvases should be saved in Sigma. Once done, Sigma removes and cleans every capture."

## Goals

- One `sigma init` takes an app from its code to a drawn Design System and screens canvas, published to the owner's Claude account, with the links kept in the hub, and the pictures deleted.
- A run that stops picks up where it stopped. It never captures again what is captured, and never draws again what is drawn.
- A tree is drawn once.

## Non-goals

- The same chain after a recapture, `canvas --pr` or `baseline --refresh`. They leave frames to draw as today, and the skill names them. That is a follow-up.
- Sharing the published documents. They stay private: sharing is the owner's, on claude.ai.
- Editing the app's canvas by hand. It stays generated (canvas spec D4); a publish overwrites it.

## Decisions

**D1. `sigma init` is one chain: capture, write, draw, publish, clean.** *(owner)*
- The skill runs the steps in that order and skips each one already done:
  1. **Capture and write**, skipped when the app's `sigma.json` names the app's checked-out commit and its briefs are on disk: the canvas is written from that capture already.
     - When the app's HEAD moved on since, `sigma recapture --since <captured commit>` captures only what the code changed, never the whole app again.
  2. **Draw** what `sigma to-draw` lists (D2, D3).
  3. **Publish** what changed since the last publish (D4).
  4. **Clean** once nothing is left to draw and both documents are published at the folder's current bytes (D5).
- `sigma init --status` reads where each app stands, from the files alone, and names its next step: `init`, `recapture`, `draw`, `twins`, `publish`, `cleanup` or `done`. It writes nothing, so it is the chain's dry run: it states the frames to draw, the agents, and the estimated tokens, before anything starts.
  - The estimate is 210 k tokens an agent: the mean of the first five drawings, 150 k to 310 k each.
  - `sigma init --dry-run` keeps its meaning: the capture's plan. Before a capture, the frames are not known.
- Rejected: **leave the steps to the session, as today.** The owner saw empty boxes and did not know a step was left.

**D2. A workflow shipped with grimoire draws every frame.** *(owner: "everything", 2026-12-11)*
- `workflows/sigma-draw.js` takes the per-file counts `sigma to-draw --by-file --json` prints and draws them, one agent per file. Each agent lists its own file's frames with `sigma to-draw --file`: the frames themselves are too large to pass to a workflow (434 KB for 1,008 frames, against 15 KB of counts). Drawing one:
  - a screen's artboard;
  - a component's preview, its stories in turn, at most 6 an agent, a file's agents one after the other. Two writers never share a file.
- Each agent gets a header (plugin root, hub, app, its file and how to list its frames, how many to draw, round cap 4) and reads `skills/sigma/draw.md`. It returns `DONE`, `DONE_WITH_CONCERNS` (with the share) or `BLOCKED`, as today.
- It runs `sigma.draw.concurrency` agents at once, 4 by default. Each one runs Chromium for its compare, and the hub's machine also runs captures.
- Everything is drawn: every screen and every component story. On the app measured, that is 871 frames in 229 files: 269 agents of at most 6 frames, about 57 M tokens by the status's estimate.
- A stopped workflow is run again with a fresh count: `to-draw` counts only what is still to draw. A dead agent's frames stay to draw.
- Rejected:
  - **The CLI calls `claude -p`.** The drawings are the session's subagents (the sigma skill's rule), and a process outside the session would bill outside it.
  - **All subagents in one message.** That works for a sample. 230 agents need a scheduler.
  - **Screens and one story per component** (about 35 M tokens). The owner chose everything.

**D3. A tree is drawn once.** *(found while checking the owner's canvas)*
- A screen whose story is also a component story has one tree, captured once. On the app measured, 62 of the 82 screens are such screen stories, and `sigma to-draw` listed each one twice, with one brief whose artboard is the component's preview. The screen's artboard stayed a dashed box.
- `sigma to-draw` lists a state once: in the component's preview, the one the brief names.
- `sigma twins` writes each drawn component frame into the screen artboard of the same state and tree:
  - only into a frame still to draw: a frame a model drew stays as it is;
  - the frame's relative paths into the system (`../../tokens.css`, `../../assets/…`, `../../fonts/…`) become the canvas's (`ds/<folder>/…`).
- The chain runs it after the draw. It writes nothing when nothing is drawn.
- Rejected: **draw both.** It doubles the cost of every screen story for the same tree.

**D4. Sigma publishes each app's Design System and screens canvas.** *(owner, 2026-12-11; amends canvas spec D5's "publishes nothing unasked" for the app's own documents)*
- Two documents per app (canvas spec D8): a **Design System** from `system/project/`, a **Design canvas** from `screens/project/`. They are private to the owner.
- **The CLI plans, the session sends.** Only the session has the Claude Design tools.
  - `sigma publish --hub <hub> [--app <name>] --json` prints, per document: its type, its title, whether it exists (a slug) or is to create, and the files to send, in batches of at most 255, the index last (`design-system.json`, `canvas.json`). Only the files whose bytes changed since the recorded publish are listed.
  - The screens canvas installs the published system: the copy of `canvas.json` it sends names the system's address in its `designSystems` record. That copy is staged under the hub's `.grimoire/`, never written into the design folder.
  - `sigma publish --record --app <name> --doc system|screens --slug <slug> --url <url> --version <id>` records the publish.
- **Where it is kept:** `sigma/design/<app>/published.json`, committed with the design folder. Per document: slug, url, version, when, and the sha256 of each file sent.
  - Only `sigma publish --record` writes it. `sigma init` writes the design folder whole and a rewrite removes every file the writer did not produce, so both carry `published.json` through, byte for byte.
- The system's pictures and fonts go as files. The type keeps a picture "as a file, or an upload the index names" (its `format.md`), and the previews link `../../assets/…`: a file is served there, an upload only at `/_blob/<id>`.
- The plan names each type by its title ("Design System", "Design"): the skill finds its slug with `list_types`.
- The files go in calls of at most 255 paths and 15 MiB (the types take 255 paths and 16 MiB a call).
- A document deleted on claude.ai answers not found: the skill creates it again and records the new slug.
- Rejected:
  - **The CLI calls the artifact server.** It has no credentials outside the session.
  - **Each picture as an upload.** Every link of every preview and artboard would become `/_blob/<id>`, and the uploads take 25 files a call.
  - **`published.json` inside `sigma.json`.** `sigma.json` is rewritten whole by every rewrite.

**D5. The cleanup deletes the pictures and the briefs, and keeps the trees.** *(owner)*
- It is today's `sigma init --cleanup`: the screenshots `draw/pictures.json` lists, the briefs and the overlays.
- The trees, the manifest and the journal stay (134 MB on the app measured, never in git). The next change then captures only the states it reaches, in minutes.
- A frame still to draw (`BLOCKED`) stops it, as today. The chain names the frame and its brief; `--force` only on the owner's word.
- Rejected: **delete the whole capture folder.** The next change would capture the app whole, about an hour per platform.

## Vertical slices

1. **S1. A tree drawn once.** `to-draw` lists each state once; `sigma twins` fills the screen artboard from the component's drawing. *Visible:* on the app measured, `to-draw` lists 875 frames, not 937, and the drawn paywall shows on its screen artboard.
2. **S2. Published and recorded.** `sigma publish` plans the two documents and records them in `published.json`; the skill sends them. *Visible:* the app's Design System and its screens canvas on claude.ai, their links in `published.json`.
3. **S3. One chain.** The draw workflow, and the skill's init running capture, draw, twins, publish, clean, each skipped when done. *Visible:* `sigma init` on an app ends with drawn documents on claude.ai and no picture left.

## Edge cases

- **A stopped run.** Each step reads the state on disk: `sigma.json` and the briefs, the frames' marks, `published.json`'s hashes, `draw/pictures.json`. Running init again resumes.
- **A frame still to draw at the end** (`BLOCKED`): published as a dashed box, the cleanup stops, the frame and its brief are named.
- **A frame drawn with concerns:** counted as drawn, its share reported.
- **The app moved on since the capture:** the status says `recapture`. `sigma recapture --since <captured commit>` captures only what the code changed; the frames whose tree did not change keep their drawings (canvas spec D2's history). Init never captures the whole app again for that.
- **A publish refused on a stale version:** the skill reads the live version, sends again once, then reports.
- **Past a document's cap** (a Design System 4,080 files, a canvas 512): `sigma publish` refuses before sending, naming the count.
- **A machine under load:** the concurrency is configurable; a compare that times out is retried once by its agent, as draw.md says.

## Questions the owner still owns

- The chain after a recapture or a refresh (non-goal above).

## Self-answered questions

| Question | Answer | Source |
| --- | --- | --- |
| Does the Design System accept pictures as files? | Yes: "under `assets/` an image, svg, video or pdf is a file, or an upload the index names". | the type's `artifact-type/reference/format.md` |
| Where does a twin's brief point? | At the component's preview: one brief per state id. | `draw/<state>/index.json`, `artboard` |
| Does a rewrite keep a file it never wrote? | No: it removes every file of the design folder the writer did not produce, and init swaps the folder whole. So `published.json` must be carried through (D4). | `src/sigma/canvas/rewrite.ts:238`, `init.ts` (the staging swap) |
| Does grimoire ship workflows? | Yes: `workflows/orchestrate-loop.js`, run from a project copy keyed by version. | `skills/orchestrate/SKILL.md` |

## Sources consulted

- `docs/specs/2026-12-10-sigma-canvas-design.md` (D1–D8).
- `src/sigma/canvas/frames.ts`, `init.ts` (`framesToDraw`, `runInitCleanup`), `writer.ts` (`sigma.json`), `cli.ts` (`to-draw`).
- The Design System and Design types (`describe_type`).
- The owner's run on their mobile app: 937 states, 875 trees, 62 screen stories, 811 screenshots (186 MB), briefs (51 MB), trees (134 MB).
