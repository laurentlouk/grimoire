// grimoire-voice · talking with Claude on a Mac: Claude's replies read aloud, and the answers heard.
//
//   - `/talk` turns voice on for this session, speaking and listening; `/talk read` speaks only (the
//     microphone stays off), and `/talk off` turns both off. On another OS, or where the session
//     runs on another machine, the command says why and turns nothing on: the audio would not be
//     where the person is (spec D10). The spec's name, `/voice`, is Claude Code's own command
//     (voice.ts, COMMAND).
//   - While voice is on, a system section asks Claude to end each reply with one 🔊 paragraph written
//     to be heard (prompt.compose).
//   - When a turn of the main agent ends without being interrupted, that paragraph is spoken; a reply
//     without one has its start spoken instead. A subagent's turn is never spoken. A prompt typed in
//     the composer stops the voice: the person has moved on.
//   - What speaks is the natural voice once it is installed in the user's voice folder: Kitten
//     (KittenTTS 2 Mini, as Grace until another is picked). The Mac's own voice ($.audio.speak) reads
//     before, and any reply the natural voice cannot make (spec D4). The first time voice turns on,
//     the person is asked, in one question, before grimoire's default install: Kitten's download
//     (about 300 MB), then Parakeet's (the ears, about 640 MB), Kitten's alone when Parakeet is on
//     disk already; someone Kokoro read to (before 0.5.0) is asked once, told Kokoro is gone. A no is
//     kept and never asked again; `/talk setup` and `/talk setup parakeet` ask on demand. The install (engine/setup.mjs) runs as a child of the
//     session, its progress on the status line, while the Mac voice speaks.
//   - `/talk voices` lists the voices and `/talk use <name>` picks one for every session and plays a
//     sample (spec D11).
//     Claude reaches the same two through a tool when asked for a voice in words.
//   - Listening (spec D3, D9, D6): after each reply, one listener (listen/listen.swift, built from
//     its source on this Mac the first time, into the voice folder) hears one answer, on this Mac
//     only, and the mod submits it as the person's own words once they pause: 2.5 s, or 5 s when
//     the sentence is left open (`/talk pause` sets both). Without the Command Line Tools, or where
//     it fails, voice stays on, read-only, and says why.
//   - Interrupting by voice (spec D8): while Claude works, in any turn of the main agent while
//     listening is on (a typed prompt's, another session's, a plugin's, a spoken answer's), a
//     listener hears interruption words only: stop, wait, hold on, hang on, pause. One aborts that
//     turn ($.turn.abort), and only the words said with it or right after are sent, once, as the
//     next message, once the turn has ended. Nothing else said while Claude works is ever sent. An
//     interruption heard as the turn ends anyway aborts nothing: the next turn is never stopped.
//   - Talking over Claude (spec D5): while listening is on, the listener plays the voice itself, from
//     a queue of sentence files the voice writes into state/play/, so that the Mac's echo cancellation
//     removes it from the microphone. Speaking over it, or a stop word, cuts it; a listener that ends
//     first leaves the rest of the reply to the mod, which plays it as read-only does.
//   - The band above the prompt (spec D12): Starting, Listening, Hearing you, Listening for stop
//     (while Claude works), Claude is speaking, drawn by hooks/meter.tsx where the surface runs
//     Client modules, one line of text elsewhere. Where a surface tore the meter down, the line
//     stands in until the meter is tried again. On while voice is on; `/talk band off` hides it
//     for every session.
//   - The roast offer (spec D13): when grimoire's roast starts while voice is off, a dialog asks
//     whether to talk it through: voice on, read-only, not now, or never again (kept for every
//     session, `/talk ask-on-roast` brings it back). While voice is on, the roast's own prompt asks
//     for short spoken questions, one per message. Grimoire knows nothing of it.
//   - Several sessions (spec D7): one microphone for the Mac. It goes to the session whose reply has
//     finished last, once the person is not answering the one that holds it and no other session's
//     voice plays; a session without it listens to nothing, even while Claude works there (Esc
//     still stops it), and its band says where the microphone is. Voices play one at a time, in the
//     order their replies finished, read-only sessions' too; the session holding the microphone
//     stops its listener while another session's voice plays, so that voice is never heard as the
//     person. /talk off, /talk read and the session's end let go of it. The files every session
//     shares, and who writes what in them: voice.ts, micFile.
//   - Always on (spec D1): `/talk always` turns voice on by itself, as `/talk` does, at the start of
//     every session a person is at (never a -p run, the SDK or a subagent); `/talk always off` stops it.
//
// A thread keeps the system prompt it started with, so the section reaches the model from the next
// thread or compaction on. Turning voice on or off mid-thread therefore also leaves the model a note
// (the command's hidden context), so the change holds from the next reply.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Mic, Speaker, VoiceEngine, VoiceMode } from '../types'
import type { Heard, ListenerEvent, MeterRest, Pauses } from './voice'
import {
  ALIVE_MS,
  ALWAYS_NOTE,
  alwaysText,
  argument,
  ASK_NO,
  ASK_YES,
  askFirst,
  askKitten,
  DOWNLOADING_BOTH,
  FIRST_NO,
  FIRST_YES,
  NO_BOTH,
  BAND_FAST_MS,
  BAND_OFF,
  BAND_SLOW_MS,
  bandLine,
  bandOf,
  bandText,
  askParakeet,
  buildArgv,
  COMMAND,
  DEFAULT_KITTEN,
  EARS_NO,
  EARS_YES,
  ENTRY_MAX_MS,
  entryOf,
  findKitten,
  findMac,
  heard,
  isListening,
  isSentence,
  kittenArgv,
  kittenFolder,
  kittenKind,
  kittenMarker,
  kittenQueueArgv,
  kittenVoices,
  kittenVoicesFile,
  KOKORO_GONE,
  KOKORO_GONE_KITTEN_READS,
  kokoroFolder,
  lastLine,
  listenerLines,
  listKitten,
  listMac,
  liveFile,
  macVoices,
  METER_KEY,
  meterProps,
  meterRest,
  MIC_ELSEWHERE,
  MIC_POLL_MS,
  micBlocker,
  micFile,
  micOf,
  NO_TOOLS,
  OFF_NOTE,
  pauseArgs,
  pausesOf,
  PYTHON_ENV,
  pauseText,
  parakeetFolder,
  parakeetMarker,
  parakeetSetupArgv,
  plainLine,
  playArgv,
  playFolder,
  privateArgv,
  QUIET_MS,
  QUIET_POLL_MS,
  READ_ON,
  replyId,
  relayArgv,
  ROAST_ASK,
  ROAST_NEVER,
  ROAST_NEVER_NOTE,
  ROAST_NOT_NOW,
  ROAST_READ,
  ROAST_TALK,
  roastOfferText,
  roastPrompt,
  sameBand,
  sampleLine,
  sayIntoArgv,
  SECTION,
  SECTION_ID,
  sessionKey,
  setupArgv,
  SILENCE_MS,
  SPEAKER_MAX_MS,
  speakerFile,
  speakerOf,
  spoken,
  stateFolder,
  subcommand,
  TALK_ON,
  TALK_OVER_MS,
  tilde,
  TOOL_DESCRIPTION,
  usage,
  voiceEntry,
  voiceHome,
  voicesFolder,
  WAIT_MS,
  whyNot,
} from './voice'

const mode = atom({ plugin: 'grimoire-voice', key: 'mode' } as const, 'off')
const band = atom({ plugin: 'grimoire-voice', key: 'band' } as const, BAND_OFF)
const isAlwaysChecked = atom({ plugin: 'grimoire-voice', key: 'isAlwaysChecked' } as const, false)

// The reply being spoken, to cut it off, and while the listener plays it (spec D5), its queue:
// whether the listener says the voice plays (speaking on) or said it stopped by itself (off), whether
// every sentence is written, and whether the mod took it over. Neither can live in $.state; a reload
// forgets them, and what speaks then ends by itself (a child dies with the module, the listener with
// its relay). With several sessions (spec D7), its place in the queue every session shares (`entry`,
// in voices/), the version of voice.json it wrote once its turn came (`token`), whether it still
// waits for that turn, and how it lets go of both (endVoice).
type Queue = { id: string; dir: string; isHeard: boolean; isSaid: boolean; isWritten: boolean; isTaken: boolean }
type Voice = {
  stop: AbortController
  queue: Queue | null
  isWaiting: boolean
  entry: string | null
  token: number | null
  release: (() => void) | null
}
let speaking: Voice | null = null

function stopVoice(why: string) {
  const voice = speaking
  voice?.stop.abort(why)
  speaking = null
  if (voice) endVoice(voice)
}

// A voice that ended by itself lets go, unless a newer one has replaced it.
function voiceDone(voice: Voice) {
  if (speaking === voice) speaking = null
  endVoice(voice)
}

// A voice that ended or was cut leaves the queue, and gives up voice.json at the version it wrote
// (a newer writer's is left alone), so the next session's voice can play (waitTurn sets how). Once
// only.
function endVoice(voice: Voice) {
  voice.release?.()
}

// The install under way in this session, so a second yes does not start another. Its child dies with
// the module: a reload or the session's end stops it, and /talk setup starts it again.
let installing: Promise<void> | null = null
// The ears' install (Parakeet), apart from the natural voice's: either may run while the other does.
let installingEars: Promise<void> | null = null

// Failures already explained in this session: each is said once, then the Mac voice just speaks.
const told = new Set<string>()

const message = (err: unknown) => String((err as Error)?.message ?? err).slice(0, 160)

// The settings every session shares ($.store), and where the voice folder is.
// An engine stored by an older version (Kokoro, before 0.5.0) is read as the Mac voice.
type Settings = { engine: VoiceEngine; kittenVoice: string; macVoice: string | undefined; pauses: Pauses; home: string; vh: string }

