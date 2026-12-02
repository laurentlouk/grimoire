# grimoire-voice: plan

**Spec:** [2026-12-02-voice-plugin-design.md](../specs/2026-12-02-voice-plugin-design.md) (approved 2026-12-02) · **Status:** planned · **Builds from:** the prototype in `~/.claude/voice-test` and the `voice-visualizer` mod, on the owner's Mac. Their code moves into the repository slice by slice; nothing in the repository imports them.

## The problem, in the user's words

- **The voice.** "It feels so robotic."
- **Cutting in.** "The fact that I need to cut off discussion because I try sometimes and it does not work so well."
- **Being cut off.** "Allow [the pause] a bit longer and also try to understand the sentence so it makes sense if it stopped."

## The solution, in the user's words

- **A module of its own.** "We can activate it whenever we want, not only for us but also activated on top of roast when we need it … it should be like a separate module"; "it should be a plug-in, independent inside the grimoire repository like we have for grimoire-live."
- **Kokoro from the first launch.** "The first time we launch it, have Kokoro activated for new computers or users."
- **A choice of voice.** "Make the possibility for the user to change [the voice] if they want to; for us we can stay with this configuration."
- **Interruptions.** "Use talk-over and stop words, or similar words like wait."
- **Privacy.** "On-device only, and market it as such."
- **Mac only.** "Stay on Mac and say it's a prerequisite."

## User stories

1. As the owner in a roast, I want to hear Claude's question and answer out loud, so that a roast is a conversation instead of long reading.
2. As a user, I want only a short paragraph written to be heard read aloud, so that I hear the point and read the details.
3. As a user, I want to cut Claude off by talking over it, on the speakers or in headphones, so that I don't sit through what I already know.
4. As a user, I want "stop", "wait" or "hold on" to halt Claude's work by voice, and what I say next to become my message, so that I can redirect it without the keyboard.
5. As a user, I want my answer sent only when my sentence is finished, so that it isn't cut in half.
6. As a new user, I want the natural voice set up the first time, after I agree to the download, with the Mac voice meanwhile, so that it sounds good with no manual install.
7. As a user, I want to list the voices, switch, and hear a sample, so that the voice suits me.
8. As a user who cares about privacy, I want recognition to happen only on my Mac, so that my voice never leaves it.
9. As a user with several sessions, I want one voice at a time and the mic to follow my latest reply, so that sessions never talk over each other or both act on my answer.
10. As a user, I want to see when the mic is listening and when Claude speaks, so that I always know what is heard.
11. As a user starting a roast, I want a one-click offer to talk it through, so that I switch to voice without remembering a command.
12. As grimoire's maintainer, I want voice optional, Mac-only and outside core, so that grimoire runs everywhere unchanged.

## Seams

Two seams. The first already exists in this repository (grimoire-live's suite). The second is the prototype's own, moved in with the listener. No new kind of harness.

| Seam | Where | Covers | Tested in |
| --- | --- | --- | --- |
| **A. The mod's events** | `mods/grimoire-voice/hooks/register.tsx`, driven by `claude-code/testing` with a fake engine beneath it (`process.spawn`, `fs`, `store`, `ui.ask`, `prompt.submit`, `turn.abort`, `audio.speak`), as `mods/grimoire-live/hooks/register.test.tsx` does. Plain functions (`voice.ts`) are tested through the same file. | everything the plugin decides: the switch and its commands (D1, D2), the system section (D6's "go on"), what is spoken (the 🔊 paragraph), the first-time ask and its fallbacks (D4), the voice commands (D11), the band (D12), the roast offer (D13), the interruption abort (D8), the mic owner and the voice queue (D7), the Mac-only guard (D10) | `hooks/register.test.tsx`, run with `claude plugin test mods/grimoire-voice` (the app-bundled `claude`; the one on PATH is too old) |
| **B. The listener's command line** | `voice-listen` inside `VoiceListen.app`: `--file <recording>` with a stand-in speaking process, JSON lines out, as the prototype's recorded tests do; plus a new `--selftest` for its pure rules | what the listener decides: the pause and the open-sentence stretch (D6), on-device only (D9), echo removal, talk-over and stop words (D5), interruption words only (D8), how it ends (its exit codes) | `listen/tests/run.sh`, on a Mac whose voice listener has Speech Recognition allowed. `--selftest` needs no permission. |

- **Not in CI.** CI runs on `ubuntu-latest` and mods have never been tested there (grimoire-live neither). Both seams run on a Mac, before each push of a slice that touches them, and the implementer reports their output.
- **Fixtures are generated, never committed.** Each recorded test makes its audio with `say -o` at run time: "Claude" in one voice, "the user" in another, mixed by a few lines of Node (16-bit PCM). The repository is public, so it holds no recording of anyone's voice and no binary.
- **What only a person can check:** echo cancellation on real speakers (slice 5) and the band's look in the desktop app (slice 4). Each is a demo in the built-in browser or the app, not a test.

## Shape of the code

