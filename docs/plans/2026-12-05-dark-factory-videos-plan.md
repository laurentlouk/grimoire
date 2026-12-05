# The dark factory's videos: plan

**Spec:** [`docs/specs/2026-12-05-dark-factory-videos-design.md`](../specs/2026-12-05-dark-factory-videos-design.md), approved 2026-12-05 and amended in planning (D11, Q13).

**Delta:** [`docs/specs/2026-12-05-dark-factory-videos.delta.json`](../specs/2026-12-05-dark-factory-videos.delta.json). Every change and reach entry has its slice.

**Seams:** agreed with the owner on 2026-12-05.

**Spike:** `.grimoire/prototypes/reel/`, in the main checkout and uncommitted.

## Problem, in the owner's words

The owner's words, from the conversations of 3 to 5 December:

- The factory "must expose its proposals well before doing them, so it doesn't cost money and tokens for nothing" (3 December, translated from French).
- "Before tackling the AI Dark Factory, we should have the first video shown to the user so he can decide if he wants to do A or B … And to make sure that we launch the AI Dark Factory for a reason" (5 December).
- After a build, they want to know what was done and how, the changes from the initial plan, the difficulties and the impossibilities, and whether it had to stop (3 December).
- It must be cheap: "code bricks so nothing is regenerated with tokens each time" (3 December).

## Solution, in the owner's words

- **A prototype skill:** "a skill that we can trigger also by itself if we just want to have a prototype that replies to roast itself with all the knowledge that I would reply based on past conversation or on documentation … And if it doesn't know, then it does the recommendations" (5 December).
- **A video at the end:** "to resume what we have changed, what we have done, where was the difficulties, what went wrong, what went well … what we added" (5 December).
- **Our own engine:** "use instead HTML, CSS, which is super light … Just add some TypeScript" (4 December).
- **The company's look:** setup asks "if he wants to use any of the design systems to make the same sort of videos, so it looks like what the company does, so they can share it internally" (5 December).
- **Personas:** the owner is the CEO, and personas who act as employees explain the work and present the result (3 December).

## User stories

1. As the owner, I want a pitch video before any build, so that a no costs minutes instead of a build.
2. As the owner, I want two prototypes to choose from, A and B, so that the factory builds the direction I want.
3. As the owner, I want the factory to refuse to start until I pick, so that it never builds for no reason.
4. As the owner, I want every decision in the pitch to show its source, with the recommendations apart, so that I check the recommendations first.
5. As the owner, I want to run the prototype skill alone, so that I get a prototype and its decision log without a build.
6. As the owner, I want a report video after the build, so that I know what was done, what went well, what went wrong, what was hard and what was added.
7. As the owner, I want each item that went wrong shown with its cause, so that I can judge the run without reading logs.
8. As the owner, I want each screen the change reaches shown before and after, so that I review the product, not the code.
9. As the owner, I want to leave notes under each chapter, so that my notes become tasks.
10. As the owner, I want the videos in my company's look, so that I can share them internally.
11. As the owner, I want rendering again to cost no tokens, so that fixing a video costs nothing.
12. As a developer of a native iOS app, I want its flows filmed in the simulator, so that video out shows the real app moving.
13. As the owner, I want the tools checked after an update, so that a Chrome or FFmpeg update never quietly breaks a video.

## Seams

Agreed with the owner on 2026-12-05, highest first.

1. **The `reel` CLI and its built module, `tools/reel/reel.mjs`.** This is the seam for slices 1, 3, 4, 5, 8, 9 and 10, and for `reel facts in` in slice 7.
   - The tests run on hand-made fixtures: storyboards, run folders, recaps and Sigma captures.
   - Voices come from a fake voice environment: a stand-in Python script that writes silent wavs and their timings. No test needs Kokoro.
   - The tests that need Chrome or FFmpeg skip where either is missing. `npm run reel:verify` forbids skipping, as `sigma:verify` does, and runs on the owner's Mac.
2. **The loop engine, driven with stubbed agents.** This is the seam for slice 2.
   - `workflows/tests/support/script-harness.mjs` runs the engine.
   - `payloadOf(prompt, 'chunk')` reads the events of each journal flush, as `workflows/tests/harness-v06.test.mjs:339` does.
