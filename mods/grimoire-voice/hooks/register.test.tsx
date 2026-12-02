import { expect, mock, test } from 'claude-code/testing'

import { clip, COMMAND, FALLBACK_CHARS, isPath, OFF_NOTE, plain, SECTION, SECTION_ID, spoken, whyNot } from './voice'

// the engine beneath the mod: the session's platform, the Mac voice (each utterance recorded, held
// until the test ends it, rejected as the real one is when its signal aborts), the system prompt's
// own sections, and the toasts
type Utterance = { text: string; voice?: string; isAborted: boolean; end: () => void }
type Seen = { said: Utterance[]; toasts: string[]; commands: string[] }
type World = { platform?: string; isHosted?: boolean; isWorkspaceRemote?: boolean; speakFails?: string }

function world(on: any, opts: World = {}): Seen {
  const seen: Seen = { said: [], toasts: [], commands: [] }
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('command.register', (_: unknown, e: any) => { seen.commands.push(e.name); return { value: { command: e.name } } })
  on('session.info', () => ({ value: { transcriptPath: '', platform: opts.platform ?? 'macos', isHosted: opts.isHosted ?? false, isWorkspaceRemote: opts.isWorkspaceRemote ?? false } }))
  on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }, { id: 'env', text: 'cwd: /proj', scope: 'session' }] }))
  on('prompt.submit', (_: unknown, e: any) => ({ text: e.text }))
  on('turn.complete', (_: unknown, e: any) => ({ text: e.answer }))
  on('ui.toast', (_: unknown, e: any) => { seen.toasts.push(e.text); return { value: undefined } })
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

test('read-only voice: the section while on, the paragraph spoken, the section gone with off', async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on)
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true } as any)
  expect(seen.commands).toEqual([COMMAND])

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
  await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'plugin', name: 'other', isAsUser: false } } as any)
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
    expect((await run($, 'off')).text).toMatch(/already off/)
  })
}

test(`/${COMMAND} with no argument, or one it does not know, says what it does`, async ($, on) => {
  world(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true } as any)
  expect((await run($, '')).text).toBe(`Voice is off in this session. /${COMMAND} read has the Mac read Claude's replies aloud; /${COMMAND} off stops.`)
  await run($, 'READ')
  expect((await run($, 'what')).text).toMatch(/^Voice is on, read-only in this session/)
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
