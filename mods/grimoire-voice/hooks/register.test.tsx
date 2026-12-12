import { expect, mock, test } from 'claude-code/testing'

import {
  ALWAYS_NOTE,
  alwaysText,
  argument,
  ASK_NO,
  askFirst,
  DOWNLOADING_BOTH,
  FIRST_NO,
  FIRST_YES,
  KOKORO_GONE,
  NO_BOTH,
  ASK_YES,
  BAND_OFF,
  bandLine,
  bandOf,
  buildArgv,
  clip,
  COMMAND,
  entryOf,
  FALLBACK_CHARS,
  findKitten,
  findMac,
  heard,
  isListening,
  isPath,
  isSentence,
  kittenKind,
  kittenVoices,
  LISTEN_ID,
  listenerLines,
  listKitten,
  listMac,
  macVoices,
  meterProps,
  meterRest,
  METER_QUIET_MS,
  METER_RETRY_MAX_MS,
  METER_RETRY_MS,
  MIC_ELSEWHERE,
  MIC_POLL_MS,
  micBlocker,
  micOf,
  NO_TOOLS,
  OFF_NOTE,
  OPEN_PAUSE_SECONDS,
  PAUSE_SECONDS,
  pauseArgs,
  pausesOf,
  plain,
  PLAIN_HINT,
  plainLine,
  PLAY,
  PRIVATE,
  QUIET_POLL_MS,
  READ_ON,
  RELAY,
  askParakeet,
  EARS_NO,
  relayArgv,
  replyId,
  ROAST_ASK,
  ROAST_LINES,
  ROAST_NEVER,
  ROAST_NEVER_NOTE,
  ROAST_NOT_NOW,
  ROAST_READ,
  ROAST_TALK,
  roastOfferText,
  roastPrompt,
  sameBand,
  sampleLine,
  SAY_INTO,
  SECTION,
  SECTION_ID,
  sessionKey,
  SILENCE_MS,
  SPEAKER_MAX_MS,
  speakerOf,
  spoken,
  TALK_ON,
  TOOL,
  TOOL_NAME,
  usage,
  voiceEntry,
  WAIT_MS,
  whyNot,
  withoutHesitations,
} from './voice'

// the engine beneath the mod: the session's platform, the Mac voice (each utterance recorded, held
// until the test ends it, rejected as the real one is when its signal aborts), the system prompt's
// own sections, the toasts, the status line and the transcript's notices; and for the natural voice,
// $.store (shared by every session), HOME, the voice folder's files, `say -v ?`, the dialog, and the
// children: the setup (its progress lines, held until the test finishes it) and the natural voice (one per
// reply, held until the test ends it or the mod cuts it); and for listening, the commands run (the
// build and its check, `xcode-select -p`), Claude Code's pid, the files written and removed, the
// prompts plugins submit, and more children: the listener's relay (its output written by the test,
// piece by piece, until it exits or the mod lets go of it), and for the voice the listener plays,
// the Mac voice writing into the reply's folder (`say -o`) and afplay where the mod plays it itself;
// the reply folders the play script makes, and their files (the test writes what a writer would);
// a build the test holds, to act while it runs; and the turns: their starts, and the aborts asked for
// (each answered, or refused, as the test says); and for several sessions (D7), the session's id,
// its surfaces and turns, the notes it appends, each file's version ($.fs.write and remove with
// ifVersion land only at it), the files every session shares (mic.json, voice.json, voices/), kept
// apart from the writes and removals above, and which Claude Code processes have ended (kill -0)
type Utterance = { text: string; voice?: string; isAborted: boolean; end: () => void }
// The natural voice's environment: what Python's -I did, by variables (an empty one reads as unset)
const ISOLATED = { PYTHONSAFEPATH: '1', PYTHONNOUSERSITE: '1', PYTHONPATH: '', PYTHONHOME: '' }
type Child = { argv: string[]; input?: string; env?: Record<string, string>; isAborted: boolean; end: (code?: number, stderr?: string) => void }
type Relay = { argv: string[]; isAborted: boolean; isEnded: boolean; write: (text: string) => void; say: (...events: object[]) => void; exit: () => void }
type Seen = {
  said: Utterance[]
  toasts: string[]
  commands: string[]
  tools: string[]
  asks: { question: string; header: string; options: string[] }[]
  status: (string | undefined)[]
  logs: string[]
  store: Record<string, unknown>
  // every key read from $.store, in order (the band's poll reads isBandHidden once a poll)
  gets: string[]
  setups: Child[]
  natural: Child[]
  // the Mac voice writing a reply's folder, and afplay playing a file of it
  macs: Child[]
  plays: Child[]
  runs: string[][]
  writes: [string, string][]
  removed: string[]
  submitted: { text: string; asUser?: boolean }[]
  listeners: Relay[]
  // the files the mod reads and lists, and the folders the play script made
  files: Record<string, string>
  dirs: Set<string>
  // the builds held (holdBuild), each ended by calling it
  builds: (() => void)[]
  // the turns $.turn.abort was asked to abort
  aborts: string[]
  // each write and removal of a shared file, in order: [path, text], text null for a removal
  shared: [string, string | null][]
  // the notes appended to the transcript ($.session.append)
  appended: string[]
  // the processes asked about with kill -0
  asked: number[]
}
type World = {
  platform?: string
  isHosted?: boolean
  isWorkspaceRemote?: boolean
  speakFails?: string
  // the dialog's answer: a label, or null for a dialog closed without one; the roast's dialog
  // answers roastAnswer (Not now unless set)
  answer?: string | null
  roastAnswer?: string | null
  store?: Record<string, unknown>
  files?: Record<string, string>
  setupLines?: string[]
  setupFails?: 'start' | string
  naturalFails?: string
  // the listener: not yet built (its check fails), no Command Line Tools, a build that fails with
  // this on its standard error, a build held until the test ends it, a relay that cannot start
  unbuilt?: boolean
  noTools?: boolean
  buildFails?: string
  holdBuild?: boolean
  relayFails?: string
  // the play script fails (a full disk)
  playFails?: boolean
  macFails?: string
  // runs once a folder's names are read, before they are answered: what happens meanwhile is not
  // in that listing
  listed?: (path: string) => Promise<void> | void
  // how the engine answers $.turn.abort: a refusal's reason, or nothing (aborted); it may act first
  abort?: (turnId: string) => Promise<string | undefined> | string | undefined
  // this session's id (sess-a), the surfaces it draws on, how many prompts it has had
  session?: string
  surfaces?: string[]
  turns?: number
  // the Claude Code processes that have ended (kill -0 fails for them); any other runs
  dead?: number[]
  // runs before a conditional write or removal of a shared file is checked: what it changes (another
  // session writing first) is what the check sees
  racing?: (path: string) => void
}

const HOME = '/Users/tester'
const VH = `${HOME}/.claude/grimoire-voice`
const SAY_LIST = [
  'Albert              en_US    # Hello! My name is Albert.',
  'Alice               it_IT    # Ciao! Mi chiamo Alice.',
  'Daniel              en_GB    # Hello! My name is Daniel.',
  'Eddy (English (UK)) en_GB    # Hello! My name is Eddy.',
  'Eddy (English (US)) en_US    # Hello! My name is Eddy.',
  'Karen               en_AU    # Hello! My name is Karen.',
  'Samantha            en_US    # Hello! My name is Samantha.',
  'Thomas              fr_FR    # Bonjour, je m\u2019appelle Thomas.',
].join('\n')
const KITTEN_VOICES = ['eleanor', 'martha', 'serena', 'iris', 'grace', 'edith', 'diana', 'otis', 'vincent', 'max', 'danny']
const INSTALLED = { [`${VH}/kitten/installed.json`]: '{}', [`${VH}/kitten/voices.txt`]: `${KITTEN_VOICES.join('\n')}\n` }
// Parakeet on disk already: the first question is then the natural voice's alone
const EARS = { [`${VH}/parakeet/installed.json`]: '{}' }
const MIC = `${VH}/state/mic.json`
const SPEAKER = `${VH}/state/voice.json`
const VOICES = `${VH}/state/voices`
const isShared = (path: string) => path === MIC || path === SPEAKER || path.startsWith(`${VOICES}/`)
// each file's version, as $.fs answers it: a new one at each write (written here, or by the test,
// through put), 0 for a missing file
let versions = new Map<string, number>()
let version = 0
const versionOf = (files: Record<string, string>, path: string) => {
  if (!(path in files)) return 0
  if (!versions.has(path)) versions.set(path, ++version)
  return versions.get(path)!
}
// another session's write of a shared file (or its removal, text null), as the engine sees it
const put = (seen: Seen, path: string, text: string | null) => {
  if (text === null) delete seen.files[path]
  else {
    seen.files[path] = text
    seen.dirs.add(path.slice(0, path.lastIndexOf('/')))
  }
  versions.set(path, ++version)
}

function world(on: any, opts: World = {}): Seen {
  const files = opts.files ?? {}
  const dirs = new Set<string>()
  const seen: Seen = { said: [], toasts: [], commands: [], tools: [], asks: [], status: [], logs: [], store: { ...opts.store }, gets: [], setups: [], natural: [], macs: [], plays: [], runs: [], writes: [], removed: [], submitted: [], listeners: [], files, dirs, builds: [], aborts: [], shared: [], appended: [], asked: [] }
  versions = new Map()
  for (const f of Object.keys(files)) dirs.add(f.slice(0, f.lastIndexOf('/')))
  const drop = (dir: string) => {
    dirs.delete(dir)
    for (const f of Object.keys(files)) if (f.startsWith(`${dir}/`)) delete files[f]
  }
  mock.env(on, { HOME })
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('command.register', (_: unknown, e: any) => { seen.commands.push(e.immediate === true ? `${e.name} (immediate)` : e.name); return { value: { command: e.name } } })
  on('tool.register', (_: unknown, e: any) => { seen.tools.push(e.name); return { value: { tool: `mcp__grimoire-voice__${e.name}` } } })
  on('session.info', () => ({ value: { transcriptPath: '', platform: opts.platform ?? 'macos', isHosted: opts.isHosted ?? false, isWorkspaceRemote: opts.isWorkspaceRemote ?? false } }))
  on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }, { id: 'env', text: 'cwd: /proj', scope: 'session' }] }))
  on('prompt.submit', (_: unknown, e: any) => {
    if (e.origin?.kind === 'plugin') seen.submitted.push({ text: e.text, asUser: e.origin.asUser })
    return { text: e.text }
  })
  on('turn.complete', (_: unknown, e: any) => ({ text: e.answer }))
  on('turn.start', (_: unknown, e: any) => ({ turnId: e.turnId }))
  on('turn.abort', async (_: unknown, e: any) => {
    seen.aborts.push(e.turnId)
    const refused = await opts.abort?.(e.turnId)
    return refused ? { deny: refused } : { value: undefined }
  })
  on('skill.prompt', (_: unknown, e: any) => ({ text: e.text }))
  on('ui.toast', (_: unknown, e: any) => { seen.toasts.push(e.text); return { value: undefined } })
  on('ui.status', (_: unknown, e: any) => { seen.status.push(e.text); return { value: undefined } })
  on('ui.log', (_: unknown, e: any) => { if (e.to !== 'debug') seen.logs.push(e.text); return { value: undefined } })
  on('store.get', (_: unknown, e: any) => { seen.gets.push(e.key); return { value: seen.store[e.key] } })
  on('store.set', (_: unknown, e: any) => { seen.store[e.key] = e.value; return { value: undefined } })
  on('fs.exists', (_: unknown, e: any) => ({ value: e.path in files || dirs.has(e.path) }))
  on('fs.list', async (_: unknown, e: any) => {
    if (!dirs.has(e.path)) return { deny: `ENOENT: ${e.path}` }
    const names = Object.keys(files).filter((f) => f.startsWith(`${e.path}/`)).map((f) => f.slice(e.path.length + 1)).filter((n) => !n.includes('/'))
    await opts.listed?.(e.path)
    return { value: names.map((name) => ({ name, kind: 'file', size: 0, mtimeMs: 0, isLink: false })) }
  })
  on('fs.read', (_: unknown, e: any) => (e.path in files ? { value: files[e.path] } : { deny: `ENOENT: ${e.path}` }))
  on('fs.stat', (_: unknown, e: any) => {
    if (dirs.has(e.path)) return { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false } }
    if (!(e.path in files)) return { deny: `ENOENT: ${e.path}` }
    return { value: { kind: 'file', size: files[e.path]!.length, mtimeMs: 0, isLink: false, version: versionOf(files, e.path) } }
  })
  on('fs.write', (_: unknown, e: any) => {
    if (e.ifVersion !== undefined) {
      opts.racing?.(e.path)
      const now = versionOf(files, e.path)
      if (now !== e.ifVersion) return { value: { isSet: false, version: now } }
    }
    if (isShared(e.path)) seen.shared.push([e.path, e.text])
    else seen.writes.push([e.path, e.text])
    files[e.path] = e.text
    dirs.add(e.path.slice(0, e.path.lastIndexOf('/')))
    versions.set(e.path, ++version)
    return { value: e.ifVersion === undefined ? undefined : { isSet: true, version } }
  })
  on('fs.remove', (_: unknown, e: any) => {
    if (e.ifVersion !== undefined) {
      opts.racing?.(e.path)
      const now = versionOf(files, e.path)
      if (now !== e.ifVersion) return { value: { isDeleted: false, version: now } }
    }
    if (isShared(e.path)) seen.shared.push([e.path, null])
    else seen.removed.push(e.path)
    delete files[e.path]
    versions.delete(e.path)
    return { value: e.ifVersion === undefined ? undefined : { isDeleted: true, version: 0 } }
  })
  on('process.hookEnv', () => ({ value: { CLAUDE_PID: '4242' } }))
  on('session.id', () => ({ value: opts.session ?? 'sess-a' }))
  on('session.surfaces', () => ({ value: opts.surfaces ?? [] }))
  on('session.turns', () => ({ value: opts.turns ?? 0 }))
  on('session.append', (_: unknown, e: any, next: any) => { seen.appended.push(e.message.content.map((c: any) => c.text).join('')); return next(e) })
  on('session.end', (_: unknown, e: any) => ({ sessionId: e.sessionId }))
  on('session.attach', (_: unknown, e: any) => ({ clientId: e.clientId }))
  // what the engine draws above the prompt when the mod passes: nothing of the mod's
  on('ui.render', ($: any, e: any) => { const { Text } = $.ui.resolve(e); return <Text>engine</Text> })
  on('process.run', (_: unknown, e: any) => {
    const argv: string[] = [...e.argv]
    const ran = (exitCode: number, stdout = '', stderr = '') => ({ value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false } })
    // kill -0: whether another session's Claude Code still runs
    if (argv[0] === '/bin/kill') {
      seen.asked.push(Number(argv[2]))
      return ran(opts.dead?.includes(Number(argv[2])) ? 1 : 0)
    }
    // the state folder made private, the queue's folder in it
    if (argv[3] === 'grimoire-voice-private') {
      dirs.add(argv[4]!)
      dirs.add(`${argv[4]}/voices`)
      return ran(0)
    }
    if (argv[0] !== '/usr/bin/say') seen.runs.push(argv)
    if (argv.join(' ') === '/usr/bin/say -v ?') return ran(0, SAY_LIST)
    // the play script: the session's folders before this one removed, this one made, its words written
    if (argv[3] === 'grimoire-voice-play') {
      if (opts.playFails) return ran(1, '', 'mkdir: No space left on device')
      const dir = `${argv[4]}/play/${argv[5]}/${argv[6]}`
      for (const d of [...dirs]) if (d.startsWith(`${argv[4]}/play/${argv[5]}/`)) drop(d)
      dirs.add(dir)
      files[`${dir}/text`] = `${argv[7]}\n`
      return ran(0)
    }
    if (argv[0] === '/bin/rm') {
      drop(argv[2]!)
      return ran(0)
    }
    if (argv[0] === '/usr/bin/touch') {
      if (!dirs.has(argv[1]!.slice(0, argv[1]!.lastIndexOf('/')))) return ran(1, '', 'touch: No such file or directory')
      files[argv[1]!] = ''
      return ran(0)
    }
    if (argv[0] === '/usr/bin/xcode-select') return opts.noTools ? ran(2, '', 'xcode-select: error: unable to get active developer directory') : ran(0, '/Library/Developer/CommandLineTools\n')
    if (argv[1]?.endsWith('/listen/build.sh')) {
      if (argv.includes('--check')) return ran(opts.unbuilt ? 1 : 0)
      const built = opts.buildFails ? ran(1, '', `listen.swift: compiling\n${opts.buildFails}\n`) : ran(0, 'built\n')
      return opts.holdBuild ? new Promise((resolve) => seen.builds.push(() => resolve(built))) : built
    }
    return ran(0)
  })
  on('tool.call', { tool: 'AskUserQuestion' }, (_: unknown, e: any) => {
    const q = e.questions[0]
    seen.asks.push({ question: q.question, header: q.header, options: q.options.map((o: any) => o.label) })
    const answer = q.question === ROAST_ASK ? (opts.roastAnswer === undefined ? ROAST_NOT_NOW : opts.roastAnswer) : opts.answer === undefined ? ASK_NO : opts.answer
    return answer === null ? { deny: 'The user closed the dialog.' } : { result: { questions: e.questions, answers: { [q.question]: answer } } }
  })
  on('process.spawn', async function* (_: unknown, e: any, next: any) {
    if (e.argv[3] === 'grimoire-voice-listen') {
      if (opts.relayFails) return { deny: opts.relayFails }
      const queue: (string | null)[] = []
      let wake = () => {}
      const push = (t: string | null) => { queue.push(t); wake() }
      const relay: Relay = { argv: [...e.argv], isAborted: false, isEnded: false, write: push, say: (...events) => { for (const ev of events) push(`${JSON.stringify(ev)}\n`) }, exit: () => push(null) }
      next.signal?.addEventListener('abort', () => { relay.isAborted = true; push(null) })
      seen.listeners.push(relay)
      try {
        for (;;) {
          if (queue.length === 0) await new Promise<void>((resolve) => { wake = resolve })
          const text = queue.shift()
          if (text === null) break
          if (text !== undefined) yield { stream: 'stdout', text }
        }
      } finally {
        relay.isEnded = true
      }
      return { value: { code: relay.isAborted ? null : 0, signal: relay.isAborted ? 'SIGTERM' : null } }
    }
    const child: Child = { argv: [...e.argv], input: e.input, env: e.env, isAborted: false, end: () => {} }
    const ended = new Promise<{ code: number | null; stderr?: string }>((resolve) => {
      child.end = (code = 0, stderr) => resolve({ code, stderr })
      next.signal?.addEventListener('abort', () => { child.isAborted = true; resolve({ code: null }) })
    })
    if (e.argv[0] === 'node') {
      if (opts.setupFails === 'start') return { deny: 'spawn node ENOENT' }
      seen.setups.push(child)
      for (const line of opts.setupLines ?? []) yield { stream: 'stdout', text: `${line}\n` }
    } else if (e.argv[3] === 'grimoire-voice-say') {
      seen.macs.push(child)
      if (opts.macFails) child.end(1, `${opts.macFails}\n`)
    } else if (e.argv[0] === '/usr/bin/afplay') {
      seen.plays.push(child)
    } else {
      seen.natural.push(child)
      if (opts.naturalFails) child.end(1, `Traceback (most recent call last):\nkitten-say: ${opts.naturalFails}\n`)
    }
    const { code, stderr } = await ended
    if (stderr) yield { stream: 'stderr', text: stderr }
    return { value: { code, signal: code === null ? 'SIGTERM' : null } }
  })
  on('audio.speak', (_: unknown, e: any, next: any) => {
    if (opts.speakFails) return { deny: opts.speakFails }
    return new Promise((resolve, reject) => {
      const u: Utterance = { text: e.text, voice: e.voice, isAborted: false, end: () => resolve({ value: { via: 'system' } }) }
      seen.said.push(u)
      next.signal?.addEventListener('abort', () => {
        u.isAborted = true
        reject(next.signal.reason ?? Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }))
      })
    })
  })
  return seen
}

