# grimoire-voice, talking with Claude: design

**Status:** approved 2026-12-02, roasted by voice with the owner · amended 2026-12-02 in building: the command is `/talk`, since Claude Code has a built-in `/voice` (D2) · **Prototype:** `~/.claude/voice-test` on the owner's Mac (outside the repository): `speak.mjs`, `kokoro-say.py`, `listen/listen.swift`, and the `voice-visualizer` mod

## Problem

Roasts are long written conversations. The owner wants to have them by voice instead: hear Claude's question, answer out loud, and cut Claude off when they already know the answer. A prototype built on 2026-12-02 shows this works on a Mac, and showed where it breaks:

- **Talking over Claude fails on speakers.** While Claude's voice plays, Apple's recognizer follows the echo and never writes the user's words, even when the mic level jumps from about 30% (echo) to about 50% (the user talking). With AirPods no echo reaches the mic, and talk-over works; the owner cut Claude off live with "OK, stop here".
- **A fixed 2 s pause cuts sentences.** 2 of the owner's 16 spoken answers were sent mid-sentence, ending on "as in" and "something like".
- **Voice can't be reached while Claude works.** The listener only starts after a reply, so during tool calls only typing or Esc can stop Claude.
- **It runs from hand-wired user hooks.** Nothing installs it, the speech-recognition app is built by hand, and the natural voice (Kokoro) was installed by hand.

## Goals

- **An optional plugin, `grimoire-voice`, beside grimoire-live.** Installed on its own, and grimoire core knows nothing about voice.
- **Speak, listen, or both.** Claude's replies end with a short paragraph written to be heard, and only that paragraph is spoken. The user answers out loud, hands free.
- **Natural voice by default.** Kokoro, on the user's Mac, after the user agrees to the download. The Mac's own voice until then, or without it.
- **Talking over Claude works on speakers and headphones,** and interruption words reach Claude while it works.
- **Private by construction.** Recognition and speech both run on the Mac. Only the words reach Claude, as typed text does.
- **A roast offers voice once.** It asks short, spoken-friendly questions while voice is on.

## Non-goals (v1)

- **Linux and Windows.** Listening needs Apple's Speech framework (D10).
- **Recognition on a server**, including Apple's (D9).
- **A voice-picker panel.** It comes in a later slice (D11).
- **A level-based talk-over cue.** Untested on real rooms. `state/levels.log` collects the data to tune one later.
- **Kokoro, or any model, as a grimoire dependency.** It stays user-installed, in the user's folder, after their yes (D4). No package of grimoire imports it.
- **Voice in a cloud or remote session.** The audio would be on the remote host. The plugin says so and stays off.

## Decisions

**D1. Voice turns on three ways: a roast offers it, `/talk` turns it on anywhere, and "always on" is a setting.** *(owner)*
- Rejected:
  - **Roast only.** The owner wants to talk outside roasts too.
  - **Always on by default.** A mic switched on in every session without asking is the wrong default.

**D2. One switch covers speaking and listening, with a read-only mode. It ships as its own plugin, `mods/grimoire-voice`, listed in the marketplace like grimoire-live.** *(owner)*
- `/talk` turns on both; `/talk read` speaks without the mic; `/talk off` turns both off.
- The command is `/talk`, not `/voice`: Claude Code 2.1.334 has a built-in `/voice` (its own voice mode), and `$.command.register` refuses that name. Covering the built-in through its `command.run` was rejected: `/voice off` would mean two things. Found in building slice 1; the owner may rename it before release.
- Rejected:
  - **Two independent switches.** More states to explain for little gain: reading without speaking is just typing.
  - **Inside grimoire core.** Voice is optional and Mac-only (D10); core runs everywhere.

**D3. The listening app is built from its Swift source on the user's Mac the first time listening turns on.** *(owner)*
- `listen/build.sh` as today: `swiftc`, an `Info.plist` with the microphone and speech reasons, and an ad-hoc signature whose designated requirement names the bundle identifier, so the Microphone and Speech Recognition grants survive rebuilds (verified on the prototype).
- It is launched with `open -n -W -g`. Started as a child of Claude Code, macOS holds Claude Code responsible for the mic, finds no speech-recognition reason in its Info.plist, and kills the listener (exit 134, confirmed by a crash report).
- Built into the user's voice folder (D4), never into the plugin folder, which an update replaces.
- Rejected:
  - **Ship a ready binary in the repository.** It needs Apple notarization to run cleanly, and it puts an opaque binary in the repo.
  - **A signed app from releases.** It needs an Apple developer account and a release pipeline.

