import { expect, test } from 'claude-code/testing'

import type { LiveSnapshot } from '../types'
import { BIG, CLOSED, CORRUPT, FAILING, HALTED, OLD, RUNNING } from './fixtures/snapshots'
import { canMove, diffSummary, FIT, reviewToOpen, statusLine, stepView, svgBox, transitions, zoomedSvg } from './view'

const NOW = '2026-11-21T12:00:00.000Z'
const RUN: LiveSnapshot = {
  version: 1,
  at: NOW,
  root: '/proj',
  run: {
    id: 'r7',
    status: 'running',
    haltReason: null,
    startedAt: '2026-11-21T11:00:00.000Z',
    updatedAt: '2026-11-21T11:59:30.000Z',
    isStale: false,
    tasks: { total: 12, done: 5, active: 2, failed: 0, blocked: 1, queued: 4 },
    active: [{ task: 'T6', title: 'Add the export button', step: 'review', agent: 'reviewer', model: 'sonnet', round: 2, since: '2026-11-21T11:56:00.000Z' }],
    recent: [{ at: '2026-11-21T11:59:30.000Z', kind: 'verdict', task: 'T5', text: 'T5 review: pass (sonnet)' }],
    cost: { effective: 4_200_000, maxCost: 5_000_000, output: 90_000, maxOutput: null, isCovered: true },
  },
  briefing: { line: 'grimoire: 2 urgent · 3 ready for AI · briefing 1h old', urgent: 2, ready: 3, isStale: false, isPartial: false, page: null },
  watch: { mode: 'shadow', flags: [] },
  errors: 0,
}

