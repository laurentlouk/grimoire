# The dark factory's videos: prototype, pick, video in, video out: design

**Status:** approved 2026-12-05, roasted with the owner (12 questions) · amended 2026-12-05 in planning: each task's times come from the transcripts, since the engine has no clock (D11, Q13).

**Spike:** `.grimoire/prototypes/reel/` in the main checkout, uncommitted. Its engine is five files and 711 lines, with no npm package. It rendered video in (3:30, 11 scenes) and video out (4:08, 12 scenes) on 4 December. Any of its code a slice reuses is copied in by that slice.

**Scope:** theme H of the dark factory review page. In scope:
- **Asked for by the owner:** H1, H2, H3, H5, H6, H8, H9, H14, H15, H16, H17 and H18.
- **Confirmed in this roast:** H4 (Q1) and H7 (Q8).
- **Settled here:** H13, English only (Q2).
- **Out:** H10 and H12 are passed, and H11 is for later. Themes A to G are not part of this design.

## Problem

Grimoire builds unattended, but nobody sees what it will build before it spends the tokens, and the report after a run is a page of drift and counts. The owner wants to decide like a CEO: watch a short pitch, pick a direction, let the factory build, then watch a short report.

What exists today falls short of that:

- **No pitch before a build.** A roast asks the owner every question. Nothing answers them from what the owner has already decided.
- **No choice between directions.** A run builds the one design its spec holds.
- **Nothing stops a run on a design nobody approved.** The loop's launch checks are an agent's reading of the inputs (`workflows/briefs/index.md:10-18`), which the engine trusts (`workflows/orchestrate-loop.js:5076-5083`).
- **The journal lacks causes.** It records a reason for a replan and a halt. A failed task records only a status, and a fix round only a count (`workflows/orchestrate-loop.js:7843`, `:5979`).
- **No video at all.** The spike proved our own engine renders one from data, but it lives outside the repository.

## Goals

- **Video in:** before anything is built, one video pitches two prototypes, A and B. It gives every decision with its source, shows the recommendations apart, and asks for a pick.
- **The pick is a real gate.** A run on a prototype's spec does not start until the owner picks A or B, and no setting turns this off.
- **The prototype skill** answers the roast's questions itself, from the project's goals, docs, code and past decisions, and names the source of each answer. Where nothing settles a question, it recommends and marks the answer as a recommendation. It asks nothing while it runs.
- **Video out:** after the build, one video tells what was done and what changed on screen. It covers what went well and what went wrong (each with its cause), what was hard, what was added without a plan line, and the changes to the plan, the quality and the bill.
- **Only the words cost tokens.** The model writes the narration. Voices, scenes, capture and encoding run with no model, so rendering again is free.
- **Real pictures only:** Sigma's captures, the simulator, the site. No generated footage.
- **In the company's own look** when the owner wants it, from Sigma's design system.

## Non-goals (v1)

- **French or any language but English** (Q2).
- **A per-task token estimate.** "Under the estimate" compares the whole run with the preview's estimate and the cap (Q7).
- **Uploading a video anywhere.** Videos stay on the machine. The review page serves them locally.
- **Linux and Windows voices.** Kokoro comes from grimoire-voice, which is Mac only. Elsewhere, videos render silent with captions.
- **A conductor for themes A to G**: autopilot roast, one-way-door budgets, the production loop.
- **A new agent.** The narrator is a brief, and a persona is a voice and a frame (H5).

## The run, end to end

1. **`/grimoire:factory <intent>`** starts it (D17).
2. **Prototype.** The prototype skill roasts itself and writes the decision log, then builds A and B on throwaway branches, under a cap (D5, D6, D7).
3. **Screens.** Sigma captures what each prototype reaches (D12).
4. **Video in.** One video: what A and B share, a chapter for each, then side by side (D8).
5. **The pick.** The session asks A, B or neither. A hook records the answer. A second hook refuses the launch until a pick exists (D9).
6. **The factory.** On A or B: `to-plan`, `to-issues` and `orchestrate` on the picked spec. Neither sends the owner's notes back to step 2.
7. **Video out.** From the journal, the recap, Sigma's recapture and the cost (D10, D11).
8. **Review.** The owner watches on the local review page and leaves notes. Notes become tasks (D15).

## Decisions

Owner decisions are marked *(owner, Qn)*. The rest were answered from the docs, the code and the spike; they are listed in "Self-answered questions" for veto.