const run = ($: any, args: string) => $.command.run({ command: COMMAND, args, origin: { kind: 'composer' } } as any)
const compose = ($: any) => $.prompt.compose({ model: 'claude-opus-5-5', promptModel: 'claude-opus-5-5', surfaces: ['terminal'], tools: [], outputStyle: null, traits: [] } as any)
const complete = ($: any, answer: string, more: Record<string, unknown> = {}) =>
  $.turn.complete({ answer, durationMs: 1200, isAborted: false, turnId: 't1', reason: 'answer', ...more } as any)
const REPLY = 'I read the spec and the plan.\n\n🔊 The plan has eight slices. I recommend starting with the first. Shall I?'
// grimoire's roast as Claude Code 2.1.334 expands it for `/grimoire:roast`, `/roast` and the Skill
// tool (its event read from the real engine with grimoire loaded), or as an agent names it in a
// preload; and the line typed for it, which reaches prompt.submit before the skill is expanded
const ROAST_TEXT = 'Base directory for this skill: /plugins/grimoire/skills/roast\n\n# Roast the design\n\nInterrogate the plan until you and the user genuinely agree on it.'
const ROAST = { skill: 'grimoire:roast', text: ROAST_TEXT, source: 'plugin', pluginName: 'grimoire', path: '/plugins/grimoire/skills/roast/SKILL.md', frontmatter: { name: 'roast' } }
const skill = ($: any, more: Record<string, unknown> = {}) => $.skill.prompt({ ...ROAST, ...more } as any)
const roast = async ($: any) => {
  await $.prompt.submit({ text: '/grimoire:roast', wait: false, origin: { kind: 'composer' }, command: { name: 'grimoire:roast', args: '' } } as any)
  return skill($)
}
const ROAST_DIALOG = { question: ROAST_ASK, header: 'Voice', options: [ROAST_TALK, ROAST_READ, ROAST_NOT_NOW, ROAST_NEVER] }

test('read-only voice: the section while on, the paragraph spoken, the section gone with off', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on)
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  // immediate: typed while Claude works, it runs at once and leaves the turn running
  expect(seen.commands).toEqual([`${COMMAND} (immediate)`])
  expect(seen.tools).toEqual([TOOL])

  // off: no section, nothing spoken
  expect((await compose($)).sections.map((s: any) => s.id)).toEqual(['intro', 'env'])
  await complete($, REPLY)
  await clock.settle()
  expect(seen.said).toEqual([])

  // on: the section last, on the session's side; the model is told through the command's hidden context
  const on1 = await run($, 'read')
  expect(on1.text).toMatch(/^Voice on, read-only/)
  expect(on1.context).toEqual([SECTION])
  expect(on1.isTextDisplayOnly).toBe(true)
  const sections = (await compose($)).sections
  expect(sections.map((s: any) => [s.id, s.scope])).toEqual([['intro', 'shared'], ['env', 'session'], [SECTION_ID, 'session']])
  expect(sections.at(-1).text).toContain('🔊')
  expect((await run($, 'read')).text).toMatch(/already on/)

  // the main agent's reply: its 🔊 paragraph, by the Mac's default voice
  await complete($, REPLY)
  await clock.settle()
  expect(seen.said.map((u) => [u.text, u.voice])).toEqual([['The plan has eight slices. I recommend starting with the first. Shall I?', undefined]])

  // off: the voice is cut, the model told, the section gone, nothing more spoken
  const off = await run($, 'off')
  expect(off).toMatchObject({ text: 'Voice off.', context: [OFF_NOTE], isTextDisplayOnly: true })
  expect(seen.said[0]!.isAborted).toBe(true)
  await clock.settle()
  expect(seen.toasts).toEqual([])
  expect((await compose($)).sections.map((s: any) => s.id)).toEqual(['intro', 'env'])
  await complete($, REPLY)
  await clock.settle()
  expect(seen.said).toHaveLength(1)
  expect((await run($, 'off')).context).toBeUndefined()
})

test('subagents\' and interrupted turns are never spoken; an empty reply says nothing', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true } as any)
  await run($, 'read')
  await complete($, REPLY, { agentId: 'a1' })
  await complete($, REPLY, { isAborted: true, reason: 'aborted' })
  await complete($, '')
  await complete($, '```ts\nconst x = 1\n```')
  await clock.settle()
  expect(seen.said).toEqual([])
})

test('a reply without a 🔊 paragraph: its start, cleaned', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true } as any)
  await run($, 'read')
  await complete($, '## Done\n\nI changed `register.tsx` in mods/grimoire-voice/hooks/register.tsx and the **tests** pass.')
  await clock.settle()
  expect(seen.said.map((u) => u.text)).toEqual(['Done I changed in and the tests pass.'])
})

test('a typed prompt cuts the voice; another session\'s or a plugin\'s does not; a newer reply replaces it', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on)
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, 'read')
  await complete($, REPLY)
  await clock.settle()
  await $.prompt.submit({ text: 'done?', wait: false, origin: { kind: 'peer' } } as any)
  await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'plugin', name: 'other', asUser: false } } as any)
  expect(seen.said[0]!.isAborted).toBe(false)
  await complete($, '🔊 A second reply.')
  await clock.settle()
  expect(seen.said.map((u) => [u.text, u.isAborted])).toEqual([[seen.said[0]!.text, true], ['A second reply.', false]])
  await $.prompt.submit({ text: 'stop talking', wait: false, origin: { kind: 'composer' } } as any)
  expect(seen.said[1]!.isAborted).toBe(true)
  await clock.settle()
  expect(seen.toasts).toEqual([]) // a cut is not a failure
})

test('a newer reply with nothing to say still cuts the voice', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on)
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, 'read')
  await complete($, REPLY)
  await clock.settle()
  await complete($, '```ts\nconst x = 1\n```')
  await clock.settle()
  expect(seen.said.map((u) => u.isAborted)).toEqual([true])
  await complete($, REPLY)
  await clock.settle()
  await complete($, '')
  await clock.settle()
  expect(seen.said.map((u) => u.isAborted)).toEqual([true, true])
  expect(seen.toasts).toEqual([])
})

test('the Mac voice failing says so once, in a toast', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { speakFails: 'no synthesizer' })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, 'read')
  await complete($, REPLY)
  await clock.settle()
  expect(seen.toasts).toHaveLength(1)
  expect(seen.toasts[0]).toMatch(/^grimoire-voice: the Mac voice could not speak/)
})

// the Mac-only guard (D10): the command explains, voice stays off, nothing is spoken
for (const [name, where, want] of [
  ['Linux', { platform: 'linux' }, /needs macOS.*runs on linux\. Nothing was turned on\./],
  ['Windows', { platform: 'windows' }, /needs macOS.*runs on windows/],
  ['a cloud session', { isHosted: true }, /another machine/],
  ['a client of a remote session', { isWorkspaceRemote: true }, /another machine/],
] as const) {
  test(`on ${name}, /${COMMAND} read explains and stays off`, async ($, on) => {
    const clock = mock.clock(on)
    const seen = world(on, where)
    await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true } as any)
    const r = await run($, 'read')
    expect(r.text).toMatch(want)
    expect(r.context).toBeUndefined()
    expect((await compose($)).sections.map((s: any) => s.id)).toEqual(['intro', 'env'])
    await complete($, REPLY)
    await clock.settle()
    expect(seen.said).toEqual([])
    expect((await run($, '')).text).toMatch(want)
    for (const sub of ['setup', 'voices', 'use danny', 'pause 3', 'band off', 'ask-on-roast']) expect((await run($, sub)).text).toMatch(want)
    expect((await $.tool.call({ tool: TOOL_NAME, command: 'use', name: 'danny' } as any)).result).toMatch(want)
    expect((await roast($)).text).toBe(ROAST_TEXT) // no offer of a voice that cannot run here
    expect([seen.asks, seen.setups, seen.natural, seen.store]).toEqual([[], [], [], {}])
    expect((await run($, 'off')).text).toMatch(/already off/)
  })
}

test(`/${COMMAND} with an argument it does not know says what it does, and what is on`, async ($, on) => {
  world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true } as any)
  expect((await run($, 'what')).text).toBe(
    `Voice is off in this session. Always on is off. /${COMMAND} reads Claude's replies aloud and listens for your answers; /${COMMAND} read only reads them; /${COMMAND} off stops. ` +
      `/${COMMAND} always turns voice on by itself in every new session, and /${COMMAND} always off stops that. ` +
      `/${COMMAND} voices lists the voices, /${COMMAND} use <name> picks one, /${COMMAND} setup installs the natural voice, and /${COMMAND} setup parakeet the ears that write down your answers. ` +
      `/${COMMAND} pause sets how long a pause sends your answer, and /${COMMAND} band off hides the band above the prompt. ` +
      `/${COMMAND} ask-on-roast brings back the roast's offer of voice after "Don't ask again".`,
  )
  await run($, 'READ')
  expect((await run($, 'what')).text).toMatch(/^Voice is on, read-only in this session/)
  await run($, '')
  expect((await run($, 'what')).text).toMatch(/^Voice is on, speaking and listening in this session/)
})

// ── the natural voice (D4) and picking one (D11) ──

const ask = (folder = '~/.claude/grimoire-voice/kitten') => ({ question: `Download the natural voice (Grace, from KittenTTS 2 Mini, Apache 2.0), about 300 MB, into ${folder}?`, header: 'Voice', options: [ASK_YES, ASK_NO] })
const DOWNLOADING = 'The natural voice (Grace, from Kitten) is downloading; the Mac voice reads replies until it is ready.'

const askBoth = () => ({
  question: "Download the natural voice (Grace, from KittenTTS 2 Mini, Apache 2.0), about 300 MB, into ~/.claude/grimoire-voice/kitten, and Parakeet (NVIDIA, CC BY 4.0), about 640 MB, into ~/.claude/grimoire-voice/parakeet, which writes down your answers on this Mac more accurately than Apple's recognizer?",
  header: 'Voice',
  options: [FIRST_YES, FIRST_NO],
})
const KITTEN_SETUP = ['node', expect.stringMatching(/\/engine\/setup\.mjs$/), '--engine', 'kitten', '--home', VH]
const EARS_SETUP = ['node', expect.stringMatching(/\/engine\/setup\.mjs$/), '--engine', 'parakeet', '--home', VH]

test('the first time voice turns on, both downloads are asked in one question; a no is kept and never asked again', async ($, on) => {
  const seen = world(on, { answer: FIRST_NO })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  const r = await run($, 'read')
  expect(seen.asks).toEqual([askBoth()])
  expect(askFirst('~/k', '~/p')).toBe(askBoth().question.replace('~/.claude/grimoire-voice/kitten', '~/k').replace('~/.claude/grimoire-voice/parakeet', '~/p'))
  expect(r.text).toBe(`Voice on, read-only: each reply now ends with a short paragraph read aloud. Typing a prompt stops the voice; /${COMMAND} off turns it off. ${NO_BOTH}`)
  expect(NO_BOTH).toBe(`The Mac voice reads replies and Apple's recognizer writes down your answers; /${COMMAND} setup offers the natural voice again, and /${COMMAND} setup parakeet Parakeet.`)
  expect(seen.store).toEqual({ kittenAnswer: 'no' })
  await run($, 'off')
  await run($, 'read')
  expect(seen.asks).toHaveLength(1)
  expect(seen.setups).toEqual([])
})

test('the first time, a yes installs both, one after the other: Kitten first, then Parakeet; each said once it is in', async ($, on) => {
  const clock = mock.clock(on)
  const files: Record<string, string> = {}
  const seen = world(on, { answer: FIRST_YES, files })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect((await run($, 'read')).text).toMatch(new RegExp(`off turns it off\\. ${DOWNLOADING_BOTH.replace(/[.()]/g, '\\$&')}$`))
  expect(DOWNLOADING_BOTH).toBe("The natural voice (Grace, from Kitten) and Parakeet are downloading, one after the other; until each is ready, the Mac voice reads replies and Apple's recognizer writes down your answers.")
  expect(seen.store.kittenAnswer).toBe('yes')
  await clock.settle()
  expect(seen.setups.map((c) => c.argv)).toEqual([KITTEN_SETUP]) // Parakeet waits for Kitten

  Object.assign(files, INSTALLED)
  seen.setups[0]!.end(0)
  await clock.settle()
  expect(seen.store.engine).toBe('kitten')
  expect(seen.setups.map((c) => c.argv)).toEqual([KITTEN_SETUP, EARS_SETUP])

  files[`${VH}/parakeet/installed.json`] = '{}'
  seen.setups[1]!.end(0)
  await clock.settle()
  expect(seen.logs).toEqual([
    `grimoire-voice: the natural voice is installed and reads replies from now on, as grace. /${COMMAND} voices lists the others.`,
    'grimoire-voice: Parakeet is installed: from your next answer on, it writes down what you say, on this Mac.',
  ])
  expect(seen.status.at(-1)).toBeUndefined()
  await run($, 'off')
  await run($, 'read')
  expect(seen.asks).toHaveLength(1)
  expect(seen.setups).toHaveLength(2)
})

test('the first time, Kitten failing still installs Parakeet; each outcome said once', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { answer: FIRST_YES })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, 'read')
  await clock.settle()
  seen.setups[0]!.end(1, 'The download of voices_en.npz failed: HTTP 404. Nothing of it was kept.\n')
  await clock.settle()
  expect(seen.setups.map((c) => c.argv)).toEqual([KITTEN_SETUP, EARS_SETUP])
  seen.setups[1]!.end(1, 'uv is not installed.\n')
  await clock.settle()
  expect(seen.logs).toEqual([
    `grimoire-voice: the natural voice was not installed. The download of voices_en.npz failed: HTTP 404. Nothing of it was kept. The Mac voice reads replies; /${COMMAND} setup tries again.`,
    `grimoire-voice: Parakeet was not installed. uv is not installed. Apple's recognizer writes down your answers; /${COMMAND} setup parakeet tries again.`,
  ])
  expect(seen.store.engine).toBeUndefined()
})

test('the first time, Parakeet installed meanwhile (by another session) is not downloaded again once Kitten is in', async ($, on) => {
  const clock = mock.clock(on)
  const files: Record<string, string> = {}
  const seen = world(on, { answer: FIRST_YES, files })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, 'read')
  await clock.settle()
  Object.assign(files, INSTALLED, EARS)
  seen.setups[0]!.end(0)
  await clock.settle()
  expect(seen.setups.map((c) => c.argv)).toEqual([KITTEN_SETUP])
  expect(seen.logs).toEqual([`grimoire-voice: the natural voice is installed and reads replies from now on, as grace. /${COMMAND} voices lists the others.`])
})

test('the first time with Parakeet on disk already, only the natural voice is asked, and only it is downloaded', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { answer: ASK_YES, files: { ...EARS } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect((await run($, 'read')).text).toMatch(/off turns it off\. The natural voice \(Grace, from Kitten\) is downloading; the Mac voice reads replies until it is ready\.$/)
  expect(seen.asks).toEqual([ask()])
  await clock.settle()
  seen.setups[0]!.end(0)
  await clock.settle()
  expect(seen.setups.map((c) => c.argv)).toEqual([KITTEN_SETUP])
})

for (const store of [{ kittenAnswer: 'no' }, { kokoroAnswer: 'no' }]) {
  test(`after a no in another session (${Object.keys(store)[0]}), voice turns on without asking; /talk setup asks on demand`, async ($, on) => {
    const seen = world(on, { store, answer: ASK_YES })
    await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
    expect((await run($, 'read')).text).toBe(`Voice on, read-only: each reply now ends with a short paragraph read aloud. Typing a prompt stops the voice; /${COMMAND} off turns it off.`)
    expect(seen.asks).toEqual([])
    expect((await run($, 'setup')).text).toBe(DOWNLOADING)
    expect(seen.asks).toEqual([ask()])
    expect(seen.store.kittenAnswer).toBe('yes')
    expect(seen.setups).toHaveLength(1)
  })
}

const KOKORO_GONE_ASK = `grimoire-voice no longer uses Kokoro: the natural voice is now Grace, from KittenTTS 2 Mini (Apache 2.0). Download it, about 300 MB, into ~/.claude/grimoire-voice/kitten? Until it is ready the Mac voice reads replies. Kokoro's folder, ~/.claude/grimoire-voice/kokoro, is no longer used and can be removed.`

for (const kittenAnswer of [undefined, 'no'] as const) {
  test(`someone Kokoro read to (kittenAnswer ${kittenAnswer}) is asked once, told Kokoro is gone; the Mac voice reads, and a no is kept`, async ($, on) => {
    const clock = mock.clock(on)
    const seen = world(on, { store: { kokoroAnswer: 'yes', engine: 'kokoro', voice: 'bf_emma', macVoice: 'Daniel', ...(kittenAnswer ? { kittenAnswer } : {}) }, answer: ASK_NO })
    await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
    const r = await run($, 'read')
    expect(seen.asks).toEqual([{ question: KOKORO_GONE_ASK, header: 'Voice', options: [ASK_YES, ASK_NO] }])
    expect(r.text).toMatch(new RegExp(`off turns it off\\. The Mac voice reads replies; /${COMMAND} setup offers the natural voice again\\.$`))
    expect(seen.store).toEqual({ kokoroAnswer: 'yes', engine: 'say', voice: 'bf_emma', macVoice: 'Daniel', kittenAnswer: 'no' })
    await complete($, REPLY)
    await clock.settle()
    expect([seen.natural, seen.said.map((u) => u.voice)]).toEqual([[], ['Daniel']]) // Kokoro is never run
    await run($, 'off')
    await run($, 'read')
    expect(seen.asks).toHaveLength(1)
    expect(seen.setups).toEqual([])
  })
}

test('someone Kokoro read to who closes the dialog: nothing kept, and asked again next time', async ($, on) => {
  const seen = world(on, { store: { engine: 'kokoro' }, answer: null })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect((await run($, 'read')).text).toMatch(/off turns it off\. Nothing was downloaded\.$/)
  expect(seen.store).toEqual({ engine: 'kokoro' })
  await run($, 'off')
  await run($, 'read')
  expect(seen.asks).toEqual([
    { question: KOKORO_GONE_ASK, header: 'Voice', options: [ASK_YES, ASK_NO] },
    { question: KOKORO_GONE_ASK, header: 'Voice', options: [ASK_YES, ASK_NO] },
  ])
})

