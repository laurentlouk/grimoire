# Styled reels: plan

**Spec:** [`docs/specs/2026-12-06-styled-reels-design.md`](../specs/2026-12-06-styled-reels-design.md), approved 2026-12-06.

**Delta:** [`docs/specs/2026-12-06-styled-reels.delta.json`](../specs/2026-12-06-styled-reels.delta.json). Every `change` entry of the reach has its slice.

**Prototype:** `.grimoire/prototypes/styled-reels/` in the roast's worktree, uncommitted. A slice copies in what it reuses; nothing imports it.

**Building waits** for PR #188 (0.76.0) to merge, and for the owner's go.

## Problem, in the owner's words

From the brief relayed by the dark factory session, then the owner's messages in the roast of 6 December:

- Make video in and video out look like a reference launch video the owner shared, "with nice transitions", and make a reel "easy to explore".
- "If it's a schema you are showing always show it statical and more boring."
- About the prototype's screen in a browser frame: "no inner window".

## Solution, in the owner's words

- "Just do the cool motion over decisions or text to emphase what and why we did it."
- "We just want a cool vibe overall, that we should copy from [the reference] video but not the web that shows things, that should be full screen, to maximize visibility and understanding."
- The camera parks between moves (Q1). Screens are flat, with a cursor on the change (Q3).
- For the rest: "do as you think is best for a demo show."

## User stories

1. As the owner, I want each chapter to flow as one space, so that a reel feels like a launch video, not slides.
2. As the owner, I want the words that say what was done and why to carry the motion, so that the point of each beat lands.
3. As the owner, I want diagrams and charts flat and still, so that I can read them.
4. As the owner, I want screens to fill the frame with no window around them, so that I see the product clearly.
5. As the owner, I want a cursor on what changed between a before and an after, so that I do not hunt for the change.
6. As the owner, I want video in to open on my intent typed live, so that the pitch starts from what I asked.
7. As the owner, I want a calm light look by default and my company's look when I pick it, so that the reels look like ours.
8. As the owner, I want a timeline with pictures, so that I find a moment fast.
9. As the owner, I want the narration as a transcript that follows playback and seeks on a click, so that I can read and jump.
10. As the owner, I want keys and a link per chapter, so that I can step through a reel and point at a moment.
11. As the owner, I want a render again to cost no token and only minutes, so that fixing a reel costs nothing.

## Seams

Highest first. They are the dark factory's seams, kept.

1. **The `reel` CLI and its built module, `tools/reel/reel.mjs`.** This is the seam for slices 1, 2, 3 and 5.
   - **Pure exports**, tested without Chrome:
     - the chapter's page (`chapterHtml`, which replaces `sceneHtml`);
     - the timing (`layout`, with moves, title beats and `settled`);
     - the director: a chapter's timed scenes in, each beat's place and each move out (`stage`);
     - the frame plan, unchanged.
   - **`reel render` end to end** (Chrome and FFmpeg, in `SERIAL`). The render report is what the tests read:
     - each scene's `start`, `sec`, `settled` and `parts`;
     - each screen's `ring`: the box the cursor rang, or why there is none;
     - the thumbnail sheet's layout;
     - `captured`, the frames drawn.
   - Fixtures as today: hand-made storyboards, the fake voice environment, PNGs made at run time (`tools/reel/tests/support.mjs` already builds PNGs with `deflateSync`).
2. **The review page's pure functions and `reel serve`'s API.** This is the seam for slice 4, and for slice 1's change to a card's moment.
   - `tools/reel/site/review.js` exports the markup functions (`reelHtml`, and new ones for the timeline and the transcript) and the keys' map, as `serve.test.mjs:27` imports them today.
   - The server is driven over HTTP on 127.0.0.1, as `serve.test.mjs` does.
3. **Visual checks.** Each slice's demo frames, and the review page, are looked at in the built-in browser, never in Playwright.

**How grimoire shapes the code.**

- **Built from TypeScript.** `src/reel/` builds into `tools/reel/reel.mjs` (`scripts/build-ts.mjs`), Node built-ins only. The review page's files are static assets, as committed.
- **New file:** `src/reel/stage.ts` holds the director and the set's CSS. `scenes.ts` keeps each kind's body.
- **Each move is its own animation** on its own wrapper element, nested, so the frame plan sees the moves only (D1).
- **Tests** are `tools/reel/tests/*.test.mjs`, run against the built file. The render tests stay in `SERIAL` (`scripts/run-tests.mjs:22-33`). `npm run reel:verify` forbids skipping.
- **The shared machine.** Renders wait on `REEL_WAIT_LOCKS`, with FFmpeg at 4 threads and one Chrome. A full `npm test` takes the shared test lock other sessions use.
- **The house style.** The narrator briefs follow the `writing` skill. The style check holds sentences to 60 words.
- **No outside source is named** in code, docs, the CHANGELOG, commits or PRs. No asset of the reference is copied.
- **Release.** Each slice bumps `.claude-plugin/plugin.json` to the next free minor at its landing, and opens its CHANGELOG entry (`scripts/check-drift.mjs:25-28`).
- **Command line.** Use `/usr/bin/git` and `rtk proxy gh`. Tests build any token-shaped value at run time.