3. **The pick hooks, spawned with hook payloads on stdin.** This is the seam for slice 7.
   - It works as `hooks/scripts/guard.test.mjs` and `tools/sigma/tests/gate-hook.test.mjs` do.
   - Its payloads come from the probe in slice 7, kept as fixtures.
4. **Evals for the two new skills.** This is the seam for slices 6 and 7.
   - Each new skill has `skills/<name>/evals/evals.json`, with at least three cases and both trigger kinds. The drift check requires this (`scripts/check-drift.mjs:134-149`).

**Visual checks.** The review page and each slice's demo video are looked at in the built-in browser, never in Playwright.

**How grimoire shapes the code.**

- **Built from TypeScript.**
  - The sources live in `src/reel/`. `scripts/build-ts.mjs` builds `reel/cli.ts` into `tools/reel/reel.mjs`, a `node` target that imports Node built-ins only (`scripts/build-ts.mjs:553`).
  - The review page's browser files (`tools/reel/site/`) are static assets, copied as they are, like Sigma's `tools/sigma/site/`.
- **The spike is copied in, never imported.** Slice 1 copies `engine/types.ts`, `chrome.ts`, `scenes.ts` and `reel.ts` from the main checkout's `.grimoire/prototypes/reel/`. Each change from the spike is listed in that slice.
- **Tests.**
  - The tests are `tools/reel/tests/*.test.mjs` files, run against the built file.
  - `scripts/run-tests.mjs` gains `tools/reel/tests`. The test that renders with Chrome and FFmpeg joins its `SERIAL` set, because the machine is shared.
- **The shared machine.**
  - Every render first waits while any lock file named in `REEL_WAIT_LOCKS` is held: a colon-separated list from the owner's environment (spec, edge cases).
  - FFmpeg runs with `-threads 4`, and Kokoro with 4 threads.
  - A Sigma recapture waits for `/tmp/grimoire-sigma-gate.lock`.
- **The house style.** Skills, briefs and every text an agent reads follow the `writing` skill. The style check holds them to sentences of at most 60 words.
- **No outside source is named** in code, docs, the CHANGELOG, commits or PRs.
- **Release.** Every slice that changes the plugin bumps `.claude-plugin/plugin.json` and opens its CHANGELOG entry under that version (`scripts/check-drift.mjs:25-28`).
- **Command line.** Use `/usr/bin/git` and `rtk proxy gh`. Tests build any token-shaped value at run time.

## Vertical slices, smallest first

Dependencies:
- Slice 2 and slice 6 stand alone.
- Slice 3 needs slice 1, and slice 3's video out also reads slice 2's causes when they exist.
- Slices 4, 5 and 9 need slice 3.
- Slice 7 needs slices 1, 4 and 6.
- Slices 8 and 10 need slice 1.

### 1. The engine renders a storyboard · D1, D3, D4

- **`src/reel/`, from the spike:**
  - `types.ts`: the storyboard schema, with the spike's scene kinds;
  - `chrome.ts`: the DevTools client over Node's own WebSocket;
  - `scenes.ts`: the templates, with their tokens as CSS variables;
  - `timing.ts`: scene lengths from the voice, the holds and the clips, then the frame plan;
  - `voice.ts`: the batch protocol;
  - `cli.ts`: `render` and `walk`.
- **Changes from the spike:**
  - **No network.** The fonts link goes, and grimoire's look uses the system font stack (D14).
  - **Chrome.** It is looked up in this order:
    1. `REEL_CHROME`;
    2. the system paths;
    3. Sigma's Chromium under `<user cache>/grimoire/sigma-browsers` (or `GRIMOIRE_SIGMA_BROWSERS`), the same folder `src/sigma/deps.ts:46-49` uses.
    - It never downloads a browser.
  - **Voices.** They come from `kokoro-say.py --batch`, run with the voice environment's Python. The environment is cleaned as `mods/grimoire-voice/hooks/voice.ts:199` cleans it.
  - **The five personas** are the engine's defaults. A storyboard's own `personas` override them.
  - **A silent fallback.** A line with no voice renders silent with its caption.
  - **The render report,** `<out>.report.json`, names the silent lines, every fallback and the tools' versions.
  - **The output.** It is written under a temporary name and renamed at the end. Each render has its own work folder. The voices are cached in `<user cache>/grimoire/reel/voices`.
  - **The machine guard and the thread caps** above.
