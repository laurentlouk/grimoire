# Styled reels: a stage the camera moves across, and a reel easy to explore: design

**Status:** approved 2026-12-06. Roasted with the owner: two questions answered (Q1, Q3), four messages (M1 to M4), and Q4 left to me. Approving the spec approved the light set (D7), whose question went unanswered.

**Prototype:** `.grimoire/prototypes/styled-reels/` in this session's worktree, uncommitted. `make.mjs` writes three storyboards that main's engine renders as they are. `bench-parallel.mjs` times parallel capture.

**Builds on:** `docs/specs/2026-12-05-dark-factory-videos-design.md` (D1, D2, D14, D15, D16). Nothing here changes how a reel's facts are found or who writes its words.

**Building waits:** PR #188 (0.76.0) changes `src/reel/check.ts`, `src/reel/chrome.ts` and `tools/reel/reel.mjs`, and is not merged. The owner gives the go.

## Problem

Video in and video out work, but they look like slides:

- **Every scene is its own page.** FFmpeg fades each one in from black over 0.12 s and out over 0.16 s (`src/reel/cli.ts:398`). Nothing carries from one scene to the next.
- **Screens sit small in a dark frame.** A before and after share the width, 540 px high (`src/reel/scenes.ts:149-153`). A clip gets a 920 px slot beside its notes (`:146`).
- **Every element moves the same way.** Text rises, a diagram's rows slide in, numbers count up. Nothing marks what was done or why.
- **The review page plays a reel, but exploring it is slow.** A strip of numbered chapter buttons, cards that seek, notes (`tools/reel/site/review.js`). No timeline to scan, no transcript, no keys, no link to a moment.

The owner shared a reference launch video and asked for its look. It takes "a cool vibe overall" from it, but the screens are shown full frame "to maximize visibility and understanding".

## Goals

- **One continuous space per chapter.** The camera moves between beats: pan, push, pull. The next beat is already in the frame.
- **Motion where it means something.** The words that say what was done and why move: word-by-word headings, a key word in the accent colour, focus pulls. Diagrams and charts stay still and plain *(owner)*.
- **Screens full frame.** Readable, with no window frame, and a cursor pointing at what changed *(owner, Q3)*.
- **A calm set.** A soft light field, white glass, one accent, a lot of space. A company's design system sets its own set.
- **Still only the words cost tokens.** The stage is derived from the storyboard's data. A render runs with no model, as today.
- **A reel you can scan.** A timeline with pictures, a transcript that follows, keys, and links to a chapter.

## Non-goals

- **A camera that never stops.** It parks between moves *(owner, Q1)*.
- **Floating, tilted screen cards, and window frames around screens** *(owner, Q3, "no inner window")*.
- **Anything taken from the reference but its principles.** No asset, image, photograph, sound or name. The set is drawn in CSS.
- **Music.** The reels are narrated. A track would need a licence grimoire cannot ship. See "Questions still owned".
- **Today's slides kept as a style.** The stage replaces them (D6).
- **Parallel capture.** At the share of frames a parked camera draws, one Chrome is enough (D2).
- **The review page's own look.** It stays as it is. Only what it can do changes.

## Decisions

Owner decisions are marked *(owner, Qn)* or *(owner, Mn)* for a message. The rest were answered from the code and the prototype, and are listed in "Self-answered questions" for veto.