## Vertical slices, smallest first

Dependencies:
- Slice 1 comes first: the others need its chapter page and its report.
- Slices 2 and 3 both change the scene bodies in `scenes.ts`. They go one after the other, 2 then 3.
- Slices 4 and 5 need slice 1 only.

### 1. The stage · D1, D2, D4, D7 (grimoire's set), D8, D9, D11

- **One page per chapter** (`chapterHtml`):
  - the set, fixed, behind everything;
  - the field, with the camera's wrappers, one per move;
  - each scene as a beat at its place on the field, its body from `scenes.ts`;
  - the captions' strip and the speaker, fixed, outside the camera (D8);
  - the chapter's title beat, revealed word by word. There is none when the chapter opens with a `title` scene.
- **The director** (`stage.ts`): beats laid out on the field in reading order. Each move is a pan, a push or a pull of about 1.1 s. The beat left behind loses focus, and the beat reached gains it.
  - A move onto a diagram (`flow`, `bars`, `stats`, `html`) is a straight pan.
  - The camera is parked between moves (D2).
- **Diagrams still** (D4): one plain fade once the camera parks. No count-up: `bars` and `stats` show their values at once, and their slide and rise go.
- **Screens, flat for now:** `stills`, `clip` and `compare` fill the frame above the captions' strip, with no window. `stills` shows a then b with a cut. `compare` plays A then B. The lead-in, the wipe and the cursor come in slice 3.
- **Timing** (D9): a move opens each beat after the chapter's first, the voice starts at about 0.9 s, and the title beat lasts about 1.6 s. `layout` gives each scene its `settled` second.
- **The render, per chapter:**
  - one page, captured with today's frame plan;
  - the clips' slots read at each beat's parked time;
  - each clip overlaid in its beat's time window;
  - one segment per chapter, joined with no fade, and the voices laid per beat;
  - the MP4's chapters as today, each starting at its title beat.