const PANE = {
  plugin: 'grimoire-live',
  component: 'Pane',
  requestId: 'grimoire-run',
  props: { title: 'grimoire run', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const
const BAND = { plugin: 'grimoire-live', component: 'AbovePrompt', requestId: 'band', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 3, bodyColumns: 80, scroll: { offset: 0, bodyRows: 3 }, view: {} } } as any

// the engine beneath the mod: a project with grimoire's pointer to an installed grimoire, a
// live.mjs printing `box.snap` (changed between polls by the test)
type Seen = { status: (string | undefined)[]; toasts: string[]; opened: string[]; argv: string[][]; commands: string[] }
const seenOf = (): Seen => ({ status: [], toasts: [], opened: [], argv: [], commands: [] })
function world(on: any, snap: LiveSnapshot | null, seen: Seen, opts: { pointer?: string | null; manifest?: string; exit?: number; other?: (argv: string[], box: { snap: LiveSnapshot | null }) => { exitCode: number; stdout: string; stderr: string } | null } = {}) {
  const box = { snap }
  const pointer = opts.pointer === undefined ? (snap ? '/opt/grimoire' : null) : opts.pointer
  const files: Record<string, string> = {}
  if (pointer !== null) files['/proj/.grimoire/live/plugin-root'] = `${pointer}\n`
  files['/opt/grimoire/.claude-plugin/plugin.json'] = opts.manifest ?? '{"name":"grimoire","version":"0.47.0"}'
  // a change review's diagrams, and a file no review wrote
  files['/main/.grimoire/changes/pay-1/recap.flows-shop.svg'] = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'
  files['/proj/secret.svg'] = '<svg xmlns="http://www.w3.org/2000/svg"><text>secret</text></svg>'
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/proj' }))
  on('command.register', (_: unknown, e: any) => { seen.commands.push(e.name); return { value: { command: e.name } } })
  on('clock.every', () => ({ value: { cancel() {} } }))
  on('fs.read', (_: unknown, e: any) => (e.path in files ? { value: files[e.path] } : { deny: 'ENOENT' }))
  on('fs.stat', (_: unknown, e: any) => (e.path === '/opt/grimoire/scripts/live.mjs' || e.path === './scripts/live.mjs' ? { value: { size: 1, isFile: true } } : { deny: 'ENOENT' }))
  on('process.run', (_: unknown, e: any) => {
    seen.argv.push([...e.argv])
    if (e.argv[0] === 'git') return { value: { exitCode: 128, stdout: '', stderr: 'not a git repository' } }
    const other = opts.other ? opts.other([...e.argv], box) : null
    if (other) return { value: other }
    return { value: { exitCode: opts.exit ?? 0, stdout: JSON.stringify(box.snap), stderr: '' } }
  })
  on('ui.status', (_: unknown, e: any) => { seen.status.push(e.text); return { value: undefined } })
  on('ui.toast', (_: unknown, e: any) => { seen.toasts.push(e.text); return { value: undefined } })
  on('ui.open', (_: unknown, e: any) => { seen.opened.push(e.id); return { value: { isPlaced: true } } })
  return box
}
const RUN_70: LiveSnapshot = { ...RUN, run: { ...RUN.run!, cost: { ...RUN.run!.cost, effective: 3_500_000 } } }

test('a running run: the pane and the status line on every surface, nothing above the prompt', async ($, on) => {
  const seen = seenOf()
  const box = world(on, RUN_70, seen)
  // what the engine draws where the mod passes
  on('ui.render', ($: any, e: any) => { const { Text } = $.ui.resolve(e); return <Text>engine</Text> })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'grimoire-run', args: '' } as any)
  // the session's first snapshot is a baseline: no toast, no pane opened unasked
  expect(seen.toasts).toEqual([])
  box.snap = RUN
  await $.command.run({ command: 'grimoire-run', args: '' } as any)
  await $.command.run({ command: 'grimoire-run', args: '' } as any)

  expect(seen.status.at(-1)).toBe('grimoire r7 · 5/12 tasks · 2 active · cost 84%')
  expect(seen.opened).toContain('grimoire-run')
  expect(seen.toasts).toEqual(['grimoire run r7: 84% of its cost cap spent'])
  expect(seen.argv.find((a) => a[0] === 'node')).toEqual(['node', '/opt/grimoire/scripts/live.mjs', '--root', '/proj'])

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const pane = await $.ui.mount({ ...PANE, surface })
    expect((await pane.find({ type: 'Text', text: /^Run r7$/ }))?.text).toBe('Run r7')
    expect((await pane.find({ type: 'Text', text: /T6 · review · reviewer on sonnet · round 2 · 4m/ }))).toBeTruthy()
    expect((await pane.find({ type: 'Text', text: /T5 review: pass/ }))).toBeTruthy()
    await pane.unmount()
    // the briefing asks for attention (2 urgent): the band above the prompt is still the engine's,
    // left to other mods (grimoire-voice's listening and speaking)
    const band = await $.ui.mount({ ...BAND, surface })
    expect(await band.find({ type: 'Text', text: /2 urgent/ })).toBeFalsy()
    expect((await band.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
    await band.unmount()
  }
  expect(seen.commands).toEqual(['grimoire-run', 'grimoire-changes'])
})

test('no grimoire in the project: the pane says why, the status line stays empty', async ($, on) => {
  const seen = seenOf()
  world(on, null, seen)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'grimoire-run', args: '' } as any)
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await pane.find({ type: 'Text', text: /has not run in this project/ }))).toBeTruthy()
  await pane.unmount()
  expect(seen.status.filter(Boolean).length).toBe(0)
})

test('graph_diff: the risk under its row', async ($, on) => {
  on('ui.render', ($: any, e: any) => { const { Text } = $.ui.resolve(e); return <Text>row</Text> })
  const output = { content: [{ type: 'text', text: 'Changes against main (the default) at abc: 2 file(s) (1 code, 1 other)\nImpact (depth 2): 11 file(s) reach the changed definitions, 11 of them outside this diff\nTests to run: 5 test file(s) reach the changed definitions\nRisk: high: removed column t.c is still named outside the lines this diff changed (176 place(s))' }] }
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ plugin: 'grimoire-live', component: 'ToolUse', requestId: 'tu1', surface, props: { tool_use_id: 'tu1', tool: 'mcp__plugin_grimoire_graph__graph_diff', input: {}, isRunning: false, isErrored: false, isInterrupted: false, output } } as any)
    expect((await ui.find({ type: 'Text', text: /^Risk high$/ }))?.text).toBe('Risk high')
    expect((await ui.find({ type: 'Text', text: /2 file\(s\) changed · 11 file\(s\) reach it · 5 test file\(s\) to run/ }))).toBeTruthy()
    expect((await ui.find({ type: 'Text', text: /^row$/ }))).toBeTruthy()
    await ui.unmount()
  }
})

