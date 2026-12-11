# Plan: Sigma init runs to the end

Spec: `docs/specs/2026-12-11-sigma-init-to-the-end-design.md`. One PR, one release (0.124.0). Each task is test first.

## S1. A tree drawn once (D3)

1. **`sigma to-draw` lists a state once.** When a state is both a screen and a component story, list its component frame only: the one its brief names. Test: a canvas with a screen story lists it once, with the preview as its artboard. (`src/sigma/cli.ts` `toDrawOf`, `tools/sigma/tests/model-canvas.test.mjs`)
2. **`sigma twins`.** For each screen state whose id and tree hash match a component story: when the screen's frame is still to draw and the component's is drawn, write the component's frame into the screen's artboard, its `../../` paths made `ds/<folder>/`. Never over a drawn frame. Prints what it wrote; `--json`. Tests: filled; a drawn screen frame kept; a component frame still to draw leaves the screen alone; paths rewritten; a second run writes nothing. (`src/sigma/canvas/twins.ts`, `src/sigma/cli.ts`, `tools/sigma/tests/twins.test.mjs`)

## S2. Published and recorded (D4)

3. **`published.json` survives init and rewrites.** Init's whole write carries the existing file; a rewrite never removes it. Tests in `init.test.mjs` and the rewrite's tests.
4. **`sigma publish --json`: the plan.** Per app and document: type slug, title, the slug and version recorded, the files to send (changed bytes only, batches of 255, the index last), the staged `canvas.json` naming the system's url. Refuses past a cap (system 4,080 files, canvas 512). Tests: first publish lists every file, index last; a second lists only what changed; the staged canvas names the system; caps. (`src/sigma/canvas/publish.ts`, `tools/sigma/tests/publish.test.mjs`)
5. **`sigma publish --record`.** Writes the document's slug, url, version, time and the hashes of the files the plan listed. Tests: recorded; then the plan lists nothing.

## S3. One chain (D1, D2, D5)

6. **`sigma init --status --json`.** Per app: the capture's commit and the app's, the frames to draw (with and without a brief), the twins to fill, each document's publish state (none, current, behind), the pictures kept. The skill reads it to pick the next step. Tests on a fixture hub.
7. **`workflows/sigma-draw.js`.** Groups the frames by file, runs `concurrency` agents at a time, each told the header and to read `skills/sigma/draw.md`, and returns each file's status. Tests for the grouping and the batches. (`workflows/tests/`)
8. **The skill's init runs the chain:** status, init (skipped when captured at this commit), the draw workflow, `twins`, publish (create or send, then record, index last), cleanup. `--dry-run` states frames, agents and tokens. (`skills/sigma/SKILL.md`, `src/sigma/canvas/init.ts` dry run)
9. **Docs and release:** the canvas spec's D5 note, `CHANGELOG.md` and `plugin.json` 0.124.0, the harness manifest, `npm run build`, `npm run check`.