test('someone Kokoro read to with Kitten already installed: nothing asked, Kitten reads at once, as the voice they picked for it', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { engine: 'kokoro', voice: 'bf_emma', kittenVoice: 'danny' }, files: { ...INSTALLED }, answer: ASK_NO })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect((await run($, 'read')).text).toMatch(
    /off turns it off\. grimoire-voice no longer uses Kokoro: Kitten, installed already, reads replies from now on, as danny\. Kokoro's folder, ~\/\.claude\/grimoire-voice\/kokoro, is no longer used and can be removed\.$/,
  )
  expect([seen.asks, seen.setups, seen.store.engine]).toEqual([[], [], 'kitten'])
  await complete($, REPLY)
  await clock.settle()
  expect(seen.natural.map((c) => c.argv.at(-1))).toEqual(['danny'])
  await run($, 'off')
  expect((await run($, 'read')).text).not.toMatch(/Kokoro/)
})

test('someone Kokoro read to who says yes: Grace downloads, the Mac voice reads until then', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { engine: 'kokoro', kittenAnswer: 'no' }, answer: ASK_YES })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect((await run($, 'read')).text).toMatch(/The natural voice \(Grace, from Kitten\) is downloading; the Mac voice reads replies until it is ready\.$/)
  expect([seen.store.engine, seen.store.kittenAnswer]).toEqual(['say', 'yes'])
  await clock.settle()
  expect(seen.setups.map((c) => c.argv)).toEqual([['node', expect.stringMatching(/\/engine\/setup\.mjs$/), '--engine', 'kitten', '--home', VH]])
})

test('a yes installs Kitten: the setup\'s argv, the Mac voice while it runs, then Grace, then the voice picked', async ($, on) => {
  const clock = mock.clock(on)
  const files: Record<string, string> = { ...EARS }
  const seen = world(on, { answer: ASK_YES, files, setupLines: ['Making a Python 3.13 environment with uv.', 'Downloading kitten_tts_2_mini.onnx: 40% (32 of 79 MB).'] })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect((await run($, 'read')).text).toMatch(/The natural voice \(Grace, from Kitten\) is downloading; the Mac voice reads replies until it is ready\.$/)
  await clock.settle()
  expect(seen.setups.map((c) => c.argv)).toEqual([['node', expect.stringMatching(/\/engine\/setup\.mjs$/), '--engine', 'kitten', '--home', VH]])
  expect(seen.status).toEqual(['grimoire-voice: Making a Python 3.13 environment with uv.', 'grimoire-voice: Downloading kitten_tts_2_mini.onnx: 40% (32 of 79 MB).'])

  // while it runs: the Mac voice, and no second install
  await complete($, REPLY)
  await clock.settle()
  expect(seen.said.map((u) => u.text)).toEqual(['The plan has eight slices. I recommend starting with the first. Shall I?'])
  expect(seen.natural).toEqual([])
  expect((await run($, 'setup')).text).toBe('The natural voice is being installed; the status line shows how far.')
  expect(seen.setups).toHaveLength(1)

  // done: Kitten reads the next reply, as grace, the reply on its standard input
  Object.assign(files, INSTALLED)
  seen.setups[0]!.end(0)
  await clock.settle()
  expect(seen.status.at(-1)).toBeUndefined()
  expect(seen.store.engine).toBe('kitten')
  expect(seen.logs).toEqual([`grimoire-voice: the natural voice is installed and reads replies from now on, as grace. /${COMMAND} voices lists the others.`])
  await complete($, '🔊 Now in the natural voice.')
  await clock.settle()
  // the script right after Python, so Claude Code's security mod reads the rest as its data, and
  // Python isolated by its environment, as -I would
  expect(seen.natural.map((c) => [c.argv, c.input, c.env])).toEqual([[[`${VH}/kitten/.venv/bin/python`, expect.stringMatching(/\/engine\/kitten-say\.py$/), '--home', VH, '--voice', 'grace'], 'Now in the natural voice.', ISOLATED]])
  expect(seen.said[0]!.isAborted).toBe(true) // the Mac voice's reply was cut by the newer one
  expect(seen.said).toHaveLength(1)

  // /talk use Danny: kept for every session, a sample at once (cutting the reply), then every reply
  const used = await run($, 'use Danny')
  await clock.settle()
  expect(used.text).toBe('Voice: danny (male, cheerful podcast host), for every session.')
  expect(seen.store.kittenVoice).toBe('danny')
  expect(seen.natural.map((c) => [c.argv.at(-1), c.input, c.isAborted])).toEqual([['grace', 'Now in the natural voice.', true], ['danny', "Hi, this is Danny. I'll read my replies to you from now on.", false]])
  await complete($, '🔊 Still here.')
  await clock.settle()
  expect(seen.natural.at(-1)!.argv.at(-1)).toBe('danny')
  expect((await run($, 'setup')).text).toBe(`The natural voice is installed, reading as danny. /${COMMAND} voices lists the others.`)
  expect(seen.asks).toHaveLength(1)

  // a typed prompt cuts the natural voice too, and a cut is no failure: no Mac voice, no toast
  await $.prompt.submit({ text: 'quiet', wait: false, origin: { kind: 'composer' } } as any)
  await clock.settle()
  expect(seen.natural.at(-1)!.isAborted).toBe(true)
  expect(seen.said).toHaveLength(1)
  expect(seen.toasts).toEqual([])
})

test(`/${COMMAND} setup parakeet: asked before the download; a yes runs the ears' setup, and every listener after it is done gets the ears`, async ($, on) => {
  const clock = mock.clock(on)
  const files: Record<string, string> = {}
  const seen = world(on, { answer: ASK_YES, files, store: { kittenAnswer: 'no' }, setupLines: ['Downloading encoder-model.int8.onnx: 40% (249 of 622 MB).'] })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  expect(seen.listeners.map((l) => l.argv)).toEqual([LISTENER]) // not installed: Apple's words alone

  expect((await run($, 'setup parakeet')).text).toBe("Parakeet is downloading; Apple's recognizer writes down your answers until it is ready.")
  await clock.settle()
  expect(seen.asks.at(-1)).toMatchObject({ question: askParakeet('~/.claude/grimoire-voice/parakeet'), header: 'Voice' })
  expect(seen.setups.map((c) => c.argv)).toEqual([['node', expect.stringMatching(/\/engine\/setup\.mjs$/), '--engine', 'parakeet', '--home', VH]])
  expect(seen.status).toEqual(['grimoire-voice: Downloading encoder-model.int8.onnx: 40% (249 of 622 MB).'])
  expect((await run($, 'setup parakeet')).text).toBe('Parakeet is being installed; the status line shows how far.')
  expect(seen.setups).toHaveLength(1)

  // done: said once, and the next listener writes down with it
  files[`${VH}/parakeet/installed.json`] = '{}'
  seen.setups[0]!.end(0)
  await clock.settle()
  expect(seen.status.at(-1)).toBeUndefined()
  expect(seen.logs).toEqual(['grimoire-voice: Parakeet is installed: from your next answer on, it writes down what you say, on this Mac.'])
  await start($, 't1')
  await clock.settle()
  expect(seen.listeners.at(-1)!.argv).toEqual([...WORK, '--parakeet', `${VH}/parakeet`, '--parakeet-script', expect.stringMatching(/\/engine\/parakeet-hear\.py$/)])
  expect((await run($, 'setup parakeet')).text).toBe("Parakeet is installed, in ~/.claude/grimoire-voice/parakeet: it writes down your answers. Removing that folder goes back to Apple's words.")
  expect(seen.setups).toHaveLength(1)
})

test(`/${COMMAND} setup parakeet: a no downloads nothing, keeps nothing, and asks again next time`, async ($, on) => {
  const no = world(on, { answer: EARS_NO, store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect((await run($, 'setup parakeet')).text).toBe(`Apple's recognizer writes down your answers; /${COMMAND} setup parakeet asks again.`)
  expect((await run($, 'setup parakeet')).text).toBe(`Apple's recognizer writes down your answers; /${COMMAND} setup parakeet asks again.`)
  expect(no.asks).toHaveLength(2)
  expect(no.setups).toEqual([])
  expect(no.store).toEqual({ kittenAnswer: 'no' })
})

test(`/${COMMAND} setup parakeet: a failed install says why, and the listener keeps Apple's words`, async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { answer: ASK_YES, store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, 'setup parakeet')
  await clock.settle()
  seen.setups[0]!.end(1, 'resolving\nThe download of encoder-model.int8.onnx failed: HTTP 404. Nothing of it was kept.\n')
  await clock.settle()
  expect(seen.logs).toEqual([`grimoire-voice: Parakeet was not installed. The download of encoder-model.int8.onnx failed: HTTP 404. Nothing of it was kept. Apple's recognizer writes down your answers; /${COMMAND} setup parakeet tries again.`])
  await run($, '')
  await clock.settle()
  expect(seen.listeners.map((l) => l.argv)).toEqual([LISTENER])
})

test('a failed install says why once, keeps the Mac voice, and /talk setup asks again', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { answer: ASK_YES, files: { ...EARS } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, 'read')
  await clock.settle()
  seen.setups[0]!.end(1, 'uv is not installed, and the natural voice needs it to make its Python environment. Install it with `brew install uv` (or see https://docs.astral.sh/uv/), then run /talk setup again.\n')
  await clock.settle()
  expect(seen.logs).toEqual([
    'grimoire-voice: the natural voice was not installed. uv is not installed, and the natural voice needs it to make its Python environment. ' +
      'Install it with `brew install uv` (or see https://docs.astral.sh/uv/), then run /talk setup again. The Mac voice reads replies; /talk setup tries again.',
  ])
  expect(seen.store.engine).toBeUndefined()
  await complete($, REPLY)
  await clock.settle()
  expect(seen.said).toHaveLength(1)
  expect(seen.natural).toEqual([])
  await run($, 'setup')
  expect(seen.asks).toHaveLength(2)
})

for (const [name, why] of [
  ['a sum mismatch', 'kitten_tts_2_mini.onnx does not match its pinned SHA-256: 12 bytes summing to 0123456789ab…, where 82711386 bytes summing to fa821c1cdd8f… were expected. It was deleted, and nothing was installed.'],
  ['a failed download', 'The download of voices_en.npz failed: HTTP 404. Nothing of it was kept.'],
] as const) {
  test(`${name} during the install: the reason in the transcript, the Mac voice after`, async ($, on) => {
    const clock = mock.clock(on)
    const seen = world(on, { answer: ASK_YES, files: { ...EARS } })
    await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
    await run($, 'read')
    await clock.settle()
    seen.setups[0]!.end(1, `${why}\n`)
    await clock.settle()
    expect(seen.logs).toEqual([`grimoire-voice: the natural voice was not installed. ${why} The Mac voice reads replies; /${COMMAND} setup tries again.`])
    await complete($, REPLY)
    await clock.settle()
    expect([seen.said.length, seen.natural.length, seen.store.engine]).toEqual([1, 0, undefined])
  })
}

test('a setup that cannot start says so', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { answer: ASK_YES, setupFails: 'start', files: { ...EARS } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, 'read')
  await clock.settle()
  expect(seen.logs).toHaveLength(1)
  expect(seen.logs[0]).toMatch(/^grimoire-voice: the natural voice was not installed\. The setup could not start \(.*spawn node ENOENT\)\. The Mac voice reads replies; \/talk setup tries again\.$/)
  expect(seen.status).toEqual([undefined])
})

test('a reply Kitten cannot make is read by the Mac voice, and why is said once', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { engine: 'kitten', macVoice: 'Daniel', kittenAnswer: 'yes' }, files: INSTALLED, naturalFails: 'no Kitten voice is called nobody' })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, 'read')
  expect(seen.asks).toEqual([]) // installed: nothing to ask
  await complete($, REPLY)
  await clock.settle()
  expect(seen.natural).toHaveLength(1)
  expect(seen.said.map((u) => [u.text, u.voice])).toEqual([['The plan has eight slices. I recommend starting with the first. Shall I?', 'Daniel']])
  expect(seen.toasts).toEqual([`grimoire-voice: Kitten could not read a reply (kitten-say: no Kitten voice is called nobody), so the Mac voice does. Its log: ~/.claude/grimoire-voice/state/kitten.log.`])
  await complete($, '🔊 Again.')
  await clock.settle()
  expect(seen.said.map((u) => u.text)).toEqual(['The plan has eight slices. I recommend starting with the first. Shall I?', 'Again.'])
  expect(seen.toasts).toHaveLength(1)
})

test('/talk voices: Kitten\'s by gender, each said in words; /talk use picks one by its name, in any case, and plays a sample', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { engine: 'kitten', kittenAnswer: 'yes' }, files: { ...INSTALLED } })
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true } as any)
  expect((await run($, 'voices')).text).toBe(
    [
      `Kitten's 11 voices; /${COMMAND} use <name> picks one for every session.`,
      'Female: eleanor (somber historian), martha (weathered radio journalist), serena (gentle yoga instructor), iris (hushed museum guide), grace (soothing nurse, current), edith (soft grandmother), diana (stern military officer)',
      'Male: otis (rumbling blues musician), vincent (hushed museum guide), max (energetic sports announcer), danny (cheerful podcast host)',
    ].join('\n'),
  )
  expect((await run($, 'use Iris')).text).toBe('Voice: iris (female, hushed museum guide), for every session.')
  await clock.settle()
  expect(seen.store.kittenVoice).toBe('iris')
  expect(seen.natural.at(-1)!.argv.slice(1)).toEqual([expect.stringMatching(/\/engine\/kitten-say\.py$/), '--home', VH, '--voice', 'iris'])
  expect(seen.natural.at(-1)!.input).toBe("Hi, this is Iris. I'll read my replies to you from now on.")
  expect((await run($, 'use bf_emma')).text).toBe(`No Kitten voice is called bf_emma. /${COMMAND} voices lists them.`)
  expect((await run($, 'use')).text).toBe(`Which voice? /${COMMAND} voices lists them, and /${COMMAND} use <name> picks one.`)
})

test(`/${COMMAND} voices with Kitten's list missing says where it should be, and how to install it again`, async ($, on) => {
  world(on, { store: { engine: 'kitten', kittenAnswer: 'yes' } })
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true } as any)
  expect((await run($, 'voices')).text).toBe(`Kitten's list of voices is missing (~/.claude/grimoire-voice/kitten/voices.txt); /${COMMAND} setup installs it again.`)
})

test(`/${COMMAND} setup kokoro says Kokoro is gone, and asks nothing; /${COMMAND} setup with Kitten installed makes it read again, without a download`, async ($, on) => {
  const seen = world(on, { store: { engine: 'say', kittenAnswer: 'yes' }, files: { ...INSTALLED }, answer: ASK_YES })
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true } as any)
  expect((await run($, 'setup kokoro')).text).toBe(KOKORO_GONE)
  expect(KOKORO_GONE).toBe(`Kokoro is no longer part of grimoire-voice: the natural voice is Kitten, and /${COMMAND} setup installs it.`)
  expect((await run($, 'setup')).text).toBe(`The natural voice is installed, and reads replies from now on, as grace. /${COMMAND} voices lists the others.`)
  expect((await run($, 'setup')).text).toBe(`The natural voice is installed, reading as grace. /${COMMAND} voices lists the others.`)
  expect([seen.asks, seen.setups, seen.store.engine]).toEqual([[], [], 'kitten'])
})

test('/talk voices and /talk use with the Mac voice: grouped by accent, kept for every session, a sample at once', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true } as any)
  expect((await run($, 'voices')).text).toBe(
    [
      `The Mac's voices; /${COMMAND} use <name> picks one for every session, and /${COMMAND} setup installs the natural voice.`,
      'American English: Albert, Eddy (English (US)), Samantha',
      'British English: Daniel, Eddy (English (UK))',
      'Australian English: Karen',
      "And 2 in other languages (say -v '?' lists them).",
    ].join('\n'),
  )
  expect((await run($, 'use daniel')).text).toBe('Voice: Daniel, for every session.')
  await clock.settle()
  expect(seen.store.macVoice).toBe('Daniel')
  expect(seen.said.map((u) => [u.text, u.voice])).toEqual([["Hi, this is Daniel. I'll read my replies to you from now on.", 'Daniel']])
  expect((await run($, 'use Eddy')).text).toBe('Voice: Eddy (English (UK)), for every session.')
  expect((await run($, 'use Bad News')).text).toBe(`No Mac voice is called Bad News. /${COMMAND} voices lists them.`)
  await run($, 'read')
  await complete($, REPLY)
  await clock.settle()
  expect(seen.said.at(-1)!.voice).toBe('Eddy (English (UK))')
})

test('Claude picks a voice through the tool, by the same code; the section tells it how', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { engine: 'kitten' }, files: INSTALLED })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect(SECTION).toContain(`call the ${TOOL_NAME} tool`)
  expect((await $.tool.call({ tool: TOOL_NAME, command: 'voices' } as any)).result).toMatch(/^Kitten's 11 voices;[^]*Male: otis \(rumbling blues musician\)/)
  expect((await $.tool.call({ tool: TOOL_NAME, command: 'use', name: 'Danny' } as any)).result).toBe('Voice: danny (male, cheerful podcast host), for every session.')
  await clock.settle()
  expect(seen.store.kittenVoice).toBe('danny')
  expect(seen.natural.map((c) => [c.argv.at(-1), c.input])).toEqual([['danny', "Hi, this is Danny. I'll read my replies to you from now on."]])
})

// ── answering by voice (D3, D9, D6) ──

const APP = `${VH}/VoiceListen.app`
const STATE = `${VH}/state`
const CHECK = ['/bin/sh', expect.stringMatching(/\/listen\/build\.sh$/), '--check', '--out', APP, '--id', LISTEN_ID]
const BUILD = ['/bin/sh', expect.stringMatching(/\/listen\/build\.sh$/), '--out', APP, '--id', LISTEN_ID]
const LISTENER = ['/bin/sh', '-c', RELAY, 'grimoire-voice-listen', STATE, APP, '--once', '--pause', '2.5', '--open-pause', '5', '--state', STATE, '--play', `${STATE}/play/sess-a`, '--owner', '4242']
// the listener while Claude works: interruption words only (D8)
const WORK = [...LISTENER.slice(0, 7), '--interrupt-only', ...LISTENER.slice(7)]
// a turn of the main agent starting, and one ending aborted
const start = ($: any, turnId: string, more: Record<string, unknown> = {}) => $.turn.start({ text: '', turnId, ...more } as any)
const aborted = (turnId: string) => ({ isAborted: true, reason: 'aborted', turnId })
const SAID = 'The plan has eight slices. I recommend starting with the first. Shall I?'
const mode = async ($: any) => (await run($, 'what')).text.replace(/^Voice is (.*?) in this session\..*$/, '$1')
// The replies queued for the listener (the play script's runs), and the last one's id and folder.
const queued = (seen: Seen) => seen.runs.filter((argv) => argv[3] === 'grimoire-voice-play')
const lastReply = (seen: Seen) => {
  const id = queued(seen).at(-1)![6]!
  return { id, dir: `${STATE}/play/sess-a/${id}` }
}
const KOKORO_QUEUE = (dir: string) => [`${VH}/kitten/.venv/bin/python`, expect.stringMatching(/\/engine\/kitten-say\.py$/), '--home', VH, '--voice', 'grace', '--queue', dir]