- **`mods/grimoire-voice/engine/kokoro-say.py --batch JOBS.json`:**
  - each job is `{ text, voice, speed, out }`;
  - it writes one wav per job, plus `<out>.json` with each sentence's start and end;
  - it skips a job whose two files exist;
  - it prints one JSON line per job;
  - it runs at 4 threads.
  - Its playback and queue modes are unchanged.
- **The build and the tests.**
  - `src/targets.json` gains `reel/cli.ts` → `tools/reel/reel.mjs` (`node`, executable).
  - `scripts/run-tests.mjs` gains `tools/reel/tests`. It also lists the hook tests by pattern (`hooks/scripts/*.test.mjs`), which matches the three it names today and picks up slice 7's tests.
  - `package.json` gains `reel:verify` (`scripts/reel-verify.mjs`, modelled on `scripts/sigma-verify.mjs`).
- **Docs.**
  - The `architecture` skill draws the `reel` component inside the plugin's boundary (A1).
- **Tests:**
  - a storyboard that breaks the schema is refused with the field's path;
  - the timing: a scene lasts as long as its line or its clip, and never less than its hold;
  - the frame plan: only frames inside an animation are captured, and holds repeat one frame;
  - every scene kind renders with no `http:` or `https:` URL in its page;
  - the batch protocol, against the fake voice environment;
  - the silent fallback;
  - a full render (Chrome and FFmpeg; `SERIAL`): the duration, the chapters read back with `ffprobe`, and no network request seen over the DevTools protocol;
  - `kokoro-say.py --batch` against the real environment, when one is installed.
- **Demo:** the spike's `reels/video-in.json`, rendered from the repository with voices.
- **Builds:** A1; reach R6, R7, R8, R22.

### 2. The journal records causes · D11 (the journal's half)

- **`workflows/orchestrate-loop.js`:**
  - `settle` (`:7843`, `:7871`) gains `reason` when its status is not a landed one. The reason is the text the engine already holds when it settles: the implementer's `concerns` or `summary`, the gating finding, the precheck's problems, or the harness error. Read each settle site to pick the one that applies there.
  - `fix` (`:5979`) gains `issues`: the gating findings' `issue` texts, at most five, each clipped to 160 characters.
  - `emit`'s clipping (`:3642-3650`) must leave both fields readable.
- The `dist/` build is regenerated with `npm run engine:build`.
- **Tests:** a new `workflows/tests/journal-causes.test.mjs`:
  - a BLOCKED task's `settle` carries its implementer's concerns;
  - a failing gate's `settle` carries the gate's failure;
  - a quality FAIL with seven findings gives a `fix` with five issues, each at most 160 characters;
  - a landed task's `settle` has no `reason`;
  - `scripts/live.mjs`, `render-logs.mjs` and `policy-counterfactual.mjs` still read the new journal (their existing tests, run against a fixture with the new fields).
- **Demo:** `/grimoire:logs` on a stubbed run shows each failure with its cause.
- **Builds:** reach R5.

### 3. Video out from a finished run · D2, D10, D11 (the times), D18

- **`reel facts out --run <run dir> [--recap <recap.json>] [--root <dir>]`** writes three files to `.grimoire/reels/<runId>-out/`:
  - `facts.json`;
  - `skeleton.json`: the storyboard, with every data field filled and the words empty;
  - `cards.json`.
- **What the facts step does:**
  - it classifies with D10's rules, as one pure function. Each item keeps its cause and the file it came from;
  - each task's start and end come from `runBill`'s dispatches (`impl:<task>`);
  - the bill: effective tokens against `maxCost`, and wall-clock against `preview.json`'s estimate;
  - the chapters follow D10, with at most eight items per scene. The cards hold them all;
  - with no journal causes (a run before slice 2) or no `result.json`, an item says what is missing.