**D1. A chapter is one page: a stage the camera moves across.** Between chapters, a cut onto the chapter's title.
- Each chapter renders as one page. Its scenes are beats laid out on a field.
- The camera is a transform on the field. Moving between beats pans, pushes or pulls. The beat it leaves loses focus (blur and fade), and the beat it reaches comes into focus.
- A chapter opens on its title, revealed word by word on the set, then the camera pushes into the first beat. A chapter that opens with a `title` scene has no separate title beat.
- Between chapters the video cuts. The reference cuts twice in a minute; a reel of nine chapters cuts about every 23 s.
- Each chapter is one segment. FFmpeg joins the segments, lays the voices and writes the chapters into the MP4, as today. The fade to black goes.
- The frame plan does not change. Each move is its own short CSS animation on its own wrapper element, so `framePlan` (`src/reel/timing.ts:76`) sees the moves only, and a parked camera's frames are held.
- Rejected:
  - **Scene pages joined by transition segments.** The end of one page and the start of the next would have to match pixel for pixel at every seam.
  - **FFmpeg cross-fades and slides between today's scenes** (`xfade`). Still a slideshow, not a space.

**D2. The camera parks between moves.** *(owner, Q1)*
- A move lasts about 1.1 s. While the camera is parked, only the beat's own reveals, the cursor and the captions animate.
- **Measured** on main's engine, 8.5 s at 1920 × 1080, 30 fps. The machine's load was 7 to 9 on 10 cores.

  | Storyboard | Frames drawn | Capture | Total | Per drawn frame |
  | --- | --- | --- | --- | --- |
  | Today: `points` then `stills` | 67 of 256 (26%) | 4.3 s | 6.5 s | 64 ms |
  | A move, with dense reveals, typing and a cursor | 224 of 255 (88%) | 15.0–17.5 s | 17.3–19.8 s | 67–78 ms |
  | A camera that never stops | 255 of 255 (100%) | 16.7 s | 19.1 s | 65 ms |