async function settings($: EngineInterface): Promise<Settings> {
  const [engine, kittenVoice, macVoice, pause, openPause, home] = await Promise.all(
    [$.store.get('engine'), $.store.get('kittenVoice'), $.store.get('macVoice'), $.store.get('pause'), $.store.get('openPause'), $.env.get('HOME')],
  )
  return {
    engine: engine === 'kitten' ? 'kitten' : 'say',
    kittenVoice: typeof kittenVoice === 'string' ? kittenVoice : DEFAULT_KITTEN,
    macVoice: typeof macVoice === 'string' ? macVoice : undefined,
    pauses: pausesOf(pause, openPause),
    home: home ?? '',
    vh: voiceHome(home ?? ''),
  }
}

// One child that speaks or writes a reply (Kitten, `say -o`, afplay). A cut ends it (leaving the
// stream kills it). Resolves null once it ended well or was cut, or why it failed.
async function runChild($: EngineInterface, argv: string[], signal: AbortSignal, input?: string, env?: Readonly<Record<string, string>>): Promise<string | null> {
  if (signal.aborted) return null
  const child = $.process.spawn({ argv, ...(input === undefined ? {} : { input }), ...(env === undefined ? {} : { env: { ...env } }) })
  const cut = () => void child.return(undefined as never).catch(() => {})
  signal.addEventListener('abort', cut, { once: true })
  let errors = ''
  try {
    let step = await child.next()
    while (!step.done) {
      if (step.value.stream === 'stderr') errors += step.value.text
      step = await child.next()
    }
    if (signal.aborted) return null
    const end = step.value
    return end?.code === 0 ? null : lastLine(errors) || `it ended with ${end?.signal ?? `exit code ${end?.code}`}`
  } catch (err) {
    return signal.aborted ? null : `it could not start: ${message(err)}`
  } finally {
    signal.removeEventListener('abort', cut)
  }
}

// The natural voice's voice when it speaks now; null when the Mac voice does.
const natural = (s: Settings): string | null => (s.engine === 'kitten' ? s.kittenVoice : null)

function naturalFailed($: EngineInterface, s: Settings, why: string) {
  if (told.has('kitten')) return
  told.add('kitten')
  $.ui.toast(`grimoire-voice: Kitten could not read a reply (${why.slice(0, 160)}), so the Mac voice does. Its log: ${tilde(`${s.vh}/state/kitten.log`, s.home)}.`, { timeoutMs: 12000 })
}

// One voice at a time: a newer reply cuts the one still being spoken. With several sessions, it
// waits its turn first (waitTurn): after the voices of replies that finished before it, and while
// the person answers the session holding the microphone. A reply that has finished (`isAnswer`)
// while listening is on then takes the microphone, and its listener plays it (queue), unless it is
// still being built; with nothing to say, it only listens. Read-only, it plays here (aloud). An
// utterance cut off rejects; that is the cut, not a failure.
async function speak($: EngineInterface, text: string, isAnswer = false) {
  stopVoice('a newer reply')
  const voice: Voice = { stop: new AbortController(), queue: null, isWaiting: true, entry: null, token: null, release: null }
  speaking = voice
  try {
    const [s, m] = await Promise.all([settings($), read($, mode)])
    const isTalk = isAnswer && m === 'talk'
    if (voice.stop.signal.aborted || (!text && !isTalk)) return
    if (!(await waitTurn($, s.vh, voice, isTalk)) || voice.stop.signal.aborted) return
    // as voice is now: /talk read or /talk off may have come while it waited
    const now = await read($, mode)
    if (isTalk && now === 'talk') void listen($).catch(() => {})
    if (!text) return
    voice.isWaiting = false
    if (now === 'talk' && !building && (await queue($, s, text, voice))) return
    await aloud($, s, text, voice.stop.signal)
  } catch (err) {
    if (!voice.stop.signal.aborted) $.ui.toast(`grimoire-voice: the Mac voice could not speak (${message(err)})`)
  } finally {
    if (!voice.queue) voiceDone(voice)
  }
}

// Played here: the natural voice plays the reply itself, a sentence or a line at a time (afplay),
// and the Mac voice ($.audio.speak) reads it before the natural voice is installed, and any reply it
// cannot make, the reason said once.
async function aloud($: EngineInterface, s: Settings, text: string, signal: AbortSignal) {
  const voice = natural(s)
  if (voice) {
    const failed = await runChild($, kittenArgv($.plugin.root, s.vh, voice), signal, text, PYTHON_ENV)
    if (failed === null || signal.aborted) return
    naturalFailed($, s, failed)
  }
  await $.audio.speak(text, { voice: s.macVoice, signal })
}

// For the listener to play (spec D5): the reply's folder (voice.ts, PLAY), then its sentences as the
// voice writes them. A cut empties the queue: the folder goes (a listener stops at once when its
// reply is removed), and the writer with it. Resolves false when the folder could not be made, and
// the reply is played here instead. With no listener running or opening, the mod plays it itself.
let replies = 0

async function queue($: EngineInterface, s: Settings, text: string, voice: Voice): Promise<boolean> {
  replies += 1
  const [at, w] = await Promise.all([$.clock.now().catch(() => 0), who($)])
  const id = replyId(at, replies)
  const made = await $.process.run(playArgv(s.vh, w.key, id, text), { timeoutMs: 5000 }).catch(() => null)
  if (made?.exitCode !== 0) return false
  const q: Queue = { id, dir: playFolder(s.vh, w.key, id), isHeard: false, isSaid: false, isWritten: false, isTaken: false }
  voice.queue = q
  const empty = () => void $.process.run(['/bin/rm', '-rf', q.dir], { timeoutMs: 5000 }).catch(() => {})
  if (voice.stop.signal.aborted) {
    empty()
    return true
  }
  voice.stop.signal.addEventListener('abort', empty, { once: true })
  void write($, s, text, voice, q).catch(() => {})
  if (isUnheard()) void takeOver($, voice)
  return true
}

// The voice into the queue: the natural voice, a wav a sentence or a line, or the Mac voice, the whole
// reply in one file. A reply the natural voice cannot make is written by the Mac voice, and why is
// said once. A writer that fails because the voice was cut (its folder removed, by the mod or by the
// listener) has not failed.
async function write($: EngineInterface, s: Settings, text: string, voice: Voice, q: Queue) {
  const signal = voice.stop.signal
  const isCut = async () => signal.aborted || !(await $.fs.exists(q.dir).catch(() => false))
  try {
    const reading = natural(s)
    if (reading) {
      const failed = await runChild($, kittenQueueArgv($.plugin.root, s.vh, reading, q.dir), signal, text, PYTHON_ENV)
      if (failed === null || (await isCut())) return
      naturalFailed($, s, failed)
    }
    const failed = await runChild($, sayIntoArgv(q.dir, s.macVoice), signal)
    if (failed !== null && !(await isCut())) $.ui.toast(`grimoire-voice: the Mac voice could not speak (${failed.slice(0, 160)})`)
  } finally {
    q.isWritten = true
    if (q.isSaid) voiceDone(voice)
  }
}

// What the listener says of the voice it plays, naming the reply (another reply's is not this
// voice's): on; off once read to its end, which ends the voice once every sentence is written (a
// late sentence turns it on again); cut when the person talked over it, the listener having stopped
// it and removed the queue, so the writer stops too. A listener without voice processing plays none
// (the mod does, takeOver), but Stop in its menu cuts the reply the mod reads, and says so.
function heardVoice($: EngineInterface, e: { on: boolean; cut?: boolean; reply?: string }) {
  const voice = speaking
  const q = voice?.queue
  if (!voice || !q || e.reply !== q.id) return
  if (e.cut) return void talkedOver($, voice).catch(() => {})
  if (q.isTaken) return
  q.isHeard = e.on
  q.isSaid = !e.on
  if (q.isSaid && q.isWritten) voiceDone(voice)
}

// Talked over, the person is answering this session: mic.json says so before the voice gives up
// voice.json, or a session waiting for that could take the microphone in the middle of the answer.
async function talkedOver($: EngineInterface, voice: Voice) {
  talkedOverUntil = (await $.clock.now().catch(() => 0)) + TALK_OVER_MS
  await sayHearing($).catch(() => false)
  if (speaking === voice) stopVoice('talked over')
}

// No listener is left to play the reply (it ended before reading it to its end: stopped from its
// menu, failed, cancelled by a prompt that does not stop the voice, /talk read), or none came: the
// mod plays the rest itself, as read-only does (afplay), so no reply's voice is lost. `taken` tells
// a listener still ending not to play it too. Each file played is removed, as the listener does.
// Whether every sentence is written is read before the folder is listed: a writer that writes its
// last sentence and ends between the two is then seen ending only at the next listing, which holds
// that sentence, so it is played, never dropped.
async function takeOver($: EngineInterface, voice: Voice) {
  const q = voice.queue
  if (!q || q.isTaken || speaking !== voice) return
  q.isTaken = true
  q.isHeard = true
  const signal = voice.stop.signal
  const played = new Set<string>()
  try {
    await $.process.run(['/usr/bin/touch', `${q.dir}/taken`], { timeoutMs: 5000 })
    while (!signal.aborted) {
      const isWritten = q.isWritten
      const names = (await $.fs.list(q.dir)).map((e) => e.name)
      const next = names.filter((n) => isSentence(n) && !played.has(n)).sort()[0]
      if (next) {
        played.add(next)
        await runChild($, ['/usr/bin/afplay', `${q.dir}/${next}`], signal)
        if (!signal.aborted) await $.fs.remove(`${q.dir}/${next}`).catch(() => {})
      } else if (isWritten || names.includes('end')) {
        return
      } else {
        await $.clock.sleep(100)
      }
    }
  } catch {
    // the folder went: the voice was cut
  } finally {
    voiceDone(voice)
  }
}

