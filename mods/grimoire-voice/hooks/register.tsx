// grimoire-voice · talking with Claude on a Mac. This release reads Claude's replies aloud:
//
//   - `/talk read` turns voice on for this session, read-only (the microphone stays off), and
//     `/talk off` turns it off. On another OS, or where the session runs on another machine, the
//     command says why and turns nothing on: the audio would not be where the person is (spec D10).
//     The spec's name, `/voice`, is Claude Code's own command (voice.ts, COMMAND).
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
//
// A thread keeps the system prompt it started with, so the section reaches the model from the next
// thread or compaction on. Turning voice on or off mid-thread therefore also leaves the model a note
// (the command's hidden context), so the change holds from the next reply.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { VoiceEngine } from '../types'
import {
  argument,
  ASK_NO,
  ASK_YES,
  askKokoro,
  COMMAND,
  DEFAULT_VOICE,
  findKokoro,
  findMac,
  installedMarker,
  kokoroArgv,
  kokoroFolder,
  kokoroKind,
  kokoroVoices,
  lastLine,
  listKokoro,
  listMac,
  macVoices,
  OFF_NOTE,
  sampleLine,
  SECTION,
  SECTION_ID,
  setupArgv,
  spoken,
  subcommand,
  tilde,
  TOOL_DESCRIPTION,
  usage,
  voiceHome,
  voicesFile,
  whyNot,
} from './voice'

const mode = atom({ plugin: 'grimoire-voice', key: 'mode' } as const, 'off')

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
type Settings = { engine: VoiceEngine; voice: string; macVoice: string | undefined; home: string; vh: string }

async function settings($: EngineInterface): Promise<Settings> {
  const [engine, voice, macVoice, home] = await Promise.all([$.store.get('engine'), $.store.get('voice'), $.store.get('macVoice'), $.env.get('HOME')])
  return {
    engine: engine === 'kokoro' ? 'kokoro' : 'say',
    voice: typeof voice === 'string' ? voice : DEFAULT_VOICE,
    macVoice: typeof macVoice === 'string' ? macVoice : undefined,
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

// One voice at a time: a newer reply cuts the one still being spoken. An utterance cut off rejects;
// that is the cut, not a failure. A reply Kokoro cannot make is read by the Mac voice, and the
// reason is said once.
async function speak($: EngineInterface, text: string) {
  stopVoice('a newer reply')
  const stop = new AbortController()
  speaking = stop
  try {
    const s = await settings($)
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
    if (speaking === stop) speaking = null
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

export const register: Register = (on) => {
  // The names are spelled here, not read from COMMAND and TOOL, so `claude plugin validate` checks
  // them against the names Claude Code ships; the tests hold them to the constants. A tool refused
  // here (a policy, a host without tools) leaves the command as it is: only asking in words is lost.
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'talk', description: `Talk with Claude on a Mac: /${COMMAND} read has the Mac read replies aloud, /${COMMAND} off stops`, argumentHint: 'read | off | voices | use <name> | setup' })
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
    return next(e)
  })

  // What the command says is for the person; what the model needs to know rides in `context`.
  on('command.run', { command: 'talk' }, async ($, e) => {
    const sub = subcommand(e.args)
    const was = await read($, mode)
    if (sub === 'off') {
      stopVoice('voice off')
      if (was === 'off') return { text: 'Voice is already off in this session.', isTextDisplayOnly: true }
      await update($, mode, () => 'off')
      return { text: 'Voice off.', context: [OFF_NOTE], isTextDisplayOnly: true }
    }
    const why = whyNot(await $.session.info())
    if (why) return { text: why, isTextDisplayOnly: true }
    if (sub === 'setup') return { text: await setupOnDemand($), isTextDisplayOnly: true }
    if (sub === 'voices' || sub === 'use') return { text: await voices($, sub, argument(e.args)), isTextDisplayOnly: true }
    if (sub !== 'read') return { text: usage(was), isTextDisplayOnly: true }
    if (was === 'read') return { text: 'Voice is already on, read-only, in this session.', isTextDisplayOnly: true }
    await update($, mode, () => 'read')
    return {
      text: `Voice on, read-only: each reply now ends with a short paragraph read aloud. Typing a prompt stops the voice; /${COMMAND} off turns it off.${await firstTime($)}`,
      context: [SECTION],
      isTextDisplayOnly: true,
    }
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
  // nothing to say itself.
  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined && !e.isAborted && (await read($, mode)) !== 'off') {
      stopVoice('a newer reply')
      const text = spoken(e.answer)
      if (text) void speak($, text).catch(() => {})
    }
    return next(e)
  })

  // It only stops the voice: whatever happens here, the prompt goes on.
  on('prompt.submit', ($, e, next) => {
    if (e.origin.kind === 'composer') stopVoice('a typed prompt')
    return next(e)
  }).catch(($, e, next) => next(e))
}
