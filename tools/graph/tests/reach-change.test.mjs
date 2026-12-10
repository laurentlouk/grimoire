// grimoire graph · tests for the reach a design records (its delta's `reach`, roast's closing sweep)
// against what the branch changed (lib/reach-change.mjs), and for the delta that holds it.
//   Run:  node tools/graph/tests/reach-change.test.mjs
//
//  What this locks down:
//    • a reach target names a definition (def:<path>#<qualified name>) or a file (file:<path>), and
//      nothing else; a reach entry is checked like the delta's other changes, its ids unique across
//      every list, and a delta without `reach` (one written before it existed) still validates
//    • an unplanned reach entry appended to a delta lands in `reach`, the list made when absent
//    • each entry's state against the branch: a `change` changed (planned and built) or not
//      (pending); an `unaffected` or `out-of-scope` one left alone (planned and built) or changed
//      anyway (built differently); a member's change counts for its type, a file's for any of its
//      definitions; with no base, nothing is compared
//    • unplanned: a definition the branch modified, removed or moved, or a caller of a contract it
//      changed, that no entry names; never an added definition, test code, a type touched only
//      through its members, or a file that is not code
//    • the lines graph_changes prints, which scripts/change-review.mjs reads
//    • on a real repository: graph_changes --delta prints the Reach part against the base
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const R = await import('../lib/reach-change.mjs')
const D = await import('../lib/data/delta.mjs')

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (got, want, m) => ok(JSON.stringify(got) === JSON.stringify(want), `${m}${JSON.stringify(got) === JSON.stringify(want) ? '' : ` (got ${JSON.stringify(got)})`}`)

console.log('\n1 · a reach target')
{
  eq(R.parseReachTarget('def:api/src/session.ts#Session.refresh'), { kind: 'def', path: 'api/src/session.ts', qualname: 'Session.refresh' }, 'a definition: its file, then its qualified name after #')
  eq(R.parseReachTarget('def:src/lib.rs#auth::Token::verify'), { kind: 'def', path: 'src/lib.rs', qualname: 'auth::Token::verify' }, 'a qualified name keeps its own separators')
  eq(R.parseReachTarget('file:api/config/default.yml'), { kind: 'file', path: 'api/config/default.yml' }, 'a file: its path')
  eq(['def:src/a.ts', 'def:#login', 'file:', 'table:orders', 'file:/etc/passwd', 'file:src/../secret', 'def:src/a.ts#', 42].map((t) => !!R.parseReachTarget(t).error), [true, true, true, true, true, true, true, true], 'no qualified name, no path, another kind, an absolute path, a .. segment, an empty name, not a string: each an error')
  eq([R.isReachTarget('def:a.ts#x'), R.isReachTarget('file:a.ts'), R.isReachTarget('component:api'), R.isReachTarget('app:db/orders')], [true, true, false, false], 'isReachTarget: def: and file: only')
}

const DELTA = (extra = {}) => ({ schema: 1, spec: 'docs/specs/2026-12-02-login-design.md', data: [], architecture: [], ...extra })
const ENTRY = (over = {}) => ({ id: 'r1', target: 'def:src/session.js#Session.refresh', disposition: 'change', why: 'slice 1 renews the token here', origin: 'planned', ...over })

console.log('\n2 · the delta holds the reach')
{
  eq(D.validateDelta(DELTA()), [], 'a delta without reach still validates (written before reach existed)')
  eq(D.validateDelta(DELTA({ reach: [] })), [], 'an empty reach validates: the sweep found nothing')
  eq(D.validateDelta(DELTA({ reach: [ENTRY(), ENTRY({ id: 'r2', target: 'file:src/config.json', disposition: 'unaffected', why: 'read only at boot' }), ENTRY({ id: 'r3', disposition: 'out-of-scope', why: 'the admin page is another project', slice: 2 })] })), [], 'change, unaffected and out-of-scope entries validate')
  eq(D.validateDelta(DELTA({ reach: {} })), ['reach: an array of what the design reaches, from roast\'s closing sweep (or leave it out)'], 'reach must be an array')
  eq(D.validateDelta(DELTA({ reach: [ENTRY({ disposition: 'maybe' })] })), ['reach[0] (r1): disposition "maybe" is not one of change, unaffected, out-of-scope'], 'an unknown disposition is named')
  eq(D.validateDelta(DELTA({ reach: [ENTRY({ target: 'app:db/orders' })] })), ['reach[0] (r1): target: "app:db/orders" is no reach target: def:<path>#<qualified name> or file:<path>'], 'a data target is not a reach target')
  eq(D.validateDelta(DELTA({ reach: [ENTRY({ op: 'change' })] })), ['reach[0] (r1): unknown key "op" (a reach entry has id, target, disposition, why, guarantee, slice, origin, ack)'], 'a reach entry has a disposition, not an op')
  // a path a new caller reaches: the old caller's guarantee the path never checks, in its own field
  eq(D.validateDelta(DELTA({ reach: [ENTRY({ guarantee: 'the web client uploads a fresh file before each create' })] })), [], 'an entry may state the guarantee it records')
  eq(D.validateDelta(DELTA({ reach: [ENTRY({ guarantee: '' }), ENTRY({ id: 'r2', guarantee: ['never reused'] })] })), [
    'reach[0] (r1): guarantee: what the old caller\'s flow guarantees that the path never checks, a non-empty string (or leave it out)',
    'reach[1] (r2): guarantee: what the old caller\'s flow guarantees that the path never checks, a non-empty string (or leave it out)',
  ], 'a guarantee is a non-empty string')
  eq(D.validateDelta(DELTA({ reach: [ENTRY({ why: '' })] })), ['reach[0] (r1): why: say what the design does with it: the slice that changes it, or why it is unaffected or out of scope'], 'an entry says why')
  eq(D.validateDelta(DELTA({ architecture: [{ id: 'r1', op: 'remove', target: 'component:old', why: 'gone', origin: 'planned' }], reach: [ENTRY()] })), ['reach[0] (r1): the id "r1" is architecture[0]\'s too: ids are unique'], 'ids are unique across every list, reach included')
}