// The natural voice's install, as a child of the session: each progress line on the status line, the
// outcome in the transcript (a download takes minutes, and a toast would be missed). It speaks from
// the first reply after it succeeds; until then, and after a failure, the Mac voice does.
function install($: EngineInterface, s: Settings): Promise<void> {
  installing ??= (async () => {
    let failed = ''
    try {
      const child = $.process.spawn({ argv: setupArgv($.plugin.root, s.vh, 'kitten') })
      let out = ''
      let errors = ''
      for await (const piece of child) {
        if (piece.stream === 'stderr') {
          errors += piece.text
          continue
        }
        const lines = (out + piece.text).split('\n')
        out = lines.pop() ?? ''
        const last = lines.map((l) => l.trim()).filter(Boolean).at(-1)
        if (last) $.ui.status(`grimoire-voice: ${last}`)
      }
      const end = await child.result
      if (end.code !== 0) failed = lastLine(errors) || `The setup ended with ${end.signal ?? `exit code ${end.code}`}.`
    } catch (err) {
      failed = `The setup could not start (${message(err)}).`
    }
    $.ui.status(undefined)
    if (failed) {
      $.ui.log(`grimoire-voice: the natural voice was not installed. ${failed} The Mac voice reads replies; /${COMMAND} setup tries again.`)
      return
    }
    await $.store.set('engine', 'kitten')
    $.ui.log(`grimoire-voice: the natural voice is installed and reads replies from now on, as ${s.kittenVoice}. /${COMMAND} voices lists the others.`)
  })().finally(() => {
    installing = null
  })
  return installing
}

// The question before the natural voice's download, and what follows the answer: a yes starts the
// install; a no is kept for every session. Asked of someone Kokoro read to, it says Kokoro is gone,
// and either answer leaves Kokoro behind, so it is asked once. A dialog closed without an answer
// keeps nothing. With `withEars` (the first time, Parakeet not on disk), the one question asks for
// the ears too, and a yes installs Parakeet once Kitten's install has ended, whatever its outcome:
// one install at a time keeps the status line to one progress, and the voice is ready first.
async function offer($: EngineInterface, s: Settings, wasKokoro = false, withEars = false): Promise<string> {
  const folder = tilde(kittenFolder(s.vh), s.home)
  const [question, yes, no] = withEars
    ? [askFirst(folder, tilde(parakeetFolder(s.vh), s.home)), FIRST_YES, FIRST_NO]
    : [askKitten(folder, wasKokoro ? tilde(kokoroFolder(s.vh), s.home) : undefined), ASK_YES, ASK_NO]
  let answer: string
  try {
    answer = await $.ui.ask(question, { options: [yes, no], header: 'Voice' })
  } catch {
    return 'Nothing was downloaded.'
  }
  if (wasKokoro) await $.store.set('engine', 'say')
  if (answer !== yes) {
    await $.store.set('kittenAnswer', 'no')
    return withEars ? NO_BOTH : `The Mac voice reads replies; /${COMMAND} setup offers the natural voice again.`
  }
  await $.store.set('kittenAnswer', 'yes')
  const voice = install($, s).catch(() => {})
  if (!withEars) return 'The natural voice (Grace, from Kitten) is downloading; the Mac voice reads replies until it is ready.'
  // Parakeet may have come meanwhile (another session's /talk setup parakeet): not downloaded again
  void voice
    .then(async () => {
      if (!(await $.fs.exists(parakeetMarker(s.vh)))) await installEars($, s)
    })
    .catch(() => {})
  return DOWNLOADING_BOTH
}

// The first time voice turns on: asked unless Kitten reads replies, an install runs, or the question
// was answered: Kitten's, or Kokoro's with a no before Kitten came. The question asks for Parakeet
// too unless it is on disk or being installed. Someone Kokoro read to is asked
// once more, whatever they answered: Kokoro no longer reads. With Kitten already on disk, nothing is
// asked: Kitten reads from now on, and they are told so.
async function firstTime($: EngineInterface): Promise<string> {
  const s = await settings($)
  if (s.engine === 'kitten' || installing) return ''
  const [engine, kitten, kokoro] = await Promise.all([$.store.get('engine'), $.store.get('kittenAnswer'), $.store.get('kokoroAnswer')])
  if (engine === 'kokoro') {
    if (!(await $.fs.exists(kittenMarker(s.vh)))) return ` ${await offer($, s, true)}`
    await $.store.set('engine', 'kitten')
    return ` ${KOKORO_GONE_KITTEN_READS(s.kittenVoice, tilde(kokoroFolder(s.vh), s.home))}`
  }
  if (kitten !== undefined || kokoro === 'no') return ''
  const withEars = !installingEars && !(await $.fs.exists(parakeetMarker(s.vh)))
  return ` ${await offer($, s, false, withEars)}`
}

// `/talk setup`: asks again, whatever was answered before. The natural voice already installed is not
// downloaded again: it reads replies from now on.
async function setupOnDemand($: EngineInterface): Promise<string> {
  const s = await settings($)
  if (installing) return 'The natural voice is being installed; the status line shows how far.'
  if (await $.fs.exists(kittenMarker(s.vh))) {
    if (s.engine === 'kitten') return `The natural voice is installed, reading as ${s.kittenVoice}. /${COMMAND} voices lists the others.`
    await $.store.set('engine', 'kitten')
    return `The natural voice is installed, and reads replies from now on, as ${s.kittenVoice}. /${COMMAND} voices lists the others.`
  }
  return offer($, s, (await $.store.get('engine')) === 'kokoro')
}

// The ears' install (Parakeet), as the natural voice's: its progress on the status line, the outcome
// in the transcript. Every listener started after it is done writes down your answers with it.
function installEars($: EngineInterface, s: Settings): Promise<void> {
  installingEars ??= (async () => {
    let failed = ''
    try {
      const child = $.process.spawn({ argv: parakeetSetupArgv($.plugin.root, s.vh) })
      let out = ''
      let errors = ''
      for await (const piece of child) {
        if (piece.stream === 'stderr') {
          errors += piece.text
          continue
        }
        const lines = (out + piece.text).split('\n')
        out = lines.pop() ?? ''
        const last = lines.map((l) => l.trim()).filter(Boolean).at(-1)
        if (last) $.ui.status(`grimoire-voice: ${last}`)
      }
      const end = await child.result
      if (end.code !== 0) failed = lastLine(errors) || `The setup ended with ${end.signal ?? `exit code ${end.code}`}.`
    } catch (err) {
      failed = `The setup could not start (${message(err)}).`
    }
    $.ui.status(undefined)
    if (failed) {
      $.ui.log(`grimoire-voice: Parakeet was not installed. ${failed} Apple's recognizer writes down your answers; /${COMMAND} setup parakeet tries again.`)
      return
    }
    $.ui.log(`grimoire-voice: Parakeet is installed: from your next answer on, it writes down what you say, on this Mac.`)
  })().finally(() => {
    installingEars = null
  })
  return installingEars
}

// `/talk setup parakeet`: asks before the download, whatever was answered before; nothing is kept
// of a no.
async function setupEars($: EngineInterface): Promise<string> {
  const s = await settings($)
  if (installingEars) return 'Parakeet is being installed; the status line shows how far.'
  if (await $.fs.exists(parakeetMarker(s.vh))) return `Parakeet is installed, in ${tilde(parakeetFolder(s.vh), s.home)}: it writes down your answers. Removing that folder goes back to Apple's words.`
  let answer: string
  try {
    answer = await $.ui.ask(askParakeet(tilde(parakeetFolder(s.vh), s.home)), { options: [EARS_YES, EARS_NO], header: 'Voice' })
  } catch {
    return 'Nothing was downloaded.'
  }
  if (answer !== EARS_YES) return `Apple's recognizer writes down your answers; /${COMMAND} setup parakeet asks again.`
  void installEars($, s).catch(() => {})
  return "Parakeet is downloading; Apple's recognizer writes down your answers until it is ready."
}

// The natural voice's voices, from the file its install wrote; none when it is not installed.
async function kittenList($: EngineInterface, s: Settings): Promise<string[]> {
  try {
    return kittenVoices(String(await $.fs.read(kittenVoicesFile(s.vh))))
  } catch {
    return []
  }
}

// `/talk voices` and `/talk use <name>`, for the voice that speaks now. A picked voice is kept for
// every session and says a line at once.
async function voices($: EngineInterface, sub: 'voices' | 'use', wanted: string): Promise<string> {
  if (sub === 'use' && !wanted) return `Which voice? /${COMMAND} voices lists them, and /${COMMAND} use <name> picks one.`
  const s = await settings($)
  if (s.engine === 'kitten') {
    const list = await kittenList($, s)
    if (list.length === 0) return `Kitten's list of voices is missing (${tilde(kittenVoicesFile(s.vh), s.home)}); /${COMMAND} setup installs it again.`
    if (sub === 'voices') return `Kitten's ${list.length} voices; /${COMMAND} use <name> picks one for every session.\n${listKitten(list, s.kittenVoice)}`
    const voice = findKitten(list, wanted)
    if (!voice) return `No Kitten voice is called ${wanted}. /${COMMAND} voices lists them.`
    await $.store.set('kittenVoice', voice)
    void speak($, sampleLine(voice)).catch(() => {})
    return `Voice: ${voice} (${kittenKind(voice)}), for every session.`
  }
  const list = macVoices((await $.process.run(['/usr/bin/say', '-v', '?'])).stdout)
  if (sub === 'voices') return `The Mac's voices; /${COMMAND} use <name> picks one for every session, and /${COMMAND} setup installs the natural voice.\n${listMac(list, s.macVoice)}`
  const voice = findMac(list, wanted)
  if (!voice) return `No Mac voice is called ${wanted}. /${COMMAND} voices lists them.`
  await $.store.set('macVoice', voice.name)
  void speak($, sampleLine(voice.name)).catch(() => {})
  return `Voice: ${voice.name}, for every session.`
}

// ── answering by voice ──

