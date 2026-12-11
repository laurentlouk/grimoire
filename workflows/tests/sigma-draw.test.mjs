// grimoire · tests for the Sigma draw workflow (workflows/sigma-draw.js, spec 2026-12-11 D2):
// every frame `sigma to-draw --json` lists drawn by a subagent, one file per agent at a time, its
// frames in turn, a few files at once.
//   Run:  node workflows/tests/sigma-draw.test.mjs
// The runtime is stubbed: each agent's answer is scripted, and the stub records what ran at once.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const DIR = new URL('..', import.meta.url).pathname.replace(/\/$/, '')
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
const source = readFileSync(`${DIR}/sigma-draw.js`, 'utf8')
const body = source.replace(/^export const meta/m, 'const meta')

/** Runs the workflow with `answer(prompt, opts)` as every agent: what it returned, the calls, the most in flight. */
async function run(args, answer) {
  const calls = []
  let inFlight = 0
  let most = 0
  const files = new Set()
  let shared = false
  const agent = async (prompt, opts = {}) => {
    const file = /^Your file: (.*)$/m.exec(prompt)?.[1]
    if (files.has(file)) shared = true
    files.add(file)
    inFlight += 1
    most = Math.max(most, inFlight)
    calls.push({ prompt, opts })
    await new Promise((resolve) => setTimeout(resolve, 5))
    inFlight -= 1
    files.delete(file)
    return answer(prompt, opts)
  }
  const fn = new AsyncFunction('agent', 'parallel', 'pipeline', 'log', 'phase', 'args', 'budget', 'workflow', body)
  const logs = []
  const result = await fn(agent, async () => [], async () => [], (line) => logs.push(line), () => {}, args, { total: null, spent: () => 0, remaining: () => Infinity }, null)
  return { result, calls, logs, most, shared }
}

