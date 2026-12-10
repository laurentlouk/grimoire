# Plan: Sigma writes the canvas

Spec: `docs/specs/2026-12-10-sigma-canvas-design.md` (approved 2026-12-10). Delta: `docs/specs/2026-12-10-sigma-canvas.delta.json`, each `change` entry of its reach given its slice.

## The problem, in the owner's words

"The images are not good and heavy to save." Sigma keeps a picture of every state. A change is found by comparing the whole project's pictures.

## The solution, in the owner's words

"Save Claude Design canvas instead, so Sigma could handle the initialization on a project and save the canvas files at the correct place to have git versioning. Also Sigma can make sure we compare screens that only changed and not compare the whole project and design system."

## User stories

1. As the owner, I want each app's components and screens in git as Claude Design files, so that I can browse and version them with no pictures saved.
2. As the owner, I want the components grouped as the code groups them, so that the canvas mirrors the code and shows where the code is untidy.
3. As the owner, I want text and layout to be real canvas elements, so that editing a design never breaks it.
4. As the owner, I want a change compared only on the screens whose tree changed, so that a small change costs a small comparison.
5. As the owner, I want every picture of a feature deleted when it is done, so that nothing heavy accumulates.
6. As the owner, I want to be asked "commit the canvas?" before I merge a PR, so that the canvas keeps up with the code without a step to remember.
7. As the owner, I want a design's "today" phone to be the app's real canvas, so that a design starts from the code, not from a picture.
8. As the owner, I want the factory to end with a canvas of what it changed, so that the video and the canvas show the same before and after, and I can ask for it.
9. As the owner, I want links copied from the canvas to lead Claude to the code, so that retiring the board's pictures loses nothing.
10. As the owner, I want each approximate screen flagged with its measured gap, so that I know where to trust the canvas pixel for pixel.
11. As the owner, I want a report of layer breaks, look-alikes and unused components, so that I can improve the code.

## Seams

One seam per side, both existing, both already tested:

- **The Sigma CLI over a fixture hub**, with the capture faked (`tools/sigma/tests/recapture.test.mjs` drives `runRecapture` and the CLI this way, over the `nativeApp` fixture). `sigma init`, the changed-only recapture, the refresh and `sigma_resolve` are all reached through it. Each test asserts the whole set of files written, byte for byte.
- **The reel's `facts-in` / `sigma-screens` seam** with `tools/reel/tests/fixtures/sigma/fake-sigma.mjs`, for S5.

Below the CLI, the writer is a pure function: a catalog and its trees in, a list of files out (`src/sigma/canvas/`). It is tested through the CLI, not on its own.

## Slices

Smallest first. Each slice's delta reach entries are listed by id.

### S1. `sigma init` writes the app's Design System and screens canvas

- **New:** `src/sigma/canvas/` (the writer: tokens, components, screens, `sigma.json`). It reads the catalog's level folders (`src/sigma/catalog/types.ts:9`, `group`) and screen folders (`folder`), and each state's tree (`src/sigma/types.ts:49-75`).
- **Changed:** `src/sigma/cli.ts` (`sigma init`), `src/sigma/hub.ts` and `src/sigma/setup/types.ts` (the design folder in the `sigma` block), `src/sigma/setup/setup.ts` (the `git check-ignore` stop), `skills/sigma/SKILL.md`, the build target (`src/targets.json` is unchanged: `src/sigma` already builds into `tools/sigma/sigma.mjs`).
- **Format:** before writing, read both Claude Design types' `format.md` with `describe_type`: the Design System's `design-system.json`, `tokens.json`, `components/<Comp>/README.md` and `preview.html`, `bundle.js`; the canvas's `canvas.json` with `pages` and `designSystems`, `.dc.html`. Never guess past them.
- **Done:** on the fixture hub, `sigma init` writes `sigma/design/<app>/system/`, `screens/` and `sigma.json`. Components are grouped by level folder, screens split into pages by folder, text is live, there are no PNGs, and the size report is printed. The run's pictures are deleted.
- Delta: R1 to R5.

### S2. Changed means the tree changed; pictures live only during a feature

- **Changed:** `src/sigma/capture/store.ts`, `capture/clip.ts`, `gate/baseline.ts`, `gate/gate.ts`, `gate/resume.ts`, `compare.ts`, `recapture.ts`.
- The tree hash includes each bundled asset's and font's content hash (spec, edge cases).
- **Done:** a one-component change on the fixture rewrites only the artboards whose tree changed. The baseline holds no image or clip, and resume still works on a stopped capture.
- Delta: R7 to R13.

### S3. "Commit the canvas?" before the merge; the refresh as safety net

- **Changed:** `src/sigma/gate/refresh.ts` (rewrite the changed artboards, one local commit naming the app commit, delete finished features' pictures), `skills/land/SKILL.md` (the question, with buttons).
- **Done:** a refresh after a merge rewrites exactly the changed artboards and makes one commit. A closed PR's artboards return to main. `land` offers the commit before the merge.
- Delta: R14, R15.

### S4. Rework PR #245: today's phone is the app canvas's artboard

- **Changed:** in PR #245 itself, `src/design/` and `skills/roast/SKILL.md`. "Today" is a `<dc-import>` of the app canvas's artboard. No baseline PNG is copied into `assets/`.
- Blocked by S1.
- **Done:** roast's design of a change on the fixture has no image in its folder, and `design.mjs check` passes.
- Delta: R16.

### S5. The changes canvas at the end of the factory

- **Changed:** `src/reel/sigma-screens.ts`, `src/reel/scenes.ts`, `src/reel/facts-in.ts`, `skills/factory/SKILL.md`.
- Before and after per changed screen, the changed elements outlined from the tree diff, in `changes/`. "Show me the changes" publishes it, in a session only.
- Blocked by S2 and S4.
- **Done:** video out on the fake Sigma writes `changes/` with one before and after per changed screen. The video's screens come from it, and orchestrate's per-task chain is unchanged.
- **After #283:** the before and the after are the model's drawings. The frames the recapture leaves to draw go through the model pass, then `facts out --drawn` (D5 as amended).
- Delta: R17 to R20.

### S6. The board's picture pages retire; references come from the canvas

- **Changed:** `src/sigma/generator/site.ts`, `tools/sigma/site/board.js`, `changed.js`, `screens.js`, `site.js`, `src/sigma/catalog/crop.ts` (removed), `src/sigma/refs.ts`, `src/sigma/mcp/tools.ts`.
- Blocked by S1.
- **Done:** `sigma_resolve` turns a reference copied from a canvas element into its file:line. The board no longer builds screens, the Changed view or crops.
- Delta: R21 to R28.

### S7. The fidelity check

- Blocked by S1, S2 and issue #236 (the offline renderer).
- While a run has the device's picture, each artboard is drawn offline and compared. A screen past the threshold is flagged "approximate" with its gap. The threshold is the owner's, chosen from the measurements.
- **Done:** the fixture's screens carry their gap, and the flagged ones show it on the canvas.

### S8. The code-improvement report

- Blocked by S1.
- From the catalog: layer breaks (`group` order against imports), look-alikes (equal trees), unused components (no `usedBy`). Flags on the Design System's components; no code change.
- **Done:** a fixture with one of each gets exactly those three flags.
