// grimoire · tests for scripts/done.mjs: is the feature a run was built for really done? Every run here is
// a small folder the test writes, of an invented shop, and the script runs in this process: the whole
// file takes about a second.
//   Run:  node scripts/done.test.mjs
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { HUMAN_LABEL, deltaItems, doneVerdict, evidenceFault, leftoversOf, main, specItems } from './done.mjs'
import { designHash } from './design.mjs'

const TMP = realpathSync(mkdtempSync(join(tmpdir(), 'grimoire-done-test-')))
after(() => rmSync(TMP, { recursive: true, force: true }))
let n = 0
const put = (file, value) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)) }
/** main() with what it printed. */
function call(...argv) {
  const out = [], err = []
  const [log, error] = [console.log, console.error]
  console.log = (s) => out.push(s)
  console.error = (s) => err.push(s)
  try { return { code: main(argv), out: out.join('\n'), err: err.join('\n') } } finally { console.log = log; console.error = error }
}

const SPEC = `<!-- grimoire:prototype 2026-01-02-gift-cards a -->
# Gift cards

## Problem
- People ask for one.

## Goals
- A shopper buys a gift card.

## Non-goals
- Physical cards.

## Decisions
| | Decision | Rejected |
| --- | --- | --- |
| D1 | A card has a code | A link |

## Vertical slices
1. Buy one.

## Edge cases
- The payment is declined.
`
const ITEMS = ['goal-1', 'D1', 'slice-1', 'edge-1']
const yes = (id) => ({ id, verdict: 'done', evidence: ['src/cards.ts:2'] })
const RESULT = { inputs: { specPath: 'docs/specs/gift-cards-design.md', planPath: 'p.md', project: 'SHOP-1' }, done: [{ id: 'SHOP-2', repo: 'shop', impl: { status: 'DONE' } }], needsAttention: [], blocked: [], deferred: [], advisoryNotes: [], followUps: [], ungatedRepos: [], contract: null, halt: null, prs: [{ repo: 'shop', pr: 'https://github.com/acme/shop/pull/9' }] }
const ISSUE = (id, more = {}) => ({ id, title: `Issue ${id}`, state: 'done', labels: [], blocks: [], ...more })

/**
 * A run folder in a project: `result`, `landed`, the issues, the judge's answers. `batch(next)` writes a
 * further batch over it, as a relaunch does, with the two files read after it.
 */
function project({ result = {}, landed = [{ id: 'SHOP-2', repo: 'shop' }], issues = [ISSUE('SHOP-2')], judged = {}, spec = SPEC } = {}) {
  const root = join(TMP, `p${n++}`)
  const run = join(root, '.grimoire/runs/r1')
  put(join(root, 'docs/specs/gift-cards-design.md'), spec)
  put(join(root, 'src/cards.ts'), 'export const a = 1\nexport const card = () => a\n')
  let state = { result, landed, issues, judged }
  const write = (more = {}) => {
    state = { ...state, ...more }
    put(join(run, 'result.json'), { ...RESULT, ...state.result })
    put(join(run, 'landed.jsonl'), state.landed.map((l) => `${JSON.stringify(l)}\n`).join(''))
    const past = new Date(Date.now() - 60000)
    for (const f of ['result.json', 'landed.jsonl']) utimesSync(join(run, f), past, past)
    put(join(run, 'done/issues.json'), state.issues)
    put(join(run, 'done/judged.json'), { spec: ITEMS.map(yes), leftovers: [], found: [], ...state.judged })
  }
  write()
  const at = ['--run', run, '--root', root]
  return { root, run, write, items: (...more) => JSON.parse(call('items', ...at, ...more).out), filed: (key, id) => call('filed', ...at, key, id), check: (...more) => ({ ...call('check', ...at, ...more), done: existsSync(join(run, 'done/done.json')) ? JSON.parse(readFileSync(join(run, 'done/done.json'), 'utf8')) : null }) }
}
const keys = (r) => r.done.open.map((o) => o.key)
const only = (r, key) => { assert.deepEqual(keys(r), [key]); return r.done.open[0].text }