**D1. Our own engine: `tools/reel`, built from `src/reel/`.** *(owner, Q1)*
- It is a `node` target in `src/targets.json`, like Sigma's CLI. `scripts/build-ts.mjs` erases the types and refuses any import but `node:` built-ins (`scripts/build-ts.mjs:553`).
- It drives the system Chrome headless over the DevTools protocol, with Node's own WebSocket, as the spike's `engine/chrome.ts` does. `REEL_CHROME` names another binary. Without a system Chrome it uses Sigma's Chromium when Sigma installed it (`src/sigma/deps.ts:117-120`). It never downloads a browser.
- FFmpeg encodes, overlays the recorded clips, lays the voices and writes chapters, at `-threads 4`.
- Commands:
  - `reel render <reel.json> <out.mp4>`
  - `reel walk <walk.json> <out.mp4>`
  - `reel facts in|out …`
  - `reel narrated <skeleton> <reel>` (D2)
  - `reel serve` (D15)
  - `reel check` (D16)
- Tests go in `tools/reel/tests`, added to `scripts/run-tests.mjs:17`.
- Rejected:
  - **An outside engine.** One bills every company of more than three people. One is a beta that no script can drive. One is a young 0.x project with releases every day. The spike measured our engine against an open-source HTML engine on the same three scenes, under the same load: 11.7 s against 20.0 s.
  - **A native renderer.** It would rebuild what a browser already gives.

**D2. The storyboard is data, and only the words cost tokens.** *(H3)*
- `reel facts` writes `facts.json` and a skeleton `reel.json`. Every data field is filled from files: chapters, scene kinds and order, numbers, marks, sources, clips and images.
- The narrator writes only words: each scene's `say`, `heading`, `sub`, `label` and `points`. It is a dispatch with a brief, not a new agent.
- `reel narrated` checks that the narrator changed no data field, no scene and no order. A change is refused with its path, so no number in a video is invented.
- The spike's storyboard cost about 2k tokens. Rendering again after a fix costs none.
- Rejected: **the model writes the whole `reel.json`.** Nothing would stop it from rounding a number or dropping a failure.

**D3. English only: five personas, one voice each.** *(owner, Q2; H5, H13)*
- Ava (PO, af_heart), Iris (Designer, bf_emma), Marc (Architect, am_michael), Leo (Delivery lead, am_fenrir) and Nora (QA, af_bella), as in the spike.
- A persona is a voice, a colour and a frame. The whole narration is one pass.
- The names and voices are defaults that a project can change under `videos.personas`.
- Rejected:
  - **A language setting with French.** Kokoro has one French voice, so all five personas would share it.
  - **French by default.** Same reason.

**D4. Voices come from grimoire-voice's Kokoro, through one Kokoro script.**
- `mods/grimoire-voice/engine/kokoro-say.py` gains `--batch JOBS.json`. It writes one wav per line and a sidecar with each sentence's start and end, for the captions.
- Each line is cached by a hash of its voice, speed and text. It runs at 4 threads.
- The engine runs that script with the voice environment's Python (`GRIMOIRE_VOICE_HOME`, else `~/.claude/grimoire-voice`). The installed grimoire plugin is the whole repository (`.claude-plugin/marketplace.json`, `"source": "./"`), so the script is always beside the engine.
- Kokoro stays user-installed after the owner's yes, as the voice spec's D4 says. Without it a video renders silent with captions, and its report says why and points to `/talk setup`.
- Rejected: **the spike's own `say.py` in `tools/reel`.** That would mean two Kokoro scripts to keep in step, and a second place where grimoire imports Kokoro.

**D5. The prototype skill roasts itself, and every answer names its source.** *(H14; Q10)*
- `/grimoire:prototype <intent>` runs the roast's ladder with the owner's rung replaced. Each question is answered from the first source that settles it:
  1. the docs and the memory;
  2. the code, schemas, config and history;
  3. past decisions: the specs' decisions and owner-answered questions, crystallize reports, and past prototypes' picks and notes;
  4. past conversations, when setup turned them on;
  5. otherwise, a recommendation.
- **Past conversations are opt-in** *(owner, Q10)*. Setup asks once, and the default is off. Only this project's own Claude Code sessions under `~/.claude/projects/` count. They are read locally by a read-only scout, and each answer cites the session and its date.
- The decision log is `docs/prototypes/<id>/decisions.json`. Each entry holds:
  - `question`, `answer`, and the options with why each was rejected;
  - `source: { kind, ref }`, where `kind` is `doc`, `code`, `decision`, `memory`, `note`, `conversation` or `recommendation`, and `ref` is a `path:line`, a session and date, or what was checked;
  - for a recommendation, a `confidence` (low, medium or high);
  - `oneWay`: whether it is hard to undo;
  - `owner: true` when only the owner could answer it (a cost, a vendor, a priority).
- **Marking a recommendation:** its `source.kind` is `recommendation`, and it cites what was checked and found silent. Video in lists these apart, so the owner checks them first.
- It asks nothing while it runs. Run alone, it stops at A, B and the decision log: no video and no build.
- The skill runs in the session and sends the existing scouts. There is no new agent.
- Rejected: **asking the owner the top-rung questions.** That is today's roast.