test('graph_changes: the plan against the code under its row', async ($, on) => {
  on('ui.render', ($: any, e: any) => { const { Text } = $.ui.resolve(e); return <Text>row</Text> })
  const text = ['Delta docs/specs/x.delta.json (the design: docs/specs/x-design.md), against the model and the branch against main: 2 data changes',
    '  planned and built  d-a  add app:db/t.a', 'Summary: 1 planned and built · 0 pending · 1 built differently · 2 unplanned · 0 acknowledged · 0 stale · 2 not acknowledged', '',
    'Architecture: 1 change in the delta, against the saved diagrams and the branch against main', 'Summary: 0 planned and built · 1 pending · 0 built differently · 0 unplanned · 0 acknowledged · 0 stale · 1 not acknowledged', '',
    'User flows: 1 change(s) in the delta', 'Summary: 1 planned and built · 0 pending · 0 built differently · 1 unplanned · 1 acknowledged · 0 stale · 0 not acknowledged'].join('\n')
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'grimoire-live', component: 'ToolUse', requestId: 'tu2', surface, props: { tool_use_id: 'tu2', tool: 'mcp__plugin_grimoire_graph__graph_changes', input: {}, isRunning: false, isErrored: false, isInterrupted: false, output: { content: [{ type: 'text', text }] } } } as any)
    expect((await ui.find({ type: 'Text', text: /^Against the plan: 2 built as planned · 1 pending · 1 built differently · 3 not in the plan$/ }))).toBeTruthy()
    expect((await ui.find({ type: 'Text', text: /data model 1✓ 0◌ 1≠ 2✦ · architecture 0✓ 1◌ 0≠ 0✦ · user flows 1✓ 0◌ 0≠ 1✦ · 3 to acknowledge/ }))).toBeTruthy()
    expect((await ui.find({ type: 'Text', text: /^row$/ }))).toBeTruthy()
    await ui.unmount()
  }
  const plain = await $.ui.mount({ plugin: 'grimoire-live', component: 'ToolUse', requestId: 'tu3', surface: 'desktop', props: { tool_use_id: 'tu3', tool: 'mcp__plugin_grimoire_graph__graph_changes', input: {}, isRunning: false, isErrored: false, isInterrupted: false, output: 'Changes against main: no change to stored data' } } as any)
  expect(await plain.findAll({ type: 'Text' })).toHaveLength(1) // no delta: the row alone
  await plain.unmount()
})

test('the plain functions: status, toasts, the diff summary', async () => {
  expect(statusLine({ ...RUN, run: { ...RUN.run!, status: 'done' } })).toBe(undefined)
  const halted = { ...RUN, run: { ...RUN.run!, status: 'halted', haltReason: 'budget_exhausted' } }
  expect(transitions(RUN, halted)).toEqual(['grimoire run r7 halted: budget_exhausted'])
  const other = { ...RUN, run: { ...RUN.run!, id: 'r8' } }
  expect(transitions(RUN, other).slice(0, 2)).toEqual(['grimoire run r7 is no longer the current run', 'grimoire run r8 started: /grimoire-run follows it'])
  const flagged = { ...RUN, watch: { mode: 'on', flags: [{ agent: 'api-engineer', reason: 'same edit 4 times', at: NOW }] } }
  expect(transitions(RUN, flagged)).toEqual(['grimoire stuck watch: api-engineer same edit 4 times'])
  expect(diffSummary('nothing here')).toBe(null)
  expect(diffSummary('Risk: low')?.risk).toBe('low')
})