// One listener at a time, behind its relay (--once): after each reply, one that hears the answer;
// while Claude works, one per turn of the main agent that hears interruption words only (spec D8,
// --interrupt-only), then the answer they open. A newer one, a prompt that starts a turn, /talk read
// and /talk off let go of the relay, and the listener ends with it. `listening` counts every stop,
// and each listen stops the one before: a listen remembers the count it started at, and gives up
// after each wait (the build, the engine's answers, the listener's end, the abort) once the count
// has moved, the last check right before its words are submitted. Like the voice, a reload forgets
// it, and the module's children die with it. `since` is when it started, for the band; `work` the
// turn it watches, null for an answer; `isPlain` once it said it listens without Apple's voice
// processing, and so plays no voice (plain).
type Relay = ReturnType<EngineInterface['process']['spawn']>
let listener: { relay: Relay; since: number; work: string | null; isPlain: boolean } | null = null
let listening = 0

// Listens for an answer asked for and not yet running (a build to wait for, the engine's answers): a
// reply queued meanwhile waits for that listener rather than play here. A listener while Claude
// works never plays the voice, nor one without voice processing, so a reply queued then (a voice's
// sample) is played here.
let opening = 0
const isUnheard = () => (listener === null || listener.work !== null || listener.isPlain) && opening === 0

// A listener started without Apple's voice processing (it could not start with it on this Mac): it
// listens, but the voice's echo would be all in its microphone, so it plays none and drops what it
// hears while one plays. The mod plays each reply itself, as read-only does (takeOver), and talking
// over it no longer stops it on speakers. Why is said once a session, the band says it while it
// listens (PLAIN_HINT).
let isPlainSaid = false

function plain($: EngineInterface, s: Settings, me: NonNullable<typeof listener>, why: string | undefined) {
  if (listener !== me) return
  me.isPlain = true
  if (!isPlainSaid) {
    isPlainSaid = true
    $.ui.log(plainLine(why ?? 'it could not start with it', tilde(`${stateFolder(s.vh)}/listen.log`, s.home)))
  }
  if (speaking?.queue && isUnheard()) void takeOver($, speaking)
}

// The main agent's turn while it runs (turn.start to turn.complete), and the one an interruption is
// aborting, with what its end wakes. The words of an interruption wait for that end, ABORT_WAIT_MS at
// most once the abort is accepted.
let working: string | null = null
let aborting: { turnId: string; ended: () => void } | null = null
const ABORT_WAIT_MS = 5000

// What this session's listener hears that will be sent (spec D7, mic.json's `hearing`): the listener
// (its `listening` count) whose answer has come and is being sent, and until when a voice talked
// over counts as heard.
let capturing: number | null = null
let talkedOverUntil = 0

function stopListening() {
  listening += 1
  const l = listener
  listener = null
  void l?.relay.return(undefined as never).catch(() => {})
}

// The build under way in this session: listening waits for it, and never starts before it ends.
let building: Promise<void> | null = null

// Whether the listener can run here: built from this plugin's sources ('ready'), to be built first
// ('build'), or why not (no Command Line Tools: checked first, since xcrun would open Apple's
// install dialog).
async function listenerState($: EngineInterface, s: Settings): Promise<'ready' | 'build' | string> {
  const succeeds = (argv: string[]) => $.process.run(argv, { timeoutMs: 15000 }).then((r) => r.exitCode === 0, () => false)
  if (await succeeds(buildArgv($.plugin.root, s.vh, true))) return 'ready'
  if (await succeeds(['/usr/bin/xcode-select', '-p'])) return 'build'
  return NO_TOOLS
}

// Listening stops for this session, and says why in the transcript; speaking goes on, and the
// microphone is another session's to take.
async function listeningOff($: EngineInterface, why: string) {
  stopListening()
  if ((await read($, mode)) === 'talk') await update($, mode, () => 'read')
  await releaseMic($).catch(() => {})
  $.ui.log(`grimoire-voice: ${why} Replies are still read aloud, and /${COMMAND} listens again.`)
}

// The listener built into the voice folder (listen/build.sh, a few seconds), its progress on the
// status line. A listen asked for meanwhile waits for it (listen).
function build($: EngineInterface, s: Settings): Promise<void> {
  building ??= (async () => {
    let failed = ''
    $.ui.status('grimoire-voice: building the listener on this Mac')
    try {
      const built = await $.process.run(buildArgv($.plugin.root, s.vh), { timeoutMs: 300000 })
      if (built.exitCode !== 0) failed = lastLine(built.stderr) || `build.sh ended with exit code ${built.exitCode}.`
    } catch (err) {
      failed = `build.sh could not run (${message(err)}).`
    }
    $.ui.status(undefined)
    if (failed) return listeningOff($, `The listener could not be built: ${failed}`)
  })().finally(() => {
    building = null
  })
  return building
}

// One listener: while Claude works, for its turn (`working`), else for the answer to a reply. It
// stops the one before at once, and starts after a build under way, only if nothing stopped
// listening or started another since, only while the turn it was asked for still runs (or none
// does), and only in the session holding the microphone (spec D7), once no other session's voice
// plays (the microphone's poll starts it again after that voice). It plays this session's voice
// alone (--play). Its JSON lines arrive in pieces on the relay's output: what it says of the voice
// (heardVoice), and an interruption (interrupt), is acted on as it comes, while its turn lasts; how
// it ended decides what follows (settle). Once it has ended, or did not start, a reply left unread
// is played by the mod (takeOver), unless a listener for its answer is on its way.
async function listen($: EngineInterface) {
  stopListening()
  const turn = listening
  const work = working
  if (work === null) opening += 1
  let isOpening = work === null
  const opened = () => {
    if (isOpening) opening -= 1
    isOpening = false
  }
  try {
    if (building) await building.catch(() => {})
    const [m, s, env, since, w] = await Promise.all([
      read($, mode),
      settings($),
      $.process.hookEnv().catch(() => ({}) as Record<string, string>),
      $.clock.now().catch(() => 0),
      who($),
    ])
    if (turn !== listening || m !== 'talk' || work !== working) return
    const [mic, speaker] = await Promise.all([readMic($, s.vh, w, since), readSpeaker($, s.vh, w, since)])
    if (turn !== listening || work !== working) return
    if (mic.live?.session !== w.session) {
      owned = false
      micElsewhere = mic.live !== null
      return
    }
    owned = true
    micElsewhere = false
    startMic($)
    if (speaker.live && speaker.live.session !== w.session) {
      pausedForVoice = true
      return
    }
    const hasEars = await $.fs.exists(parakeetMarker(s.vh)).catch(() => false)
    const relay = $.process.spawn({ argv: relayArgv(s.vh, s.pauses, env.CLAUDE_PID, work !== null, w.key, hasEars ? $.plugin.root : undefined) })
    const me = { relay, since, work, isPlain: false }
    listener = me
    opened()
    // The band shows it from now, not from its next poll: the checks above take a moment.
    if (isPolling) startBand($)
    const events: ListenerEvent[] = []
    let interrupted: Promise<boolean> | null = null
    let rest = ''
    let failed = ''
    try {
      for await (const piece of relay) {
        if (piece.stream !== 'stdout') continue
        const lines = listenerLines(rest + piece.text)
        rest = lines.rest
        events.push(...lines.events)
        for (const e of lines.events) {
          if (turn !== listening) continue
          if (e.type === 'ready' && e.voiceProcessing === false) plain($, s, me, e.why)
          else if (e.type === 'speaking') heardVoice($, e)
          else if (e.type === 'interrupt' && work !== null && interrupted === null) interrupted = interrupt($, work, turn)
          else if (e.type === 'utterance') {
            capturing = turn
            void sayHearing($).catch(() => false)
          }
        }
      }
    } catch (err) {
      failed = `The listener could not start (${message(err)}).`
    } finally {
      if (listener === me) listener = null
    }
    await settle($, s, failed ? { kind: 'failed', why: failed } : heard(events), turn, work === null ? null : (interrupted ?? Promise.resolve(false)))
  } finally {
    opened()
    if (speaking?.queue && isUnheard()) void takeOver($, speaking)
  }
}

// How a listener ended, once it has: nothing follows if listening stopped or a prompt started a turn
// since it began (`turn`), even after its end, since that turn runs now and the answer would land in
// it. Otherwise an answer is submitted as the person's own words, and the voice stops: they are
// answering. A listener while Claude works (`interrupted` not null) sends only the words of an
// interruption that aborted its turn, once that turn has ended, and only if nothing stopped it
// meanwhile (a typed prompt wins). The next turn, or reply, listens again. A stop from the
// listener's menu, or a failure (a locale this Mac cannot recognize itself, a permission refused),
// turns listening off with its reason; a listener that ended without a word is said once, and the
// next reply starts another. Words are sent only while this session still holds the microphone
// (spec D7): one that lost it meanwhile shows them, unsent.
async function settle($: EngineInterface, s: Settings, end: Heard, turn: number, interrupted: Promise<boolean> | null) {
  try {
    await settled($, s, end, turn, interrupted)
  } finally {
    if (capturing === turn) capturing = null
  }
}

async function settled($: EngineInterface, s: Settings, end: Heard, turn: number, interrupted: Promise<boolean> | null) {
  if (turn !== listening) return
  if (end.kind === 'sent') {
    if (interrupted !== null && (!(await interrupted) || turn !== listening)) return
    const isMine = await holdsMic($)
    if (turn !== listening) return
    if (!isMine) {
      $.ui.toast(`grimoire-voice: another session took the microphone, so these words were not sent: ${end.text.slice(0, 200)}`, { timeoutMs: 12000 })
      return
    }
    stopVoice('an answer')
    await $.prompt.submit({ text: end.text, asUser: true }).catch((err: unknown) => {
      $.ui.toast(`grimoire-voice: your spoken answer could not be sent (${message(err)}): ${end.text.slice(0, 200)}`, { timeoutMs: 12000 })
    })
  } else if (end.kind === 'stopped') {
    await listeningOff($, 'Listening was paused from its menu bar icon.')
  } else if (end.kind === 'failed') {
    await listeningOff($, end.why)
  } else if (end.kind === 'crashed') {
    $.ui.toast(`grimoire-voice: the listener stopped unexpectedly (its log: ${tilde(`${stateFolder(s.vh)}/listen.log`, s.home)}). It listens again after the next reply.`, { timeoutMs: 12000 })
  }
}

