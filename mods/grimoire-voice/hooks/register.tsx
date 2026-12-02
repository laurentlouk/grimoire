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
//   - What speaks is Kokoro, the natural voice, once it is installed in the user's voice folder, and
//     the Mac's own voice ($.audio.speak) before, and for any reply Kokoro cannot make (spec D4). The
//     first time voice turns on, the person is asked before the download (about 430 MB); a no is kept
//     and never asked again, and `/talk setup` asks on demand. The install (engine/setup.mjs) runs as
//     a child of the session, its progress on the status line, while the Mac voice speaks.
//   - `/talk voices` lists the voices and `/talk use <name>` picks one for every session and plays a
//     sample (spec D11). Claude reaches the same two through a tool when asked for a voice in words.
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
//     Client modules, one line of text elsewhere. On while voice is on; `/talk band off` hides it
//     for every session.
//   - The roast offer (spec D13): when grimoire's roast starts while voice is off, a dialog asks
//     whether to talk it through: voice on, read-only, not now, or never again (kept for every
//     session, `/talk ask-on-roast` brings it back). While voice is on, the roast's own prompt asks
//     for short spoken questions, one per message. Grimoire knows nothing of it.
//
// A thread keeps the system prompt it started with, so the section reaches the model from the next
// thread or compaction on. Turning voice on or off mid-thread therefore also leaves the model a note
// (the command's hidden context), so the change holds from the next reply.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { VoiceEngine, VoiceMode } from '../types'
import type { Heard, ListenerEvent, Pauses } from './voice'
import {
  argument,
  ASK_NO,
  ASK_YES,
  askKokoro,
  BAND_FAST_MS,
  BAND_OFF,
  BAND_SLOW_MS,
  bandLine,
  bandOf,
  bandText,
  buildArgv,
  COMMAND,
  DEFAULT_VOICE,
  findKokoro,
  findMac,
  heard,
  installedMarker,
  isSentence,
  kokoroArgv,
  kokoroFolder,
  kokoroKind,
  kokoroQueueArgv,
  kokoroVoices,
  lastLine,
  listenerLines,
  listKokoro,
  listMac,
  liveFile,
  macVoices,
  meterProps,
  NO_TOOLS,
  OFF_NOTE,
  pauseArgs,
  pausesOf,
  pauseText,
  playArgv,
  playFolder,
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
  setupArgv,
  spoken,
  stateFolder,
  subcommand,
  TALK_ON,
  tilde,
  TOOL_DESCRIPTION,
  usage,
  voiceHome,
  voicesFile,
  whyNot,
} from './voice'

const mode = atom({ plugin: 'grimoire-voice', key: 'mode' } as const, 'off')
const band = atom({ plugin: 'grimoire-voice', key: 'band' } as const, BAND_OFF)

// The reply being spoken, to cut it off, and while the listener plays it (spec D5), its queue:
// whether the listener says the voice plays (speaking on) or said it stopped by itself (off), whether
// every sentence is written, and whether the mod took it over. Neither can live in $.state; a reload
// forgets them, and what speaks then ends by itself (a child dies with the module, the listener with
// its relay).
type Queue = { id: string; dir: string; isHeard: boolean; isSaid: boolean; isWritten: boolean; isTaken: boolean }
type Voice = { stop: AbortController; queue: Queue | null }
let speaking: Voice | null = null

function stopVoice(why: string) {
  speaking?.stop.abort(why)
  speaking = null
}

// A voice that ended by itself lets go, unless a newer one has replaced it.
function voiceDone(voice: Voice) {
  if (speaking === voice) speaking = null
}

// The install under way in this session, so a second yes does not start another. Its child dies with
// the module: a reload or the session's end stops it, and /talk setup starts it again.
let installing: Promise<void> | null = null

// Failures already explained in this session: each is said once, then the Mac voice just speaks.
const told = new Set<string>()

const message = (err: unknown) => String((err as Error)?.message ?? err).slice(0, 160)