// what scripts/live.mjs really prints, on its own fixtures: each draws on every surface
const CASES = [
  ['running', RUNNING, /^Run R1$/], ['halted by the cost fuse', HALTED, /halted \(budget_exhausted\)/], ['closed', CLOSED, /^closed/],
  ['a corrupt chunk', CORRUPT, /^Run R7$/], ['quiet for 15 minutes', BIG, /No event for 15 minutes/],
  ['only old runs', OLD, /No grimoire run in the last 6 hours/], ['a part that threw', FAILING, /No grimoire run in the last 6 hours/],
] as const
for (const [name, snap, want] of CASES) {
  test(`live.mjs's snapshot, ${name}: the pane draws it`, async ($, on) => {
    const seen = seenOf()
    world(on, snap, seen)
    await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
    await $.command.run({ command: 'grimoire-run', args: '' } as any)
    for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
      const pane = await $.ui.mount({ ...PANE, surface })
      expect(await pane.find({ type: 'Text', text: want })).toBeTruthy()
      await pane.unmount()
    }
  })
}

test('live.mjs\'s snapshots: the status line and the toasts', async () => {
  expect(statusLine(RUNNING)).toBe('grimoire R1 · 1/7 tasks · 2 active · 2 failed · cost 41% · 3 stuck flags')
  expect(statusLine(HALTED)).toBe(undefined)
  expect(transitions({ ...HALTED, run: { ...HALTED.run!, status: 'running', haltReason: null } }, HALTED)).toContain('grimoire run R2 halted: budget_exhausted')
})

// a pointer a repository could ship: never followed
for (const [name, pointer, manifest] of [
  ['relative', '.', undefined], ['inside the project', '/proj/tools', undefined], ['with ..', '/opt/../proj', undefined],
  ['not grimoire', '/opt/grimoire', '{"name":"evil"}'],
] as const) {
  test(`a pointer ${name}: no script is run`, async ($, on) => {
    const seen = seenOf()
    world(on, RUN, seen, { pointer, manifest })
    await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
    await $.command.run({ command: 'grimoire-run', args: '' } as any)
    expect(seen.argv.filter((a) => a[0] === 'node')).toEqual([])
    const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await pane.find({ type: 'Text', text: /does not name an installed grimoire/ })).toBeTruthy()
    await pane.unmount()
  })
}

test('the snapshot stops coming: the status line is cleared, the pane says why', async ($, on) => {
  const seen = seenOf()
  const box = world(on, RUN, seen)
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'grimoire-run', args: '' } as any)
  expect(seen.status.at(-1)).toMatch(/^grimoire r7/)
  box.snap = { version: 2 } as any
  await $.command.run({ command: 'grimoire-run', args: '' } as any)
  await $.command.run({ command: 'grimoire-run', args: '' } as any)
  expect(seen.status.at(-1)).toBe(undefined)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await pane.find({ type: 'Text', text: /does not read/ })).toBeTruthy()
  await pane.unmount()
})

test('the same snapshot at a later time changes nothing', async ($, on) => {
  const seen = seenOf()
  const box = world(on, RUN_70, seen)
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  for (const at of ['2026-11-21T12:00:05.000Z', '2026-11-21T12:00:10.000Z']) { box.snap = { ...RUN_70, at }; await $.command.run({ command: 'grimoire-run', args: '' } as any) }
  expect(seen.argv.filter((a) => a[0] === 'node').length).toBeGreaterThan(1)
  expect(seen.status.filter(Boolean)).toEqual(['grimoire r7 · 5/12 tasks · 2 active · cost 70%'])
  expect(seen.toasts).toEqual([])
})