**D6. A and B are runnable code on throwaway branches, and the factory rebuilds from the picked spec.** *(owner, Q3; H15)*
- Each variant is real code in the project's stack, on a local branch `proto/<id>-a` or `proto/<id>-b`. It is never merged, never pushed, and deleted only on the owner's yes.
- Each variant uses fake data and stand-ins for outside services. Both are built in parallel, each by the repository's owning team agent in its own worktree. They run on the fast policy with a smoke check only, with no review panel and no tracker issues.
- **Where A and B differ:** A takes every recommendation. B takes the runner-up option on the one to three recommendations with the lowest confidence, one-way doors first. They never differ on what a source settled.
- With no recommendation at all, there is no B: video in shows A alone, and the pick is A or neither.
- Each variant has a spec in the roast's format: `docs/prototypes/<id>/a-design.md` and `b-design.md`. Both carry the marker `<!-- grimoire:prototype <id> <variant> -->`.
- After the pick, `to-plan` starts from the picked variant's spec. The prototype's code is a reference, not the base.
- Rejected:
  - **Hardening the prototype in place.** The demo's shortcuts would stay in.
  - **Design-only prototypes.** The video would show mocks, and Sigma would have nothing to capture.

**D7. Each prototype runs under a cap of 60 minutes and 500k output tokens.** *(owner, Q12)*
- `prototype.maxMinutes` (60) and `prototype.maxOutputTokens` (500000) in `grimoire.config.json`. Together, A and B cost about 1M output tokens.
- The cap ends the build. Video in shows how far each variant got.
- Measured: on this machine, 10 loop runs finished a task for a median of about 163k output tokens and 31 minutes, review included.

**D8. Video in is one video, with a chapter for A and a chapter for B.** *(owner, Q4; H1)*
- Its chapters:
  1. a 45-second summary;
  2. the ask;
  3. what A and B share: the decisions sources settled;
  4. A: its screens and its recommendations;
  5. B: the same;
  6. A and B side by side, and what differs;
  7. the one-way doors, at most three, in red;
  8. the bill;
  9. your call.
- Recommendations carry their own mark and their own list, apart from sourced decisions.
- **The bill** gives:
  - the variant's slices;
  - an estimate of wall-clock time and output tokens: the median per task from this machine's run journals, times the slices;
  - the risks and what is out of scope.

**D9. The pick is enforced by two hooks with no switch, and holds only prototype-born specs.** *(owner, Q5, Q6; H15)*
- **The launch hook,** `hooks/scripts/pick-gate.mjs`, runs on `PreToolUse` for `Workflow`. It reads `tool_input.args.specPath` (orchestrate launches `Workflow({ scriptPath, args })`, `skills/orchestrate/SKILL.md:27`).
  - A spec is prototype-born when it sits in `docs/prototypes/<id>/` or carries the marker. For such a spec, the hook requires `docs/prototypes/<id>/pick.json` with `pick` equal to that spec's variant. If it is missing, the hook exits 2 and names the missing pick.
  - Any other spec passes at once. Specs from an interactive roast launch as today *(owner, Q6)*.
- **The pick hook,** `hooks/scripts/pick-record.mjs`, runs on `PostToolUse` for `AskUserQuestion`. It acts when the question's header is `Factory pick` and its text names `docs/prototypes/<id>`. It writes `pick.json` from the owner's answer in the tool's response: `{ schema: 1, prototype, pick: "a" | "b" | "neither", notes, at, via: "AskUserQuestion" }`.
- **Only that hook writes `pick.json`.** The guard refuses any Write, Edit or Bash write to `docs/prototypes/*/pick.json`. That rule runs before the guard's `enabled` switch (`hooks/scripts/guard.mjs:460`), so `guard.enabled: false` does not lift it.
- No config key turns either hook off. Both join the harness manifest's `SURFACE` (`scripts/harness-manifest.mjs:10`), so CI sees any edit to them.
- **Probe first.** The first task proves that both hook events carry what this design reads: `Workflow`'s `args`, and `AskUserQuestion`'s answers. If one does not, the fallback is a `UserPromptSubmit` hook that records a pick the owner types (`pick a`).
- **Neither:** the owner's notes go back to the prototype skill as sourced inputs (`note`, with the date). A new prototype folder (`<id>-2`) and a new video in follow.
- Rejected:
  - **The loop's index agent reads the pick.** A model's reading, which the engine would trust.
  - **Skill text only.** Nothing in code would refuse.
  - **Holding every run.** Every small fix would need a prototype first.

**D10. Video out is made from files, after the recap.** *(H2, H16)*
- **Inputs,** all already on disk after a run:
  - the run folder: `run.json`, `events/*.jsonl`, `landed.jsonl`, `preview.json` and `result.json` (`skills/orchestrate/SKILL.md:343-345`);
  - the recap, `.grimoire/changes/<runId>/recap.json` (`scripts/change-review.mjs`);
  - the cost in effective tokens, and each task's start and end, from the transcripts (`scripts/economy/runs.mjs` `runBill`, D11);
  - Sigma's recapture (D12).