```
mods/grimoire-voice/
  .claude-plugin/plugin.json   name, version, MIT, "types"
  README.md                    what it does, the requirements (D10), the privacy line (D9), install, develop
  types/index.d.ts             PluginState: the band's live state, the session's voice mode
  hooks/hooks.json             { "modules": ["./register.tsx"] }
  hooks/register.tsx           the hooks: session.start, command.run (/voice …), prompt.compose,
                               turn.complete, prompt.submit, skill.prompt, ui.render (AbovePrompt)
  hooks/voice.ts               plain functions: the 🔊 paragraph, the fallback, voice lists,
                               settings, the mic owner rule
  hooks/meter.tsx              the band's Client module (from voice-visualizer)
  hooks/register.test.tsx      seam A
  engine/kokoro-say.py         Kokoro, sentence by sentence: plays (read-only) or writes a queue (listening)
  engine/setup.mjs             the Kokoro install: uv, Python 3.13, pinned packages, downloads, SHA-256
  listen/listen.swift          the listener (from the prototype)
  listen/Info.plist, listen/build.sh
  listen/tests/run.sh          seam B, with tests/mix.mjs for the generated fixtures
```

- **The voice folder,** `~/.claude/grimoire-voice/`, holds what an update must not wipe: the built `VoiceListen.app`, `kokoro/` (environment and models), `state/` (live state, the play queue, the mic owner, capped logs). Settings live in `$.store`.
- **The listener's events reach the mod** as JSON lines on a relay process the mod spawns (`/bin/sh -c 'open … --stdout <fifo> & cat <fifo>'`), streamed by `$.process.spawn`. The listener follows `--owner <pid>` and ends with it. This is the prototype's fifo pattern.
- **No dependency.** `engine/setup.mjs` uses Node built-ins (`fetch`, `crypto`). Kokoro, onnxruntime and the model are installed into the user's voice folder after their yes; no file in the repository imports them.

**Every slice:**
- bumps grimoire's version and adds a CHANGELOG entry (`scripts/version-check.mjs`: `mods/` is not exempt), and bumps `mods/grimoire-voice`'s own version;
- passes `claude plugin validate mods/grimoire-voice` and `claude plugin test mods/grimoire-voice`, and `listen/tests/run.sh` when it touches the listener;
- passes `npm test` and `npm run check`;
- updates the plugin's README for what it adds.

## Vertical slices (smallest first)

Numbers in brackets are the spec's slices. The spec's slice 3 is split in two here, so each piece fits one context window.

### 1. Hear a reply [spec 1]
- **What:**
  - The plugin skeleton, its marketplace entry (`.claude-plugin/marketplace.json`), and a line in the main README marking it optional and Mac-only.
  - `/voice read` and `/voice off`, per session.
  - The system section while voice is on (`prompt.compose`): the 🔊 paragraph rule.
  - On `turn.complete` (main agent, not aborted): the last 🔊 paragraph, or the short fallback, spoken by the Mac voice through `$.audio.speak`. A typed prompt aborts it (`prompt.submit` from the composer).
  - The Mac-only guard: on another OS or in a remote session, `/voice` says why and does nothing.
- **Done:**
  - The section appears only while voice is on.
  - The paragraph is extracted as the prototype does: the last 🔊 one, with paths, code and markup left out. A reply without one speaks the fallback.
  - Subagents and aborted turns are never spoken.
  - A typed prompt stops the voice.
  - In the desktop app, `/voice read` then a question: the answer's 🔊 paragraph is heard.
- **Seam:** A.