**D4. The first time voice turns on, ask once before the Kokoro download (about 430 MB). Use the Mac voice while it downloads. After a no, never ask again; `/talk setup` offers it later.** *(owner)*
- The install: `uv` makes a Python 3.13 environment (kokoro-onnx 0.6.1 requires Python below 3.14) with `kokoro-onnx` and `onnxruntime`, then downloads `kokoro-v1.0.onnx` (fp32, 310 MB) and `voices-v1.0.bin` from the kokoro-onnx GitHub releases (code MIT, model Apache-2.0), checked against pinned SHA-256 sums.
- Everything lives in `~/.claude/grimoire-voice/kokoro/`, never in the plugin.
- The default voice is `af_heart`. Users pick another (D11).
- Rejected:
  - **Ask at install.** The user hasn't tried voice yet.
  - **Ask every time until yes.** Nagging.
  - **Download without asking.** 430 MB is the user's call.

**D5. The listening app plays Claude's voice whenever listening is on, so Apple's echo cancellation removes it from the mic.** *(owner)*
- The listener enables voice processing on its audio engine (`setVoiceProcessingEnabled`) and plays the reply's audio through the same engine. Apple's echo cancellation only removes audio played through the engine that captures; another app's audio, such as `afplay`'s, is only ducked (Apple Developer Forums thread 751100, WWDC19 session 510).
- The speech engine (Kokoro, or `say -o`) writes the reply sentence by sentence as audio files. The listener plays them in order, and a talk-over stops them at once.
- In read-only mode nothing captures, so plain playback stays: Kokoro plays its own files with `afplay`, as today, and the Mac voice speaks through `$.audio.speak`. (`$.audio.play` only plays the plugin's own files, a URL or base64 bytes.)
- Accepted cost: while the mic is on, macOS turns down other audio, such as music. The ducking is set to its minimum (`voiceProcessingOtherAudioDuckingConfiguration`, macOS 14).
- Talk-over rules, kept from the prototype and its tests:
  - two of the user's own words cut Claude off while no echo has been heard (headphones), three once the echo is in the mic;
  - a stop word cuts at once (stop, wait, hold, pause, and the like);
  - echo is the transcript's longest start that lines up with the spoken text, allowing for misheard and dropped words;
  - words are split at hyphens on both sides.
- Rejected:
  - **Keep a separate player.** Talk-over would work only with headphones.
  - **A mic-level cue.** One loud sentence of Claude's could cut itself off. Data first (non-goals).

**D6. A pause of 2.5 s sends the answer, stretched to 5 s when the sentence sounds open. If half a sentence still arrives, Claude says only "go on".** *(owner, on the owner's own proposal)*
- "Sounds open" is checked by Apple's on-device language tagger (`NLTagger`, lexical class): the last word is a conjunction, preposition, article or particle ("like", "as in", "because", "the"). It would have caught both measured cut-offs.
- Both lengths are settings.
- The pause counts words, never sound: noise, fillers and punctuation don't restart it, and an empty or shorter final result never erases what was heard (prototype fixes).
- When voice is on, the plugin tells Claude through its system section: an answer that stops mid-sentence gets a short "go on", not an action.
- Rejected:
  - **A longer fixed pause.** Every answer would wait.
  - **A spoken send word.** It feels like a radio.

**D7. With voice on in several sessions, the mic follows the session that finished its reply last, never while the user is mid-answer. Voices queue; they never overlap.** *(owner)*
- One owner file in the voice folder names the session holding the mic and its listener's pid. A listener that finds a live owner who is hearing the user waits for that answer to be sent. A stale owner (dead pid) is taken over.
- Rejected:
  - **Voice in one session at a time.** It loses voice in the other session.
  - **Addressing sessions by name.** Slower, and easy to get wrong.

**D8. While Claude works, the mic listens for interruption words only.** *(owner)*
- A stop word (stop, wait, hold on, hang on, pause, and the like) aborts the running turn (`$.turn.abort`), as talk-over stops the voice. What the user says with it or right after becomes the next message.
- Any other speech while Claude works is ignored, so talking to someone in the room never stops the work.
- Rejected:
  - **Everything said joins the running turn** (`$.prompt.submit` with `wait: false`). Any conversation in the room would reach Claude.
  - **No listening while Claude works**, as in the prototype.

**D9. Recognition is on-device only, and is marketed as such.** *(owner)*
- The request sets `requiresOnDeviceRecognition`. On a Mac or language where Apple can't recognize locally, listening stays off and says why; speaking still works. The prototype instead fell back to Apple's servers without a word; all 27 of the owner's listening sessions ran on device.
- The README's wording, which must stay true: *your voice never leaves your Mac. Listening and speaking both run on it, and only your words reach Claude, as when you type.*
- Rejected:
  - **Server fallback with a notice.** It breaks the promise for some users.
  - **Silent fallback.** It breaks it without telling them.

**D10. Mac only, as a requirement of the voice plugin, not of grimoire.** *(owner)*
- Requirements, listed in the plugin's README:
  - macOS 14 or later (voice processing's ducking setting, punctuated transcripts);
  - the Xcode Command Line Tools, to build the listener (D3);
  - `uv`, for Kokoro. Without it, the Mac voice.
- The main README marks the voice plugin as Mac-only. Elsewhere the plugin says so and stays off.
- Rejected:
  - **Read-only voice on Linux and Windows.** Some reach, more to test, and listening is the point.
  - **Whisper elsewhere.** Another large download and a second recognizer to keep.

**D11. Picking a voice: commands and plain requests now, a panel later.** *(owner)*
- `/talk voices` lists them, grouped by accent and gender (54 for Kokoro, the Mac's from `say -v ?`).
- `/talk use <name>` switches, saves the choice for every session, and plays a sample line. Asking by voice ("a British voice") works too: Claude runs the same command.
- A later slice adds a panel with a play button per voice.

**D12. The band above the prompt ships in the plugin, on by default, with a setting to hide it.** *(owner)*
- It shows Starting, Listening, Hearing you (the mic level), Speaking (a wave), Paused and Not listening.
- It is the visualizer mod's band: a `Client` module where the surface draws one (desktop, terminal), one line of text elsewhere (the phone).
- Rejected:
  - **Off by default.** The mic now stays on while Claude works (D8), so it should be visible.
  - **No band; rely on the mic dot.** The dot doesn't say whether Claude is speaking or you are being heard.

**D13. A roast offers voice with a dialog when it starts.** *(owner)*
- `$.ui.ask` asks: *Talk this roast through?*
  - **Voice on**;
  - **Read-only voice**;
  - **Not now**;
  - **Don't ask again**, which becomes a setting.
- Shown once per roast, never when voice is already on, never after "Don't ask again".
- The plugin sees a roast start through the `skill.prompt` event (it fires for `/grimoire:roast`, the Skill tool and preloads). While voice is on, it appends to the roast's prompt: keep each question short and spoken-friendly, one question per message, with the recommendation and the choices said out loud.
- Rejected:
  - **Claude asks in the chat.** A turn spent on a yes/no.
  - **A quiet hint only.** Easy to miss.

### How it fits together (self-answered from the mod API, `claude-code` types 2.1.334)

- **What Claude is told.** A `prompt.compose` hook adds a system section while voice is on: end each reply with one 🔊 paragraph, two to four short spoken sentences, no paths, code or lists; a question is said with the recommendation and the choices. It replaces the prototype's `UserPromptSubmit` context, injected per turn.
- **What is spoken.** On `turn.complete` (main agent, not aborted), the plugin takes the answer's last 🔊 paragraph. A reply without one is not spoken in full; a short fallback is spoken instead (`fallbackChars`, 400 in the prototype).
- **How an answer arrives.** The plugin submits the transcript with `$.prompt.submit({ text, asUser: true })`, so Claude reads the user's own words. The prototype's Stop hook with `asyncRewake`, which shows up as a hook notice, goes away.
- **How a typed prompt wins.** A `prompt.submit` hook from the composer stops the listener's current answer, as the prototype's `killListener` does.
- **Processes.** The plugin starts the listener with `$.process.spawn` (`open -n -W -g …`, `--owner <engine pid>`), and Kokoro per reply as today (first sound about 2 s after launch).
- **Settings.** `/talk` subcommands and `$.store`:
  - always on;
  - read-only;
  - the voice and the engine;
  - the two pause lengths;
  - band shown;
  - asked on roasts.

## Vertical slices (smallest first)

Each ends in something the owner hears or sees in the desktop app.

1. **Hear a reply.** The plugin skeleton, its marketplace entry, `/talk read` and `/talk off`, the system section, and the 🔊 paragraph spoken by the Mac voice (`say`). *Demo:* `/talk read`, ask a question, hear the paragraph.
2. **The natural voice.** The first-time ask (D4), the `uv` install with pinned sums, the Mac voice while it downloads, `/talk setup`, and `/talk voices` and `/talk use` (D11). *Demo:* a fresh voice folder, the ask, a reply in the Mac voice during the download, then in `af_heart`, then in `bf_emma`.
3. **Answer by voice.** The listener built on first use (D3), on-device only (D9), `/talk` for both, answers submitted as the user's words, the pause with the language tagger (D6), and the band (D12). *Demo:* a spoken answer ending on "like" waits 5 s; a typed prompt stops the listener.
4. **Talk over Claude on speakers.** The listener plays the voice through voice processing (D5); talk-over and stop words; read-only keeps plain playback. *Demo:* on the MacBook speakers, "wait, no" stops Claude mid-sentence. The recorded tests (talk-over, echo alone, dropped words, noise, hyphenated echo, headphones, stop word) pass.
5. **The roast offer.** The `skill.prompt` hook, the dialog (D13), and the spoken-friendly roast. *Demo:* `/grimoire:roast` shows the dialog once; "Voice on" turns the questions short.
6. **Interrupt work by voice** (D8). *Demo:* "stop" during a long tool run aborts the turn; "hang on, use the other file" aborts and sends the rest.
7. **Several sessions** (D7) and **always on** (D1). *Demo:* two sessions with voice on; the second reply takes the mic only after the first answer is sent; the voices queue.
8. **Later:** the voice panel (D11), a long-lived Kokoro process to shorten the first sound, a level-based cue once `levels.log` has real rooms.

## Edge cases and failure modes

- **Permissions refused** (mic or speech). Listening stays off and says where to allow it; speaking still works.
- **No Command Line Tools.** The listener can't be built. Read-only voice, with `xcode-select --install` named.
- **No `uv`, a failed download, a sum that doesn't match.** The Mac voice, with the reason once. A partial download is deleted, never used.
- **Kokoro fails on a reply.** That reply falls back to the Mac voice. The failure goes to the voice log.
- **A language without on-device recognition.** Listening stays off (D9).
- **Headphones plugged in or out mid-session.** The engine restarts on the audio configuration change. Echo cancellation and the two-or-three-word rule cover both.
- **The engine cannot start with voice processing.** It failed with -10875 (kAudioUnitErr_FailedInitialization) on a Mac whose microphone ran at 48 kHz and speakers at 44.1 kHz: the engine connected the voice's mixer at the speakers' rate, and voice processing runs both sides at the microphone's. The listener connects it at the microphone's rate. Should it still fail, the listener starts without voice processing and says why once: the plugin plays the voice as read-only does, what is said over it is dropped, and talking over it no longer stops it on speakers.
- **Another app holds the mic with voice processing** (a call in Teams or FaceTime). Concurrent voice-processing capture can cut one app's input (Apple Developer Forums). Listening pauses and says so rather than fighting for it.
- **A false talk-over** (misheard echo). Three own words once echo is heard; the hyphen and curly-apostrophe splits that caused one are fixed. The reply stays on screen, so nothing is lost.
- **Half a sentence sent anyway.** Claude says "go on" (D6).
- **The plugin updates.** The listener, Kokoro, settings and state live in `~/.claude/grimoire-voice/`, never in the plugin folder.
- **The listener crashes.** It reports how it ended (sent, stopped, failed, cancelled). With no end line, the plugin treats it as a crash, says so in the band, and starts a new listener next turn.
- **A stale mic owner** (D7). A dead pid is taken over.
- **What the user said, on disk.** The listener's log holds transcripts for debugging. It stays on the Mac, is capped like `levels.log`, and the README says so.
- **A remote session or another OS.** The plugin says why and stays off (D10).

## Questions still owned by the user

- **Slice order.** The list above is a default.
- **The stop-word list** beyond stop, wait, hold on, hang on and pause.
- **Later, not now:** the voice panel, a long-lived Kokoro process, a level-based cue.

## Data model and architecture delta

**No data delta.** The design changes no stored data the code graph models: settings go in `$.store` and the user's voice folder, not in a table or key.

**No architecture delta.** `docs/architecture/grimoire.architecture.json` draws grimoire core only: grimoire-live, the existing optional plugin, is not on it either. If the optional plugins are drawn later, both belong there as one change.

**No user flows map.** The project keeps none (`docs/architecture/*.flows.json`). The design adds a step to a roast's start (D13). Drawing a roast map first is optional.

## Sources consulted

- **Memory:** the user's `voice-roast-prototype` (the prototype's history, gotchas and the decisions as they were made), *build our own*, *built-in browser for visual checks*, *shared machine*.
- **Docs:** `README.md`, `mods/grimoire-live/README.md`, `mods/grimoire-live/.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `docs/architecture/grimoire.architecture.json`, `docs/specs/2026-11-09-key-value-diagram-design.md` (the format).
- **The prototype** (`~/.claude/voice-test`):
  - `listen/listen.swift`:
    - `take()`, the pause rule;
    - `withoutEcho()`, the echo alignment;
    - `isTalkingOver()`;
    - `bargeIn()`;
    - `tick()`;
    - the top-level SIGTERM handler;
    - `requiresOnDeviceRecognition` set only when supported;
  - `listen/build.sh`, the designated requirement;
  - `speak.mjs`, the engines, the 🔊 extraction, `speak voices` and `speak voice`;
  - `kokoro-say.py`, sentence-pipelined playback, 4 threads;
  - the `voice-visualizer` mod (`register.tsx`, `meter.tsx`).
- **The mod API:** the `claude-code` types of 2.1.334: `skill.prompt`, `prompt.compose`, `turn.complete`, `$.prompt.submit` (`wait`, `asUser`), `$.turn.abort`, `$.audio.play`, `$.ui.ask`, `$.process.spawn`, `$.command.register`, `$.store`.
- **Measured on the owner's Mac:**
  - `state/listen.log`: 16 spoken answers, 2 cut mid-sentence; 27 listening sessions, all on device; 3 talk-overs, 1 of them false (a hyphenated word); mic level about 30% for echo against about 50% for the user over it; a live AirPods talk-over;
  - a live playback test: with AirPods, the mic heard none of Claude's voice;
  - the recorded tests, all passing after the fixes: talk-over, dropped-word echo, echo alone, noise, hyphenated echo, headphones, stop word.
- **Apple:** Developer Forums thread 751100 (other apps' audio is ducked, not cancelled), WWDC19 session 510 (voice processing removes the engine's own output).

## Self-answered questions

| Question | Answer | Source |
| --- | --- | --- |
| Can the plugin see a roast start without grimoire knowing? | Yes: `skill.prompt` fires for every way a skill loads, and can append to its text. | `claude-code` types, `'skill.prompt'` |
| How does a spoken answer reach Claude as the user's words? | `$.prompt.submit({ text, asUser: true })`: Claude reads it bare. | types, `PromptOrigin` |
| Does Apple's echo cancellation remove another app's audio? | No, it only ducks it. Hence D5. | Apple Developer Forums 751100, WWDC19 510 |
| Does the prototype send voice to Apple's servers? | No: 27 of 27 sessions ran on device. It would have, silently, on a Mac without local support. | `listen.log`, `listen.swift` |
| Why did a cut-in come late on AirPods? | "stop" was in Claude's own sentence and was discounted. Fixed: with no echo heard, a stop word always counts. | `listen.log`, recorded stop-word test |
| Why was Claude once cut off by its own echo? | "ready-built" was one word on one side and two on the other. Fixed: words split at hyphens on both sides. | `listen.log`, hyphen test |
| Is there a precedent for an optional plugin? | grimoire-live: its own `plugin.json` (MIT, `types`), a marketplace entry, `claude plugin validate`/`test`, no CI. | `marketplace.json`, `mods/grimoire-live` |
| Which `claude` validates a mod? | The app-bundled binary; the `claude` on PATH (2.1.270) rejects current APIs. | memory, prototype validation |
| Does this need a version bump? | Not for the spec (`docs/`). The plugin's slices do, for both plugins' versions. | `version-check` rule |
| Does it change the architecture diagram? | No: optional plugins aren't drawn (grimoire-live isn't). | `grimoire.architecture.json` |

## Docs drift fixed

None. No document describes voice, and the docs read (README, grimoire-live's README, the marketplace) match the code they describe.

## Reference projects

None. The pattern (the app that captures the mic also plays the voice, so echo cancellation knows what to remove) is how Apple documents voice processing for VoIP apps (WWDC19 510). Nothing is adopted as a dependency: Kokoro and its model stay user-installed (D4), per *build our own*.