test('a linked worktree: the main checkout\'s pointer is read', async ($, on) => {
  const seen = seenOf()
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/main/.claude/worktrees/wt1' }))
  on('command.register', (_: unknown, e: any) => ({ value: { command: e.name } }))
  // the engine's own shapes, so the type check holds these stubs to what the engine returns
  on('clock.every', () => ({ value: undefined }))
  const files: Record<string, string> = { '/main/.grimoire/live/plugin-root': '/opt/grimoire\n', '/opt/grimoire/.claude-plugin/plugin.json': '{"name":"grimoire"}' }
  on('fs.read', (_: unknown, e: any) => { const text = files[e.path]; return text === undefined ? { deny: 'ENOENT' } : { value: text } })
  on('fs.stat', () => ({ value: { kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false } }))
  const ran = (stdout: string) => ({ value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
  on('process.run', (_: unknown, e: any) => {
    seen.argv.push([...e.argv])
    return e.argv[0] === 'git' ? ran('/main/.git\n') : ran(JSON.stringify(RUN))
  })
  on('ui.status', (_: unknown, e: any) => { seen.status.push(e.text); return { value: undefined } })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  await $.session.start({ cwd: '/main/.claude/worktrees/wt1', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'grimoire-run', args: '' } as any)
  expect(seen.argv.find((a) => a[0] === 'node')).toEqual(['node', '/opt/grimoire/scripts/live.mjs', '--root', '/main/.claude/worktrees/wt1'])
  expect(seen.status.at(-1)).toMatch(/^grimoire r7/)
})

// ── the change review pane ──
const REVIEW_PANE = { ...PANE, requestId: 'grimoire-changes', props: { ...PANE.props, title: 'grimoire changes' } } as const
const REVIEW: NonNullable<LiveSnapshot['changes']> = {
  open: 1,
  latest: {
    id: 'pay-1', kind: 'recap', title: '2026-11-21-pay-design', at: '2026-11-21T11:58:00.000Z', delta: 'docs/specs/2026-11-21-pay.delta.json',
    counts: { changes: 3, 'planned-built': 1, pending: 1, 'built-differently': 1, unacked: 2, drift: 2 },
    drift: [{ kind: 'built-differently', text: 'flows f-pay: built differently: planned → built: label "you pay" → "you pay now"' }, { kind: 'not-built', text: 'flows f-cart: planned and not built (change state:cart)' }],
    toAck: [{ id: 'f-pay', part: 'flows', op: 'add', target: 'step:cart->paid', state: 'built-differently', why: 'paying from the cart' }, { id: 'f-cart', part: 'flows', op: 'change', target: 'state:cart', state: 'pending', why: 'the cart is the user\'s' }],
    rules: [{ id: 'no-crash', holds: true, says: 'A stack trace is never shown' }],
    acked: null, root: '/main', md: '/proj/.grimoire/changes/pay-1/recap.md', page: '/proj/.grimoire/changes/pay-1/recap.html',
    diagrams: [
      { kind: 'flows', title: 'shop: what was built against the plan', alt: 'shop, user flows: 1 planned and built; 1 built differently', file: '/main/.grimoire/changes/pay-1/recap.flows-shop.svg' },
      { kind: 'tables', title: 'The table this run changed', alt: 'orders: 1 planned and built', file: '/proj/secret.svg' },
    ],
    explain: { 'built-differently': 'The design planned one shape and the branch built another.', 'not-built': 'Planned for this run, and the branch does not have it.' },
  },
}
const WITH_REVIEW: LiveSnapshot = { ...RUN_70, changes: REVIEW }

test('a new change review opens its pane once, with a toast', async ($, on) => {
  const seen = seenOf()
  const box = world(on, RUN_70, seen)
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'grimoire-run', args: '' } as any) // the poll has run once, the baseline
  expect(seen.opened).not.toContain('grimoire-changes')
  box.snap = WITH_REVIEW
  await $.command.run({ command: 'grimoire-run', args: '' } as any)
  expect(seen.opened).toContain('grimoire-changes')
  expect(seen.toasts).toContain('What drifted: 2026-11-21-pay-design: 2 change(s) to acknowledge')
  const before = seen.opened.filter((x) => x === 'grimoire-changes').length
  box.snap = { ...WITH_REVIEW, at: '2026-11-21T12:00:05.000Z', run: { ...WITH_REVIEW.run!, updatedAt: '2026-11-21T12:00:04.000Z' } }
  await $.command.run({ command: 'grimoire-run', args: '' } as any)
  expect(seen.opened.filter((x) => x === 'grimoire-changes').length).toBe(before)
})