// An interruption word heard while Claude works (spec D8): the turn the listener watches is aborted,
// if it still runs and nothing stopped that listener since, and the voice with it; then its end is
// awaited, so that the words said with the interruption go in only once it has ended. Resolves
// whether it was aborted. A turn that has ended meanwhile aborts nothing: $.turn.abort names the
// turn, and rejects for any other, so the next one is never stopped. An abort refused while the
// turn still runs is said, and a new listener watches the turn. From the word on, mic.json says the
// person is heard (spec D7), and nothing is aborted once another session holds the microphone.
async function interrupt($: EngineInterface, turnId: string, turn: number): Promise<boolean> {
  if (working !== turnId || turn !== listening) return false
  let ended = () => {}
  const end = new Promise<void>((resolve) => {
    ended = resolve
  })
  aborting = { turnId, ended }
  const isMine = await sayHearing($).catch(() => false)
  if (!isMine || working !== turnId || turn !== listening) {
    if (aborting?.turnId === turnId) aborting = null
    return false
  }
  stopVoice('an interruption')
  try {
    await $.turn.abort({ turnId })
  } catch (err) {
    if (aborting?.turnId === turnId) aborting = null
    if (working === turnId && turn === listening) {
      $.ui.toast(`grimoire-voice: Claude could not be stopped by voice (${message(err)}). Esc stops it.`, { timeoutMs: 12000 })
      void listen($).catch(() => {})
    }
    return false
  }
  if (aborting?.turnId === turnId) await Promise.race([end, $.clock.sleep(ABORT_WAIT_MS)])
  if (aborting?.turnId === turnId) aborting = null // its end never came: no longer under way
  return true
}

// `/talk` and `/talk read`: listening too, or speaking only. Listening needs the listener: built
// already, built now in the background, or, without the Command Line Tools, voice read-only with
// what to install. Claude is told about voice only when it turns on from off: the section is the same.
// `isNow` false is the roast's dialog: typed, inside a turn about to run, whose start brings the
// listener for interruption words; called by Claude (the Skill tool), inside a turn running, which
// gets it now. Listening takes the microphone only when no other session holds it (spec D7): one
// that does keeps it, and it comes here with this session's next reply. Read-only lets go of it.
async function turnOn($: EngineInterface, was: VoiceMode, want: 'read' | 'talk', isNow = true) {
  const fromOff = was === 'off'
  const context = fromOff ? [SECTION] : undefined
  if (want === 'read') {
    stopListening()
    await update($, mode, () => 'read')
    await releaseMic($).catch(() => {})
    if (!fromOff) return { text: `Listening off: replies are still read aloud. /${COMMAND} listens again; /${COMMAND} off turns voice off.`, isTextDisplayOnly: true as const }
    return { text: `${READ_ON}${await firstTime($)}`, context, isTextDisplayOnly: true as const }
  }
  const s = await settings($)
  const can = building ? 'build' : await listenerState($, s)
  if (can !== 'ready' && can !== 'build') {
    await update($, mode, () => 'read')
    return { text: `${fromOff ? 'Voice on, read-only' : 'Voice stays read-only'}. ${can}${fromOff ? await firstTime($) : ''}`, context, isTextDisplayOnly: true as const }
  }
  await update($, mode, () => 'talk')
  const isMine = await claimFreeMic($).catch(() => false)
  startMic($)
  const built = isNow ? ' The listener is built on this Mac first, once; it listens as soon as it is ready.' : ' The listener is built on this Mac first, once.'
  const text = `${TALK_ON}${can === 'build' ? built : ''}${isMine ? '' : ` ${MIC_ELSEWHERE}`}${fromOff ? await firstTime($) : ''}`
  if (can === 'build') void build($, s).catch(() => {})
  if (isMine && (isNow || working !== null)) void listen($).catch(() => {})
  return { text, context, isTextDisplayOnly: true as const }
}

// ── several sessions (spec D7) ──

// Who this session is in the files every session shares: its id (its Claude Code's pid when the id
// cannot be read, so two such sessions still differ), its Claude Code's pid, and its id as a name.
type Who = { session: string; pid: number; key: string }

async function who($: EngineInterface): Promise<Who> {
  const [id, env] = await Promise.all([$.session.id().catch(() => ''), $.process.hookEnv().catch(() => ({}) as Record<string, string>)])
  const pid = Number(env.CLAUDE_PID) || 0
  const session = id || `pid-${pid}`
  return { session, pid, key: sessionKey(session) }
}

const voiceFolder = async ($: EngineInterface) => voiceHome((await $.env.get('HOME').catch(() => undefined)) ?? '')
const timeNow = ($: EngineInterface) => $.clock.now().catch(() => 0)

// Whether another session's Claude Code still runs (kill -0 answers for a process of this user),
// each answer kept ALIVE_MS. One that cannot be asked counts as running: nothing is taken from it.
const lives = new Map<number, { isAlive: boolean; at: number }>()

async function isAlive($: EngineInterface, pid: number, now: number): Promise<boolean> {
  if (pid <= 0) return false
  const known = lives.get(pid)
  if (known && now - known.at < ALIVE_MS) return known.isAlive
  const ran = await $.process.run(['/bin/kill', '-0', String(pid)], { timeoutMs: 2000 }).catch(() => null)
  const isAlive = ran === null || ran.exitCode === 0
  lives.set(pid, { isAlive, at: now })
  return isAlive
}

// A shared file as read: what it says (null when missing), whether it was read whole (one being
// written can read part written, and is then neither free nor held: read again, once), and the
// version a write or a removal is made at (0 for a missing file: written only while still missing).
type Shared<T> = { value: T | null; isKnown: boolean; version: number }

async function readShared<T>($: EngineInterface, path: string, of: (text: string | null) => T | null): Promise<Shared<T>> {
  for (let tries = 0; ; tries += 1) {
    const stat = await $.fs.stat(path).catch(() => null)
    if (!stat) return { value: null, isKnown: true, version: 0 }
    const value = of(await $.fs.read(path).then(String, () => null))
    if (value !== null || tries > 0) return { value, isKnown: value !== null, version: stat.version ?? -1 }
    await $.clock.sleep(20)
  }
}

// mic.json and voice.json, with `live` the holder unless it has gone (its Claude Code has ended; for
// voice.json, its voice outlasted any reply). This session's own is live to itself whatever its pid.
async function readMic($: EngineInterface, vh: string, w: Who, now: number): Promise<Shared<Mic> & { live: Mic | null }> {
  const r = await readShared($, micFile(vh), micOf)
  const v = r.value
  return { ...r, live: v && (v.session === w.session || (await isAlive($, v.pid, now))) ? v : null }
}

async function readSpeaker($: EngineInterface, vh: string, w: Who, now: number): Promise<Shared<Speaker> & { live: Speaker | null }> {
  const r = await readShared($, speakerFile(vh), speakerOf)
  const v = r.value
  const isLive = v && (v.session === w.session || (now - v.since < SPEAKER_MAX_MS && (await isAlive($, v.pid, now))))
  return { ...r, live: isLive ? v : null }
}

// How many voices of other sessions are queued before `entry`. One whose session has gone, or older
// than any wait, is removed on the way.
async function aheadOf($: EngineInterface, vh: string, w: Who, entry: string | null, now: number): Promise<number> {
  const dir = voicesFolder(vh)
  const names = (await $.fs.list(dir).catch(() => [])).map((e) => e.name)
  let ahead = 0
  for (const name of names) {
    const e = entryOf(name)
    if (!e || e.key === w.key || (entry !== null && name >= entry)) continue
    if (now - e.at < ENTRY_MAX_MS && (await isAlive($, e.pid, now))) ahead += 1
    else void $.fs.remove(`${dir}/${name}`).catch(() => {})
  }
  return ahead
}

// The state folder private (0700) and its queue's folder made, before this session writes there.
let privateMade: Promise<boolean> | null = null

function makePrivate($: EngineInterface, vh: string): Promise<boolean> {
  privateMade ??= $.process.run(privateArgv(vh), { timeoutMs: 5000 }).then(
    (r) => r.exitCode === 0,
    () => false,
  )
  return privateMade.then((isMade) => {
    if (!isMade) privateMade = null
    return isMade
  })
}

// This session's voice waits its turn: queued in voices/ (named for when its reply finished), it
// looks every WAIT_MS until nothing holds it back (micBlocker: a voice queued before it, another
// session's voice playing, the person answering the session holding the microphone), and, while
// another session holds the microphone, until that has lasted SILENCE_MS. Then it takes voice.json
// (only while it stands as read: of two voices, one wins and the other waits on), and, for a reply
// that listens, the microphone (takeMic). Resolves false once the voice is cut.
async function waitTurn($: EngineInterface, vh: string, voice: Voice, isAnswer: boolean): Promise<boolean> {
  const signal = voice.stop.signal
  const w = await who($)
  voice.release = () => {
    const { entry, token } = voice
    voice.entry = null
    voice.token = null
    if (entry !== null) void $.fs.remove(`${voicesFolder(vh)}/${entry}`).catch(() => {})
    if (token !== null) void $.fs.remove(speakerFile(vh), { ifVersion: token }).catch(() => {})
  }
  await makePrivate($, vh)
  if (signal.aborted) return false
  queued += 1
  const entry = voiceEntry(await timeNow($), queued, w.pid, w.key)
  if (await $.fs.write(`${voicesFolder(vh)}/${entry}`, '').then(() => true, () => false)) voice.entry = entry
  let quietSince: number | null = null
  while (!signal.aborted) {
    const now = await timeNow($)
    const [ahead, speaker, mic] = await Promise.all([aheadOf($, vh, w, voice.entry, now), readSpeaker($, vh, w, now), readMic($, vh, w, now)])
    if (signal.aborted) break
    const isFree = micBlocker(w.session, { ahead, speaker: speaker.live, mic: mic.live }) === null && speaker.isKnown && mic.isKnown
    quietSince = isFree ? (quietSince ?? now) : null
    const isOthers = mic.live !== null && mic.live.session !== w.session
    if (isFree && (!isOthers || now - (quietSince ?? now) >= SILENCE_MS) && (await takeTurn($, vh, w, voice, speaker.version, now, isAnswer))) return true
    if (signal.aborted) break
    await $.clock.sleep(WAIT_MS)
  }
  endVoice(voice)
  return false
}
let queued = 0

