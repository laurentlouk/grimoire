# Sigma writes a web app's canvas: its pages and components as Claude Design files, like a native app's

Roasted on 2026-12-11. The owner asked for their Next.js site to be saved as Sigma design files, like their React Native app. Delta: `docs/specs/2026-12-11-sigma-web-canvas.delta.json`.

It extends `docs/specs/2026-12-10-sigma-canvas-design.md` (the canvas spec) to web apps. Every decision of that spec stands; this one says what changes for a web capture.

## Problem

- `sigma init` skips a web app: `a web-next app: sigma init draws React Native apps for now` (`src/sigma/canvas/init.ts:109`, `:428`).
- The web capture already exists. On the owner's hub it takes 24 page states (3 pages, 2 locales, 2 viewports, the data scenarios) and its catalog finds 35 components. None of it reaches git: the board is built from pictures in the gitignored capture folder.
- Lifting the skip alone is not enough. On the web, a component variant takes the id of the page state it was first seen in (`src/sigma/catalog/web-catalog.ts:206`, `storyId: story.id`). The writer then records one id twice in `sigma.json`, as a screen and as a component (`writer.ts:232`, `:285`). Every reader that looks a state up by id takes the first, so briefs, frames, rewrites, `design.mjs today` and the changes canvas would mix a page with a component.

## Goals

- `sigma init` writes a web app's Design System and screens canvas under `sigma/design/<app>/`, from one whole web capture, with a brief per frame.
- The model pass draws each page and each component variant, and `sigma compare-artboard` checks it against the Chromium screenshot.
- A recapture, the gate, `canvas --pr` and `baseline --refresh` keep a web canvas current, as they keep a native one.

## Non-goals

- New capture coverage. The pages the capture leaves out stay out: the scroll story (`src/components/story`), and the pages whose data has no seam (Sanity).
- A web app's motion clips (the web capture records none).
- A tighter fidelity target for Chromium against Chromium. It is measured on the owner's site first (see the questions).

## Decisions

**W1. A web app is drawn from its web capture, one platform: `web`.**
- `initSkip` refuses only an app with no capture config, a repo off main, or a dirty tree. The kind no longer skips.
- `canvasPlatformOf` returns `web` for a web capture (`writer.ts:396`). A canvas still has one platform; a web app has only that one.
- Chromium is the owner's download (about 250 MB). With no browser, init refuses the app before it captures and names `sigma install-browser`. It never downloads unasked.
- Rejected: **a separate `sigma init-web` command.** The canvas, the briefs, the gate and the refresh are the same machinery: one command keeps them one.

**W2. Every captured page state is an artboard: each viewport, locale and data scenario.**
- The owner chose them in the capture config (`viewports`, `locales.values`, `data.scenarios`). On the owner's site that is 24 artboards.
- An artboard is the viewport's width by the page's full height: the screenshot is the full page (`drivers/web/run.ts:298`). The 8,000 pt cap of a frame stands (`screens.ts:67`); a taller page is cut, and its page says so.
- The canvas's pages are the route folders, as for a native app's routes (`dirname` of the page file). On the owner's site: delete-account, orbit, profile, support.
- Rejected:
  - **One locale, or one viewport.** It halves the drawing, and drops a design the owner captures on purpose.
  - **A viewport-high frame.** It cuts every page at the fold.

**W3. A component variant has its own state, never its page's.**
- Its id is `<page state id>--<component>`, with `-<n>` for the n-th look of that component on that page: `en-support--390x844--glass-card`. The component part is the design name, in kebab case.
- `sigma.json`, the briefs (`draw/<id>/`), the frames (`data-sigma-state`) and every reader keyed by id then see one state per id.
- The id is the canvas's, made by the writer from the system's design names, which are unique. The catalog's variant keeps its page's state id: `reach.ts`, the recapture, the gate and `design/check.ts` read it as a state to capture, and a page is what the capture takes (found while building S2).
- An id another state already holds (a page of a data scenario named like the component) takes the next number.
- Rejected: **keeping the page's id and telling them apart by kind** at each reader. Seven readers key by id alone (`rewrite.ts:79`, `brief.ts:415`, `artboard-compare.ts:771`, `mcp/tools.ts:162`, `cli.ts:1144`, `reel/changes-canvas.ts:679`, `design/today.ts:85`). Each would need the kind, and the next one would forget.

**W4. A variant is its instance: its frame, its tree, its brief and its hash.**
- The variant records the element paths of its first instance's top nodes in document order, as `refs.ts` writes paths. That is one node, unless the component renders several (a fragment): on the owner's site, 3 components do. Their frame is then their tops' box, and their tree the tops' parent holding them alone.
- Its brief names each element by its reference in the page, which resolves to the code; its screenshot is the page's.
- Its frame is that instance's box. Its brief's tree is that instance's subtree. Its tree hash is that subtree's, in its own frame's points, with the assets it names: a change that only moves it on the page leaves it unchanged.
- So a change elsewhere on the page leaves the component unchanged, and the model draws one button, not the page around it.
- Rejected: **the union of every instance on the page** (`writer.ts:220`, as for a story that mounts one component). On a web page that box is most of the page.