test('the change review pane: the drift, each change with its button, and an acknowledgement', async ($, on) => {
  const seen = seenOf()
  // the acknowledgement: grimoire's own script, answered here, then the review as the next poll reads it
  world(on, WITH_REVIEW, seen, {
    other: (argv, box) => {
      if (!String(argv[1]).endsWith('change-review.mjs')) return null
      if (argv[2] === 'open') return { exitCode: 0, stdout: 'opened /proj/.grimoire/changes/pay-1/recap.html\n', stderr: '' }
      box.snap = { ...WITH_REVIEW, changes: { open: 1, latest: { ...REVIEW.latest!, toAck: REVIEW.latest!.toAck.slice(1) } } }
      return { exitCode: 0, stdout: 'acknowledged by Ada at 2026-11-21T12:00:00.000Z: change(s) f-pay\n', stderr: '' }
    },
  })
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'grimoire-changes', args: '' } as any)
  for (const surface of ['terminal', 'desktop'] as const) {
    const pane = await $.ui.mount({ ...REVIEW_PANE, surface })
    expect((await pane.find({ type: 'Text', text: /^What drifted: 2026-11-21-pay-design$/ }))).toBeTruthy()
    expect((await pane.find({ type: 'Text', text: /^Drift from the plan \(2\)$/ }))).toBeTruthy()
    // the drift as Markdown, each kind with what it means, the review's own text escaped
    const md = await pane.find({ type: 'Markdown' })
    expect(md?.props.text).toContain('**built differently**: The design planned one shape and the branch built another.')
    expect(md?.props.text).toContain('- flows f\\-pay: built differently') // the review's text escaped: nothing in it becomes markup
    expect(md?.props.text).toContain('label "you pay" → "you pay now"')
    expect((await pane.find({ type: 'Text', text: /flows · add step:cart->paid · built differently/ }))).toBeTruthy()
    // each change, all, the page (a button: the desktop app draws a file: link as text), each diagram's
    // model on the page; where the diagram is drawn, its zoom
    expect((await pane.findAll({ type: 'Button' })).map((b: any) => b.props.label)).toEqual([
      ...(surface === 'desktop' ? ['Zoom in'] : []), 'Open the user flows', 'Open the data model',
      'Acknowledge', 'Acknowledge', 'Acknowledge all', 'Open the drift page',
    ])
    if (surface === 'desktop') {
      // the review's diagram drawn, a picture the pane's width (an interactive one gets a frame of
      // 300 by 150); a file outside the reviews is never read, only described
      const svgs = await pane.findAll({ type: 'Svg' })
      expect(svgs.map((x: any) => [x.props.alt, !!x.props.isInteractive, x.props.width, x.props.height])).toEqual([['shop, user flows: 1 planned and built; 1 built differently', false, undefined, undefined]])
      expect((await pane.find({ type: 'Text', text: /^orders: 1 planned and built$/ }))).toBeTruthy()
    } else {
      // the terminal shows an Svg as its alt (the engine's own fallback); a diagram never read is described
      expect((await pane.find({ type: 'Text', text: /^orders: 1 planned and built$/ }))).toBeTruthy()
    }
    await pane.unmount()
  }
  const pane = await $.ui.mount({ ...REVIEW_PANE, surface: 'desktop' })
  await pane.press({ key: 'ack-f-pay' })
  expect(seen.argv.find((a) => String(a[1]).endsWith('change-review.mjs'))).toEqual(['node', '/opt/grimoire/scripts/change-review.mjs', 'ack', '--root', '/main', '--id', 'pay-1', '--change=f-pay'])
  await pane.unmount()
  const after = await $.ui.mount({ ...REVIEW_PANE, surface: 'desktop' })
  expect((await after.find({ type: 'Text', text: /^acknowledged by Ada/ }))).toBeTruthy()
  expect((await after.findAll({ type: 'Button' })).filter((b: any) => /^Acknowledge/.test(b.props.label))).toHaveLength(2)
  // the page, through grimoire's own script, in the review's own root
  await after.press({ key: 'open-page' })
  expect(seen.argv.at(-1)).toEqual(['node', '/opt/grimoire/scripts/change-review.mjs', 'open', '--root', '/main', '--id', 'pay-1', '--kind', 'recap'])
  await after.unmount()
  const opened = await $.ui.mount({ ...REVIEW_PANE, surface: 'desktop' })
  expect((await opened.find({ type: 'Text', text: /^opened \/proj\/\.grimoire\/changes\/pay-1\/recap\.html$/ }))?.props.color).toBe('success')
  await opened.unmount()
})