- The cost is the share of frames drawn. Blur and glass add up to about 20% a frame. Encoding cost the same, 2.2 s, in all three.
- **For a 3:30 reel** (the spike's video in: 6,297 frames, 967 drawn, 111 s in all): a parked camera draws about 20 to 35% of the frames. The estimate is 2.5 to 3.5 min, against about 2 min today. A camera that never stops would take about 7.7 min.
  - The 20 to 35% is an estimate from the beats' lengths, not a measurement. Slice 1's demo measures it on the real video in.
- Rejected:
  - **A camera that always drifts.** Every frame drawn.
  - **Two or four Chromes capturing in parallel.** Measured: 62 ms a frame with one Chrome, 37 ms with two, 31 ms with four. Pages in one Chrome do not work: a background tab never fires `requestAnimationFrame`. It is not needed at this share. It stays an option if render time hurts later.

**D3. The words carry the motion: what was done, and why.** *(owner, M1)*
- **Headings** reveal word by word, each word rising out of a blur. The word the narrator marks with `*word*` takes the accent colour. That mark already exists (`skills/factory/narrate.md:65`, `skills/orchestrate/narrate.md:55`).
- **A list's items** (points, status rows, the ask's items, a decision's reasons) appear as the voice reaches them. Item *i* appears at the start of sentence *i* of the line. When the line has fewer sentences than items, the remaining items keep today's stagger. The sentences' times are the ones the captions already use: Kokoro's sidecar, or the reading pace when silent (`src/reel/timing.ts:35-45`).
- **A decision** opens on its question. Then focus pulls to the choice, its reasons follow the voice, and the rejected options are struck one by one. A one-way door's pill pops last.
- **The opening of video in** types the intent live into a prompt line, character by character. The line then lifts and becomes the title (D6).
- The narrator's briefs gain one rule: put the `*word*` on what was done or why.

**D4. Diagrams and charts are flat, straight and still.** *(owner, M1)*
- The scene kinds `flow`, `bars`, `stats` and `html` are diagrams and charts.
- The camera arrives square on them and parks. The beat then fades in once, plainly.
- No tilt, glass, blur, word-by-word reveal or count-up. Bars are drawn at their length, and numbers show their value.
- The camera's move onto a diagram is a straight pan, never a push or a tilt.

**D5. Screens fill the frame, with no window around them, and a cursor shows what changed.** *(owner, Q3, M2, M3)*
- **Screens:** the kinds `stills`, `clip` and `compare`, from Sigma, the simulator or a walk.
- **Full frame.** A screen takes the whole frame above the captions' strip, as large as its proportions allow, on the set's colour. With captions off, it takes the whole frame. A phone's portrait screen takes the full height, centred.
- **No window.** No title bar, no dots, no tab. Only the picture, with rounded corners and a soft shadow.
- **The heading leads in.** The beat's heading reveals on the set. Then the camera pushes into the screen, and the heading shrinks into a small label in a top corner: "After · Checkout".
- **Before, then after, in place.** The before fills the frame. A wipe sweeps across and reveals the after where the before was. Video in's A and B work the same way: A, a wipe, then B.
- **The cursor.** After the wipe, a cursor moves to the region that differs and rings it.
  - The region is found in the page, before any frame is drawn: the two pictures are compared pixel by pixel on a canvas, and the box around the differing pixels is the target.
  - No cursor when:
    - the two pictures differ in size;
    - more than half the picture differs (the label says the whole screen changed);
    - there is no before (a new state: the label says "New");
    - the page is taller than three times its width and pans (`STILLS_PAN_RATIO`);
    - *amended 2026-12-07, from #207's review:* the scene holds two different screens, not one before and after. Video in shows a prototype's screens two to a scene, so it marks them `ring: false`. They still wipe, and a clip after them gets its own beat, since it need not be the second screen's.
- **A clip** plays in the screen's frame while the camera is parked. FFmpeg overlays it as today, at the slot's place read when the camera has parked.
  - A clip right after a `stills` scene in the same chapter takes the after's frame exactly, so the still turns into motion in place.
  - `compare` plays A full frame, then B full frame, one after the other. The scene lasts both clips.
- **A tall page** pans from top to bottom, full width, as today.
- Rejected:
  - **Tilted glass cards** (the prototype's). Harder to read, and a before and after are hard to compare at an angle.
  - **Before and after side by side.** Each picture gets half the width.

**D6. The storyboard gains one optional data field; the engine stages everything else.**
- `prompt` on a `title` scene: the text typed live in the opening (D3). `reel facts in` fills it with the prototype's intent (`src/reel/facts-in.ts:416`). Video out has none: its run folder does not record an intent (`run.json` holds `project`, not the spec).
- Every move, layout and reveal is derived from the scenes' kinds and order, by rules in the engine. Rendering the same storyboard twice gives the same video. Measured: two renders of the prototype match, with a mean SSIM of 1.00000 and a minimum of 0.99998.
- The narrator still writes words only. `reel narrated` treats `prompt` as data, as it does every field but `say`, `heading`, `sub`, `label` and `points` (`src/reel/narrated.ts:13`, `:83`).
- **No style switch.** The stage replaces today's slides. A storyboard written before this design renders as a stage, with no change to it.
- Rejected:
  - **A camera field per scene, written by the narrator.** The model would stage the video, and a re-render could differ.
  - **Keep the slides as `videos.style`.** Two looks to pin, test and keep in step, for no use the owner named.

**D7. Grimoire's own look becomes a calm light set. A company's look gives its own set.**
- **Grimoire's set:** a warm off-white field, with soft light tinted by the accent and two tones, white glass, dark ink, and the system fonts. Grimoire's red is the one accent, darkened as needed to read on white.
- **A company's set** is derived from the same tokens D14 already reads (`src/reel/look.ts:1-20`): the field from `bg`, the light from the accent and two tones, the glass from `panel`. A light design system gives a light set, and a dark one a dark set. No new token.
- Glass is `panel` at partial opacity with a backdrop blur. All of it is CSS that headless Chrome draws (prototype, D2). Nothing is fetched.
- Settled from the owner's words ("a cool vibe overall", from the reference) and the light prototype they saw, where they objected only to the window. Q2 itself went unanswered; the owner approved it with the spec.
- Rejected: **keeping grimoire's set dark.** Further from what the owner asked for.

**D8. Captions and the speaker stay, fixed to the screen, outside the camera.**
- A glass strip at the bottom holds the persona's colour, name and role, and the caption. It does not move with the camera.
- Captions fade by sentence, as today. They are not revealed word by word: that would compete with the heading.
- Screens fit above the strip (D5).

**D9. Timing: moves open the beats, and the report says when each beat settles.**
- Each beat after a chapter's first opens with its move, about 1.1 s. Its voice starts at about 0.9 s, as the camera settles. Today it starts at 0.45 s (`VOICE_AT`).
- A chapter's title beat lasts about 1.6 s, with no voice.
- A screen beat adds the push-in, about 0.9 s, before its clip starts (`CLIP_AT`).
- The exact constants are tuned on slice 1's demo.
- **The render report gains, per scene:**
  - `settled`: the second at which the camera has parked and the heading is in;
  - `parts`: its sentences with their start and end in the video.
- A chapter starts at its title beat, so a seek to a chapter lands on its title.

**D10. The review page becomes easy to explore.** *(owner, M4: "do as you think is best for a demo show")*
- **A timeline** replaces the strip of numbered buttons. It holds chapter marks, the chapter playing is lit, and hovering shows a picture of that moment.
  - The render writes a thumbnail sheet beside the MP4: one picture every 2 s, 240 px wide, in a single JPEG (`<out>.thumbs.jpg`), with its layout in the report. That is one FFmpeg call on the finished video.
- **A transcript** beside the video, sentence by sentence from the report's `parts`. The sentence being said is lit, and a click seeks to it.
- **Keys:** Space plays or pauses, ← → move 5 s, `[` `]` go to the previous or next chapter, `N` focuses the note box. Keys do nothing while the note box has focus.
- **A link per chapter:** `/reel/<id>#<chapter id>` opens the page paused at that chapter. A session can point the owner at a moment with it.
- **Cards seek to the scene's `settled` moment** instead of today's 0.8 s past its start (`tools/reel/site/review.js:23`).
- **The MP4 keeps its chapters** for players outside the page (`src/reel/timing.ts:111`).
- Rejected:
  - **A second, interactive player instead of the MP4.** The MP4 is the record, and a player that rebuilt the scenes would differ from it.

**D11. The pinned tools cover the stage.**
- The reference reel (`tools/reel/reference.json`, D16) is rendered as a stage. It holds every scene kind, a move, a focus pull, glass, and a screen's wipe and ring. Its before and after are the same size, so the ring is drawn (`REFERENCE_STILL_SIZES`, `src/reel/check.ts:40`).
- The engine's id changes with the built engine (`src/reel/check.ts:102`), so the reference is stored again once.
- The SSIM floor of 0.98 holds: two renders of the prototype differ by less than 0.00002.

## Vertical slices

Smallest first. Each ends in something the owner can watch or use.

1. **S1. The stage.** A chapter is one page, with the camera parked between moves, focus pulls on the moves, and chapter title beats with cuts between chapters (D1, D2). Grimoire's light set (D7, grimoire's half), and diagrams still (D4). The captions' strip (D8). Screens and clips are shown full frame and flat, with no lead-in, wipe or cursor yet. The report gains `settled` and `parts` (D9). The reference is pinned again (D11).
   - *Demo:* the spike's video in rendered as a stage, with its render time and share of frames drawn against today's 111 s.
2. **S2. Words that move.** Word-by-word headings with the accent word, list items on the voice's sentences, the decision's focus pull and struck options, the typed intent that opens video in (`prompt`), and the narrators' rule (D3, D6).
   - *Demo:* video in's decisions, from the fixture prototype.
3. **S3. Screens full frame.** The heading's lead-in and label, the wipe from before to after, the cursor's ring, a clip in its still's frame, and `compare` as A then B (D5). The reference gains a same-size before and after (D11).
   - *Demo:* video out's screens chapter, from the fixture Sigma recapture.
4. **S4. Explore on the review page.** The timeline with its thumbnail sheet, the transcript, the keys, the chapter links, and cards that seek to `settled` (D10).
   - *Demo:* open a reel, hover the timeline, click a sentence, press `]`, then open a chapter's link in a new tab.
5. **S5. A company's set.** The set, the glass and the faces from a design system, light or dark (D7, the company's half).
   - *Demo:* one reel in the light and the dark fixture looks (`tools/reel/tests/fixtures/looks/`).