test(`/${COMMAND}: the section, a listener at once, its answer submitted as the user's own words, one for interruption words while Claude works, then one after each reply`, async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  const r = await run($, '')
  await clock.settle()
  expect(r).toMatchObject({ text: TALK_ON, context: [SECTION], isTextDisplayOnly: true })
  expect(seen.runs).toEqual([CHECK]) // built already: nothing to build
  expect(seen.listeners.map((l) => l.argv)).toEqual([LISTENER])
  expect((await compose($)).sections.map((s: any) => s.id)).toEqual(['intro', 'env', SECTION_ID])
  expect((await run($, '')).text).toMatch(/already on in this session, listening/)

  // its lines arrive in pieces, cut anywhere; what is not one of its events is skipped
  seen.listeners[0]!.write('{"type":"ready","onDevice":true,"locale":"en-US"}\nUnable to block on application\n{"type":"utt')
  seen.listeners[0]!.write('erance","text":"Start with the first slice."}\n{"type":"end","code":0}\n')
  seen.listeners[0]!.exit()
  await clock.settle()
  expect(seen.submitted).toEqual([{ text: 'Start with the first slice.', asUser: true }])
  expect(seen.listeners).toHaveLength(1)
  // Claude works on it: a listener for interruption words only, for that turn
  await start($, 't1')
  await clock.settle()
  expect(seen.listeners.map((l) => l.argv)).toEqual([LISTENER, WORK])

  // the reply: queued for the listener, which plays it, and listened after; the Mac voice writes it
  // into the reply's folder, made private first (the play script runs under umask 077)
  await complete($, REPLY)
  await clock.settle()
  expect(seen.said).toEqual([]) // never played here
  expect(queued(seen)).toEqual([['/bin/sh', '-c', PLAY, 'grimoire-voice-play', STATE, 'sess-a', expect.stringMatching(/^\d{13}-\d{4}$/), SAID]])
  expect(PLAY).toMatch(/^umask 077\n[^]*mkdir -p "\$dir" && chmod 700 "\$state" \|\| exit 1\n/)
  const { id, dir } = lastReply(seen)
  expect(seen.files[`${dir}/text`]).toBe(`${SAID}\n`)
  expect(seen.macs.map((c) => c.argv)).toEqual([['/bin/sh', '-c', SAY_INTO, 'grimoire-voice-say', dir, '']])
  expect(seen.listeners.map((l) => l.argv)).toEqual([LISTENER, WORK, LISTENER])
  expect(seen.listeners[1]!.isAborted).toBe(true) // Claude no longer works

  // the listener plays it to its end: nothing is played here, and nothing is cut
  seen.listeners[2]!.say({ type: 'speaking', on: true, reply: id })
  seen.files[`${dir}/mac.aiff`] = ''
  seen.macs[0]!.end()
  seen.listeners[2]!.say({ type: 'speaking', on: false, reply: id })
  await clock.settle()
  expect(seen.plays).toEqual([])
  expect(seen.runs.filter((r) => r[0] === '/bin/rm')).toEqual([])
  expect(seen.listeners[2]!.isAborted).toBe(false)
  expect(seen.toasts).toEqual([])
})

test('talking over the voice: the listener cuts it and empties its queue, the mod stops the writer, and what was said is the answer', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'yes', engine: 'kitten' }, files: { ...INSTALLED } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  seen.listeners[0]!.exit() // ended without a word: said once, and the next reply listens again
  await clock.settle()
  expect(seen.toasts).toEqual([`grimoire-voice: the listener stopped unexpectedly (its log: ~/.claude/grimoire-voice/state/listen.log). It listens again after the next reply.`])
  await complete($, REPLY)
  await clock.settle()
  const { id, dir } = lastReply(seen)
  // Kitten writes it, a wav a line, into the reply's folder
  expect(seen.natural.map((c) => [c.argv, c.input, c.env])).toEqual([[KOKORO_QUEUE(dir), SAID, ISOLATED]])
  seen.listeners[1]!.say({ type: 'speaking', on: true, reply: id })
  // another reply's word is not this voice's
  seen.listeners[1]!.say({ type: 'speaking', on: false, cut: true, reply: '0000000000001-0001' })
  await clock.settle()
  expect(seen.natural[0]!.isAborted).toBe(false)
  seen.listeners[1]!.say({ type: 'speaking', on: false, cut: true, reply: id })
  await clock.settle()
  expect(seen.natural[0]!.isAborted).toBe(true)
  expect(seen.runs.filter((r) => r[0] === '/bin/rm')).toEqual([['/bin/rm', '-rf', dir]])
  seen.listeners[1]!.say({ type: 'utterance', text: 'Wait, no, the other one.' }, { type: 'end', code: 0 })
  seen.listeners[1]!.exit()
  await clock.settle()
  expect(seen.submitted).toEqual([{ text: 'Wait, no, the other one.', asUser: true }])
  expect([seen.plays, seen.said, seen.macs]).toEqual([[], [], []]) // nothing played here, no Kitten failure
  expect(seen.toasts).toHaveLength(1) // a cut is not a failure
  expect(seen.logs).toEqual([])
})

// A listener that ends before the reply is read to its end leaves the rest to the mod, which plays it
// as read-only does: no reply's voice is lost.
test('stopped from its menu mid-reply: the mod plays the rest of the queue in order, as the voice writes it', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'yes', engine: 'kitten' }, files: { ...INSTALLED } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  await complete($, REPLY)
  await clock.settle()
  const { id, dir } = lastReply(seen)
  seen.files[`${dir}/0002.wav`] = '' // the first was played, and removed, by the listener
  seen.files[`${dir}/.0003.wav`] = '' // being written
  seen.listeners[1]!.say({ type: 'speaking', on: true, reply: id }, { type: 'end', code: 3 })
  seen.listeners[1]!.exit()
  await clock.settle()
  expect(seen.logs).toEqual([`grimoire-voice: Listening was paused from its menu bar icon. Replies are still read aloud, and /${COMMAND} listens again.`])
  expect(seen.files[`${dir}/taken`]).toBe('') // a listener still ending leaves it alone
  expect(seen.plays.map((c) => c.argv)).toEqual([['/usr/bin/afplay', `${dir}/0002.wav`]])
  seen.plays[0]!.end()
  await clock.settle()
  expect(seen.removed).toEqual([`${dir}/0002.wav`])
  // the next line comes while it waits; then Kitten ends, and so does the voice
  await clock.advance(300)
  delete seen.files[`${dir}/.0003.wav`]
  seen.files[`${dir}/0003.wav`] = ''
  seen.files[`${dir}/end`] = ''
  seen.natural[0]!.end()
  await clock.advance(100)
  expect(seen.plays.map((c) => c.argv[1])).toEqual([`${dir}/0002.wav`, `${dir}/0003.wav`])
  seen.plays[1]!.end()
  await clock.advance(1000)
  expect(seen.plays).toHaveLength(2)
  expect([seen.said, seen.toasts, seen.submitted]).toEqual([[], [], []])
})

// A listener that could not start with Apple's voice processing on this Mac starts without it, and
// says so in its `ready`: it plays no voice, so the mod plays each reply itself, as read-only does.
// Why is said once a session. Stop in the listener's menu still cuts the voice at once.
test('a listener without voice processing: the mod plays the reply itself, says why once, and Stop in its menu cuts it', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'yes', engine: 'kitten' }, files: { ...INSTALLED } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  const why = 'the microphone could not start with voice processing (The operation couldn’t be completed. (com.apple.coreaudio.avfaudio error -10875.))'
  const line = plainLine(why, '~/.claude/grimoire-voice/state/listen.log')
  expect(line).toMatch(/^grimoire-voice: Listening works without Apple's voice processing on this Mac \(the microphone could not start/)
  seen.listeners[0]!.say({ type: 'ready', onDevice: true, locale: 'en-US', voiceProcessing: false, why })
  await clock.settle()
  expect(seen.logs).toEqual([line])
  await complete($, REPLY)
  await clock.settle()
  const { id, dir } = lastReply(seen)
  seen.files[`${dir}/0001.wav`] = ''
  expect([seen.files[`${dir}/taken`], seen.plays]).toEqual([undefined, []]) // its listener is on its way
  seen.listeners[1]!.say({ type: 'ready', onDevice: true, locale: 'en-US', voiceProcessing: false, why })
  await clock.settle()
  expect(seen.files[`${dir}/taken`]).toBe('')
  expect(seen.plays.map((c) => c.argv)).toEqual([['/usr/bin/afplay', `${dir}/0001.wav`]])
  expect(seen.logs).toEqual([line]) // once a session
  // Stop in its menu: it removes the reply the mod reads and says so, and the voice stops at once
  seen.listeners[1]!.say({ type: 'speaking', on: false, cut: true, reply: id }, { type: 'end', code: 3 })
  seen.listeners[1]!.exit()
  await clock.settle()
  expect([seen.plays[0]!.isAborted, seen.natural[0]!.isAborted]).toEqual([true, true])
  expect(seen.plays).toHaveLength(1)
  expect(seen.logs.at(-1)).toBe(`grimoire-voice: Listening was paused from its menu bar icon. Replies are still read aloud, and /${COMMAND} listens again.`)
  expect(seen.submitted).toEqual([])
})

// A listener with voice processing never leaves a reply to the mod: the same `ready` without the
// flag changes nothing.
test('a listener with voice processing plays the reply itself: nothing is played here, nothing said', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'yes', engine: 'kitten' }, files: { ...INSTALLED } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  await complete($, REPLY)
  await clock.settle()
  const { dir } = lastReply(seen)
  seen.files[`${dir}/0001.wav`] = ''
  seen.listeners[1]!.say({ type: 'ready', onDevice: true, locale: 'en-US', voiceProcessing: true })
  await clock.advance(1000)
  expect([seen.files[`${dir}/taken`], seen.plays, seen.logs]).toEqual([undefined, [], []])
})

// The writer writes its last sentence, and ends, while the mod lists the folder: the listing misses
// that sentence, and the writer is done by the time it is answered. The sentence is still played.
test('the last sentence, written as the mod lists the folder and the writer ends, is still played', async ($, on) => {
  const clock = mock.clock(on)
  let isRaced = false
  const seen: Seen = world(on, {
    store: { kittenAnswer: 'yes', engine: 'kitten' },
    files: { ...INSTALLED },
    listed: async (path) => {
      if (isRaced || !seen.removed.includes(`${path}/0002.wav`)) return
      isRaced = true
      seen.files[`${path}/0003.wav`] = ''
      seen.files[`${path}/end`] = ''
      seen.natural[0]!.end()
      await clock.sleep(1)
    },
  })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  await complete($, REPLY)
  await clock.settle()
  const { id, dir } = lastReply(seen)
  seen.files[`${dir}/0002.wav`] = ''
  seen.listeners[1]!.say({ type: 'speaking', on: true, reply: id }, { type: 'end', code: 3 })
  seen.listeners[1]!.exit()
  await clock.settle()
  seen.plays[0]!.end()
  await clock.advance(200)
  expect(isRaced).toBe(true)
  expect(seen.plays.map((c) => c.argv[1])).toEqual([`${dir}/0002.wav`, `${dir}/0003.wav`])
  seen.plays[1]!.end()
  await clock.advance(1000)
  expect(seen.plays).toHaveLength(2)
})

test('a reply queued with no listener on its way is played here at once; Kitten failing hands it to the Mac voice, said once', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'yes', engine: 'kitten' }, files: { ...INSTALLED }, naturalFails: 'no Kitten voice is called nobody' })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  seen.listeners[0]!.exit() // it crashed: voice stays on, and nothing listens until the next reply
  await clock.settle()
  // /talk use: the sample is queued, and with no listener to play it, the mod does
  await run($, 'use edith')
  await clock.settle()
  const { dir } = lastReply(seen)
  expect(seen.natural.map((c) => [c.argv.at(-3), c.argv.at(-1), c.input])).toEqual([['edith', dir, "Hi, this is Edith. I'll read my replies to you from now on."]])
  expect(seen.toasts.at(-1)).toBe(`grimoire-voice: Kitten could not read a reply (kitten-say: no Kitten voice is called nobody), so the Mac voice does. Its log: ~/.claude/grimoire-voice/state/kitten.log.`)
  expect(seen.macs.map((c) => c.argv.slice(4))).toEqual([[dir, '']])
  expect(seen.files[`${dir}/taken`]).toBe('')
  expect(seen.plays).toEqual([]) // nothing written yet
  seen.files[`${dir}/mac.aiff`] = ''
  seen.files[`${dir}/end`] = ''
  seen.macs[0]!.end()
  await clock.advance(100)
  expect(seen.plays.map((c) => c.argv)).toEqual([['/usr/bin/afplay', `${dir}/mac.aiff`]])
  expect([seen.listeners.length, seen.toasts.length]).toEqual([1, 2])
})

// Whatever starts a turn ends the listener, even one that has heard an answer, and the spoken answer
// never follows that prompt: the turn's own start brings a listener for interruption words (D8).
const running = (seen: Seen) => seen.listeners.filter((l) => !l.isEnded)
const answers = (seen: Seen) => seen.submitted.filter((p) => p.asUser)
const TYPED = { kind: 'composer' }
const PEER = { kind: 'peer' }
const PLUGIN = { kind: 'plugin', name: 'other', asUser: false }

test('any prompt that starts a turn stops the listener, typed, another session\'s or a plugin\'s; /talk itself does not', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  await $.prompt.submit({ text: '/talk voices', wait: false, origin: TYPED, command: { name: COMMAND, args: 'voices' } } as any)
  await clock.settle()
  expect(running(seen)).toHaveLength(1)
  for (const [i, origin] of [TYPED, PEER, PLUGIN, { kind: 'task-notification' }].entries()) {
    seen.listeners[i]!.say({ type: 'utterance', text: 'Start with the first slice.' }) // heard, not yet sent
    await $.prompt.submit({ text: 'Actually, the second one.', wait: false, origin } as any)
    await clock.settle()
    expect([seen.listeners[i]!.isAborted, running(seen), answers(seen)]).toEqual([true, [], []])
    await complete($, REPLY) // that turn's reply: listened after, as every reply
    await clock.settle()
    expect(running(seen)).toEqual([seen.listeners[i + 1]])
  }
  expect([seen.toasts, seen.logs]).toEqual([[], []]) // a cancel is no crash
  expect(await mode($)).toBe('on, speaking and listening')
})

test('a prompt that comes once the listener has ended, before its answer is sent, wins: the answer is dropped', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  for (const [i, origin] of [TYPED, PEER, PLUGIN].entries()) {
    seen.listeners[i]!.say({ type: 'utterance', text: 'Start with the first slice.' }, { type: 'end', code: 0 })
    seen.listeners[i]!.exit()
    await $.prompt.submit({ text: 'Actually, the second one.', wait: false, origin } as any)
    await clock.settle()
    expect([running(seen), answers(seen)]).toEqual([[], []])
    await complete($, REPLY)
    await clock.settle()
  }
  expect([seen.toasts, seen.logs]).toEqual([[], []])
})

test('a prompt that starts a turn while the listener plays the voice: nothing is sent, the mod plays on beside a listener for interruption words, and a prompt typed over the turn stops it', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  await complete($, REPLY)
  await clock.settle()
  const { id, dir } = lastReply(seen)
  seen.listeners[1]!.say({ type: 'speaking', on: true, reply: id }, { type: 'utterance', text: 'Start with the first slice.' }) // heard, not yet sent
  seen.files[`${dir}/mac.aiff`] = ''
  seen.files[`${dir}/end`] = ''
  seen.macs[0]!.end()
  await clock.settle()
  await $.prompt.submit({ text: 'done?', wait: false, origin: PEER } as any)
  await clock.settle()
  expect([seen.listeners[1]!.isAborted, running(seen), answers(seen)]).toEqual([true, [], []])
  expect(seen.plays.map((c) => c.argv)).toEqual([['/usr/bin/afplay', `${dir}/mac.aiff`]])
  // the turn: a listener for interruption words, which never plays the voice; the mod plays on
  await start($, 't2')
  await clock.settle()
  expect(running(seen).map((l) => l.argv)).toEqual([WORK])
  expect([seen.plays.length, seen.plays[0]!.isAborted]).toEqual([1, false])
  await $.prompt.submit({ text: 'Stop reading, please.', wait: false, origin: TYPED, turnId: 't2' } as any)
  await clock.settle()
  expect(seen.plays[0]!.isAborted).toBe(true)
  expect(seen.runs.filter((r) => r[0] === '/bin/rm')).toEqual([['/bin/rm', '-rf', dir]])
  expect([running(seen), answers(seen), seen.toasts, seen.logs]).toEqual([[seen.listeners[2]], [], [], []])
})

// ── interrupting by voice (D8) ──

// While Claude works only an interruption word does anything: it aborts that turn, and only the words
// said with it or right after are sent, once, as the next message, once the turn has ended. Nothing
// else said while Claude works is ever sent; the listener says nothing else, and the mod never sends
// what a listener while Claude works heard without an interruption.

test('while Claude works, a listener hears interruption words only: one per turn of the main agent, whatever started it, gone with its end; a subagent\'s turn changes nothing', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  for (const [i, origin] of [TYPED, PEER, PLUGIN].entries()) {
    await $.prompt.submit({ text: 'Read the plan.', wait: false, origin } as any)
    await start($, `t${i}`)
    await clock.settle()
    const work = seen.listeners.at(-1)!
    expect([work.argv, running(seen)]).toEqual([WORK, [work]])
    // a subagent's turn: neither Claude's work starting nor ending
    await start($, 'sub', { agentId: 'a1' })
    await complete($, REPLY, { turnId: 'sub', agentId: 'a1' })
    await clock.settle()
    expect(running(seen)).toEqual([work])
    await complete($, REPLY, { turnId: `t${i}` })
    await clock.settle()
    expect(work.isAborted).toBe(true)
    expect(running(seen).map((l) => l.argv)).toEqual([LISTENER])
  }
  // the spoken answer's own turn too
  seen.listeners.at(-1)!.say({ type: 'utterance', text: 'Go on.' }, { type: 'end', code: 0 })
  seen.listeners.at(-1)!.exit()
  await clock.settle()
  expect(answers(seen)).toEqual([{ text: 'Go on.', asUser: true }])
  await start($, 't9')
  await clock.settle()
  expect(running(seen).map((l) => l.argv)).toEqual([WORK])
  expect([seen.aborts, seen.toasts, seen.logs]).toEqual([[], [], []])
})

