# grimoire-voice

Talk with Claude on a Mac. Each reply ends with a short paragraph written to be heard, and the Mac reads it aloud. It is optional, and Mac only: grimoire works the same without it.

**Your voice never leaves your Mac. Listening and speaking both run on it, and only your words reach Claude, as when you type.**

This release:

- reads replies aloud, in a natural voice once you have said yes to its download;
- then listens for your answer and sends it once you pause, waiting longer when your sentence is left open, written down by Parakeet once you have said yes to it;
- shows what it hears in a band above the prompt;
- lets you talk over Claude, on speakers too, and stop Claude while it works by saying "stop";
- offers to talk a roast through when it starts.

With voice on in several sessions, the microphone follows the reply that finished last, and voices take turns. `/talk always` turns voice on in every new session.

## Commands

The command is `/talk`, not `/voice`, because Claude Code has a built-in `/voice` command.

| Command | What |
| --- | --- |
| `/talk` | Voice on in this session: Claude's replies are spoken, then the Mac listens for your answer and sends it as your prompt; while Claude works, it listens for "stop" and the like only. Asked again, says whether voice is on, and the commands. |
| `/talk read` | Voice on in this session, read-only: Claude's replies are spoken, the microphone stays off. From `/talk`, it stops listening and keeps the voice. |
| `/talk off` | Voice off in this session. |
| `/talk always` | Always on: every session you start from now on turns voice on by itself, as `/talk` does. `/talk always off` stops that. |
| `/talk voices` | Lists the natural voice's 11 voices, female and male, each said in words (grace, a soothing nurse). Before it is installed, the Mac's, grouped by accent. |
| `/talk use <name>` | Picks a voice for every session and says a line in it at once: `/talk use danny`. |
| `/talk setup` | Offers the natural voice's download again (Kitten), whatever you answered before. Installed, it makes it read again. |
| `/talk setup parakeet` | Offers the ears' download: Parakeet, which writes down your answers more accurately than Apple's recognizer. Once installed, it says where. |
| `/talk pause` | Says how long a pause sends your answer. `/talk pause 3` sets it to 3 seconds, `/talk pause 3 6` sets the one for a sentence left open too, for every session (1 to 15 seconds). |
| `/talk band off` | Hides the band above the prompt in every session; `/talk band on` shows it again. |
| `/talk ask-on-roast` | Brings back the roast's offer of voice after "Don't ask again". |

Voice is per session: turning it on in one session leaves the others as they are. The voice you pick, and the natural voice and the ears once installed, hold for every session.

`/talk` runs at once, even while Claude works, and leaves Claude's work running: `/talk off` turns the voice and the microphone off, and Claude goes on with the task.

Always on turns it on only where you are at the session: in the terminal, or once the desktop app or your phone opens it. Never in a `claude -p` run, the SDK or a subagent.

## Several sessions

With voice on in several sessions, the Mac still has one microphone, and one voice at a time.

- **The microphone goes to the session whose reply finished last.** It moves once you are not answering the one that holds it and no other session's voice is playing, and after a moment of quiet (2.5 seconds), so you can start answering what you just heard. A reply that finishes while you answer another session waits until your answer is sent.
- **A session without it does not listen**, even while Claude works there. Say "stop" in the session holding it, or press Esc. Its band says **Mic in another session**. `/talk` takes the microphone only when no session holds it.
- **Voices play one at a time**, in the order their replies finished, read-only sessions' too. While another session's voice plays, the session holding the microphone stops listening, so that voice is never taken for you. It listens again after it.
- `/talk off`, `/talk read` and the session's end let go of the microphone. A session whose Claude Code has ended holds nothing.

The sessions agree through three files in `~/.claude/grimoire-voice/state`:

- `mic.json`: who holds the microphone, and whether you are being heard there;
- `voice.json`: whose voice plays;
- `voices/`: the voices waiting.

Each is written only while it stands as it was read, so two sessions never both win.

You can also ask Claude in words ("a British voice, please"). While voice is on, Claude is told to list the voices and pick one through the plugin's `talk` tool, which runs the same code as `/talk voices` and `/talk use`.

## The roast offer

When grimoire's roast starts while voice is off (`/grimoire:roast`, or Claude running the skill), a dialog asks: *Talk this roast through?*