- **`reel narrated <skeleton> <reel>`** refuses any change to a data field, a scene or the order, and prints each changed path.
- **The narrator's brief,** `skills/orchestrate/narrate.md`:
  - it writes only `say`, `heading`, `sub`, `label` and `points`, in the five personas' voices, in English;
  - it is dispatched once per video. A refusal sends it again with the paths that changed.
- **`scripts/economy/transcript.mjs`** keeps `lastAt` beside `firstAt`. **`scripts/economy/runs.mjs`** gives each dispatch `firstAt` and `lastAt`.
- **`skills/orchestrate/SKILL.md`,** under "Read the result back", after the recap: video out for a factory run, or when the user asks for it. The steps are `reel facts out`, the narrator, `reel narrated`, `reel render`, then the paths in the report.
- **Docs:** the `architecture` skill draws "skills → reel" (A3) and "reel → journal" (A4).
- **Tests:**
  - fixture run folders: a clean run; a run with a failed task, fix rounds, a replan and a halt; a run with unplanned changes and files outside the declared ones; a run before slice 2; a run with no `result.json`;
  - each folder's facts and skeleton are checked field by field;
  - `reel narrated` refuses an edited number, a dropped scene and a reordered chapter;
  - `economy.test.mjs`: `firstAt` and `lastAt` per dispatch;
  - the skeleton with placeholder words renders (Chrome and FFmpeg).
- **Demo:** video out of a real run on this machine, watched in the built-in browser.
- **Builds:** A3, A4; reach R11, R23, R24, R25.

### 4. The review page · D15

- **`reel serve [--root <dir>] [--port <n>]`** binds to 127.0.0.1 only. It:
  - lists `.grimoire/reels/*`;
  - plays a video by chapter, with each chapter's cards under it, and a click on a card seeks to its moment;
  - saves notes to `notes.json`, with one writer and an atomic rename;
  - records "keep" or "remove" for each added item.
- **The page's files** live in `tools/reel/site/`.
- **Docs:** the `architecture` skill draws "reel → knowledge" (A5).
- **Tests:**
  - the list, a reel's page with its chapters and cards, and a note saved to `notes.json`;
  - a request whose `Host` is not local is refused;
  - a path outside `.grimoire/reels` is refused;
  - two notes sent at once both land.
- **Demo:** watch slice 3's video out in the built-in browser, click a card, leave a note, and read it in `notes.json`.
- **Builds:** A5.

### 5. Sigma's screens in video out · D12 (video out's half)

- **`reel facts out --sigma <hub>`** reads `sigma recapture --since <base>` on the run branch's checkout. It waits for Sigma's gate lock first.
  - Each changed state in `recaptures/latest.json` becomes a side-by-side scene, from `<capture>/images/<hash>.png`.
  - A React Native story with motion adds its clip, from `<capture>/clips/<hash>.mp4`.
  - With no Sigma set up, or an app of kind `none`, the screens chapter says why.
- **`skills/sigma/SKILL.md`:** one line on the motion clips. This is the spec's docs-drift item.
- **Tests:**
  - a fixture capture, with a `latest.json`, small PNGs and one clip, gives the right scenes;
  - with no hub, and with an app of kind `none`, the chapter says why.
- **Demo:** a UI change's before and after, in video out.
- **Builds:** reach R13.

### 6. The prototype skill, run alone · D5, D6, D7

- **`skills/prototype/SKILL.md`, with its evals.** It holds:
  - the self-roast's ladder, and its sources;
  - the decision log;
  - the two builds;
  - the cap;
  - the stop when run alone.
- **`skills/prototype/decisions.schema.json`:** the decision log and `prototype.json`.
- **`scripts/prototype.mjs`:**
  - `check <dir>` validates the log. Every entry has a source. A recommendation carries a confidence and what was checked. The variant specs carry their marker.
  - `variants <dir>` picks the one to three decisions where B differs: lowest confidence first, one-way doors first. With no recommendation, it says there is no B.