### 2. The natural voice and picking one [spec 2]
- **What:**
  - The first time voice turns on, the ask (`$.ui.ask`): download Kokoro, about 430 MB? A no is stored and never asked again; `/voice setup` asks on demand.
  - `engine/setup.mjs`: checks for `uv` and the Command Line Tools. Makes the Python 3.13 environment with `kokoro-onnx` 0.6.1 and its `onnxruntime`, pinned. Downloads `kokoro-v1.0.onnx` and `voices-v1.0.bin` from the kokoro-onnx release, checks each against a pinned SHA-256 (taken from the prototype's files, which came from that release), and moves each into place only once it matches.
  - The Mac voice speaks while the download runs.
  - `engine/kokoro-say.py` from the prototype: sentence by sentence, 4 threads.
  - `/voice voices` (grouped by accent and gender) and `/voice use <name>` (saved for every session, plays a sample line). Claude runs the same commands when asked by voice.
  - On any failure (no `uv`, a failed download, a mismatched sum, a reply Kokoro can't make), that reply falls back to the Mac voice, and the reason is said once.
- **Done:**
  - Seam A: the ask is shown once and never after a no. The spawn arguments are right. The Mac voice is used during setup and on each failure.
  - On a Mac, from an empty voice folder: the ask, a reply in the Mac voice during the download, then one in `af_heart`, then one in `bf_emma` after `/voice use bf_emma`.
- **Seam:** A.

### 3. Answer by voice [spec 3, part 1]
- **What:**
  - The listener moved into `listen/`, under the plugin's own bundle identifier, signed with the designated requirement so grants survive rebuilds.
  - It is built on first use into the voice folder. Without the Command Line Tools, voice stays read-only, with `xcode-select --install` named.
  - It is launched through `open` and the relay. `/voice` turns on speaking and listening.
  - On-device only: `requiresOnDeviceRecognition` always. Where unsupported, listening stays off and says why.
  - Answers are submitted with `$.prompt.submit({ text, asUser: true })`. A typed prompt stops the current answer.
  - The 2.5 s pause counting words.
  - The listener's logs are capped.
- **Done:**
  - Seam B: a generated answer is sent after its pause, with nothing lost when the recognizer resets. Noise alone sends nothing. A locale without on-device support refuses with its reason. Each ending gives its exit code.
  - Seam A: an utterance event becomes a user turn. A typed prompt stops the listener.
  - On a Mac: a spoken answer reaches Claude as the user's words.
- **Seam:** A and B.

### 4. The smart pause and the band [spec 3, part 2]
- **What:**
  - The open-sentence stretch (D6): `NLTagger`'s lexical class on the last word. A conjunction, preposition, article or particle stretches the pause to 5 s.
  - Both lengths are settings, passed to the listener.
  - The "go on" line in the system section.
  - The band (D12) from `voice-visualizer`: `meter.tsx`, the poll of the live state, on by default, hidden by a setting, one line of text where Client modules can't draw.
- **Done:**
  - Seam B: an answer ending on "like" waits 5 s; one ending on a noun sends at 2.5 s. `--selftest` covers the tagger rule on a table of endings.
  - Seam A: the band's states and the setting that hides it.
  - In the desktop app: the band while listening, hearing and speaking.
- **Seam:** A and B.

### 5. Talk over Claude on speakers [spec 4]
- **What:**
  - While listening is on, the listener plays the voice (D5): voice processing on its engine, ducking at its minimum. It plays the sentence files the engine writes into `state/play/` (Kokoro with `--queue`, or `say -o`), in order, and says when it starts and stops speaking.
  - Read-only keeps plain playback.
  - The talk-over rules from the prototype and its tests:
    - two own words while no echo is heard, three once it is;
    - stop words at once, counted even when Claude's own sentence says them while no echo is heard;
    - the echo alignment;
    - hyphens and curly apostrophes split on both sides.
  - The engine restarts on an audio configuration change (headphones in or out). If another app's voice-processing capture takes the mic, listening pauses and says so.
- **Done:**
  - Seam B, every case the prototype passes, regenerated with `say`: talk-over, dropped-word echo, echo alone, noise, hyphenated echo, headphones, stop word.
  - On the MacBook speakers: "wait, no" stops Claude mid-sentence, and that is the answer sent. Echo alone never cuts.
- **Seam:** B, and A for the speaking events.

### 6. The roast offer [spec 5]
- **What:**
  - A `skill.prompt` hook on the roast skill. The dialog (D13) once per roast, never while voice is on, never after "Don't ask again" (a setting).
  - While voice is on, the roast's prompt gains the spoken-question lines.
- **Done:**
  - Seam A: the dialog's four answers, each with its effect. No dialog when voice is on or after "Don't ask again". The appended lines only while voice is on. Another skill is untouched.
  - In the app: `/grimoire:roast` shows the dialog once.
- **Seam:** A.

### 7. Interrupt work by voice [spec 6]
- **What:**
  - While Claude works, the listener runs in interruption-words-only mode (D8). A stop word aborts the running turn (`$.turn.abort`), and the words with it, or said within the pause after it, are submitted as the next message.
  - Other speech during work is dropped, never sent.
- **Done:**
  - Seam B: in work mode, chatter sends nothing, "stop" alone ends with an interruption, and "hang on, use the other file" carries its words.
  - Seam A: the abort, then the submitted words.
  - On a Mac: "stop" during a long tool run aborts it.
- **Seam:** A and B.

### 8. Several sessions and always on [spec 7]
- **What:**
  - The mic owner file (D7). The session that finished its reply last takes the mic, never while another listener is hearing the user; a dead owner is taken over.
  - Voices queue through the play queue, never two at once.
  - Always on (D1): a setting that turns voice on at every session's start.
- **Done:**
  - Seam A, with the owner file faked: the handover, the wait while hearing, the stale owner, the queue order, always on.
  - On a Mac, two sessions with voice on: the second reply takes the mic only after the first answer is sent.
- **Seam:** A.

### After v1

- The voice panel with a play button per voice (D11).
- A long-lived Kokoro process, to shorten the first sound from about 2 s.
- A level-based talk-over cue, once `levels.log` holds real rooms.

## Dependencies

- 1 → 2.
- 1 → 3 → 4.
- 3 → 5 → 7.
- 3 → 6: the dialog's "Voice on" needs listening. Its "Read-only voice" works after 1.
- 5 → 8: the voice queue is the play queue.

Slices 2 and 3 touch different parts (the engine; the listener) but share `register.tsx`, so one implementer takes them in turn.