- **Voice on** turns voice on, as `/talk` does. While Claude works on the roast's first question, the microphone listens for interruption words only, as in any turn. The answer is listened for once that reply ends.
- **Read-only voice** turns voice on as `/talk read` does: replies are read aloud, and the microphone stays off.
- **Not now** leaves voice off for this roast. Closing the dialog does the same. The next roast asks again.
- **Don't ask again** keeps the roast from asking, in every session, until `/talk ask-on-roast`.

More about the dialog:

- It never shows while voice is on, and never where voice cannot run.
- While voice is on, the roast's prompt also asks Claude for short questions, easy to follow by ear: one per message, each said with its recommendation and the choices.
- The first time voice ever turns on, the question about the natural voice follows the dialog.
- Only grimoire's roast is offered voice. Another plugin's skill called roast, or your own, is left as it is.

## What is spoken

- **The 🔊 paragraph.** While voice is on, Claude is asked to end each reply with one paragraph that starts with 🔊: two to four short spoken sentences, no paths, code, symbols or lists. A question is said with Claude's recommendation and the choices. Only that paragraph is spoken; the rest of the reply stays on screen.
- **Left out of speech:** code (blocks and spans), file paths, links' addresses, tables and markdown.
- **A reply without a 🔊 paragraph:** its first 400 characters are spoken, cleaned the same way. An empty reply says nothing.
- **Never spoken:** a subagent's turn, or a turn you interrupted.
- **Typing a prompt stops the voice.** So does a newer reply, an interruption word while Claude works, and `/talk off`.

Claude is told about voice in two ways. A system section asks for the 🔊 paragraph while voice is on. But a conversation keeps the system prompt it started with, so turning voice on or off also leaves Claude a note. The change holds from the next reply.

## Answering by voice

After each reply, while voice is on with `/talk`, a small app, the listener, turns your answer into text on your Mac. It sends it as your prompt, as if you had typed it, once you stop for 2.5 seconds. Pauses are counted from your last new word, so noise and breathing do not hold the answer open. Fillers alone ("um", "uh") send nothing.

- **Hesitations are left out of what is sent.** "uh", "uhm", "hmm", "erm", "euh" and "heu" go wherever they are, with the comma or ellipsis after them. "um" and "hum" go only when a comma, an ellipsis or a dash follows them, since they are words too ("um 5 Uhr", "hum a tune"). "Uh, I think so" is sent as "I think so", and "Euh, je pense que oui" as "Je pense que oui". "uh-huh" and "mm-hmm" stay.
- **A sentence left open waits longer.** When your last word is a conjunction, a preposition, an article or a particle ("like", "as in", "because", "the"), as Apple's on-device language tagger reads it, the listener waits 5 seconds instead.
  - `/talk pause` changes both.
  - If half a sentence still gets through, Claude is asked to answer only "Go on." and do nothing else, so you can finish.
  - A prompt that starts a turn stops listening for the answer, whether you type it or it comes from another session or a plugin. What you said is not sent into that turn.
- **Stop Claude while it works.** The microphone now stays on while Claude works, whatever started the turn (your prompt, typed or spoken, another session's, a plugin's). It listens for interruption words only: "stop", "wait", "hold on", "hang on" or "pause", opening what you say or one of its sentences ("Stop.", "Hang on, use the other file.", "OK, stop", "Yeah. Wait, …").
  - One stops Claude's turn at once. What you say with it or right after is sent, once, as your next message, once the turn has stopped.
  - "stop" alone sends nothing, and the answer is listened for as after a reply.
  - Nothing else said while Claude works is ever sent, shown or logged. Talking to someone in the room never stops the work, and an interruption word inside a sentence ("I'll wait for the bus") is not one. The limit: a sentence that opens with one is ("Wait for me!").
  - Words heard just as the turn ends stop nothing, and are not sent.
  - A prompt typed meanwhile wins over the words still to come. Esc stops the listening with the turn, and `/talk read` and `/talk off` stop it all.