console.log('\n3 · an unplanned reach entry appended to the delta')
{
  const text = JSON.stringify(DELTA({ data: [{ id: 'd1', op: 'add', target: 'app:db/orders.total', after: { type: 'integer', nullable: false }, why: 'totals', origin: 'planned' }] }), null, 2) + '\n'
  const kept = { id: 'u1', target: 'def:src/cart.js#Cart.total', disposition: 'change', why: 'the total rounds the same way as the order', origin: 'unplanned' }
  const r = D.appendChanges(text, [kept])
  eq([r.errors, r.added, r.refused], [[], ['u1'], []], 'the entry is added')
  eq(JSON.parse(r.text).reach, [kept], 'into reach, made since the delta had none')
  eq(JSON.parse(r.text).data.map((c) => c.id), ['d1'], 'the data changes are left as they were')
  const again = D.appendChanges(r.text, [kept, { ...kept, id: 'u2', disposition: 'perhaps' }])
  eq([again.added, again.already, again.refused.map((x) => x.id)], [[], ['u1'], ['u2']], 'appended again: already there; a bad one refused with its problems')
}

// A branch's change, as branchReach returns it: the definitions it changed (op + added, - removed,
// ~ modified, > moved), the files it changed, the callers still naming a contract it changed.
const BRANCH = () => ({
  defs: [
    { op: '~', path: 'src/session.js', qualname: 'Session', test: false },
    { op: '~', path: 'src/session.js', qualname: 'Session.refresh', test: false },
    { op: '+', path: 'src/session.js', qualname: 'Session.renew', test: false },
    { op: '~', path: 'src/cart.js', qualname: 'total', test: false },
    { op: '-', path: 'src/legacy.js', qualname: 'oldLogin', test: false },
    { op: '>', path: 'src/auth/token.js', oldPath: 'src/token.js', qualname: 'sign', test: false },
    { op: '~', path: 'test/session.test.js', qualname: 'refreshes', test: true },
  ],
  files: ['src/session.js', 'src/cart.js', 'src/legacy.js', 'src/auth/token.js', 'src/token.js', 'test/session.test.js', 'README.md'],
  reached: [
    { path: 'src/pay.js', qualname: 'pay', via: 'Session.refresh' },
    { path: 'src/login.js', qualname: 'login', via: 'sign' },
    { path: 'test/pay.test.js', qualname: 'pays', via: 'Session.refresh', test: true },
  ],
})
const LIST = () => [
  ENTRY({ id: 'r1' }),
  ENTRY({ id: 'r2', target: 'def:src/login.js#login', disposition: 'change', why: 'slice 2 signs with the new key' }),
  ENTRY({ id: 'r3', target: 'def:src/cart.js#total', disposition: 'unaffected', why: 'it never reads the session' }),
  ENTRY({ id: 'r4', target: 'file:src/legacy.js', disposition: 'out-of-scope', why: 'removed by another project' }),
  ENTRY({ id: 'r5', target: 'def:src/token.js#sign', disposition: 'change', why: 'moved next to the auth code', slice: 1 }),
  ENTRY({ id: 'r6', target: 'def:src/admin.js#ban', disposition: 'unaffected', why: 'admins keep their own session' }),
  ENTRY({ id: 'r7', target: 'def:src/report.js#weekly', disposition: 'change', why: 'slice 3 adds the renewals', slice: 3 }),
]