// The settings every session shares ($.store), and where the voice folder is.
type Settings = { engine: VoiceEngine; voice: string; macVoice: string | undefined; pauses: Pauses; home: string; vh: string }

async function settings($: EngineInterface): Promise<Settings> {
  const [engine, voice, macVoice, pause, openPause, home] = await Promise.all(
    [$.store.get('engine'), $.store.get('voice'), $.store.get('macVoice'), $.store.get('pause'), $.store.get('openPause'), $.env.get('HOME')],
  )
  return {
    engine: engine === 'kokoro' ? 'kokoro' : 'say',
    voice: typeof voice === 'string' ? voice : DEFAULT_VOICE,
    macVoice: typeof macVoice === 'string' ? macVoice : undefined,
    pauses: pausesOf(pause, openPause),
    home: home ?? '',
    vh: voiceHome(home ?? ''),
  }
}

// One child that speaks or writes a reply (Kokoro, `say -o`, afplay). A cut ends it (leaving the
// stream kills it). Resolves null once it ended well or was cut, or why it failed.
async function runChild($: EngineInterface, argv: string[], signal: AbortSignal, input?: string): Promise<string | null> {
  if (signal.aborted) return null
  const child = $.process.spawn(input === undefined ? { argv } : { argv, input })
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

function kokoroFailed($: EngineInterface, s: Settings, why: string) {
  if (told.has('kokoro')) return
  told.add('kokoro')
  $.ui.toast(`grimoire-voice: Kokoro could not read a reply (${why.slice(0, 160)}), so the Mac voice does. Its log: ${tilde(`${s.vh}/state/kokoro.log`, s.home)}.`, { timeoutMs: 12000 })
}

// One voice at a time: a newer reply cuts the one still being spoken. While listening is on, the
// listener plays it (queue), unless it is still being built; read-only, it plays here (aloud). An
// utterance cut off rejects; that is the cut, not a failure.
async function speak($: EngineInterface, text: string) {
  stopVoice('a newer reply')
  const voice: Voice = { stop: new AbortController(), queue: null }
  speaking = voice
  try {
    const [s, m] = await Promise.all([settings($), read($, mode)])
    if (voice.stop.signal.aborted) return
    if (m === 'talk' && !building && (await queue($, s, text, voice))) return
    await aloud($, s, text, voice.stop.signal)
  } catch (err) {
    if (!voice.stop.signal.aborted) $.ui.toast(`grimoire-voice: the Mac voice could not speak (${message(err)})`)
  } finally {
    if (!voice.queue) voiceDone(voice)
  }
}

// Played here: Kokoro plays the reply itself, sentence by sentence (afplay), and the Mac voice
// ($.audio.speak) reads it before Kokoro, and any reply Kokoro cannot make, the reason said once.
async function aloud($: EngineInterface, s: Settings, text: string, signal: AbortSignal) {
  if (s.engine === 'kokoro') {
    const failed = await runChild($, kokoroArgv($.plugin.root, s.vh, s.voice), signal, text)
    if (failed === null || signal.aborted) return
    kokoroFailed($, s, failed)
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
  const id = replyId(await $.clock.now().catch(() => 0), replies)
  const made = await $.process.run(playArgv(s.vh, id, text), { timeoutMs: 5000 }).catch(() => null)
  if (made?.exitCode !== 0) return false
  const q: Queue = { id, dir: playFolder(s.vh, id), isHeard: false, isSaid: false, isWritten: false, isTaken: false }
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

// The voice into the queue: Kokoro, a wav a sentence, or the Mac voice, the whole reply in one file.
// A reply Kokoro cannot make is written by the Mac voice, and why is said once. A writer that fails
// because the voice was cut (its folder removed, by the mod or by the listener) has not failed.
async function write($: EngineInterface, s: Settings, text: string, voice: Voice, q: Queue) {
  const signal = voice.stop.signal
  const isCut = async () => signal.aborted || !(await $.fs.exists(q.dir).catch(() => false))
  try {
    if (s.engine === 'kokoro') {
      const failed = await runChild($, kokoroQueueArgv($.plugin.root, s.vh, s.voice, q.dir), signal, text)
      if (failed === null || (await isCut())) return
      kokoroFailed($, s, failed)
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
// it and removed the queue, so the writer stops too.
function heardVoice(e: { on: boolean; cut?: boolean; reply?: string }) {
  const voice = speaking
  const q = voice?.queue
  if (!voice || !q || q.isTaken || e.reply !== q.id) return
  if (e.cut) return stopVoice('talked over')
  q.isHeard = e.on
  q.isSaid = !e.on
  if (q.isSaid && q.isWritten) voiceDone(voice)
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

// The install, as a child of the session: each progress line on the status line, the outcome in the
// transcript (a download takes minutes, and a toast would be missed). Kokoro speaks from the first
// reply after it succeeds; until then, and after a failure, the Mac voice does.
function install($: EngineInterface, s: Settings): Promise<void> {
  installing ??= (async () => {
    let failed = ''
    try {
      const child = $.process.spawn({ argv: setupArgv($.plugin.root, s.vh) })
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
    await $.store.set('engine', 'kokoro')
    $.ui.log(`grimoire-voice: the natural voice is installed and reads replies from now on, as ${s.voice}. /${COMMAND} voices lists the others.`)
  })().finally(() => {
    installing = null
  })
  return installing
}

// The question before the download, and what follows the answer: a yes starts the install, a no is
// kept for every session. A dialog closed without an answer keeps nothing.
async function offer($: EngineInterface, s: Settings): Promise<string> {
  let answer: string
  try {
    answer = await $.ui.ask(askKokoro(tilde(kokoroFolder(s.vh), s.home)), { options: [ASK_YES, ASK_NO], header: 'Voice' })
  } catch {
    return 'Nothing was downloaded.'
  }
  if (answer !== ASK_YES) {
    await $.store.set('kokoroAnswer', 'no')
    return `The Mac voice reads replies; /${COMMAND} setup offers the natural voice again.`
  }
  await $.store.set('kokoroAnswer', 'yes')
  void install($, s).catch(() => {})
  return 'The natural voice (Kokoro) is downloading; the Mac voice reads replies until it is ready.'
}

// The first time voice turns on: asked unless Kokoro is installed, being installed, or already
// answered.
async function firstTime($: EngineInterface): Promise<string> {
  const s = await settings($)
  if (s.engine === 'kokoro' || installing || (await $.store.get('kokoroAnswer')) !== undefined) return ''
  return ` ${await offer($, s)}`
}

// `/talk setup`: asks again, whatever was answered before.
async function setupOnDemand($: EngineInterface): Promise<string> {
  const s = await settings($)
  if (installing) return 'The natural voice is being installed; the status line shows how far.'
  if (s.engine === 'kokoro' && (await $.fs.exists(installedMarker(s.vh)))) return `The natural voice is installed, reading as ${s.voice}. /${COMMAND} voices lists the others.`
  return offer($, s)
}

// `/talk voices` and `/talk use <name>`, for the engine that speaks now. A picked voice is kept for
// every session and says a line at once.
async function voices($: EngineInterface, sub: 'voices' | 'use', wanted: string): Promise<string> {
  if (sub === 'use' && !wanted) return `Which voice? /${COMMAND} voices lists them, and /${COMMAND} use <name> picks one.`
  const s = await settings($)
  if (s.engine === 'kokoro') {
    let list: string[] = []
    try {
      list = kokoroVoices(String(await $.fs.read(voicesFile(s.vh))))
    } catch {
      // read as no list
    }
    if (list.length === 0) return `Kokoro's list of voices is missing (${tilde(voicesFile(s.vh), s.home)}); /${COMMAND} setup installs it again.`
    if (sub === 'voices') return `Kokoro's ${list.length} voices; /${COMMAND} use <name> picks one for every session.\n${listKokoro(list, s.voice)}`
    const voice = findKokoro(list, wanted)
    if (!voice) return `No Kokoro voice is called ${wanted}. /${COMMAND} voices lists them.`
    await $.store.set('voice', voice)
    void speak($, sampleLine(voice)).catch(() => {})
    return `Voice: ${voice} (${kokoroKind(voice)}), for every session.`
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
// turn it watches, null for an answer.
type Relay = ReturnType<EngineInterface['process']['spawn']>
let listener: { relay: Relay; since: number; work: string | null } | null = null
let listening = 0

// Listens for an answer asked for and not yet running (a build to wait for, the engine's answers): a
// reply queued meanwhile waits for that listener rather than play here. A listener while Claude
// works never plays the voice, so a reply queued then (a voice's sample) is played here.
let opening = 0
const isUnheard = () => (listener === null || listener.work !== null) && opening === 0

// The main agent's turn while it runs (turn.start to turn.complete), and the one an interruption is
// aborting, with what its end wakes. The words of an interruption wait for that end, ABORT_WAIT_MS at
// most once the abort is accepted.
let working: string | null = null
let aborting: { turnId: string; ended: () => void } | null = null
const ABORT_WAIT_MS = 5000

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

// Listening stops for this session, and says why in the transcript; speaking goes on.
async function listeningOff($: EngineInterface, why: string) {
  stopListening()
  if ((await read($, mode)) === 'talk') await update($, mode, () => 'read')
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
// listening or started another since, and only while the turn it was asked for still runs (or none
// does). Its JSON lines arrive in pieces on the relay's output: what it says of the voice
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
    const [m, s, env, since] = await Promise.all([
      read($, mode),
      settings($),
      $.process.hookEnv().catch(() => ({}) as Record<string, string>),
      $.clock.now().catch(() => 0),
    ])
    if (turn !== listening || m !== 'talk' || work !== working) return
    const relay = $.process.spawn({ argv: relayArgv(s.vh, s.pauses, env.CLAUDE_PID, work !== null) })
    const me = { relay, since, work }
    listener = me
    opened()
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
          if (e.type === 'speaking') heardVoice(e)
          else if (e.type === 'interrupt' && work !== null && interrupted === null) interrupted = interrupt($, work, turn)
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
// next reply starts another.
async function settle($: EngineInterface, s: Settings, end: Heard, turn: number, interrupted: Promise<boolean> | null) {
  if (turn !== listening) return
  if (end.kind === 'sent') {
    if (interrupted !== null && (!(await interrupted) || turn !== listening)) return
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
// turn still runs is said, and a new listener watches the turn.
async function interrupt($: EngineInterface, turnId: string, turn: number): Promise<boolean> {
  if (working !== turnId || turn !== listening) return false
  stopVoice('an interruption')
  let ended = () => {}
  const end = new Promise<void>((resolve) => {
    ended = resolve
  })
  aborting = { turnId, ended }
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
// gets it now.
async function turnOn($: EngineInterface, was: VoiceMode, want: 'read' | 'talk', isNow = true) {
  const fromOff = was === 'off'
  const context = fromOff ? [SECTION] : undefined
  if (want === 'read') {
    stopListening()
    await update($, mode, () => 'read')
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
  const built = isNow ? ' The listener is built on this Mac first, once; it listens as soon as it is ready.' : ' The listener is built on this Mac first, once.'
  const text = `${TALK_ON}${can === 'build' ? built : ''}${fromOff ? await firstTime($) : ''}`
  if (can === 'build') void build($, s).catch(() => {})
  if (isNow || working !== null) void listen($).catch(() => {})
  return { text, context, isTextDisplayOnly: true as const }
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
// reads a reply here, or the listener says it plays it. Resolves how long to wait before the next poll, quick while the band shows, or
// null once voice is off here or the band is hidden (for every session, /talk band off): the band
// is then cleared, and the poll ends. A poll that is no longer current (`isCurrent`, a stop came
// while it read) writes nothing, so it never puts back a band /talk off has just cleared.
async function pollBand($: EngineInterface, vh: string, isCurrent: () => boolean): Promise<number | null> {
  const [m, isHidden] = await Promise.all([read($, mode), $.store.get('isBandHidden')])
  let now = BAND_OFF
  if (m !== 'off' && isHidden !== true) {
    const l = listener
    const live = l ? await $.fs.read(liveFile(vh)).then(String, () => null) : null
    const voice = speaking
    now = bandOf(live, await $.clock.now(), { listeningSince: l?.since ?? null, isSpeaking: voice !== null && (voice.queue === null || voice.queue.isHeard) })
  }
  if (!isCurrent()) return null
  if (!sameBand(await read($, band), now)) await update($, band, () => now)
  if (m === 'off' || isHidden === true) return null
  return now.mode === 'off' ? BAND_SLOW_MS : BAND_FAST_MS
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
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'talk', description: `Talk with Claude on a Mac: /${COMMAND} reads replies aloud and listens for your answers, /${COMMAND} read only reads, /${COMMAND} off stops`, argumentHint: 'read | off | voices | use <name> | setup | pause <seconds> | band on|off | ask-on-roast' })
    try {
      await $.tool.register({
        name: 'talk',
        description: TOOL_DESCRIPTION,
        inputSchema: {
          type: 'object',
          properties: {
            command: { type: 'string', enum: ['voices', 'use'], description: '"voices" lists them; "use" switches to the voice named in "name".' },
            name: { type: 'string', description: 'For "use": the voice, as "voices" lists it (bf_emma, or Emma).' },
          },
          required: ['command'],
        },
        searchHint: 'voice: list the voices replies are read in, or switch to another',
      })
    } catch (err) {
      $.ui.log(`grimoire-voice: Claude cannot pick a voice when asked in words here (${message(err)}); /${COMMAND} use still works.`, { to: 'debug' })
    }
    // A reload keeps the session's mode: the band is polled again if voice is on.
    if ((await read($, mode)) !== 'off') startBand($)
    return next(e)
  })

  on('session.end', ($, e, next) => {
    stopBand()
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
      await update($, band, () => BAND_OFF)
      if (was === 'off') return { text: 'Voice is already off in this session.', isTextDisplayOnly: true }
      await update($, mode, () => 'off')
      return { text: 'Voice off.', context: [OFF_NOTE], isTextDisplayOnly: true }
    }
    const why = whyNot(await $.session.info())
    if (why) return { text: why, isTextDisplayOnly: true }
    if (sub === 'setup') return { text: await setupOnDemand($), isTextDisplayOnly: true }
    if (sub === 'voices' || sub === 'use') return { text: await voices($, sub, argument(e.args)), isTextDisplayOnly: true }
    if (sub === 'pause') return { text: await pauseCommand($, e.args), isTextDisplayOnly: true }
    if (sub === 'band') return { text: await bandCommand($, e.args), isTextDisplayOnly: true }
    if (sub === 'ask-on-roast') return { text: await roastOfferCommand($), isTextDisplayOnly: true }
    if (sub !== '' && sub !== 'read') return { text: usage(was), isTextDisplayOnly: true }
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
  // answer is listened for at once, and the listener plays the voice, so the person can talk over it
  // (speak before listen: the reply's queue then waits for the listener on its way).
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
      const text = spoken(e.answer)
      if (text) void speak($, text).catch(() => {})
      if (now === 'talk') void listen($).catch(() => {})
    }
    return next(e)
  })

  // Claude starts working: a turn of the main agent, whatever started it. While listening is on, a
  // listener hears interruption words only, for this turn (spec D8); it stops the one before. A
  // subagent's turn is not Claude's to interrupt.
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

  // The band above the prompt: the meter where the surface runs Client modules (it moves between
  // polls on the surface's own clock), one line of text elsewhere. Nothing while it is off, or
  // while a survey asks for the room.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const now = await read($, band)
    if (now.mode === 'off' || e.props.hasSurvey) return next(e)
    if (e.surface === 'desktop' || e.surface === 'terminal') {
      const { Box, Client } = $.ui.resolve(e)
      return (
        <Box flexDirection="row" width="100%">
          <Client key="voice-meter" module="./meter.tsx" props={meterProps(now)} flexGrow={1} />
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