- **The classification is a script's, never the model's:**
  - **Went well:** a task that landed on its first dispatch with no fix round, and a run under the preview's estimate and the cap.
  - **Went wrong:** a task that failed (with its reason), a fix round (with its issues), a replan or a halt (with its reason), and a precheck that failed (with its problems).
  - **Hard:** replans, two or more fix rounds on one task, blocked tasks, and halts. An unrunnable precheck counts as impossible.
  - **Added without a plan line:** the recap's `unplanned` and `kept-unplanned` items, and each file a task changed outside its declared files (`landed.jsonl`'s `files` against `declared`). The owner keeps or removes each one.
  - **Changes to the plan:** the recap's `built-differently`, `not-built`, `task-not-done` and `replanned`.
  - **Quality:** review verdict counts and classes, overturned findings, `advisoryNotes`, `needsAttention` and ungated repos.
  - **The bill:** effective tokens against `maxCost`, and wall-clock against the preview's estimate.
- Video out's chapters follow the page's table: what you got; see it run; what changed on screen; how it's built; changes to the plan; went well and went wrong; what was added; what was hard; quality; the bill and your call.

**D11. The journal records the missing causes, and the transcripts give each task's times.** *(owner, Q7; amended in planning, Q13)*
- `settle` gains `reason` when its status is not a landed one.
- `fix` gains `issues`: the gating findings' one-line `issue` texts, at most five, clipped to 160 characters.
- **Each task's start and end come from Claude Code's transcripts:** its implementer's first and last message. `scripts/economy/transcript.mjs` keeps a transcript's last time beside its first (`:53`). `runBill` gives each dispatch both times (`scripts/economy/runs.mjs:82-106`), and `attribute` maps a dispatch to its task (`:118`). `reel facts` reads them as it reads the cost.
- The engine cannot stamp them itself. A workflow script has no clock, because one would break resume (`src/workflows/runtime.d.ts:5`). The journal's `at` is the chunk's flush time (`workflows/orchestrate-loop.js:3598-3600`).
- The fields are additive. Every reader looks events up by type and reads the fields it knows, so it keeps working.
- Rejected:
  - **Use only what exists.** Many went-wrong items would show no cause.
  - **The narrator infers causes.** More tokens per video, and less certain.
  - **A time field on `dispatch` and `settle`** (the first version of this decision). The engine has no clock to fill it.

**D12. The screens come from Sigma.** *(H17, H8)*
- **Video in:** in each prototype's worktree, the factory runs `sigma capture` and `sigma build`. `sigma states --since <base>` lists the states the prototype reaches, which give the stills. React Native stories with motion give their clips.
- **Video out:** `sigma recapture --since <base>` on the run branch writes `<capture>/recaptures/latest.json`, with before and after per changed state. Those images make the side-by-side scenes, and motion clips play where a story has them.
- **When Sigma has nothing:** if Sigma is not set up, or the app's kind is `none` (a native Swift app, `src/sigma/setup/discover.ts:127-129`), the screens chapter says why and D13 takes over.
- Web capture needs Sigma's Chromium, about 250 MB. Sigma asks for it itself (`src/sigma/deps.ts:123`).
- The engine waits for Sigma's gate lock (`/tmp/grimoire-sigma-gate.lock`) before a recapture.
- **Setup offers Sigma as the design source,** like the tracker choice. Figma stays a choice through its official MCP server (H8).

**D13. Motion for a native iOS app is a UI test, recorded on the simulator.** *(owner, Q9; H6)*
- For each flow the change reaches, the user-flows map names the flows to film. `xcrun simctl io <device> recordVideo` records while `xcodebuild test -only-testing:<the flow's test>` replays it. Rendering again replays the test and costs no tokens.
- For a native iOS repository, `to-plan` adds a UI-test task for each filmed flow that has none. A flow still without a test shows stills, and the render report names the missing test.
- **A web app's motion** is the engine's `walk`: a scripted capture of the site in Chrome, from a walk file per filmed flow.
- Claude Code's iOS Simulator tool stays the way agents check the app. It cannot record, and driving it costs tokens on every render.
- Rejected:
  - **The simulator tool drives the flow while `simctl` records.** Tokens on every render, and it never repeats exactly.
  - **Stills only.**

**D14. The videos can wear the company's look, from Sigma's design system.** *(H18)*
- **Setup asks one question,** only once Sigma has built a board: this app's look, another app's, or grimoire's own (the default). The answer goes in `videos.look`: `"grimoire"` or an app's name.
- **The scene templates never change; only their tokens do.** The tokens come from `<capture>/site/data/catalog.json` (`src/sigma/catalog/token-inventory.ts:104-115`):
  - the background, by most use among colours whose `roles` include `background`;
  - the panel, the second such colour;
  - the ink, the most used `text` colour;
  - the muted ink, the next `text` colour;
  - the rule, the most used `border` colour;
  - the accent, the most used saturated `tint` or `background` colour;
  - the five tones, the nearest hue in the palette, else grimoire's;
  - the faces, the most used text styles' embedded font files, loaded with `@font-face` from the repository.