- **The builds.**
  - The skill dispatches the repository's owning team agent twice, each in its own worktree, on `proto/<id>-a` and `proto/<id>-b`.
  - The brief is `skills/prototype/build.md`: fake data, stand-ins for outside services, a smoke check, and no tracker issues.
  - Each variant is built slice by slice. Before each slice, the skill compares the time and output tokens spent (the sum of the dispatch results' usage) with the cap. It stops once either is reached, and records how far the variant got.
- **Past conversations.** When `prototype.conversations` is on, a read-only `codebase-scout` searches this project's own session folders under `~/.claude/projects/`. Each answer cites the session and its date.
- **Config.**
  - `grimoire.config.example.json` gains `prototype` (`maxMinutes`: 60, `maxOutputTokens`: 500000, `conversations`: false).
  - `workflows/README.md` documents the key. Slice 8 adds `videos` to both files.
- **Docs:** `README.md` and `docs/site/map.json` list the skill. Slice 7 adds the factory skill to both.
- **Tests:**
  - `scripts/prototype.test.mjs`: `check` refuses an entry with no source, and a recommendation with no confidence;
  - `variants` picks the least sure, one-way doors first, and gives no B without a recommendation;
  - the skill's evals.
- **Demo:** `/grimoire:prototype` on a small intent, in a sandbox, leaves A, B and a sourced decision log.
- **Builds:** reach R9, R10, R14, R15.

### 7. Video in, the pick gate and the factory skill · D8, D9, D12 (video in's half), D15 (routing), D17

- **First, the probe.**
  - The owner adds a logging hook on `PreToolUse` `Workflow` and `PostToolUse` `AskUserQuestion` to a sandbox's `.claude/settings.local.json`. The guard refuses an agent's write there.
  - One launch and one question record both payloads, which become the hook tests' fixtures.
  - If either payload lacks what D9 reads, the fallback is a `UserPromptSubmit` hook that records a pick the owner types.
- **`hooks/scripts/pick-gate.mjs`** (PreToolUse, `Workflow`) and **`hooks/scripts/pick-record.mjs`** (PostToolUse, `AskUserQuestion`), as D9 describes. Both are registered in `hooks/hooks.json`.
- **`hooks/scripts/guard.mjs`:** a rule before the `enabled` switch (`:460`) refuses Write, Edit, MultiEdit and Bash writes to `docs/prototypes/*/pick.json`. That includes redirection, `tee`, `cp` and `mv`.
- **`scripts/harness-manifest.mjs`:** both hook scripts join `SURFACE`, and `.harness/manifest.json` is regenerated.
- **`reel facts in --prototype <dir> [--sigma <hub>]`:**
  - it reads `prototype.json`, `decisions.json`, and the two worktrees' Sigma boards, with the states each prototype reaches;
  - it writes the skeleton and the cards, with D8's chapters;
  - the bill is the median output tokens and minutes per finished task, from this machine's run journals, times the variant's slices.
- **`skills/factory/SKILL.md`, with its evals.** It holds:
  - D17's chain;
  - the pick question: header `Factory pick`, with the text naming `docs/prototypes/<id>`;
  - "neither", whose notes go back to the prototype skill;
  - the stop when the preview's estimate is more than 1.5 times video in's;
  - routing the notes (D15);
  - "video out for run `<runId>`".
- **`skills/orchestrate/SKILL.md`:** a launch by the factory after a recorded pick counts as the clear yes to execute.
- **Docs:**
  - `README.md` and `docs/site/map.json` list the factory skill.
  - The `architecture` skill draws `pick-gate` with its lines, and completes the boundary (A2, A6, A7, A8).
- **Tests:**
  - `hooks/scripts/pick-gate.test.mjs`:
    - a prototype spec with no pick is refused;
    - a pick of the other variant is refused;
    - a matching pick passes;
    - a spec outside `docs/prototypes` that carries the marker is caught;
    - an ordinary spec passes;
    - a malformed payload for a prototype spec is refused, so the gate fails closed;
  - `pick-record`:
    - writes only for a `Factory pick` question;
    - records "neither" with its notes;
    - ignores every other question;
  - `guard.test.mjs`: each way of writing `pick.json` is refused, with the guard on and with it off;
  - `reel facts in`, on a fixture prototype folder;
  - the factory skill's evals.
- **Demo:**
  - The factory refuses to launch before the pick.
  - After the owner picks B, it plans, files the issues and launches.
  - Video out plays on the review page.
- **Builds:** A2, A6, A7, A8; reach R1, R2, R3, R4.

### 8. The company's look and setup's questions · D3 (personas), D5 (the opt-in), D14, H8

- **`reel look --catalog <catalog.json>`:**
  - it maps the design system to the scene tokens by D14's rules;
  - it applies the contrast floor of 4.5:1;
  - it loads the faces with `@font-face` from the repository's font files;
  - the render report names every fallback.
- **`videos.look` and `videos.personas`** go in `grimoire.config.example.json` and `workflows/README.md`.
- **`skills/setup/SKILL.md`:**
  - the design source, Sigma or Figma, offered like the tracker;
  - the look, asked only once Sigma has built a board;
  - the opt-in for past conversations.
- **Tests:** fixture catalogs, each giving the expected tokens and report:
  - a dark app;
  - a light app;
  - an app with no saturated colour;
  - an app whose ink fails the contrast floor;
  - an app with a missing face.
- **Demo:** a video in the app's own colours and faces.
- **Builds:** reach R12.

### 9. Motion: native iOS and web walks · D13

- **`reel film ios --project <path> --scheme <name> --test <flow test> --device <name>`:**
  - `xcrun simctl io <device> recordVideo` starts;
  - `xcodebuild test -only-testing:<flow test>` replays the flow;
  - the recording stops, and the clip is trimmed and stored.
- **Web flows** use slice 1's `reel walk`, with a walk file per filmed flow.
- **`reel facts out`:**
  - the flows to film are those of the user-flows map (`docs/architecture/*.flows.json`) that the change reaches;
  - a flow with a test or a walk becomes a clip scene;
  - a flow with neither shows stills, and the report names the missing test.
- **`skills/to-plan/SKILL.md`:** for a native iOS repository, a UI-test task for each filmed flow that has none.
- **Tests:**
  - `reel film ios` with a fake `xcrun` and `xcodebuild` on `PATH`: recording starts before the test and stops after it, and the clip is stored;
  - the flows are chosen right on a fixture flows map.
- **Demo:** a native iOS flow, filmed in video out.
- **Builds:** reach R26.

### 10. Pinned tools · D16

- **`reel check`:**
  - it records the versions of Chrome, FFmpeg, Node and Kokoro (`installed.json`) in `<user cache>/grimoire/reel/tools.json`;
  - when one changes, it renders `tools/reel/reference.json` and compares its frames with the stored ones, using FFmpeg's `ssim` filter;
  - the first run stores the reference.
- **`reel render`** runs the version check first, which is cheap. The reference render runs only when a version changed. A failed check stops the render, and the report names the tool and the scenes.
- **Tests:**
  - fake binaries on `PATH`, each printing a version;
  - a changed version triggers the reference render and gives a verdict;
  - FFmpeg's SSIM line is parsed;
  - the first run stores the reference.
- **Demo:** a faked change of FFmpeg's version triggers the reference render and its verdict.

## The delta, by slice

| Slice | Delta changes | Reach |
| --- | --- | --- |
| 1 | A1 | R6, R7, R8, R22 |
| 2 | none | R5 |
| 3 | A3, A4 | R11, R23, R24, R25 |
| 4 | A5 | none |
| 5 | none | R13 |
| 6 | none | R9, R10, R14, R15 |
| 7 | A2, A6, A7, A8 | R1, R2, R3, R4 |
| 8 | none | R12 |
| 9 | none | R26 |
| 10 | none | none |

Some files change in more than one slice. Each reach entry carries the first slice to change it, and the slice text names the later ones:
- `grimoire.config.example.json` and `workflows/README.md`: slices 6 and 8;
- `README.md` and `docs/site/map.json`: slices 6 and 7;
- `skills/orchestrate/SKILL.md`: slices 3 and 7;
- `docs/architecture/grimoire.architecture.json`: slices 1, 3, 4 and 7.

No slice changes stored data. The delta lists none.

## After v1

These are not planned here:

- French (H13);
- outside engines (H10, H11, H12);
- themes A to G;
- drawing Sigma in the architecture diagram (the `architecture` skill).