// voice.json taken at the version read, then the microphone for a reply that listens (still, if
// /talk read came while it waited), or, for a voice that only plays, quiet from the session holding
// it. Either failing gives voice.json back.
async function takeTurn($: EngineInterface, vh: string, w: Who, voice: Voice, version: number, now: number, isAnswer: boolean): Promise<boolean> {
  const speaker: Speaker = { session: w.session, pid: w.pid, since: now }
  const took = await $.fs.write(speakerFile(vh), JSON.stringify(speaker), { ifVersion: version }).catch(() => null)
  if (!took?.isSet) return false
  voice.token = took.version
  if (voice.stop.signal.aborted) {
    endVoice(voice)
    return false
  }
  const isTalk = isAnswer && (await read($, mode)) === 'talk'
  if (isTalk ? await takeMic($, vh, w, voice) : await waitQuiet($, vh, w, voice, false)) return true
  const token = voice.token
  voice.token = null
  if (token !== null) await $.fs.remove(speakerFile(vh), { ifVersion: token }).catch(() => {})
  return false
}

// A finished reply takes the microphone (spec D7): at once when it is this session's or free, else
// from the session holding it unless the person has started answering that one, at the version read,
// so of two sessions taking it at once one wins and the other waits on. The one that held it stops
// its listener on seeing it gone (pollMic); this one waits for that (waitQuiet), so two listeners
// never hear at once. The taker writes session, pid and since, and hearing false.
async function takeMic($: EngineInterface, vh: string, w: Who, voice: Voice): Promise<boolean> {
  const now = await timeNow($)
  const mic = await readMic($, vh, w, now)
  if (mic.live?.session === w.session) return (owned = true)
  if (mic.live?.hearing || !mic.isKnown || voice.stop.signal.aborted) return false
  const taken: Mic = { session: w.session, pid: w.pid, since: now, hearing: false }
  const set = await $.fs.write(micFile(vh), JSON.stringify(taken), { ifVersion: mic.version }).catch(() => null)
  if (!set?.isSet) return false
  owned = true
  micElsewhere = false
  pausedForVoice = false
  if (mic.live !== null) await waitQuiet($, vh, w, voice, true)
  return true
}

// Until no listener runs (the live state off, or stale), QUIET_MS at most: the session that held the
// microphone stops its listener on seeing it taken, or this voice playing (pollMic). A voice that
// does not take the microphone gives way, resolving false, once the person is heard answering the
// session holding it.
async function waitQuiet($: EngineInterface, vh: string, w: Who, voice: Voice, isTaken: boolean): Promise<boolean> {
  const start = await timeNow($)
  for (;;) {
    const now = await timeNow($)
    if (voice.stop.signal.aborted) return false
    if (!isTaken) {
      const mic = await readMic($, vh, w, now)
      if (!mic.live || mic.live.session === w.session) return true
      if (mic.live.hearing) return false
    }
    if (!isListening(await $.fs.read(liveFile(vh)).then(String, () => null), now) || now - start >= QUIET_MS) return true
    await $.clock.sleep(QUIET_POLL_MS)
  }
}

// `/talk` takes the microphone only when no other session holds it: missing, or its holder gone.
async function claimFreeMic($: EngineInterface): Promise<boolean> {
  const [vh, w, now] = await Promise.all([voiceFolder($), who($), timeNow($)])
  await makePrivate($, vh)
  const mic = await readMic($, vh, w, now)
  if (mic.live?.session === w.session) return (owned = true)
  if (mic.live !== null || !mic.isKnown) {
    micElsewhere = mic.live !== null
    return (owned = false)
  }
  const taken: Mic = { session: w.session, pid: w.pid, since: now, hearing: false }
  const set = await $.fs.write(micFile(vh), JSON.stringify(taken), { ifVersion: mic.version }).catch(() => null)
  owned = set?.isSet === true
  micElsewhere = !owned
  return owned
}

// /talk off, /talk read, listening turned off and the session's end let go of the microphone, if
// this session (or the one that ended) holds it.
async function releaseMic($: EngineInterface, session?: string) {
  owned = false
  pausedForVoice = false
  micElsewhere = false
  const [vh, w] = await Promise.all([voiceFolder($), who($)])
  const mic = await readShared($, micFile(vh), micOf)
  if (mic.value && mic.value.session === (session ?? w.session)) await $.fs.remove(micFile(vh), { ifVersion: mic.version }).catch(() => {})
}

// Whether this session holds the microphone now, read from mic.json: a listener acts on what it
// heard (sends it, aborts a turn) only then.
async function holdsMic($: EngineInterface): Promise<boolean> {
  const [vh, w, now] = await Promise.all([voiceFolder($), who($), timeNow($)])
  return (await readMic($, vh, w, now)).live?.session === w.session
}

// What this session knows of the microphone, as last read: it holds it, another live session does,
// or its listener was stopped for another session's voice and starts again once that ends.
let owned = false
let micElsewhere = false
let pausedForVoice = false

// Whether the person is heard here, in words that will be sent (mic.json's hearing): an answer from
// its first word (the live state's hearing) until sent or dropped (`capturing`), an interruption
// until its turn has ended (`aborting`), and a voice just talked over.
async function isHearing($: EngineInterface, vh: string, now: number): Promise<boolean> {
  if (aborting !== null || (capturing !== null && capturing === listening) || now < talkedOverUntil) return true
  const l = listener
  if (!l) return false
  const live = await $.fs.read(liveFile(vh)).then(String, () => null)
  return bandOf(live, now, { listeningSince: l.since, isSpeaking: false }).mode === 'hearing'
}

// hearing written to mic.json when it changed, by this session only while it holds it (one write at
// a time here). Resolves whether it holds it.
let saying: Promise<boolean> = Promise.resolve(false)

function sayHearing($: EngineInterface): Promise<boolean> {
  saying = saying.then(
    () => writeHearing($),
    () => writeHearing($),
  )
  return saying
}

async function writeHearing($: EngineInterface): Promise<boolean> {
  const [vh, w, now] = await Promise.all([voiceFolder($), who($), timeNow($)])
  const mic = await readMic($, vh, w, now)
  if (mic.value?.session !== w.session) return false
  const hearing = await isHearing($, vh, now)
  if (hearing === mic.value.hearing) return true
  const set = await $.fs.write(micFile(vh), JSON.stringify({ ...mic.value, hearing } satisfies Mic), { ifVersion: mic.version }).catch(() => null)
  return set?.isSet === true || (await holdsMic($))
}

// The microphone's poll, every MIC_POLL_MS while listening is on here: a session that lost the
// microphone stops its listener at once; the one holding it writes hearing, stops its listener while
// another session's voice plays, unless the person is answering, and starts it again after. Like
// the band's, one chain, replaced by each start, ending itself once listening is off.
let micPolls = 0
let isMicPolling = false

function stopMic() {
  micPolls += 1
  isMicPolling = false
}

function startMic($: EngineInterface) {
  if (isMicPolling) return
  stopMic()
  isMicPolling = true
  const me = micPolls
  const step = async (): Promise<void> => {
    if (me !== micPolls) return
    const isOn = await pollMic($, () => me === micPolls).catch(() => true)
    if (me !== micPolls) return
    isMicPolling = isOn
    if (isOn) $.clock.after(MIC_POLL_MS, () => void step().catch(() => {}))
  }
  void step().catch(() => {})
}

async function pollMic($: EngineInterface, isCurrent: () => boolean): Promise<boolean> {
  if ((await read($, mode)) !== 'talk') return false
  const [vh, w, now] = await Promise.all([voiceFolder($), who($), timeNow($)])
  const mic = await readMic($, vh, w, now)
  if (!isCurrent()) return false
  if (!mic.isKnown) return true
  const isMine = mic.live?.session === w.session
  if (owned && !isMine) {
    pausedForVoice = false
    stopListening()
  }
  owned = isMine
  micElsewhere = mic.live !== null && !isMine
  if (!isMine) return true
  await sayHearing($)
  const speaker = await readSpeaker($, vh, w, now)
  if (!isCurrent()) return false
  const isOthers = speaker.live !== null && speaker.live.session !== w.session
  if (isOthers && (listener !== null || opening > 0) && !(await isHearing($, vh, now))) {
    pausedForVoice = true
    stopListening()
  } else if (!isOthers && pausedForVoice && listener === null && opening === 0) {
    pausedForVoice = false
    void listen($).catch(() => {})
  }
  return true
}

// What a session left behind when its module reloaded: its voices in the queue and voice.json.
async function tidy($: EngineInterface) {
  const [vh, w] = await Promise.all([voiceFolder($), who($)])
  const names = (await $.fs.list(voicesFolder(vh)).catch(() => [])).map((e) => e.name)
  for (const name of names) if (entryOf(name)?.key === w.key) await $.fs.remove(`${voicesFolder(vh)}/${name}`).catch(() => {})
  const speaker = await readShared($, speakerFile(vh), speakerOf)
  if (speaker.value?.session === w.session) await $.fs.remove(speakerFile(vh), { ifVersion: speaker.version }).catch(() => {})
}

