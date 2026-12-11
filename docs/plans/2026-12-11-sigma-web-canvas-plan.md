# Plan: Sigma writes a web app's canvas

Spec: `docs/specs/2026-12-11-sigma-web-canvas-design.md` (approved 2026-12-11). Delta: `docs/specs/2026-12-11-sigma-web-canvas.delta.json`, each `change` entry of its reach given its slice.

## The problem, in the owner's words

"Do the same with my web app: these need to be saved with Sigma from grimoire." `sigma init` skips a web app, so the owner's site has no design files in git.

## The solution, in the owner's words

A pixel-perfect copy of every element and page of the owner's site, saved by Sigma as Claude Design files, like the React Native app's.

## User stories

1. As the owner, I want `sigma init` to write my web app's pages as a Claude Design canvas, so that the owner's site's design is in git like the app's.
2. As the owner, I want every page in every viewport, locale and data scenario I capture, so that each design I chose to capture is drawn.
3. As the owner, I want the model pass to draw each page in the page's own fonts and images and check it against its Chromium screenshot, so that the copy is pixel-faithful.
4. As the owner, I want the web Design System to list each component's looks, each drawn at the size of its instance, so that a component is designed as itself, not as the page around it.
5. As the owner, I want a change to one component to rewrite only the pages and variants it reaches, the same from init, the refresh and `canvas --pr`, so that the canvas does not churn.

## Seams

All three exist and are already tested:

- **The Sigma CLI over a fixture hub, with the capture faked.** `init.test.mjs` drives `sigma init` this way over a native app (`canvas-support.mjs`: `initApp`, `initHub`, `initCapture`). The web tests add a web app to it (`gate-support.mjs`: `webHubOver`, `webCapture`). Each test asserts the whole set of files written, byte for byte, against a fixture folder.
- **The web capture over the `web-app` fixture in Chromium** (`web-capture.test.mjs`), for the fonts and images kept by content. It skips without Chromium, and `SIGMA_VERIFY` turns that skip into a failure, as for the other browser tests.
- **`sigma compare-artboard` over a drawn fixture** (`model-canvas.test.mjs`), for the web compare: no inset, the web text rule.

Below the CLI, the writer stays a pure function (catalog and trees in, files out), tested through the CLI.

## Slices

Smallest first. Each slice's delta reach entries are listed by id.

### S1. Init writes a web app's screens canvas, and a page is drawn and checked

- **Changed:**
  - `src/sigma/canvas/init.ts`: the kind no longer skips; a web app with no Chromium is refused before it captures, naming `sigma install-browser`.
  - `canvas/writer.ts` (`canvasPlatformOf`), `canvas/input.ts`: the `web` platform.
  - `canvas/brief.ts`: no inset for a web state; the brief names the viewport and the page's full height.
  - `canvas/artboard-compare.ts`: no `--insets` hint for a web state; a text is any node with its own text.
  - `canvas/improve.ts`: the web text host.
  - `canvas/hash.ts`: a web tree's images and fonts by their content hash.
  - `canvas/cdn.ts`: the web capture config's `assets.host`.
  - `drivers/web/run.ts`, `drivers/web/collector.ts`, `capture/store.ts`: the fonts and same-origin images the page drew, kept by content in the capture's `fonts/` and `assets/`, named in the manifest and the tree.
  - `cli.ts` (usage), `skills/sigma/SKILL.md` (the docs drift), `skills/sigma/draw.md` (the web section).
- **Done:**
  - On a fixture web hub, `sigma init` writes `sigma/design/<app>/` byte for byte: the screens canvas with each page state an artboard to draw, the viewport wide and the page tall, on a canvas page per route folder, a brief each; the Design System with tokens, fonts and assets, its README saying the components come in S2.
  - A drawn page passes `compare-artboard` with no inset and no hint, and a `<p>` holding an `<a>` has both texts checked.
  - The Chromium capture of the fixture keeps its font and its image by content.
  - In the owner's hub, `sigma init --app webapp` writes the owner's site's 24 page states on 4 pages, and the model pass draws one page that passes. Its share is reported, for the owner's fidelity question.
- Delta reach: `init-skip`, `init-cleanup`, `canvas-platform`, `canvas-input`, `brief`, `compare`, `improve`, `hash`, `cdn`, `web-run`, `web-collector`, `store`, `cli`, `skill`, `draw`.

### S2. The web Design System: each component's variants, drawn at their instance

- **Changed:** `catalog/web-catalog.ts` (the look key without pixels, the first instance's element path, the variant's own id), `canvas/writer.ts` (a web variant's frame and tree are its instance's), `build.ts` (the board's variants, keyed by look).
- **Done:** on the fixture, a component seen on two pages and in two looks is two variants, each with its own id, its instance's frame and subtree, and its brief. `to-draw` lists no id twice. In the owner's hub, the system lists the owner's site's components, and the PR names the board's fewer variants.
- Delta reach: `web-catalog`, `writer-components`, `board`.

### S3. A change reaches only its states

- **Changed:** `sigma init --only` on a web app. Its check that every other state can be carried refused the variants, which no capture takes, and the catalog was found on the manifest's pages alone. A variant is now carried with the pages, and `catalogFromCode` reads the carried pages too. The recapture, the gate, the refresh and `canvas --pr` work as they are: they share the rewrite.
- **Done:** on the fixture, a change to one component rewrites the pages that show it and that component's variants, and every other file stays byte for byte. The refresh and `canvas --pr` give the same variant ids and hashes as init.
- Delta reach: none changed. `rewrite`, `mcp`, `changes-canvas`, `today`, `recapture`, `refresh`, `pr` and `refs` are the readers this slice proves unaffected.

## Release

One PR for the three slices, from `feat/sigma-web-init`: a minor version (after 0.121.1, #292), its CHANGELOG entry, the manifest regenerated, `npm run check` clean.