- **Written down again once you pause**, by Parakeet, when you install it: see [The ears](#the-ears-parakeet).
- **On your Mac only.** The listener always uses on-device recognition. Where your Mac cannot recognize your language itself, listening stays off and says why. It never falls back to a server.
- **Built on your Mac, on first use.** `listen/build.sh` compiles `listen/listen.swift` with the Xcode Command Line Tools into `~/.claude/grimoire-voice/VoiceListen.app`, signed so the permissions you give it survive rebuilds. It is rebuilt only when its source changes. Without the tools, voice stays read-only and names `xcode-select --install`.
- **Two permissions, asked once.** The first time it listens, macOS asks to allow grimoire-voice to use the microphone and speech recognition. If one is refused, listening turns off and says where to allow it, and replies are still read aloud.
- **Talking over Claude, on speakers too.** While listening is on, the listener plays Claude's voice itself, through the Mac's voice processing. Voice processing removes from the microphone what the listener plays (and turns other apps' sound down as little as macOS allows).
  - The voice writes each reply's sentences into `~/.claude/grimoire-voice/state/play/` (the natural voice one file a sentence or a line, the Mac voice one for the reply), and the listener plays them as they come.
  - What still reaches the microphone of Claude's words is taken for their echo, never for yours.
  - Two words of your own stop the voice at once, three once the microphone has heard Claude, and so does a stop word ("stop", "wait", "hold", "pause"). What you say is your answer.
  - If the listener stops before the reply is read (from its menu, a failure, a prompt from another session, `/talk read`), the plugin reads the rest itself, as read-only does.
  - Voice processing runs the microphone and the voice at one rate, the microphone's, so the listener connects its output at that rate. A Mac whose microphone and speakers run at different rates (48 kHz and 44.1 kHz) starts it too.
  - If the listener still cannot start with voice processing, it starts without it. It says why once in the transcript, and the band says it while it listens. You can still answer by voice: the plugin reads each reply itself, and you answer once Claude has finished, since talking over Claude no longer stops it on speakers. The listener's menu Stop still stops the voice.
- **Headphones in or out** restart the microphone and the voice, and the recognition, which keeps what you had said. A call in another app that takes the microphone holds listening until it lets go, and the band says so.
- **It stops with the session.** The listener follows Claude Code's process and the mod's: if either goes, it stops within half a second. Its menu bar icon pauses it, and listening turns off until `/talk` again.
- **Its log stays on your Mac**, at `~/.claude/grimoire-voice/state/listen.log`, emptied once it passes 1 MB. The `state` folder, which holds what you said, is readable by you alone (0700, its files 0600), however it was made.

## The band

While voice is on, a band above the prompt says what is happening:

- **Starting**, while the listener opens (and macOS may ask for the microphone);
- **Listening**;
- **Hearing you**, with your microphone's level and the words heard so far;
- **Listening for stop**, while Claude works (the microphone is on, and only an interruption word is heard);
- **Claude is speaking**, with a moving wave;
- **Paused**;
- **Microphone in use** (another app has it);
- **Not listening**;
- **Mic in another session**.

It reads the listener's live state, `~/.claude/grimoire-voice/state/live.json`, which the listener writes ten times a second. A state older than 2 seconds counts as gone.

In the desktop app and the terminal, it is drawn by `hooks/meter.tsx`, which moves between polls on its own. Elsewhere it is one line of text. It is on by default, and `/talk band off` hides it in every session.

The desktop app may tear the meter down when it is slow to load or to draw. The band then shows its one line of text in that window and tries the meter again 3 seconds later. Each further failure within two minutes doubles that wait, up to a minute.

## The natural voice

The first time you turn voice on, the plugin asks, in one question, before it downloads grimoire's default install: the natural voice and [the ears](#the-ears-parakeet).

- **The natural voice** is Grace, one of the 11 English voices of [KittenTTS 2 Mini](https://huggingface.co/KittenML/kitten-tts-2-mini) (Apache 2.0): about 300 MB, into `~/.claude/grimoire-voice/kitten`.
- **The ears** are Parakeet: about 640 MB, into `~/.claude/grimoire-voice/parakeet`.

On a yes, Kitten is installed first, so the voice is ready soonest, then Parakeet, whether Kitten's install worked or not. With Parakeet on disk already, the question is the natural voice's alone. If you say no, it never asks again: `/talk setup` and `/talk setup parakeet` offer each whenever you want. grimoire's video engine (`tools/reel`) speaks with Kitten too.

On a yes, `engine/setup.mjs` runs in the background, its progress on the status line:

1. It needs [`uv`](https://docs.astral.sh/uv/) (`brew install uv`), which makes a Python 3.13 environment. In it go onnxruntime and numpy, and the English lexicon and tagger the voice reads with: misaki 0.9.4, spaCy 3.8.21, and spaCy's small English model, whose wheel is pinned by its SHA-256.
2. It downloads six files from the model's repository, at a pinned commit: the 8-bit model, the English voices, the model's phoneme alphabet, a pronouncing dictionary, and a tiny speller model with its settings. Each is checked against a pinned size and SHA-256 before it is moved into place. A file that does not match is deleted, never used.
3. It proves the install: `engine/kitten-say.py --check` says a word, spells a word no dictionary has, and lists the voices into `kitten/voices.txt`. Then it marks the install finished, so it is never repeated.

Until it is done, the Mac's own voice reads replies. Closing the session stops the download, and `/talk setup` starts it again.

`engine/kitten-say.py` is grimoire's own runner for the model. A reply becomes sound in four steps:

1. Links, times, versions, units, decimals and a few symbols are written out in words, and a colon becomes a comma.
2. The lexicon turns each sentence into the model's phonemes. A word it lacks goes to the pronouncing dictionary, and a word neither knows to the speller: one encoder and one decoder layer, run in numpy from their weights.
3. The first sentence is made alone, so the voice starts soon. The rest is read as one flow, in lines as long as the model's training lines.
4. The model takes each line's phonemes, the voice's style for that length, and the speed. Its own timing of each phoneme says what silence to trim.

It plays the lines with `afplay`, or, while the listener listens, writes them for it to play (`--queue`). It runs on 4 threads. Its timings and failures go to `~/.claude/grimoire-voice/state/kitten.log`. `--phonemes` prints what the model would be given, and says nothing.

With `--batch JOBS.json`, it makes the video engine's lines: one wav per line, and when each sentence starts and ends. Each caption is the sentence as written; the voice says it in words. A line already made is answered from its files, with nothing loaded.

### Kokoro is gone

Before 0.5.0, the plugin offered Kokoro as a second natural voice, and the videos spoke with it. Kitten replaces it everywhere. If Kokoro read your replies, the next time voice turns on the plugin says so once and offers Kitten. Until Kitten is installed, the Mac's voice reads. The plugin never touches `~/.claude/grimoire-voice/kokoro`: you can remove that folder.

**The Mac voice is the fallback.** Without `uv`, after a failed download or a sum that does not match, or for a reply the natural voice cannot make, the Mac's own voice (`say`) reads it. The plugin says why once. Before a natural voice is installed, `/talk use` picks among the Mac's voices. Until you pick one, the Mac speaks with the voice set in System Settings.

Nothing of Kitten is part of grimoire or this plugin: it lives in your voice folder, which a plugin update never touches. Removing `~/.claude/grimoire-voice/kitten` goes back to the Mac's voice.

## The ears (Parakeet)

Apple's recognizer hears your answer as you speak. It tells when you have paused, and it catches "stop" and the like at once. Its words are not always right: a name, a technical word, a swallowed word.

Parakeet adds a second pass, on your Mac: [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3), NVIDIA's speech recognition model (CC BY 4.0). The download is an 8-bit ONNX conversion of it, about 640 MB, into `~/.claude/grimoire-voice/parakeet`. It is asked for with the natural voice the first time you turn voice on (see [The natural voice](#the-natural-voice)). `/talk setup parakeet` asks for it alone at any time; a no to that is not kept, and the command asks again next time.

On a yes, `engine/setup.mjs --engine parakeet` runs in the background, its progress on the status line:

1. It needs `uv`, which makes a Python 3.13 environment with numpy 2.5.5 and onnxruntime 1.32.0.
2. It downloads the four model files from one pinned commit, each checked against a pinned size and SHA-256 before it is moved into place.
3. It loads them and writes down a second of silence, then marks the install finished.

From the next answer on, the listener uses it:

1. It keeps the sound of each answer, from 4 seconds before its first words.
2. Once Apple's words pause, it hands that sound to `engine/parakeet-hear.py`, which runs beside it, on 4 threads. It loads in under a second.
3. Parakeet also says when its last word ended. If that is less than the pause ago, minus a second, you are still speaking in words Apple did not follow, and the answer waits until Parakeet's last word is a pause old.
4. Parakeet's text is sent in place of Apple's, under the same rules: Claude's echo removed, an interruption's words kept from the interruption word on, fillers alone send nothing.

- **What it costs.** Each answer is sent about half a second to a second and a half later, on an M1 Max. While Claude works, Parakeet starts only once an interruption word is heard.
- **Languages.** Parakeet writes English, French and 23 other European languages, and tells them apart itself. Apple's recognizer runs in American English, for the pause and the interruption words. Where it does not follow your words, as in French, Parakeet's last word holds the answer open: a French answer is sent whole. The interruption words while Claude works are still English ones.
- **Apple's words are the fallback.** They are sent when Parakeet is not installed, cannot start, fails, or writes nothing. They are sent too when it takes longer than 4 seconds plus half the answer's length (15 seconds at most).
- **Private.** The sound of an answer is written into the `state` folder (0600) for the transcriber, and removed once written down. The log says which words were sent and what Apple heard: `sent: … (written down by Parakeet; Apple heard: …)`. The transcriber logs only timings.

Nothing of Parakeet is part of grimoire or this plugin: it lives in your voice folder. Removing `~/.claude/grimoire-voice/parakeet` goes back to Apple's words.

## Licences

grimoire-voice ships none of the models or packages below. The install downloads each one from its source onto your Mac, at a pinned commit or version, and each stays under its own licence. Using them is up to you and those licences.

### Models

| Model | By | Licence | Where it comes from |
| --- | --- | --- | --- |
| [KittenTTS 2 Mini](https://huggingface.co/KittenML/kitten-tts-2-mini): the 8-bit model, its English voices, its phoneme alphabet, and the pronouncing dictionary and speller files from the same repository | KittenML | [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0) | `KittenML/kitten-tts-2-mini`, pinned commit `8e89ae2` |
| [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) | NVIDIA | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [`istupakov/parakeet-tdt-0.6b-v3-onnx`](https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx) (CC BY 4.0), pinned commit `8f23f0c` |

**Attribution for Parakeet (CC BY 4.0).** Parakeet TDT 0.6B v3 is by NVIDIA, under the Creative Commons Attribution 4.0 International licence. It has been changed: istupakov converted it to ONNX and quantized its encoder and decoder to 8 bits. grimoire-voice downloads that conversion as it is. Its own code (`engine/parakeet-hear.py`) runs the model and decodes its output; the weights are not changed.

### Python packages

The installs put these into each engine's own environment (`kitten/.venv`, `parakeet/.venv`) with `uv`, with the packages they depend on:

| Package | Version | Licence | Used by |
| --- | --- | --- | --- |
| [onnxruntime](https://github.com/microsoft/onnxruntime) | 1.32.0 | MIT | Kitten, Parakeet |
| [numpy](https://numpy.org) | 2.5.5 | BSD-3-Clause | Kitten, Parakeet |
| [misaki](https://github.com/hexgrad/misaki) | 0.9.4 | Apache 2.0 | Kitten |
| [spaCy](https://spacy.io) | 3.8.21 | MIT | Kitten |
| [en_core_web_sm](https://github.com/explosion/spacy-models) | 3.8.0 | MIT | Kitten |
| [num2words](https://github.com/savoirfairelinux/num2words) | 0.5.14 | LGPL-2.1 | Kitten |

num2words is used as an unchanged library, installed as its own package and imported at run time.

### On your Mac

Apple's speech recognizer, its language tagger and the Mac's own voice (`say`) are part of macOS. They are used through the system's frameworks and commands, under macOS's own terms.

## Requirements

- **macOS 14 or later.** On another system, or in a session that runs on another machine (a cloud session, or a terminal attached to one), `/talk` says why and turns nothing on.
- **The Xcode Command Line Tools**, to build the listener on your Mac (answering by voice). Without them, voice is read-only.
- **`uv`**, for the natural voice (Kitten) and the ears (Parakeet). Without it, the Mac's voice and Apple's words.
- **Node**, which runs the natural voice's and the ears' installs, as it runs grimoire's scripts.

## Install

At the prompt of a session, with grimoire's marketplace added:

```
/plugin install grimoire-voice@grimoire
```

## Develop

From this folder, with a `claude` of 2.1.334 or later (older ones reject the current mod API):

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

The install has tests of its own, with `fetch` and the commands faked: nothing is downloaded or installed. `npm test` runs them from the repository's root; from this folder, alone:

```bash
node --test engine/
```

With `GRIMOIRE_VOICE_TEST_KITTEN` naming a voice folder Kitten is installed in, the same run also tests the natural voice's runner for real: how a reply is said in words, where its sentences end, what the model is given, a reply made into a wav, and a voice it does not have. Without it, those four are skipped and say so:

```bash
GRIMOIRE_VOICE_TEST_KITTEN=~/.claude/grimoire-voice node --test engine/
```

The listener has tests that run it for real, on spoken answers made with `say` at run time and mixed with silence and noise by `listen/tests/mix.mjs`. In the order they run:

- **The selftest.** First, `voice-listen --selftest` checks its pure rules on tables (the open sentence, the word splitter, the interruption words), which needs no permission.
- **Answers**: an answer sent after its pause; one ending on a noun sent at 2.5 seconds; one ending on "like" that waits 5; an answer the recognizer restarts in the middle of; one whose recognition is replaced halfway, as headphones in or out replace it; noise and fillers that send nothing; a locale the Mac cannot recognize itself; and a stop.
- **Claude's voice.** Then the listener plays Claude's voice from a queue, rendered offline into a file so nothing is heard, with Claude's echo mixed in 26 dB down, as the echo cancellation leaves it:
  - echo alone and echo with noise are never cut, nor is a hyphenated echo;
  - it plays its own session's reply (`--play`) and leaves another session's alone;
  - talking over it cuts it at once, empties the queue and sends only your words, with a dropped word in the echo too;
  - with headphones, two words cut it;
  - "OK, stop" cuts at "stop" when Claude's own sentence says "stop".
- **While Claude works** (`--interrupt-only`):
  - chatter sends nothing and leaves no word in the log;
  - "stop" alone says `interrupt` within a second and sends nothing;
  - "hang on, use the other file" says `interrupt` then sends those words;
  - chatter then "wait, use the other file" sends only the latter;
  - "wait" and "stop" inside a sentence are no interruption;
  - the plugin's own voice read aloud at full level, "wait" opening it, is taken for its echo.
- **The Mac's own microphone and output.** Then two cases start the listener on them, as `/talk` does, for a few seconds, playing only silence:
  - it starts with voice processing and plays a reply's sentence through it to its end;
  - made to fail with voice processing (`--fail-voice-processing`), it starts without it, listens, and leaves a reply the plugin reads to the plugin, counted as Claude speaking until it ends.
- **The ears.** Last, with Parakeet installed (`GRIMOIRE_VOICE_TEST_PARAKEET` names its folder; without it, these are skipped and say so):
  - an answer is written down by Parakeet and sent once;
  - talking over Claude, Parakeet hears the echo too, and none of Claude's words are sent;
  - while Claude works, Parakeet starts at "wait", and the chatter before it reaches neither the output nor the log;
  - with Parakeet missing, the log says so and Apple's words are sent (this one needs no install);
  - a French sentence, whose words Apple's en-US recognizer stops following, waits at Apple's pause and is sent whole.

They build their own copy of the listener in a temporary folder, never in your voice folder. They need speech recognition and the microphone allowed for its identifier, which `GRIMOIRE_VOICE_TEST_ID` sets (`local.grimoire-voice.listen` by default). They take about seven minutes; `sh listen/tests/run.sh selftest` runs the selftest alone:

```bash
sh listen/tests/run.sh
```

What lives where:

- `hooks/voice.ts` holds what is said and what Claude is told, as plain functions.
- `hooks/register.tsx` holds the hooks, and `hooks/meter.tsx` draws the band.
- `types/index.d.ts` holds the values the mod keeps, for the session and across sessions.
- `engine/setup.mjs` installs the natural voice (`--engine kitten`, the default) and the ears (`--engine parakeet`). `engine/kitten-say.py` speaks with the first, for replies and for the video engine's lines. `engine/parakeet-hear.py` writes down with the ears: its own decoding of the model's three graphs, on onnxruntime and numpy.
- `listen/` holds the listener: its Swift source, its `Info.plist`, and `build.sh`, which takes `--out` and `--id`.