test('an interruption aborts the running turn, once; its words become the next message only once that turn has ended', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  await $.prompt.submit({ text: 'Refactor the parser.', wait: false, origin: TYPED } as any)
  await start($, 't1')
  await clock.settle()
  const work = seen.listeners[1]!
  work.say({ type: 'ready' }, { type: 'interrupt', words: 'hang on' })
  await clock.settle()
  expect(seen.aborts).toEqual(['t1'])
  work.say({ type: 'interrupt', words: 'stop' }) // heard again: aborted once
  work.say({ type: 'utterance', text: 'Hang on, use the other file.' }, { type: 'end', code: 0 })
  work.exit()
  await clock.settle()
  expect([seen.aborts, answers(seen)]).toEqual([['t1'], []]) // the turn has not ended yet
  await complete($, '', aborted('t1'))
  await clock.settle()
  expect(answers(seen)).toEqual([{ text: 'Hang on, use the other file.', asUser: true }])
  expect([seen.said, queued(seen), seen.toasts, seen.logs]).toEqual([[], [], [], []]) // an aborted turn says nothing
  // the words' own turn: Claude works again, and a listener for interruption words with it
  await start($, 't2')
  await clock.settle()
  expect(running(seen).map((l) => l.argv)).toEqual([WORK])
  expect(seen.aborts).toEqual(['t1'])
})

test('"stop" alone: the turn aborted and the voice the mod reads with it, nothing sent; the listener goes on, and what is said next is the next message', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  await complete($, REPLY)
  await clock.settle()
  const { id, dir } = lastReply(seen)
  seen.listeners[1]!.say({ type: 'speaking', on: true, reply: id })
  seen.files[`${dir}/mac.aiff`] = ''
  seen.files[`${dir}/end`] = ''
  seen.macs[0]!.end()
  await $.prompt.submit({ text: 'done?', wait: false, origin: PEER } as any) // another session's: the mod reads on
  await start($, 't2')
  await clock.settle()
  const work = seen.listeners[2]!
  expect([work.argv, seen.plays.length]).toEqual([WORK, 1])
  work.say({ type: 'interrupt', words: 'stop' })
  await clock.settle()
  expect(seen.aborts).toEqual(['t2'])
  expect(seen.plays[0]!.isAborted).toBe(true)
  expect(seen.runs.filter((r) => r[0] === '/bin/rm')).toEqual([['/bin/rm', '-rf', dir]])
  await complete($, '', aborted('t2'))
  await clock.settle()
  expect([work.isAborted, answers(seen)]).toEqual([false, []]) // Claude has stopped; the listener goes on
  work.say({ type: 'utterance', text: 'Use the other file.' }, { type: 'end', code: 0 })
  work.exit()
  await clock.settle()
  expect(answers(seen)).toEqual([{ text: 'Use the other file.', asUser: true }])
  expect([seen.toasts, seen.logs]).toEqual([[], []])
})

test('nothing is aborted when no turn runs, nor when the turn has just ended: its words are never sent, and the reply is read and listened after', async ($, on) => {
  const clock = mock.clock(on)
  let $$: any
  const seen = world(on, {
    store: { kittenAnswer: 'no' },
    // the turn ends with its answer as the abort reaches the engine, which refuses it
    abort: async (turnId) => {
      await complete($$, REPLY, { turnId })
      return `Turn ${turnId} is not the running turn.`
    },
  })
  $$ = $
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  // idle: the listener is the answer's, and an interruption from it aborts nothing
  seen.listeners[0]!.say({ type: 'interrupt', words: 'stop' })
  await clock.settle()
  expect(seen.aborts).toEqual([])
  await $.prompt.submit({ text: 'Refactor the parser.', wait: false, origin: TYPED } as any)
  await start($, 't1')
  await clock.settle()
  const work = seen.listeners[1]!
  work.say({ type: 'interrupt', words: 'wait' })
  await clock.settle()
  expect(seen.aborts).toEqual(['t1']) // asked, refused: that turn had ended
  expect(work.isAborted).toBe(true)
  expect(running(seen).map((l) => l.argv)).toEqual([LISTENER])
  expect(queued(seen)).toHaveLength(1) // the reply is read
  expect([answers(seen), seen.toasts, seen.logs]).toEqual([[], [], []])
  // the reply's listener: no turn runs, nothing to abort
  running(seen)[0]!.say({ type: 'interrupt', words: 'stop' })
  await clock.settle()
  expect(seen.aborts).toEqual(['t1'])
})

test('an abort refused while the turn still runs: said, the words dropped, and a new listener watches the turn', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' }, abort: () => 'Refused by a policy.' })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  await start($, 't1')
  await clock.settle()
  const work = seen.listeners[1]!
  work.say({ type: 'interrupt', words: 'stop' })
  await clock.settle()
  expect(seen.aborts).toEqual(['t1'])
  expect(seen.toasts).toHaveLength(1)
  expect(seen.toasts[0]).toMatch(/^grimoire-voice: Claude could not be stopped by voice \(.*Refused by a policy\..*\)\. Esc stops it\.$/)
  expect([work.isAborted, running(seen).map((l) => l.argv)]).toEqual([true, [WORK]])
  work.say({ type: 'utterance', text: 'Stop, use the other file.' }, { type: 'end', code: 0 })
  await clock.settle()
  expect(answers(seen)).toEqual([])
})

test('a typed prompt wins over the words of an interruption; otherwise, typed over the running turn or delivered into it, a prompt keeps the listener that watches it', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  await $.prompt.submit({ text: 'Refactor the parser.', wait: false, origin: TYPED } as any)
  await start($, 't1')
  await clock.settle()
  const work = seen.listeners[1]!
  await $.prompt.submit({ text: 'Also update the tests.', wait: false, origin: TYPED, turnId: 't1' } as any)
  await $.prompt.submit({ text: 'done?', wait: false, origin: PEER, turnId: 't1' } as any)
  await clock.settle()
  expect(work.isAborted).toBe(false)

  // the words heard and the listener ended, the abort under way: a prompt typed then wins
  work.say({ type: 'interrupt', words: 'wait' }, { type: 'utterance', text: 'Wait, use the other file.' }, { type: 'end', code: 0 })
  work.exit()
  await clock.settle()
  await $.prompt.submit({ text: 'Never mind, carry on.', wait: false, origin: TYPED, turnId: 't1' } as any)
  await complete($, '', aborted('t1'))
  await clock.settle()
  expect([seen.aborts, answers(seen)]).toEqual([['t1'], []])

  // the turn ended, the words not yet said: a prompt typed then wins too
  await start($, 't2')
  await clock.settle()
  const next = seen.listeners[2]!
  next.say({ type: 'interrupt', words: 'stop' })
  await clock.settle()
  await complete($, '', aborted('t2'))
  await clock.settle()
  expect(next.isAborted).toBe(false)
  await $.prompt.submit({ text: 'Carry on.', wait: false, origin: TYPED } as any)
  await clock.settle()
  expect([next.isAborted, seen.aborts, answers(seen), seen.toasts]).toEqual([true, ['t1', 't2'], [], []])
})

test(`Esc stops the listener while Claude works; /${COMMAND} read and /${COMMAND} off stop everything, an interruption under way too; /${COMMAND} mid-turn listens for interruption words at once`, async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  await start($, 't1')
  await clock.settle()
  await complete($, '', aborted('t1')) // Esc: not by voice
  await clock.settle()
  expect([seen.listeners[1]!.isAborted, running(seen), seen.aborts]).toEqual([true, [], []])

  await start($, 't2')
  await clock.settle()
  seen.listeners[2]!.say({ type: 'interrupt', words: 'stop' }, { type: 'utterance', text: 'Stop, use the other file.' }, { type: 'end', code: 0 })
  seen.listeners[2]!.exit()
  await clock.settle()
  await run($, 'read')
  await complete($, '', aborted('t2'))
  await clock.settle()
  expect([seen.aborts, answers(seen)]).toEqual([['t2'], []])
  await start($, 't3') // read-only: nothing listens while Claude works
  await clock.settle()
  expect(seen.listeners).toHaveLength(3)

  await run($, '') // mid-turn: at once, for interruption words
  await clock.settle()
  expect(running(seen).map((l) => l.argv)).toEqual([WORK])
  await run($, 'off')
  await clock.settle()
  expect(running(seen)).toEqual([])
  await start($, 't4')
  await clock.settle()
  expect([seen.listeners.length, answers(seen), seen.toasts, seen.logs]).toEqual([4, [], [], []])
})

// The first build runs for up to five minutes: what happens meanwhile holds once it ends.
for (const [name, during, after] of [
  ['a typed prompt', ($: any) => $.prompt.submit({ text: 'Meanwhile, read the plan.', wait: false, origin: TYPED }), 'on, speaking and listening'],
  ['another session\'s prompt', ($: any) => $.prompt.submit({ text: 'done?', wait: false, origin: PEER }), 'on, speaking and listening'],
  [`/${COMMAND} read`, ($: any) => run($, 'read'), 'on, read-only'],
  [`/${COMMAND} off`, ($: any) => run($, 'off'), 'off'],
] as const) {
  test(`${name} during the first build: nothing listens once it is built`, async ($, on) => {
    const clock = mock.clock(on)
    const seen = world(on, { store: { kittenAnswer: 'no' }, unbuilt: true, holdBuild: true })
    await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
    await run($, '')
    await clock.settle()
    expect(seen.builds).toHaveLength(1)
    await during($)
    await clock.settle()
    seen.builds[0]!()
    await clock.settle()
    expect([seen.listeners, answers(seen), seen.logs]).toEqual([[], [], []])
    expect(await mode($)).toBe(after)
  })
}

test('a reply that ends during the first build is listened after once the listener is built, by one listener', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' }, unbuilt: true, holdBuild: true })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  await $.prompt.submit({ text: 'Meanwhile, read the plan.', wait: false, origin: TYPED } as any)
  await complete($, REPLY)
  await clock.settle()
  expect(seen.listeners).toEqual([])
  expect([seen.said.length, queued(seen).length]).toEqual([1, 0]) // the listener is being built: the voice plays here
  seen.builds[0]!()
  await clock.settle()
  expect(running(seen).map((l) => l.argv)).toEqual([LISTENER])
  expect(seen.listeners).toHaveLength(1)
})

test(`/${COMMAND} read, then /${COMMAND} again, during the first build: one build, then one listener`, async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' }, unbuilt: true, holdBuild: true })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  await run($, 'read')
  expect((await run($, '')).text).toBe(`${TALK_ON} The listener is built on this Mac first, once; it listens as soon as it is ready.`)
  await clock.settle()
  expect(seen.builds).toHaveLength(1)
  seen.builds[0]!()
  await clock.settle()
  expect(seen.listeners.map((l) => l.argv)).toEqual([LISTENER])
  expect(running(seen)).toHaveLength(1)
})

test('without the Command Line Tools, voice turns on read-only and names xcode-select --install', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' }, unbuilt: true, noTools: true })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  const r = await run($, '')
  await clock.settle()
  expect(r).toMatchObject({ text: `Voice on, read-only. ${NO_TOOLS}`, context: [SECTION] })
  expect(r.text).toContain('xcode-select --install')
  expect(seen.runs).toEqual([CHECK, ['/usr/bin/xcode-select', '-p']])
  expect(await mode($)).toBe('on, read-only')
  await complete($, REPLY)
  await clock.settle()
  expect([seen.said.length, seen.listeners.length, queued(seen).length, seen.writes.length]).toEqual([1, 0, 0, 0])
  // asked again later, still read-only, and Claude is not told twice
  const again = await run($, '')
  expect([again.text, again.context]).toEqual([`Voice stays read-only. ${NO_TOOLS}`, undefined])
})

test('the first time, the listener is built into the voice folder, then it listens', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' }, unbuilt: true })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  const r = await run($, '')
  await clock.settle()
  expect(r.text).toBe(`${TALK_ON} The listener is built on this Mac first, once; it listens as soon as it is ready.`)
  expect(seen.runs).toEqual([CHECK, ['/usr/bin/xcode-select', '-p'], BUILD])
  expect(seen.status).toEqual(['grimoire-voice: building the listener on this Mac', undefined])
  expect(seen.listeners.map((l) => l.argv)).toEqual([LISTENER])
  expect(seen.logs).toEqual([])
})

test('a build that fails says why in the transcript, and voice stays on, read-only', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' }, unbuilt: true, buildFails: "error: cannot find 'SFSpeechRecognizer' in scope" })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  expect(seen.logs).toEqual([`grimoire-voice: The listener could not be built: error: cannot find 'SFSpeechRecognizer' in scope Replies are still read aloud, and /${COMMAND} listens again.`])
  expect(seen.listeners).toEqual([])
  expect(await mode($)).toBe('on, read-only')
  await complete($, REPLY)
  await clock.settle()
  expect([seen.said.length, seen.listeners.length]).toEqual([1, 0])
})

for (const [name, events, why] of [
  ['a locale this Mac cannot recognize itself', [{ type: 'error', message: 'Speech recognition for de-DE cannot run on this Mac itself, and your voice never leaves your Mac, so listening stays off.' }, { type: 'end', code: 4 }], 'Speech recognition for de-DE cannot run on this Mac itself, and your voice never leaves your Mac, so listening stays off.'],
  ['a permission refused', [{ type: 'error', message: 'Speech recognition is not allowed for grimoire-voice. Allow it in System Settings, Privacy & Security, Speech Recognition, then turn listening on again.' }, { type: 'end', code: 4 }], 'Speech recognition is not allowed for grimoire-voice. Allow it in System Settings, Privacy & Security, Speech Recognition, then turn listening on again.'],
  ['a stop from its menu', [{ type: 'end', code: 3 }], 'Listening was paused from its menu bar icon.'],
  ['an app macOS could not start', [{ type: 'error', message: 'macOS could not start the listener (open ended with 1).' }], 'macOS could not start the listener (open ended with 1).'],
] as const) {
  test(`${name}: listening turns off with its reason, the replies are still spoken, and /${COMMAND} listens again`, async ($, on) => {
    const clock = mock.clock(on)
    const seen = world(on, { store: { kittenAnswer: 'no' } })
    await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
    await run($, '')
    await clock.settle()
    seen.listeners[0]!.say(...events)
    seen.listeners[0]!.exit()
    await clock.settle()
    expect(seen.logs).toEqual([`grimoire-voice: ${why} Replies are still read aloud, and /${COMMAND} listens again.`])
    expect(await mode($)).toBe('on, read-only')
    await complete($, REPLY)
    await clock.settle()
    expect([seen.said.length, seen.listeners.length, queued(seen).length, seen.submitted.length]).toEqual([1, 1, 0, 0]) // read-only: never the listener's queue
    expect((await run($, '')).text).toBe(TALK_ON)
    await clock.settle()
    expect(seen.listeners).toHaveLength(2)
  })
}

test('a relay that cannot start turns listening off with the reason', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' }, relayFails: 'spawn /bin/sh EACCES' })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  expect(seen.logs).toHaveLength(1)
  expect(seen.logs[0]).toMatch(/^grimoire-voice: The listener could not start \(.*spawn \/bin\/sh EACCES\)\. Replies are still read aloud, and \/talk listens again\.$/)
  expect(await mode($)).toBe('on, read-only')
})

test(`/${COMMAND} read stops listening and keeps the voice, which the mod then plays; /${COMMAND} off stops both`, async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  const read = await run($, 'read')
  await clock.settle()
  expect([read.text, read.context]).toEqual([`Listening off: replies are still read aloud. /${COMMAND} listens again; /${COMMAND} off turns voice off.`, undefined])
  expect(seen.listeners[0]!.isAborted).toBe(true)
  // read-only never queues for the listener: the Mac voice reads it here
  await complete($, REPLY)
  await clock.settle()
  expect([seen.said.length, seen.listeners.length, queued(seen).length, seen.macs.length]).toEqual([1, 1, 0, 0])

  // listening again: the next reply is queued, and the listener that /talk started gives way to the
  // reply's own, which plays it (the one that goes leaves it alone)
  await run($, '')
  await clock.settle()
  await complete($, REPLY)
  await clock.settle()
  expect(seen.listeners.map((l) => l.isAborted)).toEqual([true, true, false])
  expect(seen.said[0]!.isAborted).toBe(true)
  const { id, dir } = lastReply(seen)
  seen.listeners[2]!.say({ type: 'speaking', on: true, reply: id })
  seen.files[`${dir}/mac.aiff`] = ''
  seen.files[`${dir}/end`] = ''
  seen.macs[0]!.end()
  await clock.settle()
  expect(seen.plays).toEqual([])

  // /talk read mid-reply: the listener goes, and the mod plays the rest
  await run($, 'read')
  await clock.settle()
  expect(seen.listeners.map((l) => l.isAborted)).toEqual([true, true, true])
  expect(seen.plays.map((c) => c.argv)).toEqual([['/usr/bin/afplay', `${dir}/mac.aiff`]])

  // /talk off: the voice stops, and its queue goes
  await run($, 'off')
  await clock.settle()
  expect(seen.plays[0]!.isAborted).toBe(true)
  expect(seen.runs.filter((r) => r[0] === '/bin/rm')).toEqual([['/bin/rm', '-rf', dir]])
  expect([seen.toasts, seen.logs, seen.submitted]).toEqual([[], [], []])
})

test(`turned on read-only from off, /${COMMAND} read says so and tells Claude once`, async ($, on) => {
  world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect(await run($, 'read')).toMatchObject({ text: READ_ON, context: [SECTION] })
  const talk = await run($, '')
  expect([talk.text, talk.context]).toEqual([TALK_ON, undefined])
})

test('a spoken answer loses its hesitations, in English and French, and nothing else', () => {
  const cases: [string, string][] = [
    ['Uh, I think we should ship it.', 'I think we should ship it.'],
    ['Um, I think we should ship it.', 'I think we should ship it.'],
    ['So uh we should, uhm, ship it, uh.', 'So we should ship it.'],
    ['UHH, what?', 'What?'],
    ['Erm, right.', 'Right.'],
    ['Hmm... okay.', 'Okay.'],
    ['Mmm, good.', 'Good.'],
    ['uh, um, I think', 'I think'],
    ['I was thinking uh - maybe not.', 'I was thinking maybe not.'],
    ['Okay. Uh, let\'s go.', "Okay. Let's go."],
    ['Euh… je pense que, euh, on devrait tester.', 'Je pense que on devrait tester.'],
    ["Heu, c'est bon. Euh, on y va ?", "C'est bon. On y va ?"],
    ['Hum, je ne sais pas.', 'Je ne sais pas.'],
    ['Tu viens, euh ?', 'Tu viens ?'],
    ['Euh', ''],
    // a capital inside the next word stays as it was
    ['Uh, iPhone builds fail.', 'iPhone builds fail.'],
    // words, not hesitations: German "um" and "er", a unit, a verb, "yes" said as a sound, words that start like one
    ['Wir treffen uns um 5 Uhr, er kommt auch.', 'Wir treffen uns um 5 Uhr, er kommt auch.'],
    ['Um 5 Uhr.', 'Um 5 Uhr.'],
    ['The gap is 5 mm.', 'The gap is 5 mm.'],
    ['Hum a tune for me.', 'Hum a tune for me.'],
    ['Mm-hmm, yes. Uh-huh.', 'Mm-hmm, yes. Uh-huh.'],
    ['Check the Uhr and the umbrella, the heure, euhphoria, humble human.', 'Check the Uhr and the umbrella, the heure, euhphoria, humble human.'],
  ]
  for (const [said, sent] of cases) expect([said, withoutHesitations(said)]).toEqual([said, sent])
})