**W5. A variant is told apart by its look alone, never by its pixels.**
- The look key is the instance tree's look (`lookOf`, `web-catalog.ts:58`), without the crop's pixel hash.
- Today the key holds the pixels when the capture still has its picture, and `'no picture'` when it does not (`web-catalog.ts:194`). Init has pictures; the refresh and `canvas --pr` work from trees. The same page would get other variants, other names and other ids on each, and the canvas would churn.
- Words stay aside, whether an element holds text stays in: one variant per look across locales. `lookOf` held the words; S2 leaves them out (found while building S2).
- The board's web catalog uses the same key, so its variants are the canvas's.
- Rejected: **keeping pixels while a picture exists.** A key that changes with what the folder still holds is no identity.

**W6. A web page has no inset.**
- The compare takes the whole screenshot. `leftOut` is null, and the compare's "no safe area view… give --insets" hint is not printed for a web state (`artboard-compare.ts:870`).
- `--insets` stays available.

**W7. A web page's fonts are the fonts it loaded.**
- While the dev server runs, the capture records each web font the page used: its family, weight, style and URL, and its bytes, once per content hash, in the capture folder's `fonts/`. The manifest names them.
- Init copies them into the system's `fonts/` with an `@font-face` per face, under the family the tree's `fontFamily` names. A face past 8 MB is left out, as a native app's is.
- A font from another host than the app's own server is left out, and the system's README lists it.
- On the owner's site, that is next/font's self-hosted Montserrat.
- Rejected: **reading the font setup from the code** (next/font's config, `@font-face` in the theme). It is one framework's way, and next/font downloads its files at build time.

**W8. A web page's images are the bytes the page drew.**
- Each same-origin image the page drew (an `<img>`, a CSS background) is kept by content hash in the capture folder's `assets/` while the dev server runs. The tree's `images` name the file.
- Init copies each one into the system's `assets/` once, as it copies a native app's bundled images.
- A cross-origin image follows the asset CDN rule (canvas spec D11): fetched once from the host the capture config names, else a picture slot. The web capture config gains the native one's `assets.host`. On the owner's site that is their asset CDN, for the covers the replayed data names.
- The tree hash takes each image's content hash, so an image replaced under the same name counts as a change.
- Rejected: **mapping each URL back to a file of `public/`.** `/_next/image?url=…` decodes to one, but an imported image is served from `/_next/static/media/<hash>`, which maps to no file.

**W9. On the web, a text is any element with text of its own.**
- The web tree's `text` is the element's own text nodes only (`collector.ts:182`). A native tree's is the whole text of a `Text` host.
- So the compare's text check and the report's text host take, on the web, every node whose `text` is set (`artboard-compare.ts:529`, `improve.ts:117`). Today a `<p>` with an inline `<a>` in it is skipped.

**W10. The model pass's brief and its rules speak of a page on the web.**
- The brief names the platform, the viewport, and the page's full height.
- `skills/sigma/draw.md` gets a short web section: the frame is the page at its viewport width; there is no status bar or home indicator; text is in the page's own fonts; an image comes from the system's `assets/`.

## Vertical slices

1. **S1. Init writes the owner's site's screens canvas, and a page is drawn and checked.** (W1, W2, W6 to W10)
   - *Visible:* `sigma/design/webapp/screens/` holds 24 page frames to draw, on 4 pages, each with a brief. The model pass draws one, and `compare-artboard` passes it against its Chromium screenshot, in the page's own fonts and images.
   - The Design System is written with tokens, fonts and assets, and no components yet. Its README says the components come in S2.
2. **S2. The web Design System: each component's variants, drawn at their instance.** (W3 to W5)
   - *Visible:* the system lists the 35 components, each variant with its own id and a frame the size of its instance. `to-draw` lists pages and variants with no id twice.
3. **S3. A change reaches only its states.** (W4, W5, with the recapture and the refresh unchanged)
   - *Visible:* a change to one component of the owner's site rewrites the pages that show it and that component's variants, and nothing else. The refresh and `canvas --pr` give the same variants as init.

## Edge cases and failure modes

- **`sigma init --only` some pages:** the other pages are carried from the capture's journal, as on a native app. A component's variant is never captured itself: it is carried with the pages, and the catalog is found on the carried pages too (found while building S3: init refused, naming every variant, and the catalog read the manifest alone).
- **A page taller than 8,000 pt:** cut to the cap, and its canvas page notes it (as today).
- **A failed or quarantined page** (the owner's site's `/welcome` redirects; the scroll story and the Sanity pages are left out): no artboard, and the canvas page notes why, as for a native app.
- **A component seen on many pages:** one variant per look. Its first page in capture order gives its id; the others are listed as where it is also seen.
- **The first page of a variant stops showing it:** the variant moves to the next page that shows it, under a new id. The old state is removed and the new one is to draw. This is the price of W3; its frame was the same look, so a drawing of that look is restored by tree hash (canvas spec D2, the last 20 commits of the design folder).
- **Text that changes on every capture** (a relative date): the page's tree hash changes each time, as on a native app. Replayed data keeps it rare; it is not solved here.
- **A font the page asked for that never loaded:** not recorded. The text falls back, as in the screenshot.
- **The dev server serves an image or a font past 8 MB:** left out and listed, as a native app's.
- **Chromium is not installed:** init refuses the app and names `sigma install-browser`. Other apps of the hub go on.
- **A hub with a native app and a web app:** each is written as today, each with its own system and canvas (canvas spec D8). A web app no longer makes `sigma init` exit 1.

## Questions still owned by the owner

- **The fidelity target on the web.** The native target, 1.5% of pixels, was measured with CoreText against Chromium. Chromium against Chromium should do better. S1 measures it on the owner's site's pages; the owner decides then whether the web gets a tighter target.

## Self-answered questions

| Question | Answer | Source |
| --- | --- | --- |
| Does the web tree have the shape the canvas reads? | Yes, the same `TreeNode`: type, style mapped to the native keys, text, owners, box, images, gradients. Its `text` is the element's own, and it has no source line and no `asset`. | `src/sigma/types.ts:49-75`, `drivers/web/tree.ts:71-127`, `:232-249` |
| Is the web screenshot the viewport or the page? | The full page, at the viewport's scale. | `drivers/web/run.ts:298` |
| Which states would the canvas draw? | Every captured state: the owner chose the viewports, locales and scenarios in the capture config. | the hub's `sigma/webapp/capture.json` |
| Does the web catalog fit the system's input? | It is the same `Catalog` type, but its variants share their page's id and are keyed by pixels. | `web-catalog.ts:194-211` |
| Where do the owner's site's fonts come from? | next/font's Google Montserrat, self-hosted by Next at build time. | `src/app/[lng]/layout.tsx:4` in the webapp |
| Do the recapture, the gate and the refresh care about the kind? | No: they act wherever a `sigma.json` exists. | `recapture.ts:546-553`, `gate/refresh.ts:189-194`, `canvas/pr.ts:89` |
| Do tests have a web capture to reuse? | Yes: `webHubOver()` and `webCapture()`, and `web-catalog.test.mjs`'s synthetic pages. | `tools/sigma/tests/gate-support.mjs:233-283` |

## Sources consulted

- `docs/specs/2026-12-10-sigma-canvas-design.md` and its plan; `skills/sigma/SKILL.md`; `skills/sigma/draw.md`.
- A read-only scout over `src/sigma/canvas/`, `drivers/web/`, `catalog/web-catalog.ts`, `gate/`, `recapture.ts`, `refs.ts`, `mcp/`, `src/reel/`, `src/design/`, and the tests.
- The owner's hub's web capture: its manifest, a tree, its catalog (35 components), and the webapp's font setup.

## Docs drift fixed

- `skills/sigma/SKILL.md:49` says "A web app is skipped for now". S1 rewrites it, with `cli.ts:66-68` ("per React Native app").
- This spec said `lookOf` leaves text aside (W5). It held each element's words, so a button in two locales was two variants. S2 leaves them out.

## Reach checked

- **Changed by S1:** `src/sigma/canvas/init.ts` (the skip, Chromium), `writer.ts` (`canvasPlatformOf`), `input.ts` (the platform type), `brief.ts` (no inset, the web fields), `artboard-compare.ts` (no inset hint, the web text rule), `improve.ts` (the text host), `hash.ts` (web images and fonts), `cdn.ts` (the web config's asset host), `drivers/web/run.ts` and `collector.ts` (fonts and images kept by content), `capture/store.ts` (the `fonts/` and `assets/` folders), `cli.ts` (usage), `skills/sigma/SKILL.md`, `skills/sigma/draw.md`.
- **Changed by S2:** `catalog/web-catalog.ts` (the look key, the instance path, the variant id), `canvas/writer.ts` (instance frames and trees for a web variant).
- **Unaffected, once ids are unique (S2):**
  - `canvas/rewrite.ts`, `mcp/tools.ts`, `cli.ts` `to-draw`, `reel/changes-canvas.ts`, `design/today.ts`: they key by id, and each id is one state.
  - `recapture.ts`, `gate/refresh.ts`, `canvas/pr.ts`: kind-agnostic; they read `sigma.json` and the trees.
  - `refs.ts`: already accepts `web`.
  - `reach.ts`, `design/check.ts`, `gate/others.ts`: read the catalog's variant ids as states to capture; those stay the pages' (W3).
- **Changed by S3:** `canvas/init.ts` (`carriedThrough`: a web variant is carried with the pages), `build.ts` (`catalogFromCode` finds a web app's components on the carried pages too), `canvas/input.ts` (passes them).
- **Board:** `build.ts` and the site read the web catalog. With W5 its variants are keyed by look alone; the board shows one variant where it showed one per pixel difference. That is S2's change, named in its PR.
