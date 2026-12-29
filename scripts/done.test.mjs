// grimoire · tests for scripts/done.mjs: is the feature a run was built for really done? Every run here is
// a small folder the test writes, of an invented shop, and the script runs in this process: the whole
// file takes about a second.
//   Run:  node scripts/done.test.mjs
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { HUMAN_LABEL, batchOf, deltaItems, doneVerdict, evidenceFault, factoryRun, leftoversOf, main, readSpec, specItems } from './done.mjs'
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
 * further batch over it, as a relaunch does, with the files read after it.
 */
function project({ result = {}, landed = [{ id: 'SHOP-2', repo: 'shop' }], issues = [ISSUE('SHOP-2')], judged = {}, spec = SPEC, files = {} } = {}) {
  const root = join(TMP, `p${n++}`)
  const run = join(root, '.grimoire/runs/r1')
  put(join(root, 'docs/specs/gift-cards-design.md'), spec)
  put(join(root, 'src/cards.ts'), 'export const a = 1\nexport const card = () => a\n')
  for (const [path, value] of Object.entries(files)) put(join(root, path), value)
  const at = ['--run', run, '--root', root]
  let state = { result, landed, issues, judged, prs: {} }
  let past = new Date(Date.now() - 60000)
  const write = (more = {}, { again = false } = {}) => {
    state = { ...state, ...more }
    put(join(run, 'result.json'), { ...RESULT, ...state.result })
    put(join(run, 'landed.jsonl'), state.landed.map((l) => `${JSON.stringify(l)}\n`).join(''))
    if (again) past = new Date(past.getTime() + 1000) // another launch, whatever it returned
    for (const f of ['result.json', 'landed.jsonl']) utimesSync(join(run, f), past, past)
    put(join(run, 'done/issues.json'), state.issues)
    // the judge copies the `of` items printed
    const asked = call('items', ...at)
    const ready = asked.code === 0 ? JSON.parse(asked.out).prs : []
    put(join(run, 'done/prs.json'), Array.isArray(state.prs) ? state.prs : ready.map((p) => ({ ...p, state: 'open', checks: 'passed', ...state.prs })))
    put(join(run, 'done/judged.json'), { of: asked.code === 0 ? JSON.parse(asked.out).of : null, spec: ITEMS.map(yes), leftovers: [], found: [], ...state.judged })
  }
  write()
  return { root, run, write, items: (...more) => JSON.parse(call('items', ...at, ...more).out), filed: (key, id) => call('filed', ...at, key, id), check: (...more) => ({ ...call('check', ...at, ...more), done: existsSync(join(run, 'done/done.json')) ? JSON.parse(readFileSync(join(run, 'done/done.json'), 'utf8')) : null }) }
}
const keys = (r) => r.done.open.map((o) => o.key)
const only = (r, key) => { assert.deepEqual(keys(r), [key]); return r.done.open[0].text }
const nexts = (r) => r.done.open.map((o) => [o.key, o.next])

test('done: every issue closed, every line of the spec proved, nothing left', () => {
  const p = project()
  const r = p.check()
  assert.equal(r.code, 0, r.err || r.out)
  assert.equal(r.done.verdict, 'done')
  assert.match(r.out, /^done: yes\. 1 issues, 4 lines of the spec, after batch 1\n {2}· sections read as nothing to build: Problem · Non-goals$/)
  assert.deepEqual(doneVerdict(p.run, p.root), { ok: true, why: null })
})