test('the listener\'s lines and how it ended', async () => {
  expect(listenerLines('{"type":"ready"}\nnoise\n{"type":"end","code":0}\n{"type":"utt')).toEqual({ events: [{ type: 'ready' }, { type: 'end', code: 0 }], rest: '{"type":"utt' })
  expect(listenerLines('{"type":"other"}\n[1]\nnull\n')).toEqual({ events: [], rest: '' })
  expect(listenerLines('{"type":"speaking","on":false,"cut":true,"reply":"0000001000000-0001"}\n').events).toEqual([{ type: 'speaking', on: false, cut: true, reply: '0000001000000-0001' }])
  expect(listenerLines('{"type":"interrupt","words":"hang on"}\n').events).toEqual([{ type: 'interrupt', words: 'hang on' }])
  expect(replyId(1_000_000, 3)).toBe('0000001000000-0003')
  expect(replyId(1_000_000, 12345)).toBe('0000001000000-2345')
  for (const name of ['0001.wav', 'mac.aiff', 'x.AIF', 'a.caf']) expect(isSentence(name)).toBe(true)
  for (const name of ['.0002.wav', '.mac.aiff', 'text', 'end', 'taken', 'wav']) expect(isSentence(name)).toBe(false)
  expect(heard([{ type: 'ready' }, { type: 'utterance', text: ' Yes. ' }, { type: 'end', code: 0 }])).toEqual({ kind: 'sent', text: 'Yes.' })
  expect(heard([{ type: 'utterance', text: '  ' }, { type: 'end', code: 0 }])).toEqual({ kind: 'cancelled' })
  expect(heard([{ type: 'end', code: 3 }])).toEqual({ kind: 'stopped' })
  expect(heard([{ type: 'end', code: 4 }])).toEqual({ kind: 'failed', why: 'It could not listen.' })
  expect(heard([{ type: 'error', message: 'No microphone.' }, { type: 'end', code: 4 }])).toEqual({ kind: 'failed', why: 'No microphone.' })
  expect(heard([{ type: 'end', code: 5 }])).toEqual({ kind: 'cancelled' })
  expect(heard([{ type: 'ready' }])).toEqual({ kind: 'crashed' })
  expect(heard([])).toEqual({ kind: 'crashed' })
  // hesitations, English and French, are dropped from what is sent; an answer of nothing else is none
  expect(heard([{ type: 'utterance', text: 'Uh, yes.' }, { type: 'end', code: 0 }])).toEqual({ kind: 'sent', text: 'Yes.' })
  expect(heard([{ type: 'utterance', text: 'Ship it.' }, { type: 'utterance', text: ' euh… ' }, { type: 'end', code: 0 }])).toEqual({ kind: 'sent', text: 'Ship it.' })
  expect(heard([{ type: 'utterance', text: ' euh ' }, { type: 'end', code: 0 }])).toEqual({ kind: 'cancelled' })
  expect([PAUSE_SECONDS, OPEN_PAUSE_SECONDS]).toEqual([2.5, 5])
  expect(relayArgv(VH, { pause: 2.5, openPause: 5 })).toEqual(LISTENER.slice(0, -4)) // without Claude Code's pid, the relay alone, nor a session's play folder
  expect(relayArgv(VH, { pause: 2.5, openPause: 5 }, '4242', true, 'sess-a')).toEqual(WORK)
  // with Parakeet installed: its folder, and the transcriber in the plugin's folder
  expect(relayArgv(VH, { pause: 2.5, openPause: 5 }, '4242', false, 'sess-a', '/p')).toEqual([...LISTENER, '--parakeet', `${VH}/parakeet`, '--parakeet-script', '/p/engine/parakeet-hear.py'])
  expect(buildArgv('/p', VH)).toEqual(['/bin/sh', '/p/listen/build.sh', '--out', APP, '--id', 'local.grimoire-voice.listen'])
  expect(usage('talk')).toMatch(/^Voice is on, speaking and listening in this session\./)
})

// ── the smart pause (D6) and the band (D12) ──

test('the section tells Claude that an answer cut off mid-sentence gets only "go on"', async () => {
  expect(SECTION).toContain('if their message stops mid-sentence, reply only "🔊 Go on." and do nothing else, no tool call and no action')
})

test(`/${COMMAND} pause: both pauses said, set for every session, and passed to the next listener`, async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect((await run($, 'pause')).text).toBe(
    `Your answer is sent after a 2.5 s pause, or 5 s when the sentence is left open ("like", "because", "the"). /${COMMAND} pause <seconds> [<seconds left open>] changes them for every session.`,
  )
  expect((await run($, 'pause 3')).text).toBe('From the next answer, in every session, your answer is sent after a 3 s pause, or 5 s when the sentence is left open ("like", "because", "the").')
  expect([seen.store.pause, seen.store.openPause]).toEqual([3, 5])
  expect((await run($, 'pause 2 6.5')).text).toMatch(/after a 2 s pause, or 6\.5 s when/)
  for (const bad of ['pause soon', 'pause 0.2', 'pause 40', 'pause 1 2 3']) expect((await run($, bad)).text).toBe(`A pause is a number of seconds from 1 to 15: /${COMMAND} pause 2.5, or /${COMMAND} pause 2.5 5 to set the one left open too.`)
  expect([seen.store.pause, seen.store.openPause]).toEqual([2, 6.5])
  await run($, '')
  await clock.settle()
  expect(seen.listeners[0]!.argv.slice(7, 11)).toEqual(['--pause', '2', '--open-pause', '6.5'])
})

const NOW = 1_000_000
const LIVE = `${STATE}/live.json`
const BAND = { plugin: 'grimoire-voice', component: 'AbovePrompt', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 3, bodyColumns: 80, scroll: { offset: 0, bodyRows: 3 }, view: {} } } as any
const live = (clock: any, mode: string, level = 0, heard = '', ago = 50) => JSON.stringify({ t: clock.now() - ago, mode, level, heard })

// What the band draws on a surface: the meter's own texts where Client modules run (the terminal,
// the desktop), its one line elsewhere (the editor and the phone, which stack each plugin's band
// over the engine's own), or the engine's alone when it passes.
async function drawn($: any, surface: string): Promise<string> {
  const ui = await $.ui.mount({ ...BAND, surface })
  const meter = await ui.find({ type: 'Client', key: 'voice-meter' })
  const texts = (await ui.findAll(meter ? { type: 'Text', in: 'voice-meter' } : { type: 'Text' })).map((t: any) => t.text).filter((t: string) => t !== 'engine')
  await ui.unmount()
  return meter ? `meter: ${texts.join(' | ')}` : texts.join(' | ') || 'engine'
}

test('the band: Starting while the listener opens, then what it says, on every surface; gone once it has ended', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const files: Record<string, string> = {}
  const seen = world(on, { store: { kittenAnswer: 'no' }, files })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect(await drawn($, 'terminal')).toBe('engine') // voice off: no band
  await run($, '')
  await clock.advance(1000)
  for (const surface of ['terminal', 'desktop']) expect(await drawn($, surface)).toBe('meter: 🎙 Starting | allow the microphone if macOS asks')
  for (const surface of ['vscode', 'mobile']) expect(await drawn($, surface)).toBe('🎙 Starting')

  files[LIVE] = live(clock, 'listening')
  await clock.advance(120)
  expect(await drawn($, 'desktop')).toBe(`meter: 🎙 Listening | ${'▁'.repeat(44)} | talk when ready; a pause sends it`)
  expect(await drawn($, 'mobile')).toBe(`🎙 Listening ${'▁'.repeat(20)}`)

  files[LIVE] = live(clock, 'hearing', 0.62, 'I think the menu bar')
  await clock.advance(120)
  expect(await drawn($, 'terminal')).toMatch(/^meter: 🎙 Hearing you \| [▁-█]+ \| “I think the menu bar”$/)
  expect(await drawn($, 'vscode')).toBe(`🎙 Hearing you ${'█'.repeat(12)}${'▁'.repeat(8)}`)

  // older than 2 s: the listener's live state is gone, and while its relay runs, it is starting again
  await clock.advance(2000)
  expect(await drawn($, 'vscode')).toBe('🎙 Starting')

  // the listener ends: no band
  seen.listeners[0]!.exit()
  await clock.advance(1000)
  for (const surface of ['terminal', 'vscode']) expect(await drawn($, surface)).toBe('engine')
})

test('meterRest: three seconds after a first fault, doubled for each that follows within two minutes, a minute at most', () => {
  const first = meterRest(undefined, NOW)
  expect(first).toEqual({ at: NOW, tries: 1, until: NOW + METER_RETRY_MS })
  const second = meterRest(first, NOW + 5000)
  expect(second).toEqual({ at: NOW + 5000, tries: 2, until: NOW + 5000 + 2 * METER_RETRY_MS })
  let rest = second
  for (let i = 0; i < 8; i++) rest = meterRest(rest, rest.at + 1000)
  expect(rest.until - rest.at).toBe(METER_RETRY_MAX_MS)
  expect(meterRest(rest, rest.at + METER_QUIET_MS)).toEqual({ at: rest.at + METER_QUIET_MS, tries: 1, until: rest.at + METER_QUIET_MS + METER_RETRY_MS })
})

test('the band: the Mac voice reading a reply is Speaking, read-only too; paused and failed as the listener says', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const files: Record<string, string> = {}
  const seen = world(on, { store: { kittenAnswer: 'no' }, files })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, 'read')
  await complete($, REPLY)
  await clock.advance(1000)
  expect(await drawn($, 'vscode')).toBe('🔊 Claude is speaking')
  expect(await drawn($, 'desktop')).toMatch(/^meter: 🔊 Claude is speaking \| [▁-█]+$/)
  seen.said[0]!.end()
  await clock.advance(1000)
  expect(await drawn($, 'vscode')).toBe('engine')

  await run($, '')
  await clock.advance(1000)
  for (const [mode, line] of [['speaking', '🔊 Claude is speaking'], ['paused', '⏸ Paused'], ['held', '⏸ Microphone in use'], ['error', '⚠ Not listening']]) {
    files[LIVE] = live(clock, mode!)
    await clock.advance(1000)
    expect(await drawn($, 'vscode')).toBe(line)
  }
  expect(await drawn($, 'terminal')).toBe('meter: ⚠ Not listening | see the menu bar or listen.log')
})

test('the band: Speaking while the listener says it plays the reply, Starting before and after', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.settle()
  await complete($, REPLY)
  await clock.advance(1000)
  expect(await drawn($, 'vscode')).toBe('🎙 Starting') // queued, not yet heard
  const { id } = lastReply(seen)
  seen.listeners[1]!.say({ type: 'speaking', on: true, reply: id })
  await clock.advance(240)
  expect(await drawn($, 'vscode')).toBe('🔊 Claude is speaking')
  seen.listeners[1]!.say({ type: 'speaking', on: false, reply: id })
  await clock.advance(240)
  expect(await drawn($, 'vscode')).toBe('🎙 Starting')
})

test('the band while Claude works: Starting, then Listening for stop and how to interrupt, the microphone on; Listening once an interruption has stopped Claude', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const files: Record<string, string> = {}
  const seen = world(on, { store: { kittenAnswer: 'no' }, files })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, '')
  await clock.advance(1000)
  await $.prompt.submit({ text: 'Refactor the parser.', wait: false, origin: TYPED } as any)
  await start($, 't1')
  await clock.advance(1000)
  expect(await drawn($, 'vscode')).toBe('🎙 Starting')
  files[LIVE] = live(clock, 'working', 0.4)
  await clock.advance(120)
  for (const surface of ['terminal', 'desktop']) expect(await drawn($, surface)).toBe('meter: 🎙 Listening for stop | Claude is working: say stop, wait, hold on or hang on to interrupt it')
  for (const surface of ['vscode', 'mobile']) expect(await drawn($, surface)).toBe('🎙 Listening for stop')
  seen.listeners[1]!.say({ type: 'interrupt', words: 'stop' })
  await clock.settle()
  await complete($, '', aborted('t1'))
  files[LIVE] = live(clock, 'listening')
  await clock.advance(120)
  expect(await drawn($, 'mobile')).toBe(`🎙 Listening ${'▁'.repeat(20)}`)
})

test(`the band: hidden for every session with /${COMMAND} band off, shown again with /${COMMAND} band on, and never while voice is off`, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const files: Record<string, string> = {}
  const seen = world(on, { store: { kittenAnswer: 'no' }, files })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect((await run($, 'band')).text).toBe(`The band above the prompt is shown while voice is on: Starting, Listening, Hearing you, Listening for stop (while Claude works), Claude is speaking, Mic in another session. /${COMMAND} band off hides it.`)
  await run($, '')
  await clock.advance(1000)
  files[LIVE] = live(clock, 'listening')
  await clock.advance(120)
  expect(await drawn($, 'vscode')).toMatch(/^🎙 Listening/)
  expect((await run($, 'band off')).text).toBe(`The band above the prompt is hidden in every session. /${COMMAND} band on shows it.`)
  expect(seen.store.isBandHidden).toBe(true)
  expect(await drawn($, 'vscode')).toBe('engine') // at once
  files[LIVE] = live(clock, 'hearing', 0.5, 'Yes')
  await clock.advance(1000)
  expect(await drawn($, 'terminal')).toBe('engine')
  expect((await run($, 'band')).text).toBe(`The band above the prompt is hidden. /${COMMAND} band on shows it.`)
  expect((await run($, 'band on')).text).toMatch(/^The band above the prompt is shown in every session while voice is on/)
  files[LIVE] = live(clock, 'hearing', 0.5, 'Yes')
  await clock.advance(1000)
  expect(await drawn($, 'vscode')).toMatch(/^🎙 Hearing you/)
  // voice off: no band, whatever another listener writes
  await run($, 'off')
  files[LIVE] = live(clock, 'listening')
  await clock.advance(1000)
  expect(await drawn($, 'vscode')).toBe('engine')
})

// The band's poll costs a dispatch a poll: it runs only while voice is on here and the band shown.
test(`the band is polled only while voice is on and the band shown: /${COMMAND} starts it, /${COMMAND} off and /${COMMAND} band off end it`, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  const polls = () => seen.gets.filter((k) => k === 'isBandHidden').length
  const during = async (ms: number) => {
    const before = polls()
    await clock.advance(ms)
    return polls() - before
  }
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect(await during(10_000)).toBe(0) // voice off: nothing polled
  await run($, 'read')
  await clock.settle()
  expect(await during(10_000)).toBe(10) // on, nothing to show: once a second
  await run($, 'off')
  await clock.settle()
  expect(await during(10_000)).toBe(0)
  expect(await drawn($, 'vscode')).toBe('engine')

  await run($, '')
  await clock.settle()
  expect(await during(1200)).toBe(10) // the listener starting shows: every 120 ms
  await run($, 'band off')
  await clock.settle()
  expect(await during(10_000)).toBe(0)
  await run($, 'band on')
  await clock.settle()
  expect(await during(1200)).toBe(10)
  await run($, 'band off')
  await run($, 'read') // turning on another way while hidden: still nothing
  await clock.settle()
  expect(await during(10_000)).toBe(0)
  await run($, 'band on')
  await clock.settle()
  expect(await during(10_000)).toBe(10)
})

test('one poll per session: a second session.start replaces the chain, and the session\'s end stops it', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  const polls = () => seen.gets.filter((k) => k === 'isBandHidden').length
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await run($, 'read')
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any) // a reload keeps the mode
  await clock.settle()
  let before = polls()
  await clock.advance(10_000)
  expect(polls() - before).toBe(10)
  await $.session.end({ reason: 'other', sessionId: 's1', resume: { id: 's1' } } as any)
  before = polls()
  await clock.advance(10_000)
  expect(polls() - before).toBe(0)
  // voice still on after the end (a /clear): the next reply polls again, once
  await complete($, '🔊 Still here.')
  await clock.settle()
  before = polls()
  await clock.advance(10_000)
  expect(polls() - before).toBeGreaterThanOrEqual(10)
  expect(polls() - before).toBeLessThanOrEqual(84) // Speaking shows at 120 ms; one chain, not two
})

test('the band\'s state: fresh and written since this listener started, else Starting; Speaking from the voice', async () => {
  const at = (t: number, mode = 'hearing', more = {}) => JSON.stringify({ t, mode, level: 0.333, heard: 'yes', ...more })
  const listening = { listeningSince: NOW - 5000, isSpeaking: false }
  expect(bandOf(at(NOW - 100), NOW, listening)).toEqual({ mode: 'hearing', level: 0.35, heard: 'yes' })
  expect(bandOf(at(NOW - 1999), NOW, listening).mode).toBe('hearing')
  expect(bandOf(at(NOW - 2000), NOW, listening).mode).toBe('starting') // older than 2 s: gone
  expect(bandOf(at(NOW - 6000), NOW, { ...listening, isSpeaking: true }).mode).toBe('speaking')
  expect(bandOf(at(NOW - 100), NOW, { listeningSince: NOW - 50, isSpeaking: false }).mode).toBe('starting') // an earlier listener's
  expect(bandOf(at(NOW - 100, 'working', { heard: '' }), NOW, listening)).toEqual({ mode: 'working', level: 0.35, heard: '' })
  expect(bandOf(at(NOW - 100, 'off'), NOW, listening).mode).toBe('starting')
  expect(bandOf(at(NOW - 100, 'singing'), NOW, listening).mode).toBe('starting')
  expect(bandOf('{"t":', NOW, listening).mode).toBe('starting')
  expect(bandOf(null, NOW, listening).mode).toBe('starting')
  expect(bandOf(at(NOW - 100), NOW, { listeningSince: null, isSpeaking: false })).toEqual(BAND_OFF) // not this session's listener
  expect(bandOf(at(NOW - 100, 'hearing', { level: 7, heard: 'x'.repeat(400) }), NOW, listening)).toMatchObject({ level: 1, heard: 'x'.repeat(300) })
  expect(bandLine(BAND_OFF)).toBe('')
  // a listener without voice processing: the band says no talking over Claude while it listens
  const plain = bandOf(at(NOW - 100, 'listening', { heard: '', voiceProcessing: false }), NOW, listening)
  expect(plain).toEqual({ mode: 'listening', level: 0.35, heard: '', isPlain: true })
  expect(meterProps(plain).hint).toBe(PLAIN_HINT)
  expect(meterProps(plain)).not.toHaveProperty('isPlain')
  expect(meterProps(bandOf(at(NOW - 100, 'listening', { heard: '' }), NOW, listening)).hint).toBe('talk when ready; a pause sends it')
  expect(sameBand(plain, { mode: 'listening', level: 0.35, heard: '' })).toBe(false)
})