- **Fallbacks:** if the ink on the background falls under a 4.5:1 contrast, both fall back to grimoire's. A missing face falls back to the system stack. The render report names every fallback.
- **Grimoire's own look** uses the system font stack: no font is fetched or bundled. The graph page does the same (`tools/graph/lib/render.mjs:932`).

**D15. The review page is local, served by `reel serve` on 127.0.0.1.** *(owner, Q8; H7)*
- It plays the MP4 by chapter. Under each chapter, its decisions and items sit as cards, from `cards.json`. Clicking a card jumps to its moment.
- Notes save to `.grimoire/reels/<id>/notes.json`. The owner types them on the page, or says them in the session when grimoire-voice is on.
- **A note is routed by its size.** A cosmetic or functional note becomes a tracker issue in the run's project, linked to the run's PR. An architectural note starts an interactive roast and a new video in.
- An item under "What was added" is kept or removed the same way.
- The pick stays a question in the session (D9). The page never writes `pick.json`.
- Rejected:
  - **A claude.ai artifact.** It needs the artifacts connector, and its verdicts stay in the browser until copied, as this page's did on 5 December.
  - **No page.**

**D16. The tools are pinned and checked before a render.** *(H9)*
- `reel check` records the versions of Chrome, FFmpeg, Node and Kokoro (`installed.json`) in `<user cache>/grimoire/reel/tools.json`.
- When any version changes, it renders the reference reel (`tools/reel/reference.json`, three scenes with cached voices). It then compares the frames with the stored ones, using FFmpeg's SSIM filter.
- At 0.98 or above, the new versions are kept and recorded. Below, rendering stops and the report names the tool and the scenes that differ. The fix is a grimoire change, proposed as a pull request, never opened unasked.
- Chrome updates itself, so "a major update never applies by itself" cannot hold for Chrome. The check detects the update instead.
- *Amended 2026-12-06, in slice 10:* the reference reel is every scene kind, silent, not three scenes with cached voices.
  - A Kokoro update changes each voice's length, so a voiced scene would differ on every such update.
  - The SSIM filter compares frames only, so it cannot judge a voice anyway.
  - A Kokoro update is still recorded, and it still renders the reference again.
  - A failed check says how to accept the new frames: remove `tools.json`.

**D17. `/grimoire:factory <intent>` is a thin skill that chains the existing steps.** *(owner, Q11)*
1. `/grimoire:prototype`.
2. The screens (D12), then video in.
3. The pick question.
4. On A or B: `to-plan` and `to-issues` on the picked spec, then `orchestrate`.
5. Video out, then the review page.
- **The pick is the go.** Orchestrate's preview still runs and is saved. If its estimate is more than 1.5 times video in's estimate, the factory stops and asks. Otherwise execute starts with no second question.
- It also takes "video out for run `<runId>`" for any finished run.
- Rejected: **orchestrate starts from an intent.** That would fold the design half into the build loop.

**D18. Where things live.**
- **Committed:** `docs/prototypes/<date>-<topic>/` holds `prototype.json` (intent, variants, branches, caps, how far each got, Sigma refs), `decisions.json`, `a-design.md`, `b-design.md` and `pick.json`.
- **Local, gitignored:** `.grimoire/reels/<id>/` in the main checkout holds `facts.json`, the skeleton, `reel.json`, the MP4, `cards.json`, `notes.json` and the render report.
- **The user cache:** voices, `tools.json` and the reference frames.
- New config keys:
  - `prototype`: `{ maxMinutes, maxOutputTokens, conversations }`;
  - `videos`: `{ look, personas }`.
  - Both are documented in `workflows/README.md`, which the drift check requires (`scripts/check-drift.mjs:255-271`).

## Vertical slices

Smallest first. Each ends in something the owner can watch or use.

1. **S1. The engine renders a storyboard.** The `tools/reel` brick with the spike's scene kinds, the system font stack, Kokoro's batch mode, captions and chapters, and the silent fallback. Tests cover the scene timing, the frame plan and the fact that a render fetches nothing from the network.
   - *Demo:* the spike's `video-in.json`, rendered from the repository.
2. **S2. The journal records causes** (D11).
   - *Demo:* a sandbox run's journal shows a failed task's reason and a fix round's issues.
3. **S3. Video out from a finished run** (D2, D10, the factory's "video out for run").
   - *Demo:* video out of a recorded run on this machine.
4. **S4. The review page** (D15).
   - *Demo:* watch video out, click a card, leave a note, and see it in `notes.json`.
5. **S5. Sigma's screens in video out** (D12, video out's half). Includes the Sigma SKILL.md fix (see "Docs drift fixed").
   - *Demo:* a UI change's before and after, in video out.