test('an issue nobody built keeps it open, and so does one the run left', () => {
  assert.match(only(project({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-9', { state: 'open', title: 'Paid screen' })] }).check(), 'issue-shop-9'), /SHOP-9 Paid screen: not built: no batch has taken it yet/)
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

test('a pull request holds what had landed when it was made ready, and nothing that landed after', () => {
  const SHOP = (id) => ({ id, repo: 'shop' })
  const p = project({ issues: [ISSUE('SHOP-2', { state: 'open' }), ISSUE('SHOP-3', { state: 'open' })] })
  assert.deepEqual(keys(p.check()), ['issue-shop-3'])
  // the second batch lands the other one, and halts before that repository's gate
  const halt = { reason: 'the machine went to sleep', kind: 'environment' }
  p.write({ result: { done: [SHOP('SHOP-3')], prs: [], ungatedRepos: ['shop'], halt }, landed: [SHOP('SHOP-2'), SHOP('SHOP-3')] })
  assert.deepEqual(keys(p.check()), ['issue-shop-3', 'halt', 'ungated-shop'])
  // the third finds nothing left to build
  const third = (ids) => ({ inputs: RESULT.inputs, done: [], prs: [], ungatedRepos: [], resumedLanded: [SHOP('SHOP-2'), SHOP('SHOP-3')], shippedBefore: [{ repo: 'shop', pr: 'https://github.com/acme/shop/pull/9', ids }] })
  p.write({ result: third(['SHOP-2']) })
  const r = p.check()
  assert.match(only(r, 'issue-shop-3'), /it landed, and no ready pull request of shop carries it/)
  assert.deepEqual(r.done.waiting, ['SHOP-2'])
  p.write({ result: third(['SHOP-2', 'SHOP-3']) })
  assert.deepEqual([p.check().code, p.check().done.waiting], [0, ['SHOP-2', 'SHOP-3']])
})

test('a ready pull request that was closed, or whose checks fail, is not built; one still checked is waited for', () => {
  const issues = [ISSUE('SHOP-2', { state: 'open' })]
  const now = (prs) => { const p = project({ issues }); p.write({ prs }); return p }
  const failed = now({ checks: 'failed', why: 'lint' })
  assert.deepEqual(nexts(failed.check()), [['checks-shop', 'file']])
  assert.match(failed.check().out, /pull\/9 fails its checks \(lint\)/)
  failed.filed('checks-shop', 'SHOP-4')
  failed.write({ issues: [...issues, ISSUE('SHOP-4', { state: 'open' })] })
  assert.deepEqual(nexts(failed.check()), [['issue-shop-4', 'build'], ['checks-shop', 'build']])
  const running = now({ checks: 'pending', why: 'e2e' }).check()
  assert.deepEqual([running.code, nexts(running)], [1, [['checks-shop', 'wait']]])
  assert.match(running.out, /No batch is needed/)
  const closed = now({ state: 'closed', checks: 'none' })
  const r = closed.check()
  assert.deepEqual([r.code, nexts(r)], [3, [['closed-shop', 'owner']]])
  assert.match(r.out, /was closed without a merge, with SHOP-2 in it/)
  closed.write({ issues: [ISSUE('SHOP-2', { state: 'canceled' })] })
  assert.equal(closed.check().code, 0, 'the owner left its work out')
  closed.write({ issues: [ISSUE('SHOP-2')] })
  assert.equal(closed.check().code, 0, 'its work went in another way')
  assert.equal(now({ state: 'merged', checks: 'failed' }).check().code, 0)
  // every one of them, read after the batch
  const none = now([])
  assert.match(none.check().err, /prs\.json leaves out https:\/\/github\.com\/acme\/shop\/pull\/9/)
  none.write({ prs: {} })
  utimesSync(join(none.run, 'done/prs.json'), new Date(0), new Date(0))
  assert.match(none.check().err, /list the run's pull requests again/)
  rmSync(join(none.run, 'done/prs.json'))
  assert.match(none.check().err, /prs\.json/)
})

test('a closed pull request whose work no listed issue holds is asked about once, then its issue says', () => {
  const invented = { id: '1.2', repo: 'shop' }
  const mixed = project({ landed: [{ id: 'SHOP-2', repo: 'shop' }, invented], issues: [ISSUE('SHOP-2', { state: 'open' })] })
  mixed.write({ prs: { state: 'closed', checks: 'none' } })
  const r = mixed.check()
  assert.match(only(r, 'closed-shop'), /with SHOP-2 in it$/)
  assert.deepEqual(r.done.waiting, [], 'it waits for no merge')
  mixed.write({ issues: [ISSUE('SHOP-2', { state: 'canceled' })] })
  assert.equal(mixed.check().code, 0, 'the task a replan invented goes with it')

  const alone = project({ landed: [invented], result: { done: [invented] }, issues: [ISSUE('SHOP-9')] })
  alone.write({ prs: { state: 'closed', checks: 'none' } })
  assert.match(only(alone.check(), 'closed-shop'), /was closed without a merge, and no issue holds its work/)
  alone.filed('closed-shop', 'SHOP-5')
  alone.write({ issues: [ISSUE('SHOP-9'), ISSUE('SHOP-5', { state: 'open' })] })
  assert.deepEqual(nexts(alone.check()), [['issue-shop-5', 'build']])
  alone.write({ issues: [ISSUE('SHOP-9'), ISSUE('SHOP-5', { state: 'canceled' })] })
  assert.equal(alone.check().code, 0)
})

test('a list of issues that leaves out one the run knows is refused: a list cut short hides work', () => {
  const result = { blocked: [{ id: 'SHOP-4', dependsOn: ['SHOP-3'] }], deferred: [{ id: 'SHOP-5', reason: 'x' }], claimedElsewhere: [{ id: 'SHOP-6', by: 'sam' }], needsAttention: [{ id: '1.2', status: 'FAILED' }, { id: 'shop:gate', status: 'GATE_FAILED' }] }
  const r = project({ result }).check()
  assert.equal(r.code, 2)
  assert.match(r.err, /leaves out SHOP-4, SHOP-5, SHOP-6, which the run knows/)
  // and one filed for a point, until the list is read again
  const p = project({ judged: { found: [{ title: 'No receipt' }] } })
  p.filed(keys(p.check())[0], '#31')
  assert.match(p.check().err, /leaves out #31/)
  // a replan's own task is in no tracker, whatever its name
  const fix = { id: 'FIX-1', repo: 'shop' }
  const replanned = project({ result: { done: [{ id: 'SHOP-2', repo: 'shop' }, fix] }, landed: [{ id: 'SHOP-2', repo: 'shop' }, fix] })
  assert.match(replanned.check().err, /leaves out FIX-1/)
  replanned.write({ result: { done: [{ id: 'SHOP-2', repo: 'shop' }, fix], invented: ['FIX-1'] } })
  assert.equal(replanned.check().code, 0)
  replanned.write({ result: { waves: 2 }, landed: [{ id: 'SHOP-2', repo: 'shop' }, { ...fix, replan: true }] })
  const later = replanned.check()
  assert.equal(later.code, 0, `a later launch knows it from what landed: ${later.err || later.out}`)
})

test('each open point says what it needs, and a batch only when one is needed', () => {
  const human = ISSUE('#7', { state: 'open', labels: [HUMAN_LABEL], blocks: ['SHOP-3'] })
  const result = {
    halt: { reason: 'the budget is spent', kind: 'budget' }, claimedElsewhere: [{ id: 'SHOP-5', by: 'sam' }],
    deferred: [{ id: 'SHOP-4', repo: 'shop', reason: 'a person accepts the terms', person: true }, { id: 'SHOP-3', repo: 'shop', reason: 'the bank has no test account' }],
    humanChecks: [{ task: 'SHOP-4', repo: 'shop', check: 'Accept the terms' }],
  }
  const r = project({ result, issues: [ISSUE('SHOP-2'), ...['SHOP-3', 'SHOP-4', 'SHOP-5'].map((id) => ISSUE(id, { state: 'open' })), human], judged: { spec: [...ITEMS.slice(0, 2).map(yes), { id: 'slice-1', verdict: 'open', why: 'no form' }] } }).check()
  assert.deepEqual(nexts(r).map(([k, n]) => [k.replace(/^human-.*/, 'human'), n]), [['issue-shop-3', 'build'], ['issue-shop-4', 'close'], ['issue-shop-5', 'owner'], ['blocks-7', 'unlink'], ['halt', 'halt'], ['spec-slice-1', 'file'], ['spec-edge-1', 'judge'], ['human', 'human']])
  assert.match(r.out, /→ the halt: [\s\S]*→ the judge slipped: send it again, once, for these\n {2}✗ \[spec-edge-1\][\s\S]*→ file an issue for each[^\n]*\n {2}✗ \[spec-slice-1\]/)
  // nothing a batch could build: it says so
  const small = project({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-3', { state: 'open', title: 'x' }), { ...human }], landed: [{ id: 'SHOP-2', repo: 'shop' }, { id: 'SHOP-3', repo: 'shop' }], judged: { spec: [...ITEMS.slice(0, 3).map(yes), { id: 'edge-1', verdict: 'human' }] } }).check()
  assert.deepEqual(nexts(small), [['spec-edge-1', 'human']])
  assert.match(small.out, /No batch is needed: do what each one says, then check again/)
  // and what someone else has started is the owner's to settle, at once
  const theirs = project({ result: { claimedElsewhere: [{ id: 'SHOP-3', by: 'sam' }] }, issues: [ISSUE('SHOP-2'), ISSUE('SHOP-3', { state: 'open' })] }).check()
  assert.deepEqual([theirs.code, nexts(theirs)], [3, [['issue-shop-3', 'owner']]])
})

test('a halt, a lost repair and a broken contract keep it open', () => {
  const r = project({ result: { halt: { reason: 'the signing agent is locked' }, needsAttention: [{ id: 'shop:gate', status: 'GATE_FAILED' }], contract: { verdict: 'FAIL', summary: 'the app reads a field the API dropped' } } }).check()
  assert.deepEqual(keys(r), ['halt', 'task-shop:gate', 'contract'])
})

test('two sides that disagree stay open until a check passes, or their issue is built', () => {
  const FAIL = { verdict: 'FAIL', summary: 'the app reads a field the API dropped' }
  const p = project({ result: { contract: FAIL } })
  assert.deepEqual(nexts(p.check()), [['contract', 'file']])
  p.write({ result: { waves: 2, contract: null } })
  assert.match(only(p.check(), 'contract'), /the app reads a field the API dropped/, 'a batch that checked nothing settles nothing')
  assert.equal(p.filed('contract', 'SHOP-8').code, 0)
  p.write({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-8', { state: 'open' })] })
  assert.deepEqual(nexts(p.check()), [['issue-shop-8', 'build'], ['contract', 'build']])
  p.write({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-8')] })
  assert.equal(p.check().code, 0)
  p.write({ result: { waves: 3, contract: FAIL } })
  assert.match(only(p.check(), 'contract'), /SHOP-8, filed for it, is built, and it is still open/)
  p.write({ result: { waves: 4, contract: { verdict: 'PASS' } } })
  assert.equal(p.check().code, 0)
  assert.equal(p.filed('contract', 'SHOP-8').code, 2, 'nothing left to file')
})

test('a line of the spec is done only with a path:line that exists', () => {
  const judge = (answer) => project({ judged: { spec: [...ITEMS.slice(0, 3).map(yes), ...(answer ? [{ id: 'edge-1', ...answer }] : [])] } }).check()
  assert.match(only(judge(null), 'spec-edge-1'), /The payment is declined\.: the judge did not answer it/)
  assert.match(only(judge({ verdict: 'open', why: 'no message is shown' }), 'spec-edge-1'), /no message is shown/)
  assert.match(only(judge({ verdict: 'done' }), 'spec-edge-1'), /gives no path:line/)
  assert.match(only(judge({ verdict: 'done', evidence: ['src/gone.ts:1'] }), 'spec-edge-1'), /src\/gone\.ts does not exist/)
  assert.match(only(judge({ verdict: 'done', evidence: ['src/cards.ts:2', 'src/cards.ts:40'] }), 'spec-edge-1'), /has 2 lines, not 40/)
  assert.match(only(judge({ verdict: 'fine', evidence: ['src/cards.ts:2'] }), 'spec-edge-1'), /"fine" is not a verdict/)
  assert.match(only(judge({ verdict: 'dropped', evidence: ['docs/specs/gift-cards-design.md:3'] }), 'spec-edge-1'), /dropped, with no reason/)
  assert.equal(judge({ verdict: 'dropped', evidence: ['docs/specs/gift-cards-design.md:3'], why: 'the owner took it out on 3 January' }).code, 0)
  // the spec says what to build, the run's files what was said of it: neither is the code
  assert.match(only(judge({ verdict: 'done', evidence: ['docs/specs/gift-cards-design.md:22'] }), 'spec-edge-1'), /says what to build, not that it is built/)
  assert.match(only(judge({ verdict: 'done', evidence: ['.grimoire/runs/r1/result.json:1'] }), 'spec-edge-1'), /says what to build/)
})

test('what a spec says beside its points may promise nothing: the judge says so, with why, and it is shown', () => {
  const spec = SPEC.replace('- The payment is declined.', 'Most of these were found by hand.\n\n- The payment is declined.').replace('## Edge cases', '## Rollout\n- Behind a flag first.\n\n## Edge cases')
  const loose = (verdicts) => project({ spec, judged: { spec: [...ITEMS.map(yes), ...verdicts] } }).check()
  assert.deepEqual(readSpec(spec).items.filter((i) => i.loose).map((i) => i.id), ['item-1', 'edge-p-1'])
  const nothing = (id, why = 'it says where they come from') => ({ id, verdict: 'nothing', why })
  const ok = loose([yes('item-1'), nothing('edge-p-1')])
  assert.equal(ok.code, 0, ok.out)
  assert.match(ok.out, /said to promise nothing: edge-p-1 Most of these were found by hand\.: it says where they come from/)
  assert.match(only(loose([yes('item-1'), nothing('edge-p-1', '-')]), 'spec-edge-p-1'), /with no reason/)
  assert.match(only(project({ judged: { spec: [...ITEMS.slice(0, 3).map(yes), nothing('edge-1')] } }).check(), 'spec-edge-1'), /one of the spec's own points/)
})

test('the evidence is read in the checkout the judge read', () => {
  const p = project({ judged: { spec: ITEMS.map((id) => ({ id, verdict: 'done', evidence: ['src/new.ts:1-2'] })) } })
  assert.equal(p.check().code, 1)
  const lane = join(p.root, '.worktrees/judge')
  put(join(lane, 'src/new.ts'), 'one\ntwo\n')
  assert.equal(p.check('--code', '.worktrees/judge').code, 0)
  assert.equal(evidenceFault('src/new.ts', [lane]), '"src/new.ts" is not a path:line')
  // in whichever checkout holds that line, and never outside them
  assert.equal(evidenceFault(['src/new.ts:2', 'src/cards.ts:2'], [lane, p.root]), null)
  put(join(lane, 'src/cards.ts'), 'one\n')
  assert.equal(evidenceFault('src/cards.ts:2', [lane, p.root]), null)
  assert.match(evidenceFault('src/cards.ts:2', [lane]), /has 1 lines, not 2/)
  put(join(p.root, '../beside.ts'), 'one\n')
  symlinkSync(join(p.root, '../beside.ts'), join(p.root, 'link.ts'))
  for (const out of ['../beside.ts:1', `${join(p.root, '../beside.ts')}:1`, 'link.ts:1', '/etc/hosts:1']) assert.match(evidenceFault(out, [p.root]), /does not exist in a checkout given/, out)
  assert.equal(evidenceFault(`${join(p.root, 'src/cards.ts')}:1`, [p.root]), null)
})

test('what says what to build proves nothing, in any checkout: a worktree holds a copy of it', () => {
  const files = { '.worktrees/judge/src/new.ts': 'one\n', 'docs/plans/p.md': 'x\n', 'docs/prototypes/x/decisions.json': '{}\n', 'node_modules/x/README.md': 'x\n', '.worktrees/proto-a/src/x.ts': 'x\n', 'lanes/old/src/x.ts': 'x\n', 'lanes/old/.git': 'gitdir: /x/.git/worktrees/old\n', 'p.md': 'x\n' }
  Object.assign(files, { 'app/docs/plans/page.tsx': 'x\n', '.worktrees/judge/lib/src/a.ts': 'x\n', '.worktrees/judge/lib/.git': 'gitdir: /x/.git/worktrees/judge/modules/lib\n', 'docs/specs/old.design/ds/app/tokens.css': 'x\n' })
  for (const copy of ['.worktrees/judge/docs/specs/gift-cards-design.md', 'lanes/api/docs/specs/gift-cards-design.md']) files[copy] = SPEC
  const p = project({ files })
  mkdirSync(join(p.root, 'lanes/api/.git'))
  const says = (evidence) => { p.write({ judged: { spec: ITEMS.map((id) => ({ id, verdict: 'done', evidence: [evidence] })) } }); const r = p.check('--code', '.worktrees/judge'); return r.code === 0 ? 'done' : r.done.open[0].text.replace(/^.*said done, and \S+ /, '') }
  const [plans, foreign] = ['says what to build, not that it is built', 'is not the code of a checkout given']
  assert.equal(says('src/new.ts:1'), 'done')
  assert.equal(says('.worktrees/judge/src/new.ts:1'), 'done')
  assert.equal(says('app/docs/plans/page.tsx:1'), 'done', 'a page of the app, whatever its folder is called')
  assert.equal(says('lib/src/a.ts:1'), 'done', 'a submodule of the worktree given')
  for (const file of ['docs/specs/gift-cards-design.md:7', '.worktrees/judge/docs/specs/gift-cards-design.md:7', 'lanes/api/docs/specs/gift-cards-design.md:7', 'docs/plans/p.md:1', 'docs/prototypes/x/decisions.json:1', 'docs/specs/old.design/ds/app/tokens.css:1', 'p.md:1']) assert.equal(says(file), plans, file)
  for (const file of ['node_modules/x/README.md:1', '.worktrees/proto-a/src/x.ts:1', 'lanes/old/src/x.ts:1']) assert.equal(says(file), foreign, file)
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
  // cancelled, it holds nothing: neither a line of the spec nor a step the build found
  const step = { humanChecks: [{ task: 'SHOP-2', repo: 'shop', check: 'Pay with a real card' }] }
  const gone = project({ result: step, issues: [ISSUE('SHOP-2'), test7], judged: { spec } })
  gone.filed(keys(gone.check())[0], '#7')
  assert.equal(gone.check().code, 0)
  gone.write({ issues: [ISSUE('SHOP-2'), { ...test7, state: 'canceled' }] })
  assert.deepEqual(nexts(gone.check()).map(([, next]) => next), ['human', 'human'])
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
  // raised again by a later review: its issue did not settle it, so the judge is asked
  const raised = { task: 'SHOP-2', repo: 'shop', severity: 'minor', where: 'src/cards.ts:1', issue: 'the code is logged' }
  const others = [{ key: followup, verdict: 'done', evidence: ['src/cards.ts:1'] }, { key: concern, verdict: 'dropped', why: 'the spec leaves refunds to support, as today' }]
  p.write({ result: { waves: 2, advisoryNotes: [raised] }, judged: { leftovers: others } })
  assert.ok(p.items().leftovers.some((l) => l.key === note))
  assert.match(only(p.check(), note), /the judge did not answer it/)
  p.write({ judged: { leftovers: [...others, { key: note, verdict: 'open' }] } })
  assert.match(only(p.check(), note), /SHOP-10, filed for it, is built, and it is still open/)
  // an issue that was closed before the point was found holds nothing
  for (const id of ['SHOP-10', 'SHOP-2']) assert.match(p.filed(note, id).err, /already done/)
  p.write({ judged: { leftovers: [...others, { key: note, verdict: 'done', evidence: ['src/cards.ts:2'] }] } })
  assert.equal(p.check().code, 0)
  // a claim with nothing behind it closes nothing
  p.write({ judged: { leftovers: [{ key: followup, verdict: 'done' }, { key: concern, verdict: 'dropped', why: 'n/a' }] } })
  assert.deepEqual(keys(p.check()), [note, followup, concern])
  assert.equal(p.filed('note-nothing', 'SHOP-11').code, 2)
})

test('a cancelled issue built nothing: what it was filed for is open again, and the judge is asked again', () => {
  const p = project({ result: { followUps: [{ task: 'SHOP-2', repo: 'shop', severity: 'minor', where: 'src/pay.ts:9', issue: 'no retry' }] } })
  const [{ key }] = p.items().leftovers
  p.filed(key, 'SHOP-10')
  p.write({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-10', { state: 'open' })] })
  assert.deepEqual(p.items().leftovers, [], 'while its issue is open, no judge settles it')
  p.write({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-10', { state: 'canceled' })] })
  assert.deepEqual(p.items().leftovers.map((l) => l.key), [key])
  assert.match(only(p.check(), key), /the judge did not answer it/)
  p.write({ judged: { leftovers: [{ key, verdict: 'open' }] } })
  const r = p.check()
  assert.match(only(r, key), /SHOP-10, filed for it, was cancelled/)
  assert.match(r.out, /cancelled, not built: SHOP-10/)
  p.write({ judged: { leftovers: [{ key, verdict: 'dropped', why: 'the bank retries by itself' }] } })
  assert.equal(p.check().code, 0)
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
  assert.deepEqual(nexts(p.check()), [[key, 'file']])
  p.write({ result: { waves: 2 }, judged: {} })
  assert.deepEqual(keys(p.check()), [key], 'the next judge did not name it again')
  p.filed(key, 'SHOP-12')
  p.write({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-12')] })
  assert.equal(p.check().code, 0)
  // one with no title is named by its reason; one that says nothing is refused, never lost
  p.write({ judged: { found: [{ why: 'a second tap pays twice' }] } })
  assert.match(p.check().done.open[0].text, /^a second tap pays twice: no issue|^a second tap pays twice/)
  p.write({ judged: { found: [{ where: 'src/cards.ts:1' }] } })
  assert.match(p.check().err, /found 0: it says nothing/)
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
  assert.match(r.out, /ask the owner: no batch settles these\n {2}✗ \[issue-shop-3\] STUCK/)
  assert.match(r.out, /: only the owner can settle what is left/)
  // something new beside it: still work to do
  p.write({ issues: [...issues, ISSUE('SHOP-4', { state: 'open' })] })
  assert.equal(p.check().code, 1)
})

test('what two batches could not close, the owner may take on; before that, it is work', () => {
  const found = { title: 'A card bought abroad', why: 'the bank refuses it' }
  const human = ISSUE('#7', { state: 'open', title: 'On a phone', labels: [HUMAN_LABEL] })
  const p = project({ judged: { found: [found] }, issues: [ISSUE('SHOP-2'), human] })
  const [key] = keys(p.check())
  p.filed(key, '#7')
  p.write({ judged: {} })
  assert.match(only(p.check(), key), /#7, filed for it, is a person's test, and this is work/)
  // filed there by mistake, it stays work for as long as nobody asked the owner
  for (const waves of [2, 3]) { p.write({ result: { waves } }); p.check() }
  assert.equal(p.check().code, 3)
  // asked, the owner says "I will do it"
  assert.equal(p.filed(key, '#7').code, 0)
  const r = p.check()
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /the owner does it, in #7: A card bought abroad: the bank refuses it\n/)
  p.write({ result: { waves: 4 } })
  assert.equal(p.check().code, 0, 'and it stays taken')
  p.write({ issues: [ISSUE('SHOP-2'), { ...human, state: 'canceled' }] })
  assert.match(only(p.check(), key), /#7, filed for it, was cancelled/)
})

test('an old point beside a new one is still work: nobody asked the owner about it', () => {
  const open = (id) => ({ id, verdict: 'open', why: 'nothing handles it' })
  const human = ISSUE('#7', { state: 'open', title: 'On a phone', labels: [HUMAN_LABEL] })
  const p = project({ judged: { spec: [...ITEMS.slice(0, 3).map(yes), open('edge-1')] }, issues: [ISSUE('SHOP-2'), human] })
  p.check()
  p.write({ result: { waves: 2 } })
  p.check()
  p.write({ result: { waves: 3 }, judged: { spec: [yes('goal-1'), open('D1'), yes('slice-1'), open('edge-1')] } })
  const r = p.check()
  assert.deepEqual([r.code, r.done.open.map((o) => [o.key, !!o.stuck])], [1, [['spec-D1', false], ['spec-edge-1', true]]])
  p.filed('spec-edge-1', '#7')
  p.write({ result: { waves: 4 }, judged: { spec: [...ITEMS.slice(0, 3).map(yes), open('edge-1')] } })
  assert.match(only(p.check(), 'spec-edge-1'), /#7, filed for it, is a person's test, and this is work/)
})

test('an issue the owner takes on is cancelled, and the report says who does it', () => {
  const [human, stuck] = [ISSUE('#7', { state: 'open', title: 'On a phone', labels: [HUMAN_LABEL] }), ISSUE('SHOP-3', { state: 'open', title: 'Pay abroad' })]
  const p = project({ issues: [ISSUE('SHOP-2'), stuck, human] })
  for (const waves of [1, 2, 3]) { p.write({ result: { waves } }); p.check() }
  assert.equal(p.filed('issue-shop-3', '#7').code, 0)
  const close = p.check()
  assert.deepEqual([close.code, nexts(close)], [1, [['issue-shop-3', 'close']]], 'a step in the tracker, and no question')
  p.write({ issues: [ISSUE('SHOP-2'), { ...stuck, state: 'canceled' }, human] })
  const r = p.check()
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /the owner does it, in #7: SHOP-3 Pay abroad/)
})

test('a line of the spec is known by what it says: one added above it takes neither its issue nor its age', () => {
  const human = ISSUE('#7', { state: 'open', labels: [HUMAN_LABEL] })
  const two = `${SPEC}\n## Failure modes\n- The bank is down.\n`
  const ids = [...ITEMS.slice(0, 3), 'edge-1']
  const judged = (open) => ({ spec: [...ids.map(yes), ...open.map((id) => ({ id, verdict: 'open', why: 'nothing handles it' }))] })
  const p = project({ spec: two, issues: [ISSUE('SHOP-2'), human], judged: judged(['edge-2']) })
  for (const waves of [1, 2, 3]) { p.write({ result: { waves } }); p.check() }
  p.filed('spec-edge-2', '#7')
  assert.equal(p.check().code, 0)
  // the judge found one more: it goes in as the last line of "Edge cases", and is edge-2 now
  put(join(p.root, 'docs/specs/gift-cards-design.md'), two.replace('declined.\n', 'declined.\n- A second tap pays twice.\n'))
  p.write({ judged: judged(['edge-2', 'edge-3']) })
  const r = p.check()
  assert.equal(r.code, 1)
  assert.match(only(r, 'spec-edge-2'), /A second tap pays twice/)
  assert.equal(r.done.open[0].stuck, undefined)
  assert.match(r.out, /the owner does it, in #7: edge-3 The bank is down/)
})

test('a launch that returns what the last one did is a launch: three of them, and the owner is asked', () => {
  const p = project({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-3', { state: 'open' })] })
  const codes = [p.check().code]
  for (let launch = 2; launch <= 3; launch++) { p.write({}, { again: true }); codes.push(p.check().code, p.check().code) }
  assert.deepEqual(codes, [1, 1, 1, 3, 3])
})

test('a launch that stopped before it tried anything wears nothing out, but the same halt does', () => {
  const issues = [ISSUE('SHOP-2'), ISSUE('SHOP-3', { state: 'open' })]
  const p = project({ issues })
  assert.equal(p.check().code, 1)
  const stopped = (waves) => ({ result: { waves, done: [], halt: { reason: 'the signing agent is locked', kind: 'environment' }, needsAttention: [{ id: 'SHOP-3', repo: 'shop', status: 'DIED' }] } })
  for (const waves of [2, 3]) {
    p.write(stopped(waves))
    const r = p.check()
    assert.deepEqual([r.code, r.done.batch, r.done.open.some((o) => o.stuck)], [1, 1, false])
  }
  p.write(stopped(4))
  const r = p.check()
  assert.equal(r.code, 3, 'three launches stopped on it: the owner is asked')
  assert.deepEqual(r.done.open.filter((o) => o.stuck).map((o) => o.key), ['halt'])
  // one that tried, and failed, is a batch
  p.write({ result: { waves: 5, done: [], halt: { reason: 'the budget is spent', kind: 'budget' }, needsAttention: [{ id: 'SHOP-3', repo: 'shop', status: 'FAILED' }] } })
  assert.equal(p.check().done.batch, 2)
})

test('a batch is what the run returned, not how the file is written', () => {
  const p = project()
  const file = join(p.run, 'result.json')
  const of = batchOf(p.run)
  const value = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify(Object.fromEntries(Object.entries(value).reverse()), null, 2))
  assert.equal(batchOf(p.run), of)
  writeFileSync(file, JSON.stringify({ ...value, waves: 9 }))
  assert.notEqual(batchOf(p.run), of)
})

test('from the fourth batch, a new minor note or edge case is reported and holds nothing; a major one does', () => {
  const p = project()
  for (const waves of [1, 2, 3]) { p.write({ result: { waves } }); assert.equal(p.check().code, 0) }
  const note = (severity, issue) => ({ task: 'SHOP-2', repo: 'shop', severity, where: 'src/cards.ts:1', issue })
  p.write({ result: { waves: 4, advisoryNotes: [note('minor', 'a name could be clearer')], done: [{ id: 'SHOP-2', repo: 'shop', impl: { concerns: 'The form could be shorter.' } }] }, judged: { found: [{ title: 'Nothing on a watch', why: 'it is small' }] } })
  const r = p.check()
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(r.done.later.map((l) => l.text.replace(/ \(SHOP-2\)$/, '')), ['src/cards.ts:1: a name could be clearer', 'The form could be shorter.', 'Nothing on a watch: it is small'])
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

test('a screen that differs is work; a missing picture or a wrong drawing is settled without a batch', () => {
  const p = project()
  const folder = design(p, Object.fromEntries(['A', 'B', 'C', 'D'].map((n) => [`${n}.dc.html`, { role: 'new' }])))
  matched(p, folder, [['A', 'differs'], ['B', 'size'], ['C', 'not-captured'], ['D', 'not-drawn']].map(([n, verdict]) => ({ file: `${n}.dc.html`, verdict, why: 'x' })))
  assert.deepEqual(nexts(p.check()), [['screen-A.dc.html', 'file'], ['screen-B.dc.html', 'design'], ['screen-C.dc.html', 'capture'], ['screen-D.dc.html', 'design']])
  // no story shows it: an issue builds one
  p.filed('screen-C.dc.html', 'SHOP-9')
  p.write({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-9', { state: 'open' })] })
  assert.deepEqual(nexts(p.check()).find(([k]) => k === 'screen-C.dc.html'), ['screen-C.dc.html', 'build'])
})

test('a screen whose capture fails is work, and a batch that only gates again makes every picture old', () => {
  const p = project()
  const folder = design(p, { 'Main.dc.html': { role: 'changed' } })
  matched(p, folder, [{ file: 'Main.dc.html', verdict: 'broken', why: 'its capture is failed: render-error' }])
  assert.deepEqual(nexts(p.check()), [['screen-Main.dc.html', 'file']])
  // landed an hour ago, the run ended a minute ago, the picture between the two
  const hour = new Date(Date.now() - 3600000)
  utimesSync(join(p.run, 'landed.jsonl'), hour, hour)
  matched(p, folder, [{ file: 'Main.dc.html', verdict: 'match', built: { at: new Date(Date.now() - 90000).toISOString() } }])
  assert.deepEqual(nexts(p.check()), [['screen-Main.dc.html', 'capture']])
})

test('a comparison of another design, or of the app before the last landing, proves nothing', () => {
  const p = project()
  const folder = design(p, { 'Main.dc.html': { role: 'changed' } })
  matched(p, folder, [{ file: 'Main.dc.html', verdict: 'match', built: { at: new Date(Date.now() - 3600000).toISOString() } }])
  assert.match(only(p.check(), 'screen-Main.dc.html'), /taken before the last batch ended/)
  matched(p, folder, [{ file: 'Main.dc.html', verdict: 'match', built: { at: null } }])
  assert.equal(p.check().code, 1)
  matched(p, folder, [{ file: 'Main.dc.html', verdict: 'match' }])
  put(join(folder, 'Main.dc.html'), '<x-dc><p>Paid</p></x-dc>\n')
  assert.match(p.check().err, /the design changed since/)
  // and the drawing is no proof that it is built
  matched(p, folder, [{ file: 'Main.dc.html', verdict: 'match' }])
  p.write({ judged: { spec: [...ITEMS.slice(0, 3).map(yes), { id: 'edge-1', verdict: 'done', evidence: ['docs/specs/gift-cards.design/Main.dc.html:1'] }] } })
  assert.match(only(p.check(), 'spec-edge-1'), /says what to build/)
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
  p.write({ issues: [ISSUE('SHOP-2'), { id: '#7', title: 'x', state: 'open', labels: [HUMAN_LABEL] }] })
  assert.match(p.check().err, /must say what it blocks/)
  for (const result of [{ preview: true }, { error: 'parse_failed' }]) assert.equal(project({ result }).check().code, 2)
  assert.equal(project({ spec: '# Gift cards\n' }).check().code, 2)
  for (const args of [[], ['check'], ['check', '--run'], ['check', '--run', p.run, '--fast'], ['nothing', '--run', p.run]]) assert.equal(call(...args).code, 2, args.join(' '))
})

test('what video out asks: a check, its answer, and nothing changed since', () => {
  const p = project({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-3', { state: 'open' })] })
  const folder = design(p, { 'Main.dc.html': { role: 'changed' } })
  const compare = () => matched(p, folder, [{ file: 'Main.dc.html', verdict: 'match' }])
  const asks = () => doneVerdict(p.run, p.root)
  compare()
  assert.deepEqual(asks(), { ok: false, why: 'nothing has checked that the feature is done' })
  p.check()
  assert.match(asks().why, /^1 point is open: SHOP-3/)
  p.write({ issues: [ISSUE('SHOP-2'), ISSUE('SHOP-3')] })
  assert.equal(p.check().code, 0)
  assert.equal(asks().ok, true)
  // the spec, then the design, edited after the yes
  const spec = join(p.root, 'docs/specs/gift-cards-design.md')
  writeFileSync(spec, `${SPEC}- The card is empty.\n`)
  assert.match(asks().why, /gift-cards-design\.md changed since the last check/)
  writeFileSync(spec, SPEC)
  assert.equal(asks().ok, true)
  put(join(folder, 'Main.dc.html'), '<x-dc><p>Paid</p></x-dc>\n')
  assert.match(asks().why, /the design changed since the last check/)
  compare()
  assert.equal(p.check().code, 0)
  p.write({ landed: [{ id: 'SHOP-2', repo: 'shop' }, { id: 'SHOP-3', repo: 'shop' }] })
  assert.deepEqual(asks(), { ok: false, why: 'the run went on since the last check' })
})

test('an earlier yes never outlives a check that could not answer', () => {
  const p = project()
  assert.equal(p.check().code, 0)
  rmSync(join(p.run, 'done/issues.json'))
  assert.equal(p.check().code, 2)
  assert.deepEqual(doneVerdict(p.run, p.root), { ok: false, why: 'nothing has checked that the feature is done' })
})

test('the judge answers the spec as it is: one that changed since is asked again', () => {
  const p = project()
  put(join(p.root, 'docs/specs/gift-cards-design.md'), `${SPEC}- The card is empty.\n`)
  assert.match(p.check().err, /the spec changed since the judge answered: run items again/)
  p.write({ judged: { of: undefined } })
  assert.match(p.check().err, /does not say what it answers/)
  p.write({ judged: {} })
  assert.equal(only(p.check(), 'spec-edge-2').length > 0, true)
})

test('a factory’s run is told by its ledger, its spec’s marker or its spec’s path', () => {
  const p = project()
  assert.equal(factoryRun(p.run, p.root), true, 'checked here before')
  rmSync(join(p.run, 'done'), { recursive: true })
  assert.equal(factoryRun(p.run, p.root), true, 'the marker in its spec')
  put(join(p.root, 'docs/specs/gift-cards-design.md'), SPEC.replace(/^<!--.*\n/, ''))
  assert.equal(factoryRun(p.run, p.root), false)
  // the branch that held the spec is gone: its path still says it
  const at = (specPath) => { put(join(p.run, 'result.json'), { inputs: { specPath } }); return factoryRun(p.run, p.root) }
  assert.deepEqual([at('docs/prototypes/2026-01-02-gift-cards/b-design.md'), at('docs/specs/gone-design.md')], [true, false])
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
  // a title that only holds one of the silent words is no silent section
  for (const title of ['S2: Preferences screen', 'S3: Resource limits', 'D2: One source of truth', 'Resource limits', 'Background sync', 'Problem reports', 'Question of the day']) assert.equal(ids(`# T\n## ${title}\n- A form.\n`).length, 1, title)
  assert.deepEqual(readSpec('# T\n## Decisions\n### Context\nKept on the device.\n').items.map((i) => i.text), ['Context · Kept on the device.'], 'a decision named like one is a decision')
  for (const title of ['Problem', '1. The problem', '**Context**', 'Non-goals (v1)', 'Sources consulted', 'Open questions', 'Questions still owned by the owner', 'Problem and context', 'Measured (2 January)', 'Reach checked']) {
    const r = readSpec(`# T\n## Goals\n- One.\n## ${title}\n- x\n### Q1: which\n- y\n`)
    assert.deepEqual([r.items.map((i) => i.id), r.skipped.length], [['goal-1'], 2], title)
  }
  // beside known sections, one of no known kind is read too, and so is the prose beside a list
  assert.deepEqual(readSpec('# T\nDate: today\n## Goals\nIt has to be quick:\n- One tap.\n\nIt works offline too.\n## Rollout\n- A flag.\n').items.map((i) => [i.id, i.text, !!i.loose]), [['goal-1', 'One tap.', false], ['goal-p-1', 'It works offline too.', true], ['item-1', 'A flag.', true]])
  // a block of code ends where its own marker says
  assert.deepEqual(ids('# T\n## Goals\n~~~\n```\n## Not this\n- nor this\n~~~\n- One.\n````\n```\n- nor this\n````\n- Two.\n'), ['goal-1', 'goal-2'])
  // a spec with none of the usual sections is read whole, but for what promises nothing
  assert.deepEqual(specItems('# T\n## Buying\n- A form.\n## Background\n- History.\n## Sending\n| | What |\n| --- | --- |\n| 1 | An email |\n').map((i) => i.text), ['A form.', '1 · An email'])
  // code, comments, and the same id twice
  assert.deepEqual(ids('# T\n## Goals\n```\n- not this\n```\n<!-- - nor\n- this -->\n- D1 here\n## Decisions\n- D1 there\n'), ['D1', 'D1-2'])
})

test('nothing a judge must read is cut or left out without a word', () => {
  // a long line is read to its end, and an edit past it asks the judge again
  const long = `A shopper ${'who comes back '.repeat(40)}buys a gift card.`
  const p = project({ spec: SPEC.replace('A shopper buys a gift card.', long) })
  assert.equal(p.items().items[0].text, long)
  assert.equal(p.check().code, 0)
  put(join(p.root, 'docs/specs/gift-cards-design.md'), SPEC.replace('A shopper buys a gift card.', `${long} It expires after a year.`))
  assert.match(p.check().err, /the spec changed since the judge answered/)
  // sections that are all `#` headings, with the spec's name above them or not
  for (const name of ['', '# Gift cards\n']) assert.deepEqual(specItems(`${name}# Goals\n- One.\n# Decisions\n## D1: a code\n- Short.\n# Non-goals\n- Plastic.\n# Rollout\n- A flag.\n`).map((i) => i.id), ['goal-1', 'D1', 'item-1'], name)
  // a comment in a block of code is no heading, and what stands above the first section is named
  const r = readSpec('Read this first.\n\n# T\n- It must work offline.\n```sh\n# install\n```\n## Goals\n- One.\n')
  assert.deepEqual([r.items.map((i) => i.id), r.skipped], [['goal-1'], ['T (before its first section)', 'what stands before its first title']])
  // what a planned change will be is part of it
  assert.equal(deltaItems({ data: [{ id: 'C1', op: 'add', target: 'shop:db/cards.balance', after: { type: 'int', nullable: false }, why: 'D1' }] })[0].text, 'add shop:db/cards.balance {"nullable":false,"type":"int"}: D1')
})

test('the delta’s planned changes and an earlier spec are judged too', () => {
  const delta = { schema: 1, data: [{ id: 'C1', op: 'add', target: 'shop:db/cards', why: 'D1' }, { id: 'U1', op: 'add', target: 'x', origin: 'unplanned' }], architecture: [], flows: [{ id: 'F1', op: 'add', target: 'state:paid' }], reach: [{ id: 'R1', target: 'file:x' }] }
  assert.deepEqual(deltaItems(delta).map((i) => [i.id, i.text]), [['delta-C1', 'add shop:db/cards: D1'], ['delta-F1', 'add state:paid']])
  const p = project()
  put(join(p.root, 'docs/specs/gift-cards.delta.json'), delta)
  put(join(p.root, 'docs/specs/shop-design.md'), '# Shop\n## Goals\n- A card can be given back.\n')
  assert.deepEqual(p.items('--also', 'docs/specs/shop-design.md').items.map((i) => i.id), [...ITEMS, 'delta-C1', 'delta-F1', 'shop/goal-1'])
  assert.match(p.check().err, /the spec changed since the judge answered/)
  p.write()
  assert.deepEqual(keys(p.check()), ['spec-delta-C1', 'spec-delta-F1', 'spec-shop/goal-1'], 'and the check keeps them')
  // the earlier spec's delta too; and one named by mistake is taken back
  put(join(p.root, 'docs/specs/shop.delta.json'), { schema: 1, data: [{ id: 'C1', op: 'add', target: 'shop:db/refunds' }] })
  assert.equal(p.items().items.some((i) => i.id === 'shop/delta-C1'), true)
  assert.deepEqual(p.items('--no-also').items.map((i) => i.id), [...ITEMS, 'delta-C1', 'delta-F1'])
})

test('what a prototype’s branch did is no plan: a measured delta asks for nothing', () => {
  const change = { id: 'M1', op: 'add', target: 'shop:db/drafts', origin: 'measured' }
  assert.deepEqual(deltaItems({ schema: 1, measured: { base: 'abc' }, data: [change] }), [])
  assert.deepEqual(deltaItems({ schema: 1, data: [change, { id: 'C1', op: 'add', target: 'shop:db/cards' }] }).map((i) => i.id), ['delta-C1'])
})

test('a ledger someone emptied is filled again', () => {
  const p = project()
  for (const text of ['{}', '{"batches":[{"of":"x"}],"filed":null}']) {
    writeFileSync(join(p.run, 'done/ledger.json'), text)
    assert.equal(p.check().code, 0, text)
  }
})

test('a run led by conversations: what landed is in the project branch, and so is what an earlier run of the same prototype built', () => {
  const result = { engine: 'conduct', done: ['SHOP-2'], ungatedRepos: ['shop'] }
  const issues = [ISSUE('SHOP-1', { state: 'open' }), ISSUE('SHOP-2', { state: 'open' })]
  assert.deepEqual(keys(project({ result, issues }).check()), ['issue-shop-1'])
  const both = { ...result, before: [{ id: 'SHOP-1', repo: 'shop' }] }
  const r = project({ result: both, issues }).check()
  assert.equal(r.code, 0, r.err || r.out)
  assert.match(r.out, /built, waiting for the merge: SHOP-1, SHOP-2/)
  assert.match(project({ result: both, issues: [ISSUE('SHOP-2')] }).check().err, /leaves out SHOP-1/)
})