test('the pauses: stored values in range, the open one never shorter', async () => {
  expect(pausesOf(undefined, undefined)).toEqual({ pause: 2.5, openPause: 5 })
  expect(pausesOf(3, 4)).toEqual({ pause: 3, openPause: 4 })
  expect(pausesOf(6, 4)).toEqual({ pause: 6, openPause: 6 })
  expect(pausesOf('3', 99)).toEqual({ pause: 2.5, openPause: 5 })
  const now = { pause: 2.5, openPause: 5 }
  expect(pauseArgs('pause', now)).toBe(null)
  expect(pauseArgs('pause 3s', now)).toEqual({ pause: 3, openPause: 5 })
  expect(pauseArgs('pause 7', now)).toEqual({ pause: 7, openPause: 7 })
  expect(pauseArgs('pause 2,5 4', now)).toEqual({ pause: 2.5, openPause: 4 })
  expect(pauseArgs('pause 4 2', now)).toEqual({ pause: 4, openPause: 4 })
  expect(typeof pauseArgs('pause NaN', now)).toBe('string')
})

// ── the roast offer (D13) ──

test('"Voice on" in the roast\'s dialog: this very roast gains the section and the spoken-question lines; its turn brings a listener for interruption words, its reply one for the answer', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' }, roastAnswer: ROAST_TALK })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  const r = await roast($)
  expect(seen.asks).toEqual([ROAST_DIALOG])
  expect(r.text).toBe(roastPrompt(ROAST_TEXT, true))
  expect(r.text.startsWith(ROAST_TEXT)).toBe(true)
  expect(r.text).toContain(SECTION)
  expect(r.text).toContain(ROAST_LINES)
  expect(seen.logs).toEqual([`grimoire-voice: ${TALK_ON}`])
  expect(seen.runs).toEqual([CHECK])

  // the dialog answered before the roast's turn starts: voice is on, and nothing listens yet; its
  // turn brings a listener for interruption words, however long it runs
  await clock.settle()
  expect(await mode($)).toBe('on, speaking and listening')
  expect(seen.listeners).toEqual([])
  expect((await compose($)).sections.map((s: any) => s.id)).toEqual(['intro', 'env', SECTION_ID])
  await start($, 't1')
  await clock.settle()
  expect(running(seen).map((l) => l.argv)).toEqual([WORK])

  // its reply: spoken, then listened after, as any reply
  await complete($, REPLY)
  await clock.settle()
  expect(running(seen).map((l) => l.argv)).toEqual([LISTENER])
  expect(seen.listeners).toHaveLength(2)
  expect(queued(seen)).toHaveLength(1)
  seen.listeners[1]!.say({ type: 'utterance', text: 'Start with the first slice.' }, { type: 'end', code: 0 })
  seen.listeners[1]!.exit()
  await clock.settle()
  expect(answers(seen)).toEqual([{ text: 'Start with the first slice.', asUser: true }])
  expect(seen.toasts).toEqual([])
})

test('"Voice on" the first time: the listener is built during the roast\'s turn, listens for interruption words once built, then for the answer to its reply', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' }, roastAnswer: ROAST_TALK, unbuilt: true, holdBuild: true })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect((await roast($)).text).toBe(roastPrompt(ROAST_TEXT, true))
  expect(seen.logs).toEqual([`grimoire-voice: ${TALK_ON} The listener is built on this Mac first, once.`])
  await clock.settle()
  expect(seen.builds).toHaveLength(1)
  await start($, 't1')
  await clock.settle()
  expect(seen.listeners).toEqual([]) // the build first
  seen.builds[0]!() // built while Claude works: interruption words only
  await clock.settle()
  expect(seen.listeners.map((l) => l.argv)).toEqual([WORK])
  await complete($, REPLY)
  await clock.settle()
  expect(running(seen).map((l) => l.argv)).toEqual([LISTENER])
  expect(seen.listeners).toHaveLength(2)
})

test('"Voice on" in the dialog of a roast Claude starts itself (the Skill tool), mid-turn: a listener for interruption words at once', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' }, roastAnswer: ROAST_TALK })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await start($, 't1') // voice off: nothing listens
  await clock.settle()
  expect((await skill($)).text).toBe(roastPrompt(ROAST_TEXT, true))
  await clock.settle()
  expect(running(seen).map((l) => l.argv)).toEqual([WORK])
})

test('"Read-only voice": the lines, the replies read aloud, and nothing listens', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' }, roastAnswer: ROAST_READ })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect((await roast($)).text).toBe(roastPrompt(ROAST_TEXT, true))
  expect(seen.logs).toEqual([`grimoire-voice: ${READ_ON}`])
  expect(await mode($)).toBe('on, read-only')
  await complete($, REPLY)
  await clock.settle()
  expect(seen.said.map((u) => u.text)).toEqual([SAID])
  expect([seen.listeners, seen.runs]).toEqual([[], []])
})

// "Not now", and every answer that is none of the four: the roast goes on as it is
for (const [name, answer] of [
  ['"Not now"', ROAST_NOT_NOW],
  ['a dialog dismissed, or no one to answer it (it rejects)', null],
  ['text typed under the dialog\'s Other', 'Maybe later'],
] as const) {
  test(`${name}: the roast's prompt untouched, voice off, nothing kept, and the next roast asks again`, async ($, on) => {
    const clock = mock.clock(on)
    const seen = world(on, { store: { kittenAnswer: 'no' }, roastAnswer: answer })
    await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
    expect((await roast($)).text).toBe(ROAST_TEXT)
    expect(await mode($)).toBe('off')
    expect([seen.store, seen.logs]).toEqual([{ kittenAnswer: 'no' }, []])
    await complete($, REPLY)
    await clock.settle()
    expect([seen.said, seen.listeners]).toEqual([[], []])
    await roast($)
    expect(seen.asks).toEqual([ROAST_DIALOG, ROAST_DIALOG])
  })
}

test('"Don\'t ask again": kept for every session, no dialog after it, and /talk ask-on-roast brings it back', async ($, on) => {
  const seen = world(on, { store: { kittenAnswer: 'no' }, roastAnswer: ROAST_NEVER })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect((await run($, 'ask-on-roast')).text).toBe(roastOfferText(false))
  expect((await roast($)).text).toBe(ROAST_TEXT)
  expect(seen.store.isRoastOfferOff).toBe(true)
  expect(seen.logs).toEqual([`grimoire-voice: ${ROAST_NEVER_NOTE}`])
  expect(await mode($)).toBe('off')
  expect((await roast($)).text).toBe(ROAST_TEXT)
  expect(seen.asks).toEqual([ROAST_DIALOG])
  const back = await run($, 'ask-on-roast')
  expect(back).toMatchObject({ text: roastOfferText(true), isTextDisplayOnly: true })
  expect(seen.store.isRoastOfferOff).toBe(false)
  await roast($)
  expect(seen.asks).toEqual([ROAST_DIALOG, ROAST_DIALOG])
})

test('after "Don\'t ask again" in another session, a roast asks nothing', async ($, on) => {
  const seen = world(on, { store: { kittenAnswer: 'no', isRoastOfferOff: true }, roastAnswer: ROAST_TALK })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect((await roast($)).text).toBe(ROAST_TEXT)
  expect([seen.asks, seen.logs, await mode($)]).toEqual([[], [], 'off'])
})

test('while voice is on, no dialog: the roast gains the lines alone; off again, the next roast asks', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { store: { kittenAnswer: 'no' }, roastAnswer: ROAST_NOT_NOW })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  for (const sub of ['', 'read']) {
    await run($, sub)
    const r = await roast($)
    expect(r.text).toBe(roastPrompt(ROAST_TEXT, false))
    expect(r.text).toContain(ROAST_LINES)
    expect(r.text).not.toContain(SECTION) // Claude was told when /talk turned voice on
  }
  expect([seen.asks, seen.logs]).toEqual([[], []])
  await run($, 'off')
  await clock.settle()
  expect((await roast($)).text).toBe(ROAST_TEXT)
  expect(seen.asks).toEqual([ROAST_DIALOG])
})

test('a second roast in the same session asks again, unless voice is on', async ($, on) => {
  const seen = world(on, { store: { kittenAnswer: 'no' }, roastAnswer: ROAST_NOT_NOW })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  await roast($)
  await roast($)
  expect(seen.asks).toEqual([ROAST_DIALOG, ROAST_DIALOG])
  await run($, 'read')
  await roast($)
  expect(seen.asks).toHaveLength(2)
})

test('only grimoire\'s roast: another skill, another plugin\'s roast and a person\'s own roast are untouched, while voice is off or on', async ($, on) => {
  const seen = world(on, { store: { kittenAnswer: 'no' }, roastAnswer: ROAST_TALK })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  const others = [
    { skill: 'grimoire:to-plan', text: 'Synthesize the plan.', path: '/plugins/grimoire/skills/to-plan/SKILL.md' },
    { skill: 'other:roast', text: 'Roast a marshmallow.', pluginName: 'other', path: '/plugins/other/skills/roast/SKILL.md' },
    { skill: 'roast', text: 'My own roast.', source: 'userSettings', pluginName: undefined, path: '/Users/tester/.claude/skills/roast/SKILL.md' },
  ]
  for (const other of others) expect((await skill($, other)).text).toBe(other.text)
  expect(seen.asks).toEqual([])
  await run($, 'read')
  for (const other of others) expect((await skill($, other)).text).toBe(other.text)
  // grimoire's roast preloaded by an agent that names it without its plugin
  expect((await skill($, { skill: 'roast' })).text).toBe(roastPrompt(ROAST_TEXT, false))
  expect(seen.asks).toEqual([])
})

test('the first time voice turns on from the roast\'s dialog, the downloads\' question follows it, then the roast goes on while Kitten, then Parakeet, download', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { roastAnswer: ROAST_TALK, answer: FIRST_YES })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect((await roast($)).text).toBe(roastPrompt(ROAST_TEXT, true))
  expect(seen.asks).toEqual([ROAST_DIALOG, askBoth()]) // one after the other
  expect(seen.logs).toEqual([`grimoire-voice: ${TALK_ON} ${DOWNLOADING_BOTH}`])
  await clock.settle()
  expect(seen.setups).toHaveLength(1) // the roast did not wait for the download
  expect(seen.listeners).toEqual([])
  seen.setups[0]!.end()
  await clock.settle()
  expect(seen.setups.map((c) => c.argv)).toEqual([KITTEN_SETUP, EARS_SETUP])
  seen.setups[1]!.end()
  await clock.settle()
  expect(seen.listeners).toEqual([])
})

test('the roast\'s prompt while voice is on: its text, then the lines; the section too when the dialog has just turned voice on', async () => {
  expect(roastPrompt('Roast.\n\n', false)).toBe(`Roast.\n\n## Voice\n\n${ROAST_LINES}\n`)
  expect(roastPrompt('Roast.', true)).toBe(`Roast.\n\n## Voice\n\n${SECTION}\n\n${ROAST_LINES}\n`)
  expect(ROAST_LINES).toMatch(/one question per message/)
  expect(ROAST_LINES).toMatch(/recommendation and the choices/)
})

// ── the plain functions ──

test('the 🔊 paragraph: the last one wins, code, paths and markup are left out', async () => {
  expect(spoken('Intro.\n\n🔊 First.\n\nMore.\n\n🔊 The **last** one wins.')).toBe('The last one wins.')
  expect(spoken('Text.\n\n🔊 Run `npm test`, see hooks/voice.ts:42 and ~/.claude/x, then [the spec](https://x.y/z).')).toBe('Run, see and, then the spec.')
  // a 🔊 inside code is not a paragraph's mark: the reply has none, so its start is spoken
  expect(spoken('The mark is `🔊`.\n\n```js\nconst m = "🔊 not this"\n```\nDone.')).toBe('The mark is. Done.')
  expect(spoken('🔊')).toBe('')
  expect(spoken('')).toBe('')
  expect(spoken('   \n ')).toBe('')
})

test('the 🔊 paragraph ends at the next blank line, and only a mark that opens a line counts', async () => {
  // what follows the paragraph stays on screen: a list, a second paragraph
  expect(spoken('🔊 Done. Next is X.\n\n- a\n- b')).toBe('Done. Next is X.')
  expect(spoken('Intro.\n\n  🔊 Done.\nStill the same paragraph.\n \nA second paragraph.')).toBe('Done. Still the same paragraph.')
  // a 🔊 mid-sentence is a mention, not a mark: without a real one, the reply's start is spoken
  expect(spoken('Hi 🔊 inline mention.\n\nmore text')).toBe('Hi inline mention. more text')
  // and after a real 🔊 paragraph, a later mention does not replace it
  expect(spoken('🔊 The real one.\n\nThen I wrote 🔊 in passing.')).toBe('The real one.')
})

test('the fallback: the reply\'s start, cut after a sentence', async () => {
  const long = `${'One sentence here. '.repeat(40)}`
  const said = spoken(long)
  expect(said.length).toBeLessThanOrEqual(FALLBACK_CHARS)
  expect(said.endsWith('here.')).toBe(true)
  expect(clip('x'.repeat(500), 400)).toBe(`${'x'.repeat(400)}…`)
  expect(clip('short', 400)).toBe('short')
})

test('plain: markdown to words a voice can read', async () => {
  expect(plain('# Title\n\n- one\n- two\n1. three\n\n> quoted _emph_ __strong__ ~~gone~~ snake_case_name')).toBe('Title one two three quoted emph strong gone snake_case_name')
  expect(plain('| a | b |\n|---|---|\n| 1 | 2 |\n\nAfter the table.<br>Line.')).toBe('After the table. Line.')
  expect(plain('![shot](a.png) see https://example.com/page now\n\n---\n\nEnd.')).toBe('see now End.')
  expect(plain('Unclosed:\n```\ncode to the end')).toBe('Unclosed:')
})

test('isPath: files and folders, not slash commands or pairs', async () => {
  for (const p of ['~/x', './a', '../b', '/usr/bin', 'a/b/c', 'hooks/voice.ts', 'hooks/voice.ts:42,', 'src/a/b.ts:3:4', '(docs/x.md).']) expect(isPath(p)).toBe(true)
  for (const p of ['/voice', 'on/off', 'TCP/IP', '24/7', 'and/or', '@scope/pkg', 'word', 'e.g.']) expect(isPath(p)).toBe(false)
})

test('whyNot: the Mac, here', async () => {
  expect(whyNot({ platform: 'macos', isHosted: false, isWorkspaceRemote: false })).toBe(null)
  expect(whyNot({ platform: 'wsl' })).toMatch(/runs on wsl/)
  expect(whyNot({ platform: 'unknown' })).toMatch(/runs on another system/)
  expect(whyNot({})).toMatch(/needs macOS/)
  expect(whyNot({ platform: 'macos', isHosted: true })).toMatch(/another machine/)
})

test('voice lists: parsed, grouped and found by their names', async () => {
  expect(kittenVoices('grace\n\nDanny\naf_heart \n max \n')).toEqual(['grace', 'max'])
  expect(listKitten(['grace', 'otis', 'nova'], 'otis')).toBe('Female: grace (soothing nurse)\nMale: otis (rumbling blues musician, current)\nOther: nova (a voice)')
  expect(findKitten(['grace', 'max'], ' Grace ')).toBe('grace')
  expect(findKitten(['grace'], 'af_heart')).toBeUndefined()
  expect([kittenKind('grace'), kittenKind('nova')]).toEqual(['female, soothing nurse', 'a voice'])
  expect(sampleLine('grace')).toBe("Hi, this is Grace. I'll read my replies to you from now on.")
  // a long name leaves one space before its locale
  expect(macVoices('Eddy (Anglais (R.-U.)) en_GB    # Hello!\nBad News            en_US    # Hello!\nnot a voice')).toEqual([{ name: 'Eddy (Anglais (R.-U.))', locale: 'en_GB' }, { name: 'Bad News', locale: 'en_US' }])
  expect(listMac([{ name: 'Moira', locale: 'en_IE' }, { name: 'Fiona', locale: 'en_SC' }], 'Moira')).toBe('Irish English: Moira (current)\nOther English: Fiona')
  expect(findMac([{ name: 'Eddy (French)', locale: 'fr_FR' }, { name: 'Eddy (English (UK))', locale: 'en_GB' }], 'eddy')?.name).toBe('Eddy (English (UK))')
  expect(sampleLine('am_michael')).toBe("Hi, this is Michael. I'll read my replies to you from now on.")
  expect(sampleLine('Eddy (English (UK))')).toBe("Hi, this is Eddy. I'll read my replies to you from now on.")
  expect(argument('  use   Bad News ')).toBe('Bad News')
})

// ── several sessions (D7) ──
//
// One session runs here (sess-a, Claude Code 4242); the other, sess-b (5151), is what it writes into
// the files every session shares, put there by the test as its Claude Code would write them.

const B = { session: 'sess-b', pid: 5151 }
const micNow = (seen: Seen) => (seen.files[MIC] === undefined ? null : JSON.parse(seen.files[MIC]!))
const bHolds = (seen: Seen, hearing = false, pid = B.pid) => put(seen, MIC, JSON.stringify({ session: B.session, pid, since: NOW - 60_000, hearing }))
const bPlays = (seen: Seen, pid = B.pid, since = NOW) => put(seen, SPEAKER, JSON.stringify({ session: B.session, pid, since }))
const bQueued = (at: number, pid = B.pid) => `${VOICES}/${voiceEntry(at, 1, pid, B.session)}`
const queue = (seen: Seen) => Object.keys(seen.files).filter((f) => f.startsWith(`${VOICES}/`))
const desktop = { cwd: '/proj', surface: 'desktop', isInteractive: true } as any

test('a finished reply takes the microphone from another session once that one has been quiet a moment, and listens once its listener has stopped', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start(desktop)
  bHolds(seen)
  const r = await run($, '')
  await clock.advance(1000)
  // /talk leaves it where it is: no listener here, and the band says where it is
  expect(r.text).toBe(`${TALK_ON} ${MIC_ELSEWHERE}`)
  expect([micNow(seen).session, seen.listeners]).toEqual(['sess-b', []])
  expect(await drawn($, 'vscode')).toBe('🎙 Mic in another session')
  expect(await drawn($, 'terminal')).toBe("meter: 🎙 Mic in another session | it comes here once this session's next reply is read")

  // the reply finishes while sess-b listens for an answer nobody gives
  seen.files[LIVE] = live(clock, 'listening')
  await complete($, REPLY)
  await clock.advance(SILENCE_MS - WAIT_MS)
  expect([micNow(seen).session, seen.listeners, queued(seen), seen.said]).toEqual(['sess-b', [], [], []])
  expect(await drawn($, 'vscode')).toBe('🎙 Mic in another session') // waiting is not speaking
  seen.files[LIVE] = live(clock, 'listening')
  await clock.advance(WAIT_MS)
  // taken, the taker writing session, pid and since; its listener waits for sess-b's to stop
  expect(micNow(seen)).toEqual({ session: 'sess-a', pid: 4242, since: clock.now(), hearing: false })
  expect(JSON.parse(seen.files[SPEAKER]!)).toEqual({ session: 'sess-a', pid: 4242, since: clock.now() })
  expect(seen.listeners).toEqual([])
  seen.files[LIVE] = live(clock, 'off')
  await clock.advance(QUIET_POLL_MS)
  expect(seen.listeners.map((l) => l.argv)).toEqual([LISTENER])
  // its voice, in its own folder, played by its own listener
  expect(queued(seen).map((argv) => [argv[5], argv[7]])).toEqual([['sess-a', SAID]])
  expect(seen.said).toEqual([])
})