test('done: every issue closed, every line of the spec proved, nothing left', () => {
  const p = project()
  const r = p.check()
  assert.equal(r.code, 0, r.err || r.out)
  assert.equal(r.done.verdict, 'done')
  assert.match(r.out, /^done: yes\. 1 issues, 4 lines of the spec, after batch 1$/)
  assert.deepEqual(doneVerdict(p.run), { ok: true, why: null })
})

test('an issue nobody built keeps it open, and so does one the run left', () => {
  assert.match(only(project({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-9', { state: 'open', title: 'Paid screen' })] }).check(), 'issue-shop-9'), /SHOP-9 Paid screen: not built/)
  const left = { needsAttention: [{ id: 'SHOP-3', repo: 'shop', status: 'FAILED' }], blocked: [{ id: 'SHOP-4', repo: 'shop', dependsOn: ['SHOP-3'] }], deferred: [{ id: 'SHOP-5', repo: 'shop', reason: 'needs the store' }] }
  const r = project({ result: left, issues: ['SHOP-2', 'SHOP-3', 'SHOP-4', 'SHOP-5'].map((id, i) => ISSUE(id, i ? { state: 'open' } : {})) }).check()
  assert.equal(r.code, 1)
  assert.deepEqual(r.done.open.map((o) => o.text.split(': ').slice(1).join(': ')), ['its last attempt did not land (FAILED)', 'it never ran: it waits for SHOP-3', 'the run put it off: needs the store'])
  // closed by hand since: no longer open
  assert.equal(project({ result: { needsAttention: left.needsAttention }, issues: [ISSUE('SHOP-2'), ISSUE('SHOP-3')] }).check().code, 0)
})

test('an issue that landed in a ready pull request only waits for its merge: that holds nothing', () => {
  const issues = [ISSUE('SHOP-2', { state: 'open' })]
  const r = project({ issues }).check()
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(r.done.waiting, ['SHOP-2'])
  // a draft, an ungated repository: not built yet
  assert.match(only(project({ issues, result: { prs: [] } }).check(), 'issue-shop-2'), /no ready pull request of shop carries it/)
  assert.deepEqual(keys(project({ issues, result: { ungatedRepos: ['shop'], ungatedReasons: { shop: 'the push failed' } } }).check()), ['issue-shop-2', 'ungated-shop'])
})

test('a halt, a lost repair and a broken contract keep it open', () => {
  const r = project({ result: { halt: { reason: 'the signing agent is locked' }, needsAttention: [{ id: 'shop:gate', status: 'GATE_FAILED' }], contract: { verdict: 'FAIL', summary: 'the app reads a field the API dropped' } } }).check()
  assert.deepEqual(keys(r), ['halt', 'task-shop:gate', 'contract'])
})

test('a line of the spec is done only with a path:line that exists', () => {
  const judge = (answer) => project({ judged: { spec: [...ITEMS.slice(0, 3).map(yes), ...(answer ? [{ id: 'edge-1', ...answer }] : [])] } }).check()
  assert.match(only(judge(null), 'spec-edge-1'), /The payment is declined\.: the judge did not answer it/)
  assert.match(only(judge({ verdict: 'open', why: 'no message is shown' }), 'spec-edge-1'), /no message is shown/)
  assert.match(only(judge({ verdict: 'done' }), 'spec-edge-1'), /gives no path:line/)
  assert.match(only(judge({ verdict: 'done', evidence: ['src/gone.ts:1'] }), 'spec-edge-1'), /src\/gone\.ts does not exist/)
  assert.match(only(judge({ verdict: 'done', evidence: ['src/cards.ts:2', 'src/cards.ts:40'] }), 'spec-edge-1'), /has 3 lines, not 40/)
  assert.match(only(judge({ verdict: 'fine', evidence: ['src/cards.ts:2'] }), 'spec-edge-1'), /"fine" is not a verdict/)
  assert.match(only(judge({ verdict: 'dropped', evidence: ['docs/specs/gift-cards-design.md:3'] }), 'spec-edge-1'), /dropped, with no reason/)
  assert.equal(judge({ verdict: 'dropped', evidence: ['docs/specs/gift-cards-design.md:3'], why: 'the owner took it out on 3 January' }).code, 0)
})

test('the evidence is read in the checkout the judge read', () => {
  const p = project({ judged: { spec: ITEMS.map((id) => ({ id, verdict: 'done', evidence: ['src/new.ts:1-2'] })) } })
  assert.equal(p.check().code, 1)
  const lane = join(p.root, '.worktrees/judge')
  put(join(lane, 'src/new.ts'), 'one\ntwo\n')
  assert.equal(p.check('--code', '.worktrees/judge').code, 0)
  assert.equal(evidenceFault('src/new.ts', [lane]), '"src/new.ts" is not a path:line')
})

test('a person’s test stays open in its own issue, and nowhere else', () => {
  const spec = [...ITEMS.slice(0, 3).map(yes), { id: 'edge-1', verdict: 'human', issue: '#7' }]
  const test7 = ISSUE('#7', { state: 'open', title: 'Buy a card on a phone', labels: [HUMAN_LABEL] })
  const ok = project({ issues: [ISSUE('SHOP-2'), test7], judged: { spec } }).check()
  assert.equal(ok.code, 0, ok.out)
  assert.deepEqual(ok.done.human, [{ id: '#7', title: 'Buy a card on a phone' }])
  assert.match(ok.out, /a person tests: #7 Buy a card on a phone/)
  // in an issue of the loop, or in none
  assert.deepEqual(keys(project({ issues: [ISSUE('SHOP-2'), { ...test7, labels: [] }], judged: { spec } }).check()), ['issue-7', 'spec-edge-1'])
  assert.match(only(project({ judged: { spec } }).check(), 'spec-edge-1'), /no grimoire:human-test issue holds it/)
  // and it holds nobody up
  const next = ISSUE('SHOP-8', { state: 'open' })
  assert.deepEqual(keys(project({ issues: [ISSUE('SHOP-2'), next, { ...test7, blocks: ['SHOP-8'] }], judged: { spec } }).check()), ['issue-shop-8', 'blocks-7'])
})

test('what the review noted stays open until its issue is built, or the judge closes it', () => {
  const p = project({ result: { advisoryNotes: [{ task: 'SHOP-2', repo: 'shop', severity: 'minor', where: 'src/cards.ts:1', issue: 'the code is logged' }, { repo: 'shop', where: 'x', issue: 'a harness finding', harness: true }], followUps: [{ task: 'SHOP-2', repo: 'shop', severity: 'minor', where: 'src/pay.ts:9', issue: 'no retry' }], done: [{ id: 'SHOP-2', repo: 'shop', impl: { concerns: 'A refund is not handled.' } }] } })
  const left = p.items().leftovers
  assert.deepEqual(left.map((l) => [l.kind, l.text]), [['note', 'the code is logged'], ['followup', 'no retry'], ['concern', 'A refund is not handled.']])
  const [note, followup, concern] = left.map((l) => l.key)
  assert.deepEqual(keys(p.check()), [note, followup, concern])
  // filed: open while the issue is, closed with it
  assert.equal(p.filed(note, 'SHOP-10').code, 0)
  p.write({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-10', { state: 'open' })], judged: { leftovers: [{ key: followup, verdict: 'done', evidence: ['src/cards.ts:1'] }, { key: concern, verdict: 'dropped', why: 'the spec leaves refunds to support, as today' }] } })
  const mid = p.check()
  assert.deepEqual(keys(mid), ['issue-shop-10', note])
  assert.equal(mid.done.open[1].issue, 'SHOP-10')
  p.write({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-10')] })
  assert.equal(p.check().code, 0)
  // a claim with nothing behind it closes nothing
  p.write({ judged: { leftovers: [{ key: followup, verdict: 'done' }, { key: concern, verdict: 'dropped', why: 'n/a' }] } })
  assert.deepEqual(keys(p.check()), [followup, concern])
  assert.equal(p.filed('note-nothing', 'SHOP-11').code, 2)
})

test('a check only a person can make, found by the build, needs its issue', () => {
  const p = project({ result: { humanChecks: [{ task: 'SHOP-2', repo: 'shop', check: 'Pay with a real card' }] } })
  const [l] = leftoversOf({ humanChecks: [{ task: 'SHOP-2', repo: 'shop', check: 'Pay with a real card' }] })
  assert.match(only(p.check(), l.key), /only a person can check it/)
  assert.deepEqual(p.items().leftovers, [], 'no judge settles it')
  p.filed(l.key, '7')
  p.write({ issues: [ISSUE('SHOP-2'), ISSUE('7', { state: 'open', labels: [HUMAN_LABEL] })] })
  assert.equal(p.check().code, 0)
})

test('an edge case the judge found becomes work, and a later batch cannot forget it', () => {
  const p = project({ judged: { found: [{ title: 'No screen says the card is paid', where: 'src/cards.ts:2', why: 'the shopper sees the form again' }] } })
  const [key] = keys(p.check())
  assert.match(key, /^found-/)
  p.write({ result: { waves: 2 }, judged: {} })
  assert.deepEqual(keys(p.check()), [key], 'the next judge did not name it again')
  p.filed(key, 'SHOP-12')
  p.write({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-12')] })
  assert.equal(p.check().code, 0)
})

test('the same note in two batches is one point, and one of the first batch is still known in the second', () => {
  const note = { task: 'SHOP-2', repo: 'shop', severity: 'minor', where: 'src/cards.ts:1', issue: 'the code is logged' }
  const p = project({ result: { advisoryNotes: [note] } })
  const [key] = keys(p.check())
  p.write({ result: { waves: 2, advisoryNotes: [{ ...note, issue: 'The code  is logged' }] } })
  assert.deepEqual(keys(p.check()), [key])
  p.write({ result: { waves: 3 } })
  assert.deepEqual(keys(p.check()), [key])
})

test('a point that survives two batches is stuck; when only those are left, the owner is asked', () => {
  const issues = [ISSUE('SHOP-2'), ISSUE('SHOP-3', { state: 'open' })]
  const p = project({ issues })
  assert.equal(p.check().code, 1)
  assert.equal(p.check().code, 1, 'the same batch checked twice is one batch')
  p.write({ result: { waves: 2 } })
  assert.equal(p.check().code, 1)
  p.write({ result: { waves: 3 } })
  const r = p.check()
  assert.equal(r.code, 3)
  assert.equal(r.done.verdict, 'stuck')
  assert.match(r.out, /ask the owner\n {2}✗ \[issue-shop-3\] STUCK/)
  // something new beside it: still work to do
  p.write({ issues: [...issues, ISSUE('SHOP-4', { state: 'open' })] })
  assert.equal(p.check().code, 1)
})

test('from the fourth batch, a new minor note or edge case is reported and holds nothing; a major one does', () => {
  const p = project()
  for (const waves of [1, 2, 3]) { p.write({ result: { waves } }); assert.equal(p.check().code, 0) }
  const note = (severity, issue) => ({ task: 'SHOP-2', repo: 'shop', severity, where: 'src/cards.ts:1', issue })
  p.write({ result: { waves: 4, advisoryNotes: [note('minor', 'a name could be clearer')] }, judged: { found: [{ title: 'Nothing on a watch', why: 'it is small' }] } })
  const r = p.check()
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(r.done.later.map((l) => l.text.replace(/ \(SHOP-2\)$/, '')), ['src/cards.ts:1: a name could be clearer', 'Nothing on a watch: it is small'])
  p.write({ result: { waves: 5, advisoryNotes: [note('major', 'the code is guessable')] } })
  assert.equal(p.check().code, 1)
})

// ── the designed screens ──
const design = (p, boards) => {
  const folder = join(p.root, 'docs/specs/gift-cards.design')
  put(join(folder, 'design.json'), { schema: 1, spec: null, canvas: null, assets: {}, boards })
  put(join(folder, 'Main.dc.html'), '<x-dc></x-dc>\n')
  return folder
}
const matched = (p, folder, boards) => put(join(p.run, 'done/screens/match.json'), { schema: 1, design: designHash(folder), boards: boards.map((b) => ({ built: { at: new Date().toISOString() }, regions: [], ignored: [], ...b })) })

test('a design beside the spec is compared, screen by screen, or there is no verdict', () => {
  const p = project()
  const folder = design(p, { 'Today.dc.html': { role: 'today' }, 'Main.dc.html': { role: 'changed' }, 'Paid.dc.html': { role: 'new' } })
  const none = p.check()
  assert.equal(none.code, 2)
  assert.match(none.err, /the built screens were not compared with the design: run design\.mjs match/)
  matched(p, folder, [{ file: 'Main.dc.html', verdict: 'differs', why: '1 region differs', regions: [{ x: 20, y: 60, w: 48, h: 48, pixels: 2304 }], picture: '/out/Main.match.png' }])
  const r = p.check()
  assert.deepEqual(r.done.open.map((o) => [o.key, o.text]), [['screen-Main.dc.html', 'Main.dc.html: differs: 1 region differs (48×48 at 20,60), see /out/Main.match.png'], ['screen-Paid.dc.html', 'Paid.dc.html: it was not compared']])
  matched(p, folder, [{ file: 'Main.dc.html', verdict: 'match', ignored: [{ x: 0, y: 0, w: 200, h: 90, why: 'a map' }] }, { file: 'Paid.dc.html', verdict: 'match' }])
  const ok = p.check()
  assert.equal(ok.code, 0, ok.out)
  assert.match(ok.out, /2 designed screens[\s\S]*not compared: Main\.dc\.html, 200×90 at 0,0: a map/)
})

test('a comparison of another design, or of the app before the last landing, proves nothing', () => {
  const p = project()
  const folder = design(p, { 'Main.dc.html': { role: 'changed' } })
  matched(p, folder, [{ file: 'Main.dc.html', verdict: 'match', built: { at: new Date(Date.now() - 3600000).toISOString() } }])
  assert.match(only(p.check(), 'screen-Main.dc.html'), /taken before the last landing/)
  matched(p, folder, [{ file: 'Main.dc.html', verdict: 'match', built: { at: null } }])
  assert.equal(p.check().code, 1)
  matched(p, folder, [{ file: 'Main.dc.html', verdict: 'match' }])
  put(join(folder, 'Main.dc.html'), '<x-dc><p>Paid</p></x-dc>\n')
  assert.match(p.check().err, /the design changed since/)
})

test('the design the run was launched with is the one compared, and one that is gone is said', () => {
  const p = project({ result: { inputs: { ...RESULT.inputs, designPath: 'docs/prototypes/x/a.design' } } })
  assert.match(p.check().err, /no design folder at .*a\.design/)
})

// ── what it cannot say ──
test('it never says done on a guess: a missing, old or foreign file is exit 2', () => {
  const p = project()
  rmSync(join(p.run, 'done/issues.json'))
  assert.match(p.check().err, /the project's issues is missing/)
  for (const [f, re] of [['issues', /list the project's issues again/], ['judged', /send the judge again/]]) {
    p.write()
    utimesSync(join(p.run, `done/${f}.json`), new Date(0), new Date(0))
    const r = p.check()
    assert.equal(r.code, 2)
    assert.match(r.err, re)
  }
  p.write({ issues: [] })
  assert.match(p.check().err, /lists no issue/)
  p.write({ issues: [{ id: 'SHOP-2', state: 'Done', labels: [] }] })
  assert.match(p.check().err, /a state \(open, done or canceled\)/)
  for (const result of [{ preview: true }, { error: 'parse_failed' }]) assert.equal(project({ result }).check().code, 2)
  assert.equal(project({ spec: '# Gift cards\n' }).check().code, 2)
  for (const args of [[], ['check'], ['check', '--run'], ['check', '--run', p.run, '--fast'], ['nothing', '--run', p.run]]) assert.equal(call(...args).code, 2, args.join(' '))
})

test('what video out asks: a check, its answer, and nothing landed since', () => {
  const p = project({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-3', { state: 'open' })] })
  assert.deepEqual(doneVerdict(p.run), { ok: false, why: 'nothing has checked that the feature is done' })
  p.check()
  assert.match(doneVerdict(p.run).why, /^1 point is open: SHOP-3/)
  p.write({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-3')] })
  p.check()
  assert.equal(doneVerdict(p.run).ok, true)
  p.write({ landed: [{ id: 'SHOP-2', repo: 'shop' }, { id: 'SHOP-3', repo: 'shop' }] })
  assert.deepEqual(doneVerdict(p.run), { ok: false, why: 'the run went on since the last check' })
})

// ── the spec's lines ──
test('the spec’s lines, however it is written, and never what it leaves out', () => {
  const ids = (md) => specItems(md).map((i) => i.id)
  assert.deepEqual(specItems(SPEC).map((i) => [i.id, i.text]), [['goal-1', 'A shopper buys a gift card.'], ['D1', 'D1 · A card has a code · A link'], ['slice-1', 'Buy one.'], ['edge-1', 'The payment is declined.']])
  // decisions as paragraphs that open on their id, and as headings; slices with what is nested in them
  assert.deepEqual(specItems('# T\n## 3. Decisions\n**D1. A code.** It is short.\n- Rejected: a link.\n\n**D2. A date.**\n\n## 6. Vertical slices (smallest first)\n1. **S1, buy.**\n   - the form\n2. Send.\n').map((i) => [i.id, i.text]), [['D1', '**D1. A code.** It is short. - Rejected: a link.'], ['D2', '**D2. A date.**'], ['S1', '**S1, buy.** the form'], ['slice-1', 'Send.']])
  assert.deepEqual(ids('# T\n## Decisions\n### D1: a code\nShort.\n### D2: a date\n- one year\n'), ['D1', 'D2'])
  // goals in prose, beside what is not one
  assert.deepEqual(specItems('# T\n## 2. Goals and non-goals\n**Goals:** a shopper buys one.\n\n**Non-goals:** plastic cards.\n').map((i) => i.text), ['**Goals:** a shopper buys one.'])
  // a spec with none of the usual sections is read whole, but for what promises nothing
  assert.deepEqual(specItems('# T\n## Buying\n- A form.\n## Background\n- History.\n## Sending\n| | What |\n| --- | --- |\n| 1 | An email |\n').map((i) => i.text), ['A form.', '1 · An email'])
  // code, comments, and the same id twice
  assert.deepEqual(ids('# T\n## Goals\n```\n- not this\n```\n<!-- - nor\n- this -->\n- D1 here\n## Decisions\n- D1 there\n'), ['D1', 'D1-2'])
})

test('the delta’s planned changes and an earlier spec are judged too', () => {
  const delta = { schema: 1, data: [{ id: 'C1', op: 'add', target: 'shop:db/cards', why: 'D1' }, { id: 'U1', op: 'add', target: 'x', origin: 'unplanned' }], architecture: [], flows: [{ id: 'F1', op: 'add', target: 'state:paid' }], reach: [{ id: 'R1', target: 'file:x' }] }
  assert.deepEqual(deltaItems(delta).map((i) => [i.id, i.text]), [['delta-C1', 'add shop:db/cards: D1'], ['delta-F1', 'add state:paid']])
  const p = project()
  put(join(p.root, 'docs/specs/gift-cards.delta.json'), delta)
  put(join(p.root, 'docs/specs/shop-design.md'), '# Shop\n## Goals\n- A card can be given back.\n')
  assert.deepEqual(p.items('--also', 'docs/specs/shop-design.md').items.map((i) => i.id), [...ITEMS, 'delta-C1', 'delta-F1', 'shop/goal-1'])
  assert.deepEqual(keys(p.check()), ['spec-delta-C1', 'spec-delta-F1', 'spec-shop/goal-1'], 'and the check keeps them')
})
