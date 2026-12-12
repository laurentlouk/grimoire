# Sigma writes the canvas: the app's screens and components as Claude Design files in git, no pictures kept

Roasted with the owner on 2026-12-10, by voice. Approved: "if you finish with the roast, we can proceed to the plan and issues". Delta: `docs/specs/2026-12-10-sigma-canvas.delta.json`.

It builds on `docs/specs/2026-12-09-seeing-a-change-design.md` and replaces two of its decisions: D4 (today's screens are baseline pictures) and the board's pictures. Its D12 to D15 (previews, timing, Metro) stand.

## Problem

Sigma saves pictures, and the owner wants none kept:

- "The images are not good and heavy to save."
- **Measured on the hub of a React Native app:**
  - its capture folder holds 1.4 GB, 6,491 PNGs; it is gitignored, so none of it is versioned;
  - the app's baseline holds 1,358 images (184 MB) and 1,478 trees (205 MB).
- **Designs copy pictures.** Slice 5 of the last design (PR #245, open) makes a design's "today" artboard a baseline PNG, copied into git and uploaded to the canvas. That is a flat picture: it cannot be edited, and it is heavy.
- **"Changed" means changed pixels.** The gate and the baseline key each state by its image hash (`src/sigma/gate/baseline.ts:48`). A whole project's pictures are compared to find a few changed screens.

The owner's frame: "we ideally would like to save Claude Design canvas instead, so Sigma could handle the initialization on a project and save the canvas files at the correct place to have git versioning. Also Sigma can make sure we compare screens that only changed and not compare the whole project and design system."

## Goals

- Each app's screens and components live in git as Claude Design files, written by Sigma from the code, with real elements and live text.
- No picture is kept: pictures exist only while a feature runs, and are deleted when it is done.
- A change is compared screen by screen, only where a screen's tree changed.
- The dark factory shows what a run changed, as a canvas, and the owner can ask for it.
- Nothing is added to orchestrate's per-task chain.

## Non-goals

- **A pixel-perfect canvas.** A browser cannot draw exactly what the native engine draws (D2).
- **Editing the app's canvas by hand.** It is generated (D4). Changes go in a feature's design.
- **Fixing the code's arrangement.** The last slice reports it; each fix is a change the owner chooses (D9).
- **Keeping Sigma's board pages of pictures** (D10).

## Decisions

**D1. No picture is kept past its feature.** *(owner)*
- Main's baseline keeps no pictures: the Claude Design files in git, and a hash of each state's tree.
- "Changed" means the tree changed, no longer the pixels.
- During a feature, Sigma takes the pictures and clips it needs: previews, videos, the gate. They live in the feature's capture folder, never in git.
- **A capture folder keeps only the checked-out branch's pictures.** *(owner, 2026-12-11)* A capture on another branch deletes the last branch's, and so does `sigma baseline --refresh`, which runs on main (D6). Nobody asks GitHub whether a branch merged. Going back to a branch means capturing it again. The canvas, committed in the hub, keeps the design across branches.
  - It replaces "deleted when the feature is done: its PR merged or closed". That needed `gh`: without it, a merged branch still checked out here kept its pictures with a note.
  - Rejected: **each branch's pictures set aside and put back on a switch** (0.95.0, the GitHub check 0.97.0). It saved a recapture, at the cost of a GitHub call per branch and two old folder formats to read.
- **A capture still takes screenshots.** It knows a screen is ready when two screenshots in a row are identical (`src/sigma/capture/settle.ts:38`, `loop.ts:208`). Those stay in memory.
- Rejected:
  - **No screenshots at all** (settle by the tree alone). It fails where pixels move and the tree does not: an image loading, an animation.
  - **A local picture cache kept for the gate.** The owner asked for none.

**D2. The elements are real canvas elements, never measured boxes.** *(owner: "they want to be elements of the canvas, so we don't have issues with text")*
- **Layout comes from the style.** React Native lays out with flexbox, and each tree node carries its flattened style (`src/sigma/types.ts:49-75`). It becomes CSS flexbox. React Native's default direction is a column; CSS's is a row, so it is written out.
- **Text is live text,** in the app's own fonts. It wraps, and can be edited on the canvas.
- **Components are imported,** never copied into each screen.
- **Copy and nested components are markup inside each import.** *(owner, 2026-12-10, while building S1)* An instance is `<x-import component-from-global-scope="Mobile.Pill">home 12</x-import>`. Its text is element content, and a component nested in it is a nested `<x-import>`. The system's code draws only the component's own boxes, and puts that content where it belongs. So screen text is edited with a double-click, as Claude Design's own rule asks: "screens, layout and copy stay markup".
  - Rejected: the instance's whole drawn tree passed as one data prop. Its text was live, but no one could select or edit it on the canvas.
- **A measured box is used only to check,** never to place.
- **What has no HTML equivalent** becomes a placeholder component of the right size, labelled native: maps, video, pickers, switches.
- **How close a screen is gets measured, screen by screen.** While a run still has the device's picture, the artboard is drawn offline and compared with it. A screen past a threshold is flagged "approximate" on the canvas. This needs the offline renderer (old spec D5, issue #236).
- Rejected:
  - **Absolute boxes from the measurement.** Edited text would overflow, and nothing would reflow.
  - **Pixel-perfect only.** With native rendering, few screens would qualify.
- **Amended by issue #283: a model draws each screen and each component story.** *(owner, 2026-12-10)* The code alone drew screens far from the device. So:
  - `sigma init` writes each frame "to draw": a screen's in its artboard, a component story's in its preview. Beside the capture it writes a brief per frame: the tree, each element's reference and `file:line`, the code there, the screenshot, and the system.
  - Sigma draws no element itself. The code drawing of screens and of component previews is deleted, and the bullets above on imports, markup inside each import and placeholders no longer describe what Sigma writes: they are the model pass's to follow.
  - The session draws each frame through a subagent (`skills/sigma/draw.md`): real elements, live text, every reference kept.
  - `sigma compare-artboard` is the fidelity check. It draws the frame offline in Chromium and compares it with the screenshot, less the status bar and the home indicator, or cut to a component's box. The subagent iterates on its overlay, 4 rounds at most.
  - A frame passes when under 1.5% of its pixels differ, each text of its tree is in place, and no region of difference is past 2,000 square points. The share was measured on a fixture: the model pass's drawing is 0.62%, a button left out 6.51%. A line or a word left out stays under the share (0.77%, 0.79%): the text check is what fails them.
  - Nor may an element that paints (a fill, an image, an asset, a gradient) have more than 25% of its own box differing. Five 24 × 24 icons left out stay under the share and the region limit; this check fails each one by its reference. A pixel counts only when the drawing holds its colour nowhere within 1 pt, so a hairline drawn a point off passes.
  - A frame of dense text can miss the share however it is drawn: a 14-line paragraph drawn as captured is 2.33%, from glyph advances that drift along a line. Its texts and regions still pass; the compare says only the share fails, as a hedge. The model checks the texts' weights and sizes and the borders, then stops and reports the share.
  - A text in place in another colour than the tree's fails the frame, named by its reference.
  - **An addition, not asked for in #283:** a rewrite whose tree comes back to one the hub's last 20 commits of the design folder drew restores that drawing. A PR closed unmerged then returns to main's drawing with no model pass. Its history is read once per rewrite.
  - **Excerpts are redacted:** a line of code that looks like a secret reaches a brief as a marker, never as its value.

**D3. The files live in the hub, at `sigma/design/<app>/`, tracked by git.** *(owner)*
- The hub ignores `/.grimoire/` and `sigma/captures/`. The rest of `sigma/` is tracked, including each app's `build.json` and `capture.json`. So `sigma/design/` needs no ignore rule.
- **Grimoire always finds it:**
  - the folder is recorded in the hub's `sigma` block, as the capture folder is;
  - `sigma setup` checks with `git check-ignore` that it is not ignored, and stops with a clear message when it is.
- A feature's design (`docs/specs/<date>-<topic>.design/`) is in the same repository, so it can import the app's components by relative path.
- Rejected:
  - **Inside `.grimoire/` with an exception.** Git cannot track a file under a folder that is ignored whole. The rule would become `/.grimoire/*` plus a negation: fragile.
  - **In each app's repository.** A design in the hub's specs could not import from another repository, and Sigma would start writing into app repositories. Today it writes only in the hub (`src/sigma/setup/setup.ts`).

**D4. The app's files are generated only.** *(owner: "something that relies on [the code] perfectly")*
- They always show what the code is.
- The owner's changes go in a feature's design, which imports the app's components.
- When the feature lands, Sigma regenerates the files from the new code (D6).
- The Design System is published "synced from code", which makes its page read-only. That is the type's own `"editing": "code"` mode.
- Rejected: **editable, merged back.** Two sources of truth, with conflicts on every refresh.

**D5. The changes canvas is made once, at the end of the factory, never per build.** *(owner)*
- At video out, for each screen whose tree changed:
  - **before:** main's artboard, from the app's canvas in git;
  - **after:** the branch's artboard, from its new tree;
  - **what changed:** the elements whose text or style changed, outlined. They come from comparing the two trees, so they are exact.
- It is written into the feature's design folder, under `changes/`. The video's scenes come from it.
- **The owner can ask for it:** "give me the changes you made during this run". The session then publishes that folder to Claude Design and gives the link. It publishes nothing unasked (old spec D3).
  - *Amended on 2026-12-11* (`2026-12-11-sigma-init-to-the-end-design.md` D4): the app's own two documents, its Design System and its screens canvas, are published by `sigma init`'s chain, private, and recorded in `published.json`. A feature's changes canvas is still published only when asked.
- **Nothing is added to orchestrate's per-task chain.** Today the loop calls Sigma once per run, at video out, for the last run only (`skills/orchestrate/SKILL.md:454-455`). This design keeps it so. No step may add time to the chain.
- Rejected: **a changes canvas after every build.** It would lengthen every task of an unattended run.
- **Amended by issue #254 after #283: the changes canvas shows the model's drawings.** *(2026-12-11, the rework of PR #280)* Sigma draws no element any more (D2 as amended). So:
  - **before:** main's frame of the screen, as a model drew it, read from the app's canvas in git. A frame main never drew is no before, and the page's note says so.
  - **after:** the branch's frame. The recapture leaves each changed screen "to draw", with its brief.
  - Facts out names each frame to draw (`reel: to draw:`), with its brief and its artboard. The session runs the model pass on those frames, one subagent per frame, frames that share an artboard to one, then `facts out --drawn`. That writes the canvas again from the drawings, and captures nothing.
  - A frame still to draw is shown as its dashed box, never outlined, and its brief is named. In the video it is a row, not a scene.
  - **what changed** is the two drawings compared, element by element: each element's tag, style and own text, its reference left aside. It is no longer exact to the tree: a model drew both sides.
  - A frame that shares its artboard with others, on a page past the file cap, is taken out alone.

**D6. The canvas is committed before the merge, offered like "launch the implementation?".** *(owner)*
- When a PR is ready, before the owner merges it, `land` asks with buttons: "The app's canvas changes on 3 screens. Commit it to the hub now?"
- **Yes:** Sigma writes those artboards from the PR's final trees. The gate captured them, so no new capture runs. It makes one local commit in the hub, naming the PR. Pushing is the owner's.
- **No:** nothing is written. The refresh after the merge does it.
- **The safety net is `sigma baseline --refresh`** after a merge. It compares tree hashes with the merged main.
  - Main has other changes: it rewrites those artboards.
  - The PR was closed unmerged: it regenerates them back to main.
  - So the canvas never stays ahead of the code.
  - It also deletes the pictures of every branch but main's (D1).
- Rejected:
  - **A hub PR per refresh.** A generated file has nothing to review.
  - **The owner commits by hand.** The files would drift between merges.

**D7. PR #245 stays open, and is reworked inside this design.** *(owner: "don't mess now… we can also change the PR directly")*
- Its tooling stays: `check`, `pack`, `unpack`, `record`, the version guard.
- Its one wrong step goes: "today = a baseline PNG copied into `assets/`" (old spec D4).
- It becomes: "today = the app canvas's artboard, imported".
  - **Imported means copied.** *(found while building S4, from the Design type's own format reference)* A `<dc-import>` mounts a sibling file of the same canvas, and a design is its own canvas once published. So it cannot import an artboard of the app's canvas.
  - `design.mjs today` copies the state's artboard byte for byte, and installs the app's design system under the design's `ds/<folder>/`, as the type installs one.
  - Since #283, that artboard is the model pass's drawing: real elements, live text, no import. A frame still to draw is refused by name: an empty box is not today.
  - `design.json` records the copy's source and the state's tree hash. `check --hub` warns when the app canvas's hash moved on.
- It merges only once that works (S4).

**D8. Per app: one Design System for the components, one canvas for the screens, with pages by section.** *(owner)*
- **Claude Design has two document types** (read with `describe_type`):
  - **Design System:** tokens, components with live previews and guidelines, assets. Capped at 4,080 files.
  - **Design canvas:** artboards on up to 40 pages. Capped at 512 files. It installs a design system and mounts its real components.
- **The components go in the Design System.** Measured on the same app: 500 components and 761 component variants. They would not fit a canvas's 512 files.
- **Its groups are the code's folders,** taken from each component's file path (`components/atoms/`, `molecules/`, `templates/`, …). Nothing is invented. If the code is untidy, the system shows it (D9).
- **The screens go in the canvas:** one artboard per screen (55 on the same app). They are split into pages by the app's own sections, the folders or routes that group its screens in the code.
- **Apps never mix.** Each app has its own system and canvas: they have different components, tokens and screen sizes. A package the apps share in code gets its own system, which both install.
- Rejected:
  - **Every story as an artboard:** about 1,500 frames for the same app, heavy to open and publish.
  - **One canvas for all apps:** past the 512-file cap, and mixed screen sizes.

**D9. The code-improvement report comes last, report only.** *(owner)*
- Sigma lists, from what it knows of each component (its file, what it imports, what it renders):
  - **a layer that imports a higher one,** such as an atom using a molecule;
  - **look-alikes:** two components whose trees are the same, likely duplicates;
  - **unused components:** used by no screen.
- The Design System flags them on each component.
- It changes no code.
- **"Unused" is decided by imports, as issue #257 and the plan say:** nothing imports it, stories and tests aside. "Used by no screen" would need each screen's reach. A component that only unused components import is flagged too, followed until only used importers remain. Route pages are never flagged: the framework loads them.

**D10. Sigma's board retires its picture pages.** *(owner: "we can retire")*
- Today the board is a local page in the hub, `sigma/captures/index.html`, built from pictures:
  - screens and components (`tools/sigma/site/screens.js`, `board.js`);
  - the Changed view (`changed.js`);
  - component crops cut from screenshots (`src/sigma/catalog/crop.ts`).
- **What replaces each:**
  - browsing: the app's canvas and Design System;
  - before and after: the changes canvas (D5);
  - a link to point Claude at an element: each canvas element carries its `sigma://` reference. `sigma_resolve` turns it into file:line, as it does a board link today.
- Rejected: **redraw the board from the canvas.** It is more to build for a page the owner does not use.

**D11. `sigma init` writes the canvas, from one whole capture of main.**
- It runs after `sigma setup`, on main with a clean tree. It takes the gate's lock.
- It captures every state once, keeping trees and settling by screenshot (D1).
- **It writes, for each app, under `sigma/design/<app>/`:**
  - `system/`: the Design System's own files. Tokens come from the catalog's look; one component per catalog component, its stories as variants, grouped by folder (D8).
  - `screens/`: the canvas's own files. One artboard per screen state, built from that app's system, pages by section.
  - `sigma.json`: per state, its artboard, its tree hash and its component's file:line.
- Pictures:
  - images from the project's asset CDN are copied once each into the system's `assets/`, named by their content hash. *(owner, 2026-12-10, while building S1)* A canvas blocks any image from another host: a published test showed it broken. They are the app's own design assets, a fixed set the capture's bucket snapshot lists, not Sigma's screenshots. The snapshot keeps no bytes, so `sigma init` fetches each once, from that host only. Rejected: a labelled empty picture slot, which keeps git lighter but drops every illustration from the screens. A slot remains for an image that cannot be fetched or is over 8 MB;
  - the app's bundled images and fonts are copied once each into the system's `assets/` and `fonts/` (8 MB a font at most, as the reel's look).
- **It reports what it wrote:** files and bytes against the baseline images it no longer keeps. The goal "lighter than pictures" is measured, not assumed.
- It deletes the run's pictures before it ends, but the screenshots the briefs of the frames to draw name (issue #283). `sigma init --cleanup` deletes those once the model pass drew them.

## Vertical slices

Smallest first, each its own PR, each with something the owner can see.

1. **S1. `sigma init` writes the app's Design System and screens canvas** (D2 without the fidelity check, D3, D4, D8, D11).
   - *Visible:* `sigma/design/<app>/` in the hub's git: the components grouped as in the code, 55 screens on pages, live text, no PNG, and the size report.
2. **S2. Changed means the tree changed; pictures live only during a feature** (D1).
   - Tree hashes in `sigma.json`.
   - Previews, recaptures and the gate compare trees.
   - The baseline holds no images or clips.
   - *Visible:* a one-component change rewrites only the screens whose tree changed. The capture folder keeps no picture after `baseline --refresh`.
3. **S3. "Commit the canvas?" before the merge, and the refresh as safety net** (D6).
   - *Visible:* `land` asks with buttons. A yes makes one local hub commit.
4. **S4. #245 reworked: today's phone is the app canvas's artboard** (D7).
   - *Visible:* roast's design of a change shows today and new as real elements, with no image in its folder.
5. **S5. The changes canvas at the end of the factory** (D5).
   - *Visible:* video out writes `changes/`, the video's screens come from it, and "show me the changes" publishes it.
6. **S6. The board's picture pages retire; references come from the canvas** (D10).
   - *Visible:* `sigma_resolve` resolves a reference copied from the canvas. The board's screens, Changed view and crops are gone.
7. **S7. The fidelity check** (D2). It needs the offline renderer of issue #236.
   - *Visible:* approximate screens are flagged on the canvas, with their measured gap.
   - *Replaced by issue #283:* the check is `sigma compare-artboard`, run by the model pass while it draws, not a flag on the canvas.
8. **S8. The code-improvement report** (D9).
   - *Visible:* flags on the Design System's components: layer, look-alike, unused.

The draft read to the owner had five slices. D10 and D2's check, decided after it, add S6 and S7. The report stays last.

## Edge cases and failure modes

- **A state Sigma cannot capture** (failed, quarantined, data it cannot replay): no artboard. The canvas notes why, the same way the board lists it today.
- **An app Sigma cannot capture** (kind `none`): no system and no canvas. `sigma init` says so.
- **A pixel-only change with the same tree:** an image file replaced under the same name, a font file changed. The tree hash includes each bundled asset's and font's content hash, so it counts as a change.
- **A size computed in JavaScript at run time:** the tree has only the result. The artboard gets that size, fixed, and the component is noted "size set by code".
- **A component rendered by two folders' rules:** it is grouped by its file's folder only.
- **Two features committing the canvas for the same screen:** each commit is generated from its PR's trees. The refresh after each merge rewrites it from main, so the last merged code wins.
- **The owner edits the app's canvas on Claude Design:** it is read-only (D4). If an edit comes back through a pull, `design.mjs unpack` refuses it for that folder.
- **The design folder is ignored by git:** `sigma setup` stops, naming the rule that ignores it (D3).
- **`sigma init` stops part way:** it resumes with `--resume` like a capture. Files are written whole or not at all, as the capture store does (`src/sigma/capture/store.ts`).
- **A canvas past 40 pages or 512 files:** sections are merged by their parent folder until it fits. The report says which.
- **Publishing sends the app's screens and fonts to the owner's Claude account.** Only when the owner asks (old spec D3).

## Questions still owned by the owner

- The fidelity threshold for "approximate" (S7). It is chosen from S1's and S7's measurements and confirmed by the owner then. Issue #283 set the compare's target at 1.5% from a fixture's measurement; the owner confirms it on the app's own screens.

## Self-answered questions

| Question | Answer | Source |
| --- | --- | --- |
| Are Sigma's captures in git today? | No: the hub ignores `sigma/captures/`. | hub `.gitignore` |
| Are trees lighter than pictures? | Not raw: 205 MB of trees against 184 MB of images on the same baseline. A system of shared components should be lighter, so S1 measures it. | `baseline/<app>/trees`, `images` |
| Can a capture skip screenshots? | Not safely: it settles on two identical screenshots. | `src/sigma/capture/settle.ts:38`, `loop.ts:208` |
| Does the tree hold what a canvas needs? | Yes: type, flattened style, text, owners, box, images, gradients, assets. | `src/sigma/types.ts:49-75` |
| Does the canvas format have pages and design systems? | Yes: `pages` (up to 40) and `designSystems`, installed under `project/ds/<folder>/`. | Design type, `describe_type` |
| Can 500 components fit a canvas? | No: a canvas holds 512 files. A Design System holds 4,080. | Design and Design System types |
| Can a design system be read-only, synced from code? | Yes: `"editing": "code"`. | Design System type |
| Does orchestrate call Sigma per task? | No: once per run, at video out. | `skills/orchestrate/SKILL.md:454-455` |
| Who refreshes the baseline today? | The owner, after each merge, with `baseline --refresh`. | `skills/sigma/SKILL.md:174` |
| Where is "changed" decided today? | The image hash, in the baseline and the gate. | `src/sigma/gate/baseline.ts:48` |
| Where do videos' frames come from once pictures go? | Drawn from the canvas while a video renders, then deleted. The plan page shows artboards as HTML. | D1, D5 |

## Sources consulted

- `docs/specs/2026-12-09-seeing-a-change-design.md` (D2 to D5, D12 to D16), PR #245's `src/design/`, its roast step, and its fixture `canvas.json`.
- Code: `src/sigma/types.ts`, `capture/store.ts`, `capture/settle.ts`, `capture/loop.ts`, `gate/baseline.ts`, `gate/resume.ts`, `gate/refresh.ts`, `compare.ts`, `catalog/crop.ts`, `catalog/web-catalog.ts`, `build.ts`, `setup/setup.ts`.
- The hub: its `.gitignore`, its capture folder's sizes, its two apps' catalogs (components, variants, screens).
- Claude Design's Design and Design System types, read with `describe_type`.
- The code graph's `impact` on `capture/store.ts`, `gate/baseline.ts`, `generator/site.ts`, `catalog/crop.ts`, `refs.ts` and `src/reel/sigma-screens.ts`.

## Docs drift fixed

- `docs/specs/2026-12-09-seeing-a-change-design.md` D4 says today's screens are baseline pictures. That is a forward-looking spec, so it is not rewritten: a note under D4 says this spec replaces it.

## Reach checked

The delta's `reach`, in words:

- **Changed by S1:** `src/sigma/cli.ts` (`sigma init`), `src/sigma/hub.ts` and `src/sigma/setup/types.ts` (the design folder in the `sigma` block), `src/sigma/setup/setup.ts` (the ignore check), `skills/sigma/SKILL.md`, and the old spec's D4 note.
- **Changed by S2:**
  - `src/sigma/capture/store.ts`, `capture/clip.ts`: pictures and clips in a feature's folder only;
  - `src/sigma/gate/baseline.ts`, `gate/gate.ts`, `compare.ts`, `recapture.ts`: trees, not images;
  - `gate/resume.ts`: its note says a stopped capture's images are left in place for `--resume`, and S2 changes where those live.
- **Changed by S3:** `src/sigma/gate/refresh.ts` (rewrite, commit, delete pictures) and `skills/land/SKILL.md` (the question).
- **Changed by S4:** `skills/roast/SKILL.md` (today from the canvas). PR #245's `src/design/` is reworked in that PR itself.
- **Changed by S5:** `src/reel/sigma-screens.ts`, `src/reel/scenes.ts`, `src/reel/facts-in.ts` (the frames and the changes canvas), and `skills/factory/SKILL.md`.
- **Changed by S6:**
  - `src/sigma/generator/site.ts`, `tools/sigma/site/board.js`, `changed.js`, `screens.js`, `site.js`: the picture pages retire;
  - `src/sigma/catalog/crop.ts`: removed;
  - `src/sigma/refs.ts`, `src/sigma/mcp/tools.ts`: references come from canvas elements.
- **Unaffected:**
  - `src/sigma/capture/loop.ts`: it settles on screenshots in memory and calls the store, whose contract S2 keeps.
  - `src/sigma/catalog/web-catalog.ts`: it reads pictures while the capture runs, when they still exist.
  - `src/sigma/drivers/rn/run.ts`, `src/sigma/drivers/web/run.ts`: they write through the store.
  - `src/sigma/reach.ts`: it picks states before they are captured; trees are compared after.

## Data model and architecture delta

`docs/specs/2026-12-10-sigma-canvas.delta.json`:
- no stored data;
- no architecture change: the code stays in the `sigma` component (`src/sigma`, `tools/sigma`), and the `design` component arrives with #245;
- the reach above.