test('a finished reply waits while the person answers the session holding the microphone, its voice too, and takes it once the answer is sent', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start(desktop)
  bHolds(seen, true)
  await run($, '')
  await complete($, REPLY)
  await clock.advance(10_000)
  expect([micNow(seen).session, seen.listeners, queued(seen), seen.said, seen.files[SPEAKER]]).toEqual(['sess-b', [], [], [], undefined])
  bHolds(seen, false) // the answer was sent
  await clock.advance(SILENCE_MS - WAIT_MS)
  expect(micNow(seen).session).toBe('sess-b') // a moment of quiet first
  await clock.advance(2 * WAIT_MS)
  expect(micNow(seen).session).toBe('sess-a')
  expect(seen.listeners.map((l) => l.argv)).toEqual([LISTENER]) // no live state: no listener left to wait for
  expect(queued(seen)).toHaveLength(1)
})

test('the person starting to answer the session holding the microphone just as a finished reply takes its turn: the turn is given back, and the reply waits', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  let isRaced = false
  const seen: Seen = world(on, {
    store: { kittenAnswer: 'no' },
    racing: (path) => {
      if (path !== SPEAKER || isRaced) return
      isRaced = true
      bHolds(seen, true)
    },
  })
  await $.session.start(desktop)
  bHolds(seen)
  await run($, '')
  await complete($, REPLY)
  await clock.advance(SILENCE_MS + WAIT_MS)
  expect([isRaced, micNow(seen), seen.files[SPEAKER], seen.listeners, queued(seen)]).toEqual([true, expect.objectContaining({ session: 'sess-b', hearing: true }), undefined, [], []])
})

test('voices play one at a time, in the order their replies finished: after another session\'s voice, then after its voice queued before this one', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start(desktop)
  await run($, 'read')
  bPlays(seen)
  put(seen, bQueued(NOW - 10), '')
  await complete($, REPLY)
  await clock.advance(1000)
  expect(seen.said).toEqual([])
  put(seen, SPEAKER, null) // its voice ended: the one it queued earlier is next, not this one
  await clock.advance(1000)
  expect(seen.said).toEqual([])
  put(seen, bQueued(NOW - 10), null)
  bPlays(seen)
  await clock.advance(1000)
  expect(seen.said).toEqual([])
  put(seen, SPEAKER, null)
  await clock.advance(WAIT_MS)
  expect(seen.said.map((u) => u.text)).toEqual([SAID])
  expect(JSON.parse(seen.files[SPEAKER]!)).toMatchObject({ session: 'sess-a', pid: 4242 })
  expect(queue(seen).map((f) => entryOf(f.slice(VOICES.length + 1)))).toEqual([expect.objectContaining({ pid: 4242, key: 'sess-a' })])
  // read to its end: out of the queue, and voice.json free for the next
  seen.said[0]!.end()
  await clock.settle()
  expect([queue(seen), seen.files[SPEAKER]]).toEqual([[], undefined])
})

test('two sessions\' voices taking their turn at once: one plays, the other waits for it', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  let isRaced = false
  const seen: Seen = world(on, {
    store: { kittenAnswer: 'no' },
    racing: (path) => {
      if (path !== SPEAKER || isRaced) return
      isRaced = true
      bPlays(seen)
    },
  })
  await $.session.start(desktop)
  await run($, 'read')
  await complete($, REPLY)
  await clock.advance(1000)
  expect([isRaced, JSON.parse(seen.files[SPEAKER]!).session, seen.said]).toEqual([true, 'sess-b', []])
  put(seen, SPEAKER, null)
  await clock.advance(WAIT_MS)
  expect(seen.said.map((u) => u.text)).toEqual([SAID])
})

test('two sessions taking the microphone at once: one wins, and the other starts no listener', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  let isRacing = true
  const seen: Seen = world(on, {
    store: { kittenAnswer: 'no' },
    racing: (path) => {
      if (path !== MIC || !isRacing) return
      isRacing = false
      bHolds(seen)
    },
  })
  await $.session.start(desktop)
  // /talk, as sess-b's reply takes it
  const r = await run($, '')
  await clock.settle()
  expect([isRacing, r.text, micNow(seen).session, seen.listeners]).toEqual([false, `${TALK_ON} ${MIC_ELSEWHERE}`, 'sess-b', []])
  // a finished reply, as sess-b's own finished reply takes it again: voice.json given back
  isRacing = true
  await complete($, REPLY)
  await clock.advance(SILENCE_MS)
  expect([isRacing, micNow(seen).session, seen.listeners, seen.files[SPEAKER]]).toEqual([false, 'sess-b', [], undefined])
  // and it waits on: sess-b's voice plays first
  bPlays(seen)
  await clock.advance(10_000)
  expect([micNow(seen).session, seen.listeners, queued(seen)]).toEqual(['sess-b', [], []])
})

test(`/${COMMAND} read while a finished reply waits its turn: read aloud when it comes, and no microphone taken`, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start(desktop)
  bHolds(seen, true)
  await run($, '')
  await complete($, REPLY)
  await clock.advance(1000)
  await run($, 'read')
  bHolds(seen, false)
  await clock.advance(SILENCE_MS + WAIT_MS)
  expect([micNow(seen).session, seen.listeners, seen.said.map((u) => u.text)]).toEqual(['sess-b', [], [SAID]])
})

test('a session gone holds nothing: its microphone is taken at once, and neither its voice nor its queued voices hold anyone back; nor does a voice playing longer than any reply', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no' }, dead: [B.pid] })
  await $.session.start(desktop)
  bHolds(seen, true) // hearing, but its Claude Code has ended
  put(seen, bQueued(NOW - 10), '')
  bPlays(seen, 6161, NOW - SPEAKER_MAX_MS - 1) // a session still running, its voice stuck
  const r = await run($, '')
  await clock.settle()
  expect(r.text).toBe(TALK_ON)
  expect(micNow(seen)).toEqual({ session: 'sess-a', pid: 4242, since: NOW, hearing: false })
  expect(seen.listeners.map((l) => l.argv)).toEqual([LISTENER])
  await complete($, REPLY)
  await clock.settle()
  expect(queued(seen).map((argv) => argv[7])).toEqual([SAID]) // at once
  expect(queue(seen)).toHaveLength(1) // sess-b's left voice removed on the way
  expect(seen.asked).toEqual([B.pid])
})

test('a turn in a session without the microphone starts no listener: a turn never takes it, so Esc, not the voice, stops that one', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start(desktop)
  bHolds(seen)
  await run($, '')
  await start($, 't1')
  await clock.settle()
  expect([seen.listeners, micNow(seen).session]).toEqual([[], 'sess-b'])
  put(seen, MIC, null) // let go of: still no one's until a reply finishes
  await start($, 't2')
  await clock.settle()
  expect([seen.listeners, seen.files[MIC]]).toEqual([[], undefined])
})

test(`/${COMMAND} read, /${COMMAND} off and the session's end let go of the microphone; another session's is never touched`, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start(desktop)
  const holder = async () => {
    await clock.settle()
    return micNow(seen)?.session ?? null
  }
  await run($, '')
  expect(await holder()).toBe('sess-a')
  await run($, 'read')
  expect(await holder()).toBe(null)
  await run($, '')
  expect(await holder()).toBe('sess-a')
  await run($, 'off')
  expect(await holder()).toBe(null)
  await run($, '')
  expect(await holder()).toBe('sess-a')
  await $.session.end({ reason: 'clear', sessionId: 'sess-a', resume: { id: 'sess-a' } } as any)
  expect(await holder()).toBe(null)
  bHolds(seen)
  await run($, 'read')
  await run($, 'off')
  expect(await holder()).toBe('sess-b')
})

test('a session that lost the microphone stops its listener at the next look, and words heard before it looked are shown, never sent', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start(desktop)
  await run($, '')
  await clock.settle()
  bHolds(seen) // another session's finished reply took it
  seen.listeners[0]!.say({ type: 'utterance', text: 'Yes, go ahead.' }, { type: 'end', code: 0 })
  seen.listeners[0]!.exit()
  await clock.settle()
  expect(seen.submitted).toEqual([])
  expect(seen.toasts).toEqual(['grimoire-voice: another session took the microphone, so these words were not sent: Yes, go ahead.'])

  put(seen, MIC, null)
  await run($, 'read')
  await run($, '')
  await clock.settle()
  expect(seen.listeners).toHaveLength(2)
  bHolds(seen)
  await clock.advance(MIC_POLL_MS)
  expect(seen.listeners[1]!.isAborted).toBe(true)
  await clock.advance(1000)
  expect(await drawn($, 'vscode')).toBe('🎙 Mic in another session')
})

test('an interruption heard once another session holds the microphone aborts nothing', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start(desktop)
  await run($, '')
  await clock.settle()
  await start($, 't1')
  await clock.settle()
  expect(seen.listeners.map((l) => l.argv)).toEqual([LISTENER, WORK])
  bHolds(seen)
  seen.listeners[1]!.say({ type: 'interrupt', words: 'stop' })
  await clock.settle()
  expect(seen.aborts).toEqual([])
})

test('mic.json says when the person is heard here: an answer from its first word until it is sent, an interruption until its turn has ended', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start(desktop)
  await run($, '')
  await clock.settle()
  const hearing = async () => {
    await clock.advance(MIC_POLL_MS)
    return micNow(seen).hearing
  }
  seen.files[LIVE] = live(clock, 'listening')
  expect(await hearing()).toBe(false)
  seen.files[LIVE] = live(clock, 'hearing', 0.5, 'Yes')
  expect(await hearing()).toBe(true)
  seen.listeners[0]!.say({ type: 'utterance', text: 'Yes.' })
  seen.files[LIVE] = live(clock, 'off')
  expect(await hearing()).toBe(true) // heard, not sent yet
  seen.listeners[0]!.say({ type: 'end', code: 0 })
  seen.listeners[0]!.exit()
  await clock.settle()
  expect(seen.submitted).toEqual([{ text: 'Yes.', asUser: true }])
  expect(await hearing()).toBe(false)

  // chatter while Claude works never counts; an interruption does, at once, until its turn has ended
  await start($, 't1')
  await clock.settle()
  seen.files[LIVE] = live(clock, 'working', 0.6)
  expect(await hearing()).toBe(false)
  seen.listeners.at(-1)!.say({ type: 'interrupt', words: 'stop' })
  await clock.settle()
  expect([seen.aborts, micNow(seen).hearing]).toEqual([['t1'], true])
  await complete($, '', aborted('t1'))
  await clock.settle()
  seen.files[LIVE] = live(clock, 'listening')
  expect(await hearing()).toBe(false) // "stop" alone: nothing left to send
})

test('a voice talked over lets go of voice.json only once mic.json says the person is heard', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start(desktop)
  await run($, '')
  await complete($, REPLY)
  await clock.settle()
  const { id } = lastReply(seen)
  const l = seen.listeners.at(-1)!
  l.say({ type: 'speaking', on: true, reply: id })
  await clock.settle()
  const before = seen.shared.length
  l.say({ type: 'speaking', on: false, cut: true, reply: id })
  await clock.settle()
  const after = seen.shared.slice(before).filter(([path]) => path === MIC || path === SPEAKER)
  expect(after.map(([path, text]) => [path, text === null ? null : JSON.parse(text).hearing])).toEqual([[MIC, true], [SPEAKER, null]])
})

test('the session holding the microphone stops its listener while another session\'s voice plays, unless the person is answering, and listens again after', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start(desktop)
  await run($, '')
  await clock.settle()
  bPlays(seen)
  await clock.advance(MIC_POLL_MS)
  expect(seen.listeners.map((l) => l.isAborted)).toEqual([true])
  put(seen, SPEAKER, null)
  await clock.advance(MIC_POLL_MS)
  expect(seen.listeners.map((l) => [l.argv, l.isAborted])).toEqual([[LISTENER, true], [LISTENER, false]])
  await clock.advance(MIC_POLL_MS)
  seen.files[LIVE] = live(clock, 'hearing', 0.5, 'Yes')
  await clock.advance(MIC_POLL_MS)
  bPlays(seen)
  await clock.advance(MIC_POLL_MS)
  expect(seen.listeners[1]!.isAborted).toBe(false)
  // a turn starting while another session's voice plays: its listener waits for that voice
  seen.files[LIVE] = live(clock, 'listening')
  await start($, 't1')
  await clock.settle()
  expect(seen.listeners).toHaveLength(2)
  put(seen, SPEAKER, null)
  await clock.advance(MIC_POLL_MS)
  expect(seen.listeners.map((l) => l.argv)).toEqual([LISTENER, LISTENER, WORK])
})

test('a voice played while another session holds the microphone waits for that session\'s listener to stop for it, and gives way to the person answering', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start(desktop)
  bHolds(seen)
  await run($, 'read')
  await complete($, REPLY)
  await clock.advance(SILENCE_MS - WAIT_MS)
  expect(seen.said).toEqual([])
  seen.files[LIVE] = live(clock, 'listening')
  await clock.advance(WAIT_MS)
  // its turn: voice.json taken, and sess-b's listener still on
  expect([JSON.parse(seen.files[SPEAKER]!).session, seen.said]).toEqual(['sess-a', []])
  bHolds(seen, true) // the person answers sess-b meanwhile
  await clock.advance(QUIET_POLL_MS)
  expect([seen.files[SPEAKER], seen.said]).toEqual([undefined, []])
  bHolds(seen, false)
  seen.files[LIVE] = live(clock, 'off')
  await clock.advance(SILENCE_MS + WAIT_MS)
  expect(seen.said.map((u) => u.text)).toEqual([SAID])
})

test('several sessions\' files, as plain functions: who holds what, the queue\'s names, and what holds a reply back', async () => {
  expect(micOf('{"session":"sess-b","pid":5151,"since":10,"hearing":true}')).toEqual({ session: 'sess-b', pid: 5151, since: 10, hearing: true })
  for (const text of [null, '', '{"session":"sess-b"', '{"session":"","pid":1,"since":1}', '{"session":"b","pid":-1,"since":1}', '[]']) expect(micOf(text)).toBeNull()
  expect(speakerOf('{"session":"sess-b","pid":5151,"since":10}')).toEqual({ session: 'sess-b', pid: 5151, since: 10 })
  expect(sessionKey('3f2a-9c../x y')).toBe('3f2a-9c___x_y')
  expect(sessionKey('')).toBe('session')
  const name = voiceEntry(NOW, 2, 5151, 'b9-01_x')
  expect(name).toBe('0000001000000-0002-5151-b9-01_x')
  expect(entryOf(name)).toEqual({ name, at: NOW, pid: 5151, key: 'b9-01_x' })
  expect(entryOf('.tmp')).toBeNull()
  const mic = { session: 'sess-b', pid: 5151, since: 1, hearing: false }
  expect(micBlocker('sess-a', { ahead: 0, speaker: null, mic })).toBeNull()
  expect(micBlocker('sess-a', { ahead: 1, speaker: null, mic })).toBe('queue')
  expect(micBlocker('sess-a', { ahead: 0, speaker: { session: 'sess-b', pid: 5151, since: 1 }, mic })).toBe('voice')
  expect(micBlocker('sess-a', { ahead: 0, speaker: { session: 'sess-a', pid: 4242, since: 1 }, mic })).toBeNull()
  expect(micBlocker('sess-a', { ahead: 0, speaker: null, mic: { ...mic, hearing: true } })).toBe('hearing')
  expect(micBlocker('sess-b', { ahead: 0, speaker: null, mic: { ...mic, hearing: true } })).toBeNull()
  expect(isListening(JSON.stringify({ t: NOW - 100, mode: 'listening' }), NOW)).toBe(true)
  expect(isListening(JSON.stringify({ t: NOW - 100, mode: 'off' }), NOW)).toBe(false)
  expect(isListening(JSON.stringify({ t: NOW - 3000, mode: 'hearing' }), NOW)).toBe(false)
  expect(isListening(null, NOW)).toBe(false)
  expect(PRIVATE).toBe('umask 077\nmkdir -p "$1/voices" && chmod 700 "$1"')
  expect(bandOf(null, NOW, { listeningSince: null, isSpeaking: false, isElsewhere: true }).mode).toBe('elsewhere')
  expect(bandOf(null, NOW, { listeningSince: null, isSpeaking: true, isElsewhere: true }).mode).toBe('speaking')
})

// ── always on (D1) ──

test(`/${COMMAND} always and /${COMMAND} always off: kept for every session, this one left as it is`, async ($, on) => {
  const seen = world(on, { store: { kittenAnswer: 'no' } })
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true } as any)
  expect((await run($, 'always')).text).toBe(alwaysText(true, true))
  expect(seen.store.isAlwaysOn).toBe(true)
  expect(await mode($)).toBe('off')
  expect((await run($, 'what')).text).toMatch(/^Voice is off in this session\. Always on is on\. /)
  await run($, 'read')
  expect((await run($, 'always on')).text).toBe(alwaysText(true, false))
  expect((await run($, 'always off')).text).toBe(alwaysText(false, false))
  expect(seen.store.isAlwaysOn).toBe(false)
  expect((await run($, 'always maybe')).text).toMatch(/^Voice is on, read-only in this session\. Always on is off\. /)
  expect(alwaysText(true, true)).toContain(`/${COMMAND} always off stops that. /${COMMAND} turns it on in this session.`)
})

test('always on, under the REPL: voice on at the start, listening, said in the transcript; once only, so /talk off holds through a reload and a client attaching', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no', isAlwaysOn: true } })
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true } as any)
  await clock.settle()
  expect(await mode($)).toBe('on, speaking and listening')
  expect(seen.listeners.map((l) => l.argv)).toEqual([LISTENER])
  expect(micNow(seen).session).toBe('sess-a')
  expect(seen.logs).toEqual([`grimoire-voice: ${ALWAYS_NOTE} ${TALK_ON}`])
  expect(seen.appended).toEqual([]) // a new session: the section is in its first system prompt
  expect((await compose($)).sections.map((s: any) => s.id)).toContain(SECTION_ID)
  await run($, 'off')
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true } as any)
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' } as any)
  await clock.settle()
  expect([await mode($), seen.logs.length]).toEqual(['off', 1])
})

test('always on never opens the microphone in a -p run or the SDK; in the desktop app it turns on once the app attaches, a resumed session told in a note', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no', isAlwaysOn: true }, turns: 3 })
  await $.session.start({ cwd: '/proj', surface: null, isInteractive: false } as any)
  await clock.settle()
  expect([await mode($), seen.listeners, seen.files[MIC]]).toEqual(['off', [], undefined])
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' } as any)
  await clock.settle()
  expect(await mode($)).toBe('on, speaking and listening')
  expect(seen.listeners).toHaveLength(1)
  expect(seen.appended).toEqual([SECTION])
})

test('always on where voice cannot run: off, and why is said once', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = world(on, { store: { kittenAnswer: 'no', isAlwaysOn: true }, platform: 'linux' })
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true } as any)
  await $.session.attach({ surface: 'mobile', clientId: 'phone' } as any)
  await clock.settle()
  expect(seen.logs).toEqual([`grimoire-voice: always on stays off in this session. ${whyNot({ platform: 'linux' })}`])
  expect([seen.listeners, (await compose($)).sections.map((s: any) => s.id)]).toEqual([[], ['intro', 'env']])
})
