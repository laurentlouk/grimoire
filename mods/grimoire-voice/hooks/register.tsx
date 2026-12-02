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
//     the sentence is left open (`/talk pause` sets both). Nothing listens, and nothing is sent,
//     while Claude works: any prompt that starts a turn (typed, another session's, a plugin's)
//     stops it. Without the Command Line Tools, or where it fails, voice stays on, read-only, and
//     says why.
//   - The band above the prompt (spec D12): Starting, Listening, Hearing you, Claude is speaking,
//     drawn by hooks/meter.tsx where the surface runs Client modules, one line of text elsewhere.
//     On while voice is on; `/talk band off` hides it for every session.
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
  kokoroArgv,
  kokoroFolder,
  kokoroKind,
  kokoroVoices,
  lastLine,
  lastText,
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
  playingPid,
  privateArgv,
  READ_ON,
  relayArgv,
  sameBand,
  sampleLine,
  SECTION,
  SECTION_ID,
  setupArgv,
  speakingArgv,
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

// The reply being spoken, to cut it off. A controller cannot live in $.state; a reload forgets it,
// and the utterance under way then ends by itself (a Kokoro child dies with the module).
let speaking: AbortController | null = null

function stopVoice(why: string) {
  speaking?.abort(why)
  speaking = null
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

// Kokoro reads one reply: the reply goes in on standard input, the child plays it sentence by
// sentence, and a cut ends the child (leaving the stream kills it). Resolves null once it has
// spoken or was cut, or why it could not speak.
async function kokoro($: EngineInterface, text: string, argv: string[], signal: AbortSignal): Promise<string | null> {
  if (signal.aborted) return null
  const child = $.process.spawn({ argv, input: text })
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

// While the listener runs, the voice is marked for it as the prototype marked it, until the
// listener plays the voice itself: state/last.txt holds the words said (their echo is not the
// person's), and state/playing.pid a process alive while they are said. A person who talks over
// the voice makes the listener end that process (a signal the mod did not send), and the voice is
// cut. The returned function ends the mark; the newest voice also removes the pid file, so a later
// process given the same pid is never taken for the voice.
async function mark($: EngineInterface, vh: string, text: string, stop: AbortController): Promise<(isNewest: boolean) => void> {
  const made = await $.process.run(privateArgv(vh), { timeoutMs: 5000 })
  if (made.exitCode !== 0) throw new Error(lastLine(made.stderr) || 'the state folder could not be made private')
  await $.fs.write(lastText(vh), `${text}\n`)
  const marker = $.process.spawn({ argv: speakingArgv(vh) })
  let isEnded = false
  void (async () => {
    let step = await marker.next()
    while (!step.done) step = await marker.next()
    if (!isEnded && step.value?.signal) stop.abort('talked over')
  })().catch(() => {})
  return (isNewest) => {
    isEnded = true
    void marker.return(undefined as never).catch(() => {})
    if (isNewest) void $.fs.remove(playingPid(vh)).catch(() => {})
  }
}

// One voice at a time: a newer reply cuts the one still being spoken. An utterance cut off rejects;
// that is the cut, not a failure. A reply Kokoro cannot make is read by the Mac voice, and the
// reason is said once.
async function speak($: EngineInterface, text: string) {
  stopVoice('a newer reply')
  const stop = new AbortController()
  speaking = stop
  let unmark: ((isNewest: boolean) => void) | null = null
  try {
    const s = await settings($)
    if ((await read($, mode)) === 'talk') unmark = await mark($, s.vh, text, stop).catch(() => null)
    if (stop.signal.aborted) return
    if (s.engine === 'kokoro') {
      const failed = await kokoro($, text, kokoroArgv($.plugin.root, s.vh, s.voice), stop.signal)
      if (failed === null || stop.signal.aborted) return
      if (!told.has('kokoro')) {
        told.add('kokoro')
        $.ui.toast(`grimoire-voice: Kokoro could not read a reply (${failed.slice(0, 160)}), so the Mac voice does. Its log: ${tilde(`${s.vh}/state/kokoro.log`, s.home)}.`, { timeoutMs: 12000 })
      }
    }
    await $.audio.speak(text, { voice: s.macVoice, signal: stop.signal })
  } catch (err) {
    if (!stop.signal.aborted) $.ui.toast(`grimoire-voice: the Mac voice could not speak (${message(err)})`)
  } finally {
    const isNewest = speaking === stop || speaking === null
    if (speaking === stop) speaking = null
    unmark?.(isNewest)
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

// The listener hearing the answer under way: one per reply (--once), behind its relay. A newer one,
// a prompt that starts a turn, /talk read and /talk off let go of the relay, and the listener ends
// with it. Nothing listens, and nothing is sent, while Claude works (spec D3), so `listening` counts
// every stop and every turn started: a listen remembers the count it was asked at, and gives up
// after each wait (the build, the engine's answers, the listener's end) once the count has moved,
// the last check right before its answer is submitted. Like the voice, a reload forgets it, and the
// module's children die with it. `since` is when it started, for the band.
type Relay = ReturnType<EngineInterface['process']['spawn']>
let listener: { relay: Relay; since: number } | null = null
let listening = 0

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

// One listener for one answer, asked for when the count stood at `asked`: after a build under way,
// and only if nothing stopped listening or started a turn since. Its JSON lines arrive in pieces on
// the relay's output; how it ended decides what follows (settle).
async function listen($: EngineInterface, asked = listening) {
  if (building) await building.catch(() => {})
  if (asked !== listening) return
  stopListening()
  const turn = listening
  const [m, s, env, since] = await Promise.all([
    read($, mode),
    settings($),
    $.process.hookEnv().catch(() => ({}) as Record<string, string>),
    $.clock.now().catch(() => 0),
  ])
  if (turn !== listening || m !== 'talk') return
  const relay = $.process.spawn({ argv: relayArgv(s.vh, s.pauses, env.CLAUDE_PID) })
  const me = { relay, since }
  listener = me
  const events: ListenerEvent[] = []
  let rest = ''
  let failed = ''
  try {
    for await (const piece of relay) {
      if (piece.stream !== 'stdout') continue
      const lines = listenerLines(rest + piece.text)
      rest = lines.rest
      events.push(...lines.events)
    }
  } catch (err) {
    failed = `The listener could not start (${message(err)}).`
  } finally {
    if (listener === me) listener = null
  }
  await settle($, s, failed ? { kind: 'failed', why: failed } : heard(events), turn)
}

// How a listener ended, once it has: nothing follows if listening stopped or a prompt started a turn
// since it began (`turn`), even after its end, since that turn runs now and the answer would land in
// it. Otherwise an answer is submitted as the person's own words, and the voice stops: they are
// answering. The next reply listens again. A stop from the listener's menu, or a failure (a locale
// this Mac cannot recognize itself, a permission refused), turns listening off with its reason; a
// listener that ended without a word is said once, and the next reply starts another.
async function settle($: EngineInterface, s: Settings, end: Heard, turn: number) {
  if (turn !== listening) return
  if (end.kind === 'sent') {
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

// `/talk` and `/talk read`: listening too, or speaking only. Listening needs the listener: built
// already, built now in the background, or, without the Command Line Tools, voice read-only with
// what to install. Claude is told about voice only when it turns on from off: the section is the same.
async function turnOn($: EngineInterface, was: VoiceMode, want: 'read' | 'talk') {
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
  const text = `${TALK_ON}${can === 'build' ? ' The listener is built on this Mac first, once; it listens as soon as it is ready.' : ''}${fromOff ? await firstTime($) : ''}`
  if (can === 'build') void build($, s).catch(() => {})
  void listen($).catch(() => {})
  return { text, context, isTextDisplayOnly: true as const }
}

// ── the band (spec D12) ──

// What the band shows in this session, worked out again at each poll: while this session's listener
// runs, what its live state says (state/live.json), Starting until it says; Speaking while the voice
// reads a reply. Resolves how long to wait before the next poll, quick while the band shows, or
// null once voice is off here or the band is hidden (for every session, /talk band off): the band
// is then cleared, and the poll ends. A poll that is no longer current (`isCurrent`, a stop came
// while it read) writes nothing, so it never puts back a band /talk off has just cleared.
async function pollBand($: EngineInterface, vh: string, isCurrent: () => boolean): Promise<number | null> {
  const [m, isHidden] = await Promise.all([read($, mode), $.store.get('isBandHidden')])
  let now = BAND_OFF
  if (m !== 'off' && isHidden !== true) {
    const l = listener
    const live = l ? await $.fs.read(liveFile(vh)).then(String, () => null) : null
    now = bandOf(live, await $.clock.now(), { listeningSince: l?.since ?? null, isSpeaking: speaking !== null })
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
    await $.command.register({ name: 'talk', description: `Talk with Claude on a Mac: /${COMMAND} reads replies aloud and listens for your answers, /${COMMAND} read only reads, /${COMMAND} off stops`, argumentHint: 'read | off | voices | use <name> | setup | pause <seconds> | band on|off' })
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

  // Spoken without waiting: the turn ends now, the voice goes on (and a toast that fails in speak's
  // catch is dropped, never left unhandled). A newer reply cuts the older voice even when it has
  // nothing to say itself. While listening is on, the answer is listened for at once, the voice
  // marked for the listener, so the person can talk over it.
  on('turn.complete', async ($, e, next) => {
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

  // Any prompt stops the listening: it starts a turn, and nothing listens while Claude works,
  // whoever sent it (the person, another session, a plugin, a schedule). But `/talk` itself, which
  // starts or stops listening on its own, and the mod's own spoken answer, sent once its listener
  // has ended. Only a typed prompt stops the voice: the person answered with the keyboard. Whatever
  // happens here, the prompt goes on.
  on('prompt.submit', ($, e, next) => {
    const isOwnAnswer = e.origin.kind === 'plugin' && e.origin.name === $.plugin.name && e.origin.asUser === true
    if (e.origin.kind === 'composer') stopVoice('a typed prompt')
    if (e.command?.name !== COMMAND && !isOwnAnswer) stopListening()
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