// ── always on (spec D1) ──

// Once per session, where a person is at it (session.start under the REPL, or the first client
// attaching, as the desktop app does): voice on, speaking and listening, as `/talk` turns it on,
// unless voice is already on or cannot run here (said in the transcript). A session already under
// way (resumed) is told as /talk tells it, in a note. Never again in this session, a reload or a
// client attaching again included, so /talk off holds.
let isAlwaysLooking = false

async function alwaysOn($: EngineInterface) {
  if (isAlwaysLooking || (await read($, isAlwaysChecked))) return
  isAlwaysLooking = true
  try {
    await update($, isAlwaysChecked, () => true)
    if ((await $.store.get('isAlwaysOn')) !== true || (await read($, mode)) !== 'off') return
    const why = whyNot(await $.session.info())
    if (why) return $.ui.log(`grimoire-voice: always on stays off in this session. ${why}`)
    const turned = await turnOn($, 'off', 'talk')
    startBand($)
    if ((await $.session.turns().catch(() => 0)) > 0) await $.session.append({ message: { type: 'user', content: [{ type: 'text', text: SECTION }] } }).catch(() => {})
    $.ui.log(`grimoire-voice: ${ALWAYS_NOTE} ${turned.text}`)
  } finally {
    isAlwaysLooking = false
  }
}

// `/talk always` and `/talk always off`: kept for every session from now on.
async function alwaysCommand($: EngineInterface, args: string, was: VoiceMode): Promise<string> {
  const want = argument(args).toLowerCase()
  if (want !== '' && want !== 'on' && want !== 'off') return usage(was, (await $.store.get('isAlwaysOn')) === true)
  await $.store.set('isAlwaysOn', want !== 'off')
  return alwaysText(want !== 'off', was === 'off')
}

// ── the roast offer (spec D13) ──

// The dialog, when grimoire's roast starts while voice is off here, unless "Don't ask again" was
// answered (in any session) or voice cannot run here: voice on, read-only, or nothing. It runs while
// the roast's prompt is expanded, so the turn waits for the answer, and the lines reach this very
// roast. What turning on says goes to the transcript (this is no command, with no output of its
// own). The first time voice ever turns on, the question about the natural voice (firstTime)
// follows the answer: one dialog after the other, never both at once, and its download runs in the
// background. A dialog dismissed, or with no one to answer it (a -p run), rejects: "Not now".
// Resolves whether voice was turned on here.
async function roastOffer($: EngineInterface): Promise<boolean> {
  if ((await $.store.get('isRoastOfferOff')) === true || whyNot(await $.session.info())) return false
  let answer = ROAST_NOT_NOW
  try {
    answer = await $.ui.ask(ROAST_ASK, { options: [ROAST_TALK, ROAST_READ, ROAST_NOT_NOW, ROAST_NEVER], header: 'Voice' })
  } catch {
    return false
  }
  if (answer === ROAST_NEVER) {
    await $.store.set('isRoastOfferOff', true)
    $.ui.log(`grimoire-voice: ${ROAST_NEVER_NOTE}`)
    return false
  }
  if (answer !== ROAST_TALK && answer !== ROAST_READ) return false
  const was = await read($, mode)
  if (was !== 'off') return false
  const turned = await turnOn($, was, answer === ROAST_TALK ? 'talk' : 'read', false)
  startBand($)
  $.ui.log(`grimoire-voice: ${turned.text}`)
  return (await read($, mode)) !== 'off'
}

// `/talk ask-on-roast`: the offer back, for every session.
async function roastOfferCommand($: EngineInterface): Promise<string> {
  const wasOff = (await $.store.get('isRoastOfferOff')) === true
  if (wasOff) await $.store.set('isRoastOfferOff', false)
  return roastOfferText(wasOff)
}

// ── the band (spec D12) ──

// What the band shows in this session, worked out again at each poll: while this session's listener
// runs, what its live state says (state/live.json), Starting until it says; Speaking while the voice
// reads a reply here (not while it waits its turn), or the listener says it plays it; with no
// listener here while another session holds the microphone, that (spec D7). Resolves how long to
// wait before the next poll, quick while the band shows something that moves, or null once voice is
// off here or the band is hidden (for every session, /talk band off): the band is then cleared, and
// the poll ends. A poll that is no longer current (`isCurrent`, a stop came
// while it read) writes nothing, so it never puts back a band /talk off has just cleared.
async function pollBand($: EngineInterface, vh: string, isCurrent: () => boolean): Promise<number | null> {
  const [m, isHidden] = await Promise.all([read($, mode), $.store.get('isBandHidden')])
  let now = BAND_OFF
  if (m !== 'off' && isHidden !== true) {
    const l = listener
    const live = l ? await $.fs.read(liveFile(vh)).then(String, () => null) : null
    const voice = speaking
    const isSpeaking = voice !== null && !voice.isWaiting && (voice.queue === null || voice.queue.isHeard)
    now = bandOf(live, await $.clock.now(), { listeningSince: l?.since ?? null, isSpeaking, isElsewhere: m === 'talk' && l === null && micElsewhere })
  }
  if (!isCurrent()) return null
  if (!sameBand(await read($, band), now)) await update($, band, () => now)
  if (m === 'off' || isHidden === true) return null
  return now.mode === 'off' || now.mode === 'elsewhere' ? BAND_SLOW_MS : BAND_FAST_MS
}

// The band's poll: one chain of waits, and only while the band can show, voice on in this session
// and the band not hidden. Turning voice on starts it (so does /talk band on, and a session that
// starts with voice already on); it ends itself once voice is off or the band hidden, and the
// session's end stops it. Each start replaces the chain before it: `polling` counts the starts and
// stops, and a chain whose count has moved stops at its next wait, before it polls. (Its wait is not
// cancelled: a timer cancelled under the test kit held back the next command.) A copy of the module
// that a reload replaced keeps its own chain until it unloads (clock.after).
let polling = 0
let isPolling = false

function stopBand() {
  polling += 1
  isPolling = false
}

function startBand($: EngineInterface) {
  stopBand()
  isPolling = true
  const me = polling
  const step = async (vh: string): Promise<void> => {
    if (me !== polling) return
    const wait = await pollBand($, vh, () => me === polling).catch(() => BAND_SLOW_MS)
    if (me !== polling) return
    isPolling = wait !== null
    if (wait !== null) $.clock.after(wait, () => void step(vh).catch(() => {}))
  }
  void $.env.get('HOME').catch(() => undefined).then((home) => step(voiceHome(home ?? ''))).catch(() => {})
}

// Where the meter failed (ui.fault), per surface: the band draws its one line there until `until`,
// then the meter again (voice.ts, meterRest). A reload starts the module's variables over, so the
// meter is tried at once.
const meterRests = new Map<string, MeterRest>()

// Draws the band again once the wait is over, so the meter is tried again. A timer that fires early
// waits the rest: drawn before `until`, the band would keep its line with nothing to draw it again.
function retryMeter($: EngineInterface, rest: MeterRest, ms: number) {
  $.clock.after(ms, () =>
    void $.clock.now().then((now) => (now < rest.until ? retryMeter($, rest, rest.until - now) : $.ui.invalidate('ui.render'))).catch(() => {}),
  )
}

// `/talk band`, `/talk band on` and `/talk band off`: hidden or shown for every session, at once here.
async function bandCommand($: EngineInterface, args: string): Promise<string> {
  const want = argument(args).toLowerCase()
  if (want !== 'on' && want !== 'off') return bandText((await $.store.get('isBandHidden')) === true, false)
  await $.store.set('isBandHidden', want === 'off')
  if (want === 'off') {
    stopBand()
    await update($, band, () => BAND_OFF)
  } else if ((await read($, mode)) !== 'off') {
    startBand($)
  }
  return bandText(want === 'off', true)
}

// `/talk pause` and `/talk pause <seconds> [<seconds left open>]`: kept for every session, passed to
// the next listener.
async function pauseCommand($: EngineInterface, args: string): Promise<string> {
  const now = (await settings($)).pauses
  const wanted = pauseArgs(args, now)
  if (wanted === null) return pauseText(now, false)
  if (typeof wanted === 'string') return wanted
  await Promise.all([$.store.set('pause', wanted.pause), $.store.set('openPause', wanted.openPause)])
  return pauseText(wanted, true)
}