6. **S6. The prototype skill, run alone** (D5, D6, D7).
   - *Demo:* `/grimoire:prototype` on a small intent leaves A, B and a sourced decision log.
7. **S7. Video in, the pick gate and the factory skill** (D8, D9, D17, D12's video in half).
   - *Demo:* the factory refuses to launch before the pick. After the owner picks B, it plans, files the issues and launches.
8. **S8. The company's look and setup's questions** (D14, H8, the opt-in for past conversations).
   - *Demo:* a video in the app's own colours and faces.
9. **S9. Motion: native iOS and web walks** (D13).
   - *Demo:* a native iOS flow, filmed in video out.
10. **S10. Pinned tools** (D16).
    - *Demo:* a faked change of FFmpeg's version triggers the reference render and its verdict.

## Edge cases and failure modes

- **The machine is shared.** Before a render, the engine waits while any lock file named in `REEL_WAIT_LOCKS` is held. That variable is a colon-separated list from the owner's environment, so no tracked file names another project's lock. FFmpeg and Kokoro use 4 threads.
- **A render is killed partway.** Its work folder is per render. Voices are cached per line, so the next render redoes only what is missing. The MP4 is written under a temporary name and renamed at the end.
- **Kokoro is missing or fails on one line.** That line is silent, its caption still shows, and the report names it. The video still renders.
- **Chrome is missing.** The engine uses Sigma's Chromium if present. Otherwise it stops and names `REEL_CHROME`.
- **A prototype hits its cap with nothing that runs.** Video in says so for that variant, and shows the decisions and how far it got.
- **Both prototypes fail.** The factory makes no video in. It reports the failure, and the pick question is not asked.
- **The pick hook misses an answer** (the question was worded without its header). No `pick.json` is written, so the launch is refused: the gate fails closed. The factory asks again.
- **Someone copies a variant's spec elsewhere and strips the marker.** The gate cannot see that. It stops a launch made by mistake or on a model's initiative. It does not defend against a deliberate edit of the files or the hooks, which CI's manifest check would show.
- **The run is resumed in another session.** The gate reads `pick.json` on disk, so a pick made once holds across sessions.
- **Neither, again and again.** Each round is a new prototype folder. The decision log keeps every note, so the next round starts from them.
- **No journal causes** (a run older than S2). Video out shows the item without a cause and says so.
- **No `result.json`** (a run not read back through the skill). Video out falls back to `run.json`'s summary and the events, and says what is missing.
- **Sigma's recapture runs while a capture holds the simulators.** The engine waits for the lock, and never runs two React Native captures at once (`skills/sigma/SKILL.md:137`).
- **A design system with no saturated colour, or poor contrast.** Grimoire's tokens fill the gap, and the report names each one.
- **The narrator edits a number.** `reel narrated` refuses the storyboard with the field's path, and the narrator is sent again with the refusal.
- **A very long run** (dozens of tasks). Video out groups the items per slice and shows at most eight per group, with the rest on the review page. The cards list them all.
  - *Amended 2026-12-07, from slice 3 (#179):* a scene holds four rows, since eight do not fit at 1080p with their reasons. A group of up to eight spans two scenes, and its last row reads "N more on the review page" (`OUT_ROWS`, `OUT_SHOWN` in `src/reel/facts-out.ts`).

## Questions still owned by the owner

- **Slice order.** The list above is a default.
- **Persona names and voices.** The five are placeholders. `videos.personas` changes them.
- **Sigma's Chromium download** for web capture, asked at first use, as Sigma does today.
- **Whether prototype branches are ever pushed.** The default is never.
- **Where a cosmetic note's task goes:** an issue in the run's project, or a follow-up run. The default is an issue.
- **Later, not now:** French (H13), outside engines (H10, H11, H12), and themes A to G.

## Data model and architecture delta

**Delta:** `docs/specs/2026-12-05-dark-factory-videos.delta.json`.

**No data change.** The design stores JSON files (`decisions.json`, `pick.json`, `notes.json`, `facts.json`) and journal fields, not tables, columns or keys that the code graph models.

**Architecture** (D1, D9, D15):
- two new components: `reel`, the video engine (`tools/reel`), and `pick-gate`, the pick hooks;
- their lines: the skills run the engine; the engine reads the run journal and the prototypes and writes notes; Claude Code calls the pick hooks on a `Workflow` launch and on the pick's answer; the hooks read the specs and record the pick;
- the plugin's boundary wraps both.

**No user flows change.** Grimoire keeps no user flows map (`docs/architecture/*.flows.json`).

## Sources consulted

- **Memory:** *dark factory brainstorm*, *build our own, don't adopt*, *no Claude CLI for model work*, *built-in browser for visual checks*, *shared machine*, *git and gh without rtk*, *no token literals in tests*. `memory/harness.md` holds no entries yet.
- **The handover:** `.grimoire/brainstorm/dark-factory-handover.md` (main checkout).
- **The review page:** `.grimoire/brainstorm/dark-factory.html`, theme H (H1 to H18), themes B and C for context, and the section "Updated 5 December: the run, end to end".
- **The verdicts:** the artifact's `verdicts` store was empty. The owner's words from the conversations of 3 to 5 December were relayed by the session that built the spike.
- **The spike:** `engine/types.ts`, `chrome.ts`, `scenes.ts`, `reel.ts`, `say.py`, `reels/personas.json`, `reels/video-in.json`.
- **Docs:**
  - the roast skill;
  - `skills/orchestrate/SKILL.md` (the checks, the launch, the read-back);
  - `skills/sigma/SKILL.md`;
  - `docs/specs/2026-12-04-sigma-design.md` and `docs/plans/2026-12-04-sigma-plan.md`;
  - `docs/specs/2026-12-02-voice-plugin-design.md`;
  - `AGENTS.md`;
  - `docs/architecture/grimoire.architecture.json`.
- **Three codebase scouts:**
  - the loop's journal, the result, change-review's recap, the review and verify outputs, and the cost;
  - the launch checks and gates, the hooks, what a roast leaves on disk, setup, and past conversations;
  - the tool brick's layout, Sigma's browser and outputs, the app kinds, grimoire-voice, and the environment checks.
- **Code read directly:**
  - `workflows/orchestrate-loop.js:4790-4852` (the inputs, and the fact that the engine reads no file);
  - `hooks/scripts/guard.mjs:450-470` (the `enabled` switch);
  - `scripts/harness-manifest.mjs:10`;
  - `scripts/check-drift.mjs:134-149` (what a skill needs);
  - `src/sigma/catalog/token-inventory.ts:25-60` (colour roles);
  - `src/sigma/capture/motion.ts`;
  - `mods/grimoire-voice/engine/kokoro-say.py:1-30`;
  - `~/.claude/grimoire-voice/kokoro/installed.json`;
  - `.claude-plugin/marketplace.json`;
  - `tools/graph/lib/render.mjs:932`.
- **Measured:** tokens and minutes per finished task, across the 10 run journals on this machine (`/Users/laurent/Awesome/*/.grimoire/runs/*/run.json`).
- **Code graph:** `graph_impact` on the guard, `kokoro-say.py`, `scripts/run-tests.mjs`, `runBill` and `readTranscript`, plus a search for every reader of the `settle`, `fix` and `dispatch` events.

## Self-answered questions

| Question | Answer | Source |
| --- | --- | --- |
| Where does the engine live? | `src/reel/` built to `tools/reel/reel.mjs`, a `node` target beside Sigma's CLI. | `src/targets.json:6-8`, `scripts/build-ts.mjs:553` |
| Which browser? | The system Chrome over the DevTools protocol, then Sigma's Chromium if installed. It never downloads one. | spike `engine/chrome.ts`, `src/sigma/deps.ts:117-120` |
| Which Kokoro script? | `kokoro-say.py`, with a new batch mode, run in the voice environment. | `.claude-plugin/marketplace.json` (`"source": "./"`), voice spec D4 |
| Do the videos fetch fonts? | No. Grimoire's look uses the system stack, as the graph page does. | `tools/graph/lib/render.mjs:932`; no font file is tracked in the repo |
| Who writes the narration? | A dispatch with a brief, writing words only, and checked by `reel narrated`. | AGENTS.md (when to add an agent), H3 |
| How is a recommendation marked? | `source.kind: "recommendation"`, a confidence, and what was checked and found silent. | H14 |
| Where do A and B differ? | On the one to three least confident recommendations, one-way doors first. With none, there is no B. | H15 ("differ where the self-roast was least sure") |
| Can a workflow script enforce the pick? | No: it has no filesystem access. Hence the hooks. | `workflows/orchestrate-loop.js:4790-4793` |
| Does a hook on `Workflow` slow the loop? | No. It fires once per launch, not per Bash call. The pick-file rule lives inside the guard, which already runs on every write. | `hooks/hooks.json:29-50` |
| Does `guard.enabled: false` lift the pick-file rule? | No. The rule runs before the switch. | `hooks/scripts/guard.mjs:460` |
| Does video out need a new file from the loop? | No. `preview.json` and `result.json` are saved by the skill, and the recap writes `recap.json`. | `skills/orchestrate/SKILL.md:343-345`, `scripts/change-review.mjs` |
| How does a render know another heavy run holds the machine? | It waits on the lock files that `REEL_WAIT_LOCKS` names, set in the owner's environment. No tracked file may name another project. | `scripts/check-drift.mjs:319` (the private-names check) |
| Can the engine stamp a task's time? | No: a workflow script has no clock. The transcripts give each task's first and last message instead (Q13). | `src/workflows/runtime.d.ts:5`, `scripts/economy/transcript.mjs:53` |
| Do the new journal fields break a reader? | No. `live.mjs`, `render-logs.mjs` and `policy-counterfactual.mjs` read events by type and known fields. | `scripts/live.mjs:150-155`, `scripts/render-logs.mjs:333-514`, `scripts/policy-counterfactual.mjs:91-93` |
| How is "added" found beyond the delta? | Files a task changed outside its declared files. | `landed.jsonl` `files` and `declared` (`workflows/orchestrate-loop.js:6988-7009`) |
| Is there a token estimate to compare with? | Not per task. The preview gives wall-clock, and the cap gives the ceiling. | `workflows/orchestrate-loop.js:5603-5630` |
| Does Sigma capture a native Swift app? | No: its kind is `none`. Hence D13. | `src/sigma/setup/discover.ts:127-129` |
| Does Sigma record clips for the web? | No: web pages record none. Hence the engine's walk. | `src/sigma/drivers/web/run.ts:220-221` |
| Are two new skills allowed by the drift check? | Yes, each with frontmatter, at least three evals with both trigger kinds, and the README's skill badge updated. | `scripts/check-drift.mjs:134-149`, `:245` |
| Does this spec need a version bump? | No: it changes only `docs/`. The slices do. | `scripts/check-drift.mjs:25-28` |

## Docs drift fixed

| Document | What it says | What the code does | Fixed |
| --- | --- | --- | --- |
| `docs/specs/2026-12-04-sigma-design.md:221` | Motion is outside v1. | React Native stories with `parameters.designCanvas.motion` record a clip of up to 8 s, transcoded by FFmpeg (`src/sigma/capture/motion.ts:5-15`, `src/sigma/capture/clip.ts`, `src/sigma/drivers/rn/record.ts:15`). Web pages record none. | A dated note under the line, in this branch. The spec is a forward-looking design, so the note marks it rather than rewriting it. |
| `skills/sigma/SKILL.md` | Never mentions clips. | As above. | Handed to S5, since a skill change needs a version bump. |
| `docs/architecture/grimoire.architecture.json` | Draws no Sigma. | `tools/sigma` has shipped since 0.63.0. | Out of scope here. It is a follow-up for the `architecture` skill. This design's delta does not draw Sigma. |

## Reach checked

The sweep used `graph_impact`, a search for the readers of the changed events, and reads at each hit. Each entry is in the delta's `reach`.

**Changed by a slice:**
- `hooks/hooks.json`: the two pick hooks (S7).
- `hooks/scripts/guard.mjs` and `guard.test.mjs`: the pick-file rule, before the switch (S7).
- `scripts/harness-manifest.mjs` and `.harness/manifest.json`: the pick hooks join `SURFACE` (S7).
- `workflows/orchestrate-loop.js`, its `dist/` build and the engine copy: the `settle` and `fix` fields (S2).
- `scripts/economy/transcript.mjs`, `scripts/economy/runs.mjs` and `scripts/economy/economy.test.mjs`: a transcript's last time, and each dispatch's first and last times (S3).
- `mods/grimoire-voice/engine/kokoro-say.py`: the batch mode (S1).
- `src/targets.json` and `scripts/run-tests.mjs`: the `tools/reel` targets and tests (S1).
- `grimoire.config.example.json` and `workflows/README.md`: the `prototype` and `videos` keys (S6, S8).
- `skills/orchestrate/SKILL.md`: video out after the recap, for factory runs (S3).
- `skills/setup/SKILL.md`: the design source, the look, and the opt-in for past conversations (S8).
- `skills/sigma/SKILL.md`: the motion clips (S5).
- `README.md` and `docs/site/map.json`: the two new skills (S6, S7).
- `skills/to-plan/SKILL.md`: a UI-test task for each filmed flow of a native iOS repository that has none (D13, S9).
- `docs/architecture/grimoire.architecture.json`: the new components and lines, drawn by the slices that build them (S1, S3, S4, S7). Drawing Sigma there stays a follow-up for the `architecture` skill.

**Unaffected:**
- `scripts/live.mjs`, `scripts/render-logs.mjs` and `scripts/policy-counterfactual.mjs`: they read events by type and known fields, and `runBill`'s totals, so the new fields pass through.
- `scripts/change-review.mjs`: video out reads its `recap.json` as it is.
- `tools/sigma/sigma.mjs`: called through its CLI and read through its files, unchanged.
- `hooks/scripts/economy.mjs`: the economy hook stays on every `PostToolUse`, and its `foldTranscript` reads only the fields it knows. The pick hook is a separate entry.

**Out of scope:** nothing. Sigma's absence from the architecture diagram is recorded under "Docs drift fixed" as a follow-up.

## Reference projects

None adopted. The engine and every pattern here are grimoire's own, per the project's rule.