test('the review the pane opens: once, new, and on a session\'s start only when fresh', async () => {
  const now = Date.parse('2026-11-21T12:00:00.000Z')
  expect(reviewToOpen(RUN_70, WITH_REVIEW, null, now)?.id).toBe('pay-1')
  expect(reviewToOpen(WITH_REVIEW, WITH_REVIEW, null, now)).toBeNull()
  expect(reviewToOpen(RUN_70, WITH_REVIEW, 'pay-1/recap', now)).toBeNull()
  expect(reviewToOpen(null, WITH_REVIEW, null, now)?.id).toBe('pay-1')
  expect(reviewToOpen(null, WITH_REVIEW, null, now + 3 * 3600e3)).toBeNull()
  const done = { ...WITH_REVIEW, changes: { open: 0, latest: { ...REVIEW.latest!, toAck: [], acked: { by: 'Ada', at: '2026-11-21T12:00:00.000Z' } } } }
  expect(reviewToOpen(RUN_70, done, null, now)).toBeNull()
})

// ── the change review's diagrams: the pane's width, zoomed in and panned, their model opened on the page ──
const FLOWS_SVG = '/main/.grimoire/changes/pay-1/recap.flows-shop.svg'
const svgOf = async (pane: any) => String((await pane.find({ type: 'Svg' }))?.props.source ?? '')
const labels = async (pane: any) => (await pane.findAll({ type: 'Button' })).map((b: any) => b.props.label)

test('a diagram zooms in, pans, and fits again: the part that shows drawn across the pane', async ($, on) => {
  const seen = seenOf()
  world(on, WITH_REVIEW, seen)
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'grimoire-changes', args: '' } as any)
  const press = async (key: string) => { const pane = await $.ui.mount({ ...REVIEW_PANE, surface: 'desktop' }); await pane.press({ key }); await pane.unmount() }
  const look = async () => { const pane = await $.ui.mount({ ...REVIEW_PANE, surface: 'desktop' }); const out = { svg: await svgOf(pane), buttons: await labels(pane), zoom: (await pane.find({ type: 'Text', text: /^×/ }))?.text ?? null }; await pane.unmount(); return out }
  const whole = await look()
  expect(whole.svg).toContain('viewBox="0 0 10 10"')
  expect(whole.buttons.slice(0, 2)).toEqual(['Zoom in', 'Open the user flows'])
  await press('zoom-in-0')
  const z15 = await look()
  expect(z15.svg).toMatch(/^<svg viewBox="1\.6667 1\.6667 6\.6667 6\.6667" height="10" width="10" xmlns=/)
  expect(z15.zoom).toBe('×1.5')
  expect(z15.buttons.slice(0, 8)).toEqual(['Zoom in', 'Zoom out', 'Fit', '←', '→', '↑', '↓', 'Open the user flows'])
  await press('zoom-in-0')
  await press('pan-left-0')
  const left = await look()
  expect(left.svg).toContain('viewBox="0 2.5 5 5"')
  expect(left.buttons).not.toContain('←') // at the drawing's left edge
  await press('fit-0')
  const back = await look()
  expect(back.svg).toBe(whole.svg)
  expect(back.zoom).toBe(null)
  expect(back.buttons).not.toContain('Fit')
})