console.log('\n4 · each entry against the branch')
{
  const s = R.reachDeltaStates(LIST(), BRANCH())
  eq(s.changes.map((r) => [r.id, r.state, r.hits]), [
    ['r1', 'planned-built', ['modified Session.refresh']],
    ['r2', 'pending', []],
    ['r3', 'built-differently', ['modified total']],
    ['r4', 'built-differently', ['removed oldLogin']],
    ['r5', 'planned-built', ['moved sign: src/token.js → src/auth/token.js']],
    ['r6', 'planned-built', []],
    ['r7', 'pending', []],
  ], 'change: changed or pending; unaffected and out-of-scope: left alone, or changed anyway; a move found by its old file')
  eq(R.reachDeltaStates([ENTRY({ target: 'def:src/session.js#Session' })], BRANCH()).changes[0].hits, ['modified Session', 'modified Session.refresh', 'added Session.renew'], 'a type\'s entry is hit by its members\' changes too')
  eq(R.reachDeltaStates([ENTRY({ target: 'file:README.md', disposition: 'unaffected', why: 'docs' })], BRANCH()).changes[0].hits, ['file changed'], 'a file entry is hit by the file changing, code or not')
  eq(R.reachDeltaStates(LIST(), null).changes.map((r) => [r.id, r.state]), [['r1', 'pending'], ['r2', 'pending'], ['r3', 'planned-built'], ['r4', 'planned-built'], ['r5', 'pending'], ['r6', 'planned-built'], ['r7', 'pending']], 'no base: nothing compared, a change is still to come and the rest stands')
  eq(R.reachDeltaStates(LIST(), null).unplanned, [], 'no base: no unplanned')
}

console.log('\n5 · unplanned: what the branch reached that no entry names')
{
  const s = R.reachDeltaStates(LIST(), BRANCH())
  eq(s.unplanned, [
    { sign: '~', target: 'def:src/pay.js#pay', text: 'names Session.refresh, whose contract changed' },
  ], 'a caller of a changed contract on no entry; never an added definition, test code, a type touched through its members, or a file that is not code')
  const bare = R.reachDeltaStates([], BRANCH())
  eq(bare.unplanned, [
    { sign: '~', target: 'def:src/session.js#Session.refresh', text: 'modified' },
    { sign: '~', target: 'def:src/cart.js#total', text: 'modified' },
    { sign: '-', target: 'def:src/legacy.js#oldLogin', text: 'removed' },
    { sign: '~', target: 'def:src/auth/token.js#sign', text: 'moved from src/token.js' },
    { sign: '~', target: 'def:src/pay.js#pay', text: 'names Session.refresh, whose contract changed' },
    { sign: '~', target: 'def:src/login.js#login', text: 'names sign, whose contract changed' },
  ], 'an empty reach: everything the branch modified, removed or moved, then every caller it reached, each once')
  eq(R.reachDeltaStates([ENTRY({ target: 'file:src/pay.js', disposition: 'unaffected', why: 'pay reads only the token' })], { defs: [], files: [], reached: BRANCH().reached }).unplanned.map((x) => x.target), ['def:src/login.js#login'], 'a file entry covers the definitions in it')
  eq(s.counts, { 'planned-built': 3, pending: 2, 'built-differently': 2, unplanned: 1, acked: 0, stale: 0, unacked: 7 }, 'the counts')
}

console.log('\n6 · the lines graph_changes prints')
{
  const acked = ENTRY({ id: 'r1' })
  acked.ack = { by: 'sam', at: '2026-12-02T10:00:00.000Z', hash: D.changeHash(acked) }
  const stale = ENTRY({ id: 'r2', target: 'def:src/login.js#login', why: 'slice 2 signs with the new key' })
  stale.ack = { by: 'sam', at: '2026-12-02T10:00:00.000Z', hash: '0000000000000000' }
  const list = [acked, stale, ENTRY({ id: 'r3', target: 'def:src/cart.js#total', disposition: 'unaffected', why: 'it never reads the session' })]
  eq(R.reachDeltaLines(R.reachDeltaStates(list, BRANCH()), { against: true }), [
    'Reach: 3 entries in the delta',
    '  planned and built  r1  change def:src/session.js#Session.refresh',
    '    changed in the branch: modified Session.refresh',
    '    why: slice 1 renews the token here · acknowledged by sam at 2026-12-02T10:00:00.000Z',
    '  pending  r2  change def:src/login.js#login',
    '    not changed in the branch',
    '    why: slice 2 signs with the new key · stale: acknowledged, then edited',
    '  built differently  r3  unaffected def:src/cart.js#total',
    '    changed in the branch, though the design says unaffected: modified total',
    '    why: it never reads the session · not acknowledged',
    'Unplanned (3): changed or reached by the branch, on no entry of the reach',
    '  - def:src/legacy.js#oldLogin  removed',
    '  ~ def:src/auth/token.js#sign  moved from src/token.js',
    '  ~ def:src/pay.js#pay  names Session.refresh, whose contract changed',
    'Summary: 1 planned and built · 1 pending · 1 built differently · 3 unplanned · 1 acknowledged · 1 stale · 1 not acknowledged',
  ], 'per entry its state, what the branch did to it and why; then the unplanned (login is r2\'s); then the summary')
  eq(R.reachDeltaLines(R.reachDeltaStates([ENTRY({ slice: 2 })], null), { against: false }), [
    'Reach: 1 entry in the delta',
    '  pending  r1  change def:src/session.js#Session.refresh',
    '    not compared: no base to compare the branch against',
    '    why: slice 1 renews the token here · slice 2 · not acknowledged',
    'Summary: 0 planned and built · 1 pending · 0 built differently · 0 acknowledged · 0 stale · 1 not acknowledged',
  ], 'no base: nothing compared, no unplanned line; a slice is named')
  eq(R.reachDeltaLines(R.reachDeltaStates([ENTRY({ guarantee: 'a value is never reused' })], null), { against: false }).slice(1, 4), [
    '  pending  r1  change def:src/session.js#Session.refresh',
    '    not compared: no base to compare the branch against',
    '    guarantee: a value is never reused',
  ], 'an entry\'s guarantee is printed before its why')
}