S2 to S5 each need S1. S2 and S3 both change the scene templates.

## Edge cases and failure modes

- **A before and an after of different sizes.** The wipe still runs. No cursor, since the pixels cannot be compared.
- **Everything changed** (more than half the picture). No ring. The label says the whole screen changed.
- **A new state** (no before). The after only, labelled "New", with no wipe and no cursor.
- **A missing picture.** An empty frame that says why, as today.
- **A tall page** that pans. Full width, panned, with no cursor.
- **A clip longer than the line.** The beat lasts as long as the clip, as today (`sceneSeconds`).
- **A chapter of many screens.** Its page carries every picture, as data, up to 16 MB each, as today. Facts already cap the screens: at most six shown in video out (`SIGMA_SHOTS`).
- **A long chapter.** One wrapper element per move, nested. Dozens are fine.
- **No voice** (no Kokoro). The sentences' reading-pace times drive the reveals and the transcript, as they drive the captions today.
- **Captions off.** Screens take the whole frame, and the transcript still works from the report.
- **A storyboard from before this design.** It renders as a stage. It has no `prompt`, so the opening reveals its title without typing.
- **A reel rendered before S4.** No thumbnail sheet and no `parts`. The timeline shows marks without pictures, and the transcript shows each scene's `say` at its start.
- **A link to a chapter that no longer exists.** The page opens at the start and says so.
- **The keys while typing a note.** They go to the note.
- **The shared machine.** Renders still wait on `REEL_WAIT_LOCKS`, with FFmpeg at 4 threads and one Chrome. A reel draws more frames than today, so it holds the machine longer: about 1.3 to 1.8 times today's render.
- **Disk.** A drawn frame of the light set is about 122 KB (measured). At 35% of a 3:30 reel, that is about 270 MB of temporary frames, removed after the render, as today.