export const register: Register = (on) => {
  // The names are spelled here, not read from COMMAND and TOOL, so `claude plugin validate` checks
  // them against the names Claude Code ships; the tests hold them to the constants. A tool refused
  // here (a policy, a host without tools) leaves the command as it is: only asking in words is lost.
  // `immediate`: `/talk` typed while Claude works runs at once and leaves the turn running. Left out,
  // the command waited for the turn's end, and a client could stop the turn to run it: `/talk off`
  // stopped Claude's work along with the voice. Every subcommand is safe mid-turn (turnOn listens for
  // interruption words when a turn runs).
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'talk', description: `Talk with Claude on a Mac: /${COMMAND} reads replies aloud and listens for your answers, /${COMMAND} read only reads, /${COMMAND} off stops`, argumentHint: 'read | off | always [off] | voices | use <name> | setup [parakeet] | pause <seconds> | band on|off | ask-on-roast', immediate: true })
    try {
      await $.tool.register({
        name: 'talk',
        description: TOOL_DESCRIPTION,
        inputSchema: {
          type: 'object',
          properties: {
            command: { type: 'string', enum: ['voices', 'use'], description: '"voices" lists them; "use" switches to the voice named in "name".' },
            name: { type: 'string', description: 'For "use": the voice, as "voices" lists it (grace, bf_emma, or Emma).' },
          },
          required: ['command'],
        },
        searchHint: 'voice: list the voices replies are read in, or switch to another',
      })
    } catch (err) {
      $.ui.log(`grimoire-voice: Claude cannot pick a voice when asked in words here (${message(err)}); /${COMMAND} use still works.`, { to: 'debug' })
    }
    // A reload keeps the session's mode: the band is polled again if voice is on, and the microphone
    // if listening is; what the module before left in the queue goes. Always on looks once a person
    // is at the session: now under the REPL, else when a client attaches (session.attach); a -p
    // run or the SDK, where nobody is, never opens the microphone.
    const was = await read($, mode)
    if (was !== 'off') startBand($)
    if (was === 'talk') startMic($)
    void tidy($).catch(() => {})
    if (e.isInteractive || e.surface !== null || (await $.session.surfaces().catch(() => [])).length > 0) void alwaysOn($).catch(() => {})
    return next(e)
  })

  on('session.attach', ($, e, next) => {
    void alwaysOn($).catch(() => {})
    return next(e)
  })

  // The session's end lets go of the microphone; a /clear goes on as a new session, which takes it
  // again with its next reply.
  on('session.end', async ($, e, next) => {
    stopBand()
    stopMic()
    stopListening()
    await releaseMic($, e.sessionId).catch(() => {})
    return next(e)
  })

  // What the command says is for the person; what the model needs to know rides in `context`.
  on('command.run', { command: 'talk' }, async ($, e) => {
    const sub = subcommand(e.args)
    const was = await read($, mode)
    if (sub === 'off') {
      stopVoice('voice off')
      stopListening()
      stopBand()
      stopMic()
      await releaseMic($).catch(() => {})
      await update($, band, () => BAND_OFF)
      if (was === 'off') return { text: 'Voice is already off in this session.', isTextDisplayOnly: true }
      await update($, mode, () => 'off')
      return { text: 'Voice off.', context: [OFF_NOTE], isTextDisplayOnly: true }
    }
    const why = whyNot(await $.session.info())
    if (why) return { text: why, isTextDisplayOnly: true }
    if (sub === 'setup') {
      const what = argument(e.args).toLowerCase()
      return { text: what === 'parakeet' ? await setupEars($) : what === 'kokoro' ? KOKORO_GONE : await setupOnDemand($), isTextDisplayOnly: true }
    }
    if (sub === 'voices' || sub === 'use') return { text: await voices($, sub, argument(e.args)), isTextDisplayOnly: true }
    if (sub === 'pause') return { text: await pauseCommand($, e.args), isTextDisplayOnly: true }
    if (sub === 'band') return { text: await bandCommand($, e.args), isTextDisplayOnly: true }
    if (sub === 'ask-on-roast') return { text: await roastOfferCommand($), isTextDisplayOnly: true }
    if (sub === 'always') return { text: await alwaysCommand($, e.args, was), isTextDisplayOnly: true }
    if (sub !== '' && sub !== 'read') return { text: usage(was, (await $.store.get('isAlwaysOn')) === true), isTextDisplayOnly: true }
    const want = sub === 'read' ? 'read' : 'talk'
    if (was === want) return { text: want === 'read' ? 'Voice is already on, read-only, in this session.' : 'Voice is already on in this session, listening after each reply.', isTextDisplayOnly: true }
    const turned = await turnOn($, was, want)
    startBand($)
    return turned
  }).catch(($, e, next) => ({ text: `grimoire-voice failed: ${(next.error.message ?? next.error.kind).slice(0, 160)}`, isTextDisplayOnly: true as const }))

  // Claude's way to `/talk voices` and `/talk use`, answered before the permission check: it changes
  // only which voice reads the replies.
  on('tool.call', { tool: 'mcp__grimoire-voice__talk' }, async ($, e) => {
    const input = e as unknown as { command?: unknown; name?: unknown }
    const why = whyNot(await $.session.info())
    if (why) return { result: why }
    return { result: await voices($, input.command === 'use' ? 'use' : 'voices', String(input.name ?? '')) }
  }).catch(($, e, next) => ({ deny: `grimoire-voice failed: ${(next.error.message ?? next.error.kind).slice(0, 160)}` }))

  // The section, last and on the session's side of the cache boundary, only while voice is on.
  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    if ((await read($, mode)) === 'off') return composed
    return { ...composed, sections: [...composed.sections.filter((s) => s.id !== SECTION_ID), { id: SECTION_ID, text: SECTION, scope: 'session' as const }] }
  })

  // Claude has stopped working. A turn aborted by voice keeps its listener, which hears the words to
  // send and wakes the interruption waiting for this end; one stopped otherwise (Esc) stops it, and
  // nothing listens until the next turn. A reply is spoken without waiting: the turn ends now, the
  // voice goes on (and a toast that fails in speak's catch is dropped, never left unhandled). A newer
  // reply cuts the older voice even when it has nothing to say itself. While listening is on, the
  // listener of the turn stops, and the reply takes the microphone once its turn comes (speak, spec
  // D7): its listener then hears the answer and plays the voice, so the person can talk over it.
  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      const a = aborting
      const isByVoice = e.isAborted && a?.turnId === e.turnId
      working = null
      if (a?.turnId === e.turnId) {
        aborting = null
        a.ended()
      }
      if (e.isAborted && !isByVoice) stopListening()
    }
    const now = e.agentId === undefined && !e.isAborted ? await read($, mode) : 'off'
    if (now !== 'off') {
      // The poll stopped at a session's end that left voice on (a /clear): the band follows again.
      if (!isPolling) startBand($)
      stopVoice('a newer reply')
      if (now === 'talk') {
        stopListening()
        startMic($)
      }
      const text = spoken(e.answer)
      if (text || now === 'talk') void speak($, text, true).catch(() => {})
    }
    return next(e)
  })

  // Claude starts working: a turn of the main agent, whatever started it. While listening is on, a
  // listener hears interruption words only, for this turn (spec D8); it stops the one before. A
  // subagent's turn is not Claude's to interrupt, and a session without the microphone starts none
  // (listen): a turn never takes it from another session.
  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    working = e.turnId
    if ((await read($, mode)) === 'talk') void listen($).catch(() => {})
    return next(e)
  })

  // grimoire's roast, as the engine names it: `/grimoire:roast`, `/roast` and the Skill tool all
  // report `grimoire:roast` (read from Claude Code 2.1.334 itself, with grimoire loaded); a preload
  // names it as its agent wrote it, so `roast` too. `pluginName` keeps out another plugin's roast
  // (`other:roast`) and a person's own skill called roast. While voice is off, the dialog first;
  // while voice is on, the spoken-question lines. Its text as the hooks beneath computed it stays,
  // and grows by these lines only; a hook that fails passes the roast's prompt through unchanged.
  on('skill.prompt', { skill: ['grimoire:roast', 'roast'], pluginName: 'grimoire' }, async ($, e, next) => {
    const computed = await next(e)
    const isTurnedOn = (await read($, mode)) === 'off' && (await roastOffer($))
    if ((await read($, mode)) === 'off') return computed
    return { ...computed, text: roastPrompt(computed.text, isTurnedOn) }
  })

  // A prompt that starts a turn stops the listener, whoever sent it (the person, another session, a
  // plugin, a schedule): an answer heard after it would land in that turn, and the turn's start
  // brings a listener for interruption words. One delivered into the running turn, or typed over it,
  // leaves the listener that watches it, unless an interruption is under way: a typed prompt then
  // wins over the words still to come. `/talk` itself starts or stops listening on its own, and the
  // mod's own spoken answer is sent once its listener has ended. Only a typed prompt stops the voice:
  // the person answered with the keyboard. Whatever happens here, the prompt goes on.
  on('prompt.submit', ($, e, next) => {
    const isOwnAnswer = e.origin.kind === 'plugin' && e.origin.name === $.plugin.name && e.origin.asUser === true
    const isTyped = e.origin.kind === 'composer'
    if (isTyped) stopVoice('a typed prompt')
    if (e.command?.name !== COMMAND && !isOwnAnswer && (e.turnId === undefined || (isTyped && aborting !== null))) stopListening()
    return next(e)
  }).catch(($, e, next) => next(e))

  // A surface tore the meter down: its one line stands in there, the band is drawn again at once
  // (the engine's own redraw draws nothing more for a meter that fails again), and once more when
  // the wait is over, to try the meter again. The surface's reason is logged, never read.
  on('ui.fault', async ($, e, next) => {
    if (e.element !== METER_KEY) return next(e)
    const now = await $.clock.now()
    const rest = meterRest(meterRests.get(e.surface), now)
    meterRests.set(e.surface, rest)
    $.ui.log(`grimoire-voice: the band's meter failed on ${e.surface} (${e.phase}: ${e.reason.split('\n')[0]!.slice(0, 200)}); its line stands in, and the meter is tried again in ${Math.round((rest.until - now) / 1000)} s.`, { to: 'debug' })
    $.ui.invalidate('ui.render')
    retryMeter($, rest, rest.until - now)
    return next(e)
  }).catch(($, e, next) => next(e))

  // The band above the prompt: the meter where the surface runs Client modules (it moves between
  // polls on the surface's own clock), one line of text elsewhere, and where the meter failed until
  // it is tried again. Nothing while it is off, or while a survey asks for the room.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const now = await read($, band)
    if (now.mode === 'off' || e.props.hasSurvey) return next(e)
    const rest = meterRests.get(e.surface)
    if ((e.surface === 'desktop' || e.surface === 'terminal') && (rest === undefined || (await $.clock.now()) >= rest.until)) {
      const { Box, Client } = $.ui.resolve(e)
      return (
        <Box flexDirection="row" width="100%">
          <Client key={METER_KEY} module="./meter.tsx" props={meterProps(now)} flexGrow={1} />
        </Box>
      )
    }
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box>
        <Text wrap="truncate-end">{bandLine(now)}</Text>
      </Box>
    )
  })
}