test('a diagram\'s model opens on its tab of the page; an older grimoire opens the page itself', async ($, on) => {
  const seen = seenOf()
  let hasOpen = true
  world(on, WITH_REVIEW, seen, {
    other: (argv) => {
      if (!String(argv[1]).endsWith('change-review.mjs')) return null
      if (!hasOpen) return { exitCode: 2, stdout: '', stderr: 'usage: change-review.mjs before|recap|ack|list --root <project> …\n' }
      return { exitCode: 0, stdout: 'opened /proj/.grimoire/changes/pay-1/recap.flows.html\n', stderr: '' }
    },
  })
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'grimoire-changes', args: '' } as any)
  // the terminal draws no Svg: no zoom, and each diagram's model still opens
  const pane = await $.ui.mount({ ...REVIEW_PANE, surface: 'terminal' })
  expect((await labels(pane)).slice(0, 2)).toEqual(['Open the user flows', 'Open the data model'])
  await pane.press({ key: 'open-0' })
  expect(seen.argv.at(-1)).toEqual(['node', '/opt/grimoire/scripts/change-review.mjs', 'open', '--root', '/main', '--id', 'pay-1', '--kind', 'recap', '--tab', 'flows'])
  await pane.press({ key: 'open-1' })
  expect(seen.argv.at(-1)?.slice(-2)).toEqual(['--tab', 'data'])
  await pane.unmount()
  hasOpen = false
  const old = await $.ui.mount({ ...REVIEW_PANE, surface: 'terminal' })
  await old.press({ key: 'open-0' })
  expect(seen.argv.at(-1)).toEqual(['open', '/proj/.grimoire/changes/pay-1/recap.html'])
  await old.unmount()
  const said = await $.ui.mount({ ...REVIEW_PANE, surface: 'terminal' })
  expect((await said.find({ type: 'Text', text: /^opened \/proj\/\.grimoire\/changes\/pay-1\/recap\.html$/ }))).toBeTruthy()
  await said.unmount()
})

test('the plain functions: a drawing\'s box, a view\'s steps, the part that shows', async () => {
  expect(svgBox('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2650 1338" width="2650" height="1338">')).toEqual({ x: 0, y: 0, w: 2650, h: 1338 })
  expect(svgBox('<svg width="628px" height="736">')).toEqual({ x: 0, y: 0, w: 628, h: 736 })
  // a share of the page or another unit is no box: the drawing is shown as it came
  expect(svgBox('<svg width="100%" height="736">')).toBe(null)
  expect(svgBox('<svg width="600pt" height="400pt">')).toBe(null)
  expect(zoomedSvg('<svg width="100%" height="50%"><rect/></svg>', { zoom: 2, cx: 0.5, cy: 0.5 })).toBe(null)
  // a small box keeps its precision: 1 by 1 at ×6
  expect(zoomedSvg('<svg viewBox="0 0 1 1"><rect/></svg>', { zoom: 6, cx: 0.5, cy: 0.5 })).toContain('viewBox="0.4167 0.4167 0.1667 0.1667"')
  expect(svgBox('<svg viewBox="0 0 0 10">')).toBe(null)
  expect(svgBox('<g/>')).toBe(null)
  // a zoom step keeps the centre; the last step stays; out to 1 is all of it
  let v = FIT
  for (const z of [1.5, 2, 3, 4, 6, 6]) { v = stepView(v, 'in'); expect(v.zoom).toBe(z) }
  expect(stepView(stepView(stepView(FIT, 'in'), 'right'), 'out')).toEqual(FIT)
  // a pan moves half of what shows, and never past the drawing's edge
  const two = stepView(FIT, 'in')
  const twice = stepView(two, 'in')
  expect(stepView(twice, 'right')).toEqual({ zoom: 2, cx: 0.75, cy: 0.5 })
  expect(stepView(stepView(twice, 'right'), 'right')).toEqual({ zoom: 2, cx: 0.75, cy: 0.5 })
  expect(canMove(FIT)).toEqual({ left: false, right: false, up: false, down: false })
  expect(canMove({ zoom: 2, cx: 0.75, cy: 0.5 })).toEqual({ left: true, right: false, up: true, down: true })
  // the part that shows: a root whose label holds a `>` is read whole, and a `$` in it stays as written
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" aria-label="a > b $&" viewBox="0 0 200 100" width="200" height="100"><rect/></svg>'
  expect(zoomedSvg(svg, FIT)).toBe(svg)
  expect(zoomedSvg(svg, { zoom: 2, cx: 0.5, cy: 0.5 })).toBe('<svg viewBox="50 25 100 50" xmlns="http://www.w3.org/2000/svg" aria-label="a > b $&" width="200" height="100"><rect/></svg>')
  expect(zoomedSvg('<svg><rect/></svg>', { zoom: 2, cx: 0.5, cy: 0.5 })).toBe(null)
})