- **The report** gains each scene's `settled` and `parts`, in seconds of the video.
- **Grimoire's light set** (D7): `GRIMOIRE_LOOK` becomes the calm light look. The set is drawn in CSS from the look's tokens.
- **`reel serve`:** a card's `at` is its scene's `settled` when the report has it, else its `start`. The page's `cardMoment` is unchanged until slice 4.
- **The reference reel** (`tools/reel/reference.json`) renders as a stage, so the stored reference is replaced once (the engine's id changes).
- **Tests:**
  - the director, as a pure function:
    - beats in reading order;
    - a straight pan onto a diagram;
    - one wrapper per move;
    - no move before a chapter's first beat;
  - `layout`: moves, title beats and `settled`, with and without a voice;
  - a chapter's page:
    - no `http:` or `https:` URL;
    - every animation finite;
    - no count-up on a diagram;
    - no window chrome around a screen;
  - a full render (`SERIAL`):
    - the duration and the chapters read back with `ffprobe`;
    - `settled` and `parts` in the report;
    - the share of frames drawn under a bound the fixture sets;
    - no network request;
  - the reference check against the new reference.
- **Demo:** the spike's video in rendered as a stage. Report its render time and its share of frames drawn against today's 111 s. The owner watches it and tunes the constants.
- **Builds:** reach R1, R2, R3, R8 (the card's moment), R11, R12, R15, R16, R17, R19, R20, R21, R22, R25.

### 2. Words that move · D3, D6

- **Headings** reveal word by word, each word rising out of a blur. The `*word*` takes the accent colour.
- **List items** (`points`, `status` rows, the `ask`'s items, a `decision`'s reasons) appear at the start of the line's sentences, item *i* at sentence *i*. The rest keep today's stagger. The times are the `parts` the captions use.
- **A decision:** its question, then a focus pull to the choice, the reasons on the voice, the rejected options struck one by one, and the pill last.
- **`prompt`** on a `title` scene (`types.ts`, checked as a non-empty string). Its text is typed live, one character at a time at a steady pace, capped so it ends within 2.5 s. The line then lifts into the title.
- **`reel facts in`** fills `prompt` with the prototype's intent on the summary chapter's title scene (`src/reel/facts-in.ts:669`).
- **The narrator briefs** (`skills/factory/narrate.md`, `skills/orchestrate/narrate.md`) gain one rule: the `*word*` goes on what was done or why.
- **Tests:**
  - a heading's words, with the accent on the marked word;
  - items timed on sentences, with fewer sentences than items too;
  - `prompt` refused when empty, and `reel narrated` refusing a changed `prompt`;
  - `facts in` writing the intent as `prompt`;
  - a typed prompt's last character before its cap.
- **Demo:** video in's opening and decisions, from the fixture prototype (`tools/reel/tests/fixtures/prototypes/2026-12-06-export`).
- **Builds:** reach R4, R7, R13, R14, R18, R24.

### 3. Screens full frame · D5, D11

- **The lead-in:** the beat's heading reveals on the set. The camera pushes into the screen, and the heading shrinks into a small label in a top corner ("After · Checkout", "New", "B").
- **Before, then after, in place:** the before fills the frame, then a wipe reveals the after where it was. A and B in video in work the same way.
- **The cursor:** the page compares the two pictures on a canvas before any frame is drawn, and the box around the differing pixels is its target. The cursor moves there after the wipe and rings it.
  - No cursor when the sizes differ, when more than half the picture differs, when there is no before, or when the page pans. The report's `ring` says which.
- **A clip right after its `stills`** in the same chapter takes the after's frame exactly.
- **`compare`** plays A full frame, then B full frame, and lasts both clips.
- **The reference** gains a before and an after of the same size, so the ring is pinned (`REFERENCE_STILL_SIZES`, `src/reel/check.ts:40`).
- **Tests:**
  - a render of two made-up PNGs that differ in one rectangle: the report's `ring` matches that rectangle within a few pixels;
  - no ring, with its reason, for each of the four cases;
  - a clip's slot equal to its still's frame;
  - `compare`'s length as the sum of its clips;
  - video out's screens chapter from the fixture Sigma recapture.
- **Demo:** video out's screens chapter, from the fixture recapture.
- **Builds:** reach R6, R23.

### 4. Explore on the review page · D10

- **The thumbnail sheet:** after the MP4, one FFmpeg call writes `<out>.thumbs.jpg`. It holds one picture every 2 s, 240 px wide, in a grid. Its layout goes in the report.
- **`reel serve`:** a reel's JSON carries the transcript, sentence by sentence from the report's `parts`, and the sheet's layout. Without `parts`, each scene's `say` stands at its `start`.
- **The page:**
  - **a timeline** with chapter marks, the chapter playing lit, and a picture of the moment under the pointer, cut from the sheet with CSS;
  - **the transcript** beside the video, the sentence being said lit, and a click seeking to it;
  - **keys:** Space, ← → (5 s), `[` `]` (chapters), `N` (the note box). Keys do nothing while the note box has focus;
  - **a link per chapter:** `/reel/<id>#<chapter id>` opens the page paused at that chapter. An unknown chapter opens at the start and says so;
  - **cards seek to `settled`.** `cardMoment` goes.
- **Tests:**
  - the timeline's and the transcript's markup, escaped;
  - the keys' map, and no key acting while the note box has focus;
  - a chapter link resolving to its start;
  - an old reel with no sheet and no `parts`;
  - the server's JSON with the transcript and the sheet.
- **Demo:** in the built-in browser, open a reel, hover the timeline, click a sentence, press `]`, then open a chapter's link in a new tab.
- **Builds:** reach R9, R10 (and R8, R25 again, which slice 1 began).

### 5. A company's set · D7 (the company's half)

- **The set from a look's tokens** (`look.ts`): the field from `bg`, the light from the accent and two tones, the glass from `panel`. A light design system gives a light set, and a dark one a dark set. No new token.
- **The render report** names the set's source and any fallback, as it names the look's today.
- **Tests:**
  - the set derived from the light, the dark and the grey fixture catalogs;
  - a render in the dark look whose field reads dark.
- **Demo:** one reel in the light and the dark fixture looks (`tools/reel/tests/fixtures/looks/`).
- **Builds:** reach R5 (and R19, R20 again, which slice 1 began).

## The delta, by slice

Each `change` entry of the reach carries the first slice that changes it. A later slice that also changes it is listed beside it.

| Slice | Reach entries |
| --- | --- |
| 1 | R1 `scenes.ts` (also 2, 3), R2 `timing.ts` (also 2), R3 `cli.ts#render` (also 3, 4), R8 `serve.ts` (also 4), R11 `reference.json` (also 3), R12 `reel.mjs` (every slice), R15 `scenes.test`, R16 `timing.test`, R17 `render.test`, R19 `look.test` (also 5), R20 `look-render.test` (also 5), R21 `check.test` (also 3), R22 `check-render.test` (also 3), R25 `serve.test` (also 4) |
| 2 | R4 `types.ts`, R7 `facts-in.ts`, R13 and R14 the narrator briefs, R18 `storyboard.test`, R24 `facts-in.test` |
| 3 | R6 `check.ts`, R23 `video-out-render.test` |
| 4 | R9 `review.js`, R10 `review.css` |
| 5 | R5 `look.ts` |

No data change, and no architecture change.

## After v1

- **Music:** a track the owner supplies (`videos.music`), lowered under the voice.
- **Parallel capture,** if render time hurts: two Chromes measured 1.7 times faster.
- **Video out typing an intent:** the run folder would need to record the factory's intent.
- **An overview** of a reel's chapters as one field, at its opening.