const frame = (state, kind, artboard, extra = {}) => ({ app: 'mobile', state, kind, artboard, brief: `/hub/sigma/captures/mobile/draw/${state}/index.json`, ...extra })
const PILL = '/hub/sigma/design/mobile/system/project/components/Pill/preview.html'
const CARD = '/hub/sigma/design/mobile/system/project/components/Card/preview.html'
const HOME = '/hub/sigma/design/mobile/screens/project/home.dc.html'
const done = (prompt) => ({ results: [...prompt.matchAll(/^\d+\. (\S+) \(/gm)].map(([, state]) => ({ state, status: 'DONE', share: 0.5, note: 'passes' })) })

test("the workflow's meta is a pure literal with its one phase", () => {
  assert.match(source, /^export const meta = \{\n  name: 'sigma-draw',/m)
  assert.match(source, /phases: \[\{ title: 'Draw', detail: '[^']+' \}\]/)
})

test('one agent per file, its frames in turn, the header naming the brief to read; a copy or a frame with no brief is no agent\'s', async () => {
  const args = {
    pluginRoot: '/plugin',
    hub: '/hub',
    frames: [
      frame('screens-home--default', 'screen', HOME),
      frame('screens-paywall--monthly', 'screen', '/hub/x.dc.html', { copyOf: PILL }),
      frame('atoms-pill--time', 'component', PILL),
      frame('atoms-pill--xp', 'component', PILL),
      frame('atoms-card--new', 'component', CARD, { brief: null }),
    ],
  }
  const { result, calls } = await run(args, done)
  assert.equal(calls.length, 2)
  assert.equal(
    calls[0].prompt,
    [
      'Sigma draw. Plugin root: /plugin. Hub: /hub. App: mobile. Round cap: 4.',
      'Read /plugin/skills/sigma/draw.md first: it is your brief, whole. Then draw each state below, one after the other, each to its own compare.',
      `Your file: ${HOME}`,
      'Edit only the frames named here: another agent may draw the others of this file after you, never at the same time.',
      '1. screens-home--default (screen): brief /hub/sigma/captures/mobile/draw/screens-home--default/index.json',
      'Return one result per state: its status (DONE, DONE_WITH_CONCERNS or BLOCKED), its last share in percent or null, and a line on what is left.',
    ].join('\n'),
  )
  assert.deepEqual(calls[1].prompt.split('\n').slice(2, 6), [
    `Your file: ${PILL}`,
    'Edit only the frames named here: another agent may draw the others of this file after you, never at the same time.',
    '1. atoms-pill--time (component): brief /hub/sigma/captures/mobile/draw/atoms-pill--time/index.json',
    '2. atoms-pill--xp (component): brief /hub/sigma/captures/mobile/draw/atoms-pill--xp/index.json',
  ])
  assert.deepEqual(calls.map((call) => [call.opts.label, call.opts.phase]), [['draw mobile home.dc.html', 'Draw'], ['draw mobile Pill/preview.html', 'Draw']])
  assert.deepEqual(result, {
    files: 2,
    frames: [
      { app: 'mobile', state: 'screens-home--default', artboard: HOME, status: 'DONE', share: 0.5, note: 'passes' },
      { app: 'mobile', state: 'atoms-pill--time', artboard: PILL, status: 'DONE', share: 0.5, note: 'passes' },
      { app: 'mobile', state: 'atoms-pill--xp', artboard: PILL, status: 'DONE', share: 0.5, note: 'passes' },
    ],
    skipped: [
      { app: 'mobile', state: 'screens-paywall--monthly', why: `a copy of its component's drawing in ${PILL}: sigma twins writes it` },
      { app: 'mobile', state: 'atoms-card--new', why: 'no brief: run sigma init again, or capture the state' },
    ],
  })
})

test('a file of many frames is drawn by agents in turn, a few at a time each; never two files past the concurrency, never one file twice at once', async () => {
  const many = Array.from({ length: 8 }, (_, at) => frame(`atoms-pill--s${at}`, 'component', PILL))
  const others = ['A', 'B', 'C', 'D', 'E'].map((name) => frame(`atoms-${name.toLowerCase()}--default`, 'component', `/hub/sigma/design/mobile/system/project/components/${name}/preview.html`))
  const { result, calls, most, shared, logs } = await run({ pluginRoot: '/plugin', hub: '/hub', frames: [...many, ...others], concurrency: 2, statesPerAgent: 6 }, done)
  assert.equal(most, 2)
  assert.equal(shared, false)
  const pill = calls.filter((call) => call.prompt.includes(`Your file: ${PILL}`))
  assert.deepEqual(pill.map((call) => [...call.prompt.matchAll(/^\d+\. (\S+) \(/gm)].map(([, state]) => state)), [many.slice(0, 6).map((entry) => entry.state), many.slice(6).map((entry) => entry.state)])
  assert.deepEqual(pill.map((call) => call.opts.label), ['draw mobile Pill/preview.html', 'draw mobile Pill/preview.html (2/2)'])
  assert.equal(result.files, 6)
  assert.equal(result.frames.length, 13)
  assert.equal(logs.at(-1), '6/6 files: 13 frames drawn, 0 with concerns, 0 blocked, 0 with no answer')
})

test('an agent that dies, or answers no result for a state, leaves those frames with no answer; one blocked or with concerns says so', async () => {
  const frames = [frame('screens-home--default', 'screen', HOME), frame('atoms-pill--time', 'component', PILL), frame('atoms-pill--xp', 'component', PILL)]
  const { result, logs } = await run({ pluginRoot: '/plugin', hub: '/hub', frames }, (prompt) =>
    prompt.includes(HOME) ? null : { results: [{ state: 'atoms-pill--time', status: 'DONE_WITH_CONCERNS', share: 2.3, note: 'the share alone: glyph drift' }] },
  )
  assert.deepEqual(result.frames, [
    { app: 'mobile', state: 'screens-home--default', artboard: HOME, status: 'NO_ANSWER', share: null, note: 'the agent returned nothing: run the workflow again' },
    { app: 'mobile', state: 'atoms-pill--time', artboard: PILL, status: 'DONE_WITH_CONCERNS', share: 2.3, note: 'the share alone: glyph drift' },
    { app: 'mobile', state: 'atoms-pill--xp', artboard: PILL, status: 'NO_ANSWER', share: null, note: 'the agent returned nothing: run the workflow again' },
  ])
  assert.equal(logs.at(-1), '2/2 files: 0 frames drawn, 1 with concerns, 0 blocked, 2 with no answer')
})

test('it refuses arguments it cannot run: no plugin root, no hub, no frames list', async () => {
  for (const args of [{ hub: '/hub', frames: [] }, { pluginRoot: '/plugin', frames: [] }, { pluginRoot: '/plugin', hub: '/hub', frames: '[]' }]) {
    await assert.rejects(run(args, done), /sigma-draw: args must be \{ pluginRoot, hub, frames: the JSON array sigma to-draw --json prints \}/)
  }
})