console.log('\n7 · on a real repository: graph_changes --delta, against the base')
{
  const P = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-reach-')))
  try {
    const put = (p, s) => { mkdirSync(path.dirname(path.join(P, p)), { recursive: true }); writeFileSync(path.join(P, p), s) }
    const git = (...a) => spawnSync('git', ['-C', P, ...a], { encoding: 'utf8' })
    const commit = (m) => { git('add', '-A'); git('-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-qm', m) }
    put('package.json', JSON.stringify({ name: 'shop' }))
    put('src/session.js', 'export function refresh(token) {\n  return token + 1\n}\n\nexport function expiry(token) {\n  return token * 2\n}\n')
    put('src/pay.js', "import { refresh } from './session.js'\n\nexport function pay(token) {\n  return refresh(token)\n}\n")
    put('src/cart.js', 'export function total(items) {\n  return items.length\n}\n')
    git('init', '-q', '-b', 'main'); commit('base')
    git('checkout', '-qb', 'feature')
    put('src/session.js', 'export function refresh(token, now) {\n  return token + now\n}\n\nexport function expiry(token) {\n  return token * 2\n}\n')
    put('src/cart.js', 'export function total(items) {\n  return items.length * 2\n}\n')
    put('docs/specs/2026-12-02-renew.delta.json', JSON.stringify(DELTA({ spec: 'docs/specs/2026-12-02-renew-design.md', reach: [
      { id: 'r-refresh', target: 'def:src/session.js#refresh', disposition: 'change', why: 'slice 1 takes the clock', origin: 'planned' },
      { id: 'r-expiry', target: 'def:src/session.js#expiry', disposition: 'unaffected', why: 'expiry does not read the clock', origin: 'planned' },
    ] }), null, 2))
    commit('feature')
    const cli = (...a) => spawnSync(process.execPath, ['--no-warnings', '--liftoff-only', path.join(ROOT, 'graph.mjs'), ...a, '--root', P], { encoding: 'utf8', env: { ...process.env, GRIMOIRE_GRAPH_FRESH_MS: '0' } })
    const ix = cli('index')
    ok(ix.status === 0, `the repository indexes (${ix.stderr.trim().slice(-200)})`)
    const out = cli('changes', '--delta', 'docs/specs/2026-12-02-renew.delta.json', '--base', 'main')
    const part = out.stdout.slice(out.stdout.indexOf('\nReach: ') + 1).split('\n\n')[0].split('\n').filter((l) => !/^Leads, not facts/.test(l))
    eq(part, [
      'Reach: 2 entries in the delta',
      '  planned and built  r-refresh  change def:src/session.js#refresh',
      '    changed in the branch: modified refresh',
      '    why: slice 1 takes the clock · not acknowledged',
      '  planned and built  r-expiry  unaffected def:src/session.js#expiry',
      '    left as it was',
      '    why: expiry does not read the clock · not acknowledged',
      'Unplanned (2): changed or reached by the branch, on no entry of the reach',
      '  ~ def:src/cart.js#total  modified',
      '  ~ def:src/pay.js#pay  names refresh, whose contract changed',
      'Summary: 2 planned and built · 0 pending · 0 built differently · 2 unplanned · 0 acknowledged · 0 stale · 2 not acknowledged',
    ], `the Reach part: the planned change built, the unaffected one left alone, the change and the caller no entry names (${out.status} ${out.stderr.trim().slice(-200)})`)
  } finally { rmSync(P, { recursive: true, force: true }) }
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
if (FAIL) process.exit(1)