## Questions still owned by the owner

- **Music.** None in v1. Later, a track the owner supplies (`videos.music`), lowered under the voice. Grimoire ships none.
- **The constants** (move length, title beat, push-in). They are tuned on S1's demo, which the owner watches.
- **Parallel capture.** Only if render time becomes a problem (D2 has the numbers).
- **When to build.** After PR #188 merges, on the owner's go.

## Data model and architecture delta

**Delta:** `docs/specs/2026-12-06-styled-reels.delta.json`.

- **No data change.** The design adds a JSON field (`prompt`), report fields (`settled`, `parts`, the thumbnail sheet's layout) and a file beside the MP4. None is a table, column or key the code graph models.
- **No architecture change.** The `reel` component's note stays true (`docs/architecture/grimoire.architecture.json`): it renders a storyboard with no model, and `reel serve` writes nothing but notes.
- **No user flows change.** Grimoire keeps no user flows map.
- **Reach:** 36 entries: 25 changed by a slice and 11 unaffected, listed under "Reach checked". `graph.mjs changes --delta <file> --base origin/main` reports every change pending and every unaffected entry as planned. The local `main` ref is behind origin, so the check names its base.

## Sources consulted

- **The owner's brief:** the background and task given to this session, and `.grimoire/brainstorm/video-style-reference.md` in the main checkout: the reference's principles, the mapping onto the engine, the cost trade-off, and the explore candidates.
- **The reference** itself and its frame sheet, for principles only.
- **Memory:** *build our own, don't adopt*, *built-in browser for visual checks*, *shared machine*, *git and gh without rtk*, *no token literals in tests*, *dark factory brainstorm*.
- **Docs:** `docs/specs/2026-12-05-dark-factory-videos-design.md` and its plan; `skills/factory/narrate.md`; `skills/orchestrate/narrate.md`; `docs/architecture/grimoire.architecture.json`; the side-session notes of the dark factory session.
- **Code read directly:**
  - `src/reel/types.ts` (the storyboard and its check);
  - `src/reel/scenes.ts` (the templates, the look's tokens, the page script);
  - `src/reel/timing.ts` (scene lengths, the frame plan, chapters);
  - `src/reel/cli.ts:240-472` (the render: capture, slots, assembly, the report);
  - `src/reel/chrome.ts` (the DevTools client);
  - `src/reel/narrated.ts` (words against data);
  - `src/reel/look.ts:1-40`, `src/reel/sigma-screens.ts:1-60` and `:528-529`, `src/reel/facts-in.ts:416` and `:602-614`, `src/reel/facts-out.ts:742` and `:772`;
  - `src/reel/serve.ts:1-80` and `:173-207`, `tools/reel/site/review.js`, `tools/reel/reference.json`, `src/reel/check.ts`;
  - `src/sigma/types.ts:49-93` and `src/sigma/recapture.ts:25-60` (element boxes exist per state, but no record of which element changed: hence the pixel comparison).
- **Measured:** the three prototype renders, a fourth at half size, a second render of the stage for determinism, and parallel capture with one, two and four Chromes. The spike's render reports gave today's baseline. The numbers are in D2.
- **Code graph:** `graph impact` on `sceneHtml`, `GRIMOIRE_LOOK`, `framePlan`, `chapterSpans`, `cardMoment` and `lookOfCatalog`, and a search of every tracked file for the reel's fades, its dark colour and the review page.

## Self-answered questions

| Question | Answer | Source |
| --- | --- | --- |
| A stage, or per-scene templates with richer transitions? | A stage per chapter (D1). Per-scene transitions need seams that match pixel for pixel. | `src/reel/cli.ts:350-374` (one page per scene, captured alone) |
| Does a parked camera keep the frame plan's saving? | Yes, if each move is its own animation. One animation over the whole chapter would count every frame as moving. | `src/reel/timing.ts:76-84` (spans of each animation) |
| Do glass, blur and 3D draw in the engine's headless Chrome? | Yes: rendered in the prototype, checked frame by frame. | prototype `out/stage.mp4` |
| Is the render still deterministic? | Yes: SSIM between two renders, mean 1.00000, min 0.99998. | prototype, `ffmpeg -lavfi ssim` |
| Would a smaller render be much faster? | No: half size saves about 15% a frame. The page still lays out at 1920 × 1080. | prototype `drift-draft` render |
| Parallel capture? | Not needed at a parked camera's share. Two Chromes: 1.7 times faster. Tabs in one Chrome do not work. | `bench-parallel.mjs` |
| Can a clip play inside a moving camera? | Not with FFmpeg's overlay at a fixed place. So a clip plays while the camera is parked. | `src/reel/cli.ts:390-397` |
| How does the cursor know what changed? | A pixel comparison of before and after in the page. Sigma's trees have element boxes, but the recapture does not say which element changed. | `src/sigma/types.ts:73`, `src/sigma/recapture.ts:28-41` |
| Does a new data field let the model stage the video? | No: `prompt` is data, filled by facts, and `reel narrated` refuses any change to it. | `src/reel/narrated.ts:13`, `:83` |
| Can video out type an intent? | No: its run folder records the tracker project, not the spec or the intent. | `tools/reel/tests/fixtures/runs/*/run.json`, `src/reel/facts-out.ts:772` |
| Is an accent mark already in the words? | Yes: `*word*`, at most once per heading. | `src/reel/scenes.ts:64`, both `narrate.md` briefs |
| Where do the sentence times come from? | Kokoro's sidecar, or the reading pace when silent: what the captions use today. | `src/reel/timing.ts:35-45`, `src/reel/voice.ts` |
| Does the review page need a new server route? | No: the sheet is a JPEG in the reel's folder, which `reel serve` already serves, and the transcript comes with the reel's JSON. | `src/reel/serve.ts:18`, `:52` |
| Keep the slides as a style? | No (D6). | the owner's brief; D16 pins one reference |
| A new config key? | No: no style switch, and the set is derived from the existing look. | `workflows/README.md:660`, `:709-725` |
| Does the architecture diagram change? | No: the `reel` component's note stays true. | `docs/architecture/grimoire.architecture.json` |
| Does this spec need a version bump? | No: it changes only `docs/`. The slices do. | `scripts/check-drift.mjs:25-28` |

## Docs drift fixed

None found on the paths this design reads. Checked against the code:

- the dark factory spec's D1, D2, D14, D15 and D16;
- the comments at the head of `src/reel/scenes.ts`, `timing.ts`, `serve.ts`, `look.ts` and `tools/reel/site/review.js`;
- both narrator briefs.

The review page's comment on the 0.12 s fade-in (`tools/reel/site/review.js:20-22`) is true today. S1 makes it false, and S4 replaces it.

## Reach checked

The sweep used `graph impact` on the definitions the design changes, and a search of every tracked file for the fades, the dark colour, `cardMoment` and the review page. Each hit was read. Each is an entry of the delta's `reach`.

**Changed by a slice:**
- `src/reel/scenes.ts`: the chapter page, the set, the beats, the templates' motion, and grimoire's light look (S1, S2, S3).
- `src/reel/timing.ts`: beat timing with moves, title beats, `settled`, and the reveals on sentences (S1, S2).
- `src/reel/cli.ts` (`render`): one page and one segment per chapter, slots read when parked, clips placed per beat, `settled`, `parts`, and the thumbnail sheet (S1, S3, S4).
- `src/reel/types.ts`: `prompt` on a title scene (S2).
- `src/reel/look.ts`: the set and the glass derived from a look's tokens (S5).
- `src/reel/check.ts`: a same-size before and after in the reference's pictures (S3).
- `src/reel/facts-in.ts`: `prompt` from the intent (S2).
- `src/reel/serve.ts`: the transcript and the sheet in a reel's JSON (S4).
- `tools/reel/site/review.js` and `review.css`: the timeline, the transcript, the keys and the links (S4).
- `tools/reel/reference.json`: rendered as a stage, with a move and a screen (S1, S3).
- `tools/reel/reel.mjs`: the built engine, in every slice.
- `skills/factory/narrate.md` and `skills/orchestrate/narrate.md`: the accent on what or why (S2).
- The tests: `scenes`, `timing`, `render`, `storyboard`, `look`, `look-render`, `check`, `check-render`, `video-out-render`, `facts-in` and `serve` (each with the slice that changes what it tests).

**Unaffected:**
- `src/reel/narrated.ts`: `prompt` is data by its rule already.
- `src/reel/chrome.ts`: one Chrome, the same calls. PR #188 changes it, which is why building waits.
- `src/reel/voice.ts`: the voices and their sidecars are unchanged.
- `src/reel/facts-out.ts`: video out's skeleton is unchanged; it has no intent to type.
- `src/reel/sigma-screens.ts`, `flows.ts` and `film.ts`: they write `stills`, `clip` and `compare` scenes as today; the stage reads them.
- `scripts/reel-verify.mjs`: it runs the reel tests, as before.
- `docs/architecture/grimoire.architecture.json`: the component's note stays true.
- `grimoire.config.example.json` and `workflows/README.md`: no new key.

**Out of scope:** nothing.

## Reference projects

None adopted. The engine and every pattern here are grimoire's own, per the project's rule. The owner's reference video gave principles only: one continuous space, moves as transitions, focus pulls, kinetic type with one accent, and a calm light set.
