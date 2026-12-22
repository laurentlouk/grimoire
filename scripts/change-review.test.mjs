// grimoire · tests for scripts/change-review.mjs: what a plan changes before it runs, what drifted
// once it ran, and their acknowledgement.
//   Run:  node scripts/change-review.test.mjs
//
//  What this locks down:
//    • the graph's answer is read per change (data, architecture, user flows, reach) and per unplanned line
//    • the reach's drift: planned to change and not changed, changed though left alone, reached outside
//    • drift: planned and not built, built differently, kept outside the plan, unplanned, a broken
//      user flows rule, tasks not landed, blocked, replanned, halted; nothing when all went to plan
//    • on a real repository: `before` lists each batch's tasks and planned changes, all pending;
//      `recap` against the base names what drifted; `ack` writes the acknowledgement into the delta
//      (who, when, the change's hash) and the report's ack.json; `list` shows what is left
//    • the change drawn: `before` writes the flow, the tables (with their foreign key neighbours) and
//      the architecture as SVGs beside the report, and its page opens on them; each drawing's today
//      form beside it, for the videos, unless nothing of it is there today
//    • the designed screens: the design beside the delta drawn and paired; before, each beside today's
//      artboard; the recap, each beside the build's picture of its state, a state the capture lacks
//      missing and drift (design-missing); the page shows each pair, or a card saying why
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync, existsSync, readdirSync, utimesSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readAnswer, driftOf, listReports, markdown, counts, drawsNothing, designOf, screensOf, MAX_INLINE_BYTES } from './change-review.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (got, want, m) => ok(JSON.stringify(got) === JSON.stringify(want), `${m}${JSON.stringify(got) === JSON.stringify(want) ? '' : ` (got ${JSON.stringify(got)})`}`)

console.log('\n1 · the graph\'s answer, per change')
{
  const text = [
    'Delta docs/specs/x.delta.json (the design: docs/specs/x-design.md), against the model and the branch against main: 2 data changes',
    '  planned and built  d-total  add app:db/orders.total integer not null  — db/0002.sql:1',
    '    why: orders need a total · slice 1 · not acknowledged',
    '  built differently  d-email  change app:db/users.email',
    '    planned → built: type text → varchar(80)',
    '    why: longer emails · slice 2 · not acknowledged',
    'Unplanned (1): in the branch, in no change of the delta',
    '  + app:db/orders.note  text, nullable  — db/0002.sql:2',
    'Summary: 1 planned and built · 0 pending · 1 built differently · 1 unplanned',
    '',
    'Architecture: 1 change in the delta, against the saved diagrams and the branch against main',
    '  pending  a-queue  add component:queue',
    '    proposed: label Queue',
    'Unplanned: none, every architectural change of the branch is in the delta',
    '',
    'User flows: 1 change(s) in the delta',
    '  pending  f-paid  add state:paid {"label":"Paid"}',
    'Unplanned (1): in the maps of the branch, in no change of the delta',
    '  + app/state:help  state added: "Help"',
  ].join('\n')
  const r = readAnswer(text)
  eq([...r.blocks].map(([id, b]) => [id, b.part, b.state, b.lines]), [
    ['d-total', 'data', 'planned-built', ['why: orders need a total · slice 1 · not acknowledged']],
    ['d-email', 'data', 'built-differently', ['planned → built: type text → varchar(80)', 'why: longer emails · slice 2 · not acknowledged']],
    ['a-queue', 'architecture', 'pending', ['proposed: label Queue']],
    ['f-paid', 'flows', 'pending', []],
  ], 'each change: its part, its state and its lines')
  eq(r.unplanned, [{ part: 'data', line: '+ app:db/orders.note  text, nullable  — db/0002.sql:2' }, { part: 'flows', line: '+ app/state:help  state added: "Help"' }], 'each unplanned line, with its part')
}

console.log('\n2 · drift')
{
  const items = [
    { id: 'a', part: 'data', op: 'add', target: 't1', state: 'planned-built', detail: [], origin: 'planned', ack: null },
    { id: 'b', part: 'data', op: 'change', target: 't2', state: 'built-differently', detail: ['planned → built: type text → varchar(80)'], origin: 'planned', ack: null },
    { id: 'c', part: 'flows', op: 'add', target: 'state:paid', state: 'pending', detail: [], origin: 'planned', ack: null },
    { id: 'd', part: 'data', op: 'add', target: 't4', state: 'planned-built', detail: [], origin: 'unplanned', why: 'a cache column', ack: null },
  ]
  const result = { done: [{ id: 't1' }], needsAttention: [{ id: 't2' }], blocked: ['t3'], replans: 1, learnings: ['split the export'], dataModel: { changes: [{ task: 't1', op: 'add', target: 'app:db/x.y', kept: true, reason: 'needed' }], unrecorded: [{ target: 'app:db/x.y' }] }, halt: null }
  const d = driftOf({ items, unplanned: [{ part: 'flows', line: '+ app/state:help  state added' }], tasks: [{ id: 't1' }, { id: 't2', title: 'export' }, { id: 't3' }], result, rules: [{ id: 'r', holds: false, says: 'never x', text: 'the user reaches x: A → go → X' }] })
  eq(d.map((x) => x.kind), ['built-differently', 'not-built', 'kept-unplanned', 'unplanned', 'rule-broken', 'needs-attention', 'blocked', 'replanned', 'kept-unplanned', 'unrecorded'], 'every kind of drift, in reading order; a task that failed or waited is said once, under its own kind')
  // the loop's result also lands tasks outside `done`: from an earlier attempt of the run, or settled before it
  const resumed = driftOf({ tasks: [{ id: '12' }, { id: '13' }, { id: '14' }, { id: '15' }], result: { done: [{ id: '15' }], resumedLanded: [{ id: '12', repo: 'app', headSha: 'abc', source: 'checkpoint' }], alreadyDone: [{ id: '13', repo: 'app', slice: 1, state: 'closed' }] } })
  eq(resumed.map((x) => x.text), ['task 14: planned, not landed'], 'a task resumed from an earlier attempt or already settled has landed; only the one nobody landed is drift')
  eq(d.find((x) => x.kind === 'built-differently').text, 'data b: built differently: planned → built: type text → varchar(80)', 'built differently says how')
  eq(driftOf({ items: items.slice(0, 1), result: { done: [{ id: 't1' }] }, tasks: [{ id: 't1' }] }), [], 'all as planned: no drift')
}

console.log('\n2a · the reach: what the design recorded against what the branch changed')
{
  const { deltaItems, EXPLAIN } = await import('./change-review.mjs')
  const text = [
    'Reach: 3 entries in the delta',
    '  planned and built  r1  change def:src/session.js#refresh',
    '    changed in the branch: modified refresh',
    '    why: slice 1 takes the clock · not acknowledged',
    '  pending  r2  change def:src/login.js#login',
    '    not changed in the branch',
    '    why: slice 2 signs with the new key · not acknowledged',
    '  built differently  r3  unaffected def:src/cart.js#total',
    '    changed in the branch, though the design says unaffected: modified total',
    '    why: it never reads the session · not acknowledged',
    'Unplanned (1): changed or reached by the branch, on no entry of the reach',
    '  ~ def:src/pay.js#pay  names refresh, whose contract changed',
    'Summary: 1 planned and built · 1 pending · 1 built differently · 1 unplanned · 0 acknowledged · 0 stale · 3 not acknowledged',
  ].join('\n')
  const r = readAnswer(text)
  eq([...r.blocks].map(([id, b]) => [id, b.part, b.state]), [['r1', 'reach', 'planned-built'], ['r2', 'reach', 'pending'], ['r3', 'reach', 'built-differently']], 'the Reach part is read per entry')
  eq(r.unplanned, [{ part: 'reach', line: '~ def:src/pay.js#pay  names refresh, whose contract changed' }], 'and its unplanned lines, with their part')
  const delta = { schema: 1, spec: 'x', data: [], architecture: [], reach: [
    { id: 'r1', target: 'def:src/session.js#refresh', disposition: 'change', why: 'slice 1 takes the clock', slice: 1, origin: 'planned' },
    { id: 'r2', target: 'def:src/login.js#login', disposition: 'change', why: 'slice 2 signs with the new key', slice: 2, origin: 'planned' },
    { id: 'r3', target: 'def:src/cart.js#total', disposition: 'unaffected', why: 'it never reads the session', origin: 'planned' },
  ] }
  const items = deltaItems(delta, r, () => 'h')
  eq(items.map((i) => [i.id, i.part, i.op, i.target, i.state, i.slice, i.detail]), [
    ['r1', 'reach', 'change', 'def:src/session.js#refresh', 'planned-built', 1, ['changed in the branch: modified refresh']],
    ['r2', 'reach', 'change', 'def:src/login.js#login', 'pending', 2, ['not changed in the branch']],
    ['r3', 'reach', 'unaffected', 'def:src/cart.js#total', 'built-differently', null, ['changed in the branch, though the design says unaffected: modified total']],
  ], 'each reach entry is an item, its disposition standing for the op')
  eq(driftOf({ items, unplanned: r.unplanned }), [
    { kind: 'reach-not-changed', text: 'reach r2: planned to change, not changed (def:src/login.js#login)', ack: 'r2' },
    { kind: 'reach-changed-anyway', text: 'reach r3: changed, though the design says unaffected (def:src/cart.js#total): modified total', ack: 'r3' },
    { kind: 'reach-outside', text: 'reach: ~ def:src/pay.js#pay  names refresh, whose contract changed' },
  ], 'the three kinds of reach drift, each with what to look at')
  ok(['reach-not-changed', 'reach-changed-anyway', 'reach-outside'].every((k) => typeof EXPLAIN[k] === 'string' && EXPLAIN[k].length > 40), 'each kind of reach drift is explained')

  // a reach entry's guarantee travels with its why: the report's item, recap.md, the kept-unplanned drift line and the page
  const G = 'the web client always sends an owner'
  const withG = readAnswer(['Reach: 1 entry in the delta', '  pending  r4  change def:src/notes.js#create', '    not changed in the branch', `    guarantee: ${G}`, '    why: the server checks it now · not acknowledged',
    'Summary: 0 planned and built · 1 pending · 0 built differently · 0 acknowledged · 0 stale · 1 not acknowledged'].join('\n'))
  const gItems = deltaItems({ schema: 1, spec: 'x', reach: [{ id: 'r4', target: 'def:src/notes.js#create', disposition: 'change', why: 'the server checks it now', guarantee: G, slice: 1, origin: 'unplanned' }] }, withG, () => 'h')
  eq([gItems[0].guarantee, gItems[0].detail], [G, ['not changed in the branch']], 'a reach item carries its guarantee, and its detail does not repeat it')
  eq(deltaItems(delta, r, () => 'h').map((i) => 'guarantee' in i), [false, false, false], 'an entry without one has no guarantee key')
  const gDrift = driftOf({ items: gItems })
  ok(gDrift.some((d) => d.kind === 'kept-unplanned' && d.text === `reach r4: kept outside the plan by the implementer: the server checks it now (guarantee: ${G})`), `the kept-unplanned line names the guarantee (${JSON.stringify(gDrift)})`)
  const md = markdown({ kind: 'recap', title: 't', at: 'now', base: 'main', delta: null, tasks: [], items: gItems, drift: gDrift, rules: [], unplanned: [], counts: counts(gItems, gDrift) })
  ok(md.includes(`  - guarantee: ${G}\n  - why: the server checks it now`), `recap.md prints the guarantee just before the why (${md.slice(0, 600)})`)
  const { reviewClient } = await import('../tools/graph/lib/review-view.mjs')
  const el = (tag, attrs, ...kids) => ({ tag, kids: kids.flat(Infinity), innerHTML: '' })
  const words = (e) => (e === null || e === undefined || e === false ? '' : typeof e === 'string' || typeof e === 'number' ? String(e) : (e.kids || []).map(words).join(' '))
  const page = words(reviewClient({ D: { view: { kind: 'after', review: { kind: 'recap', id: 'x', title: 't', at: '2026-12-10T10:00:00.000Z', base: 'main', items: gItems, tasks: [], drift: gDrift, counts: counts(gItems, gDrift) } } }, h: el, st: { tab: 'review' }, render: () => {} }).view())
  ok(page.includes(`guarantee: ${G} why: the server checks it now`), `the page shows the guarantee before the why (${page.slice(0, 300)})`)
}

console.log('\n2b · the tables a review touches, as the pane draws them')
{
  const { tableCards } = await import('./change-review.mjs')
  const { parseTarget } = await import('../tools/graph/lib/data/delta.mjs')
  const { tablesSvg } = await import('../tools/graph/lib/review-svg.mjs')
  const f = (name, raw, nullable = true) => ({ name, type: { raw, norm: raw.toLowerCase() }, nullable })
  const model = { stores: [{ id: 'app:db', entities: [{ name: 'orders', fields: [f('id', 'INTEGER', false), f('total', 'INTEGER', false), f('note', 'TEXT'), f('cache', 'TEXT')], keys: [{ role: 'primary', parts: ['id'] }] }] }] }
  const baseModel = { stores: [{ id: 'app:db', entities: [{ name: 'orders', fields: [f('id', 'INTEGER', false), f('total', 'INTEGER', false), f('legacy', 'TEXT')], keys: [{ role: 'primary', parts: ['id'] }] }] }] }
  const items = [
    { id: 'd-note', part: 'data', op: 'add', target: 'app:db/orders.note', state: 'planned-built', after: { type: 'TEXT', nullable: true }, detail: [], why: 'a note' },
    { id: 'd-total', part: 'data', op: 'change', target: 'app:db/orders.total', state: 'built-differently', after: { type: 'BIGINT' }, detail: ['planned → built: type BIGINT → INTEGER'], why: 'big sums' },
    { id: 'd-tag', part: 'data', op: 'add', target: 'app:db/orders.tag', state: 'pending', after: { type: 'TEXT', nullable: true }, detail: [], why: 'tags' },
    { id: 'd-refunds', part: 'data', op: 'add', target: 'app:db/refunds', state: 'pending', after: { fields: [{ name: 'id', type: 'INTEGER', nullable: false }, { name: 'amount', type: 'INTEGER', nullable: false }] }, detail: [], why: 'refunds' },
  ]
  const unplanned = [{ part: 'data', line: '+ app:db/orders.cache  TEXT, nullable  — db/0003.sql:1' }, { part: 'data', line: '- app:db/orders.legacy  TEXT  — was db/0001.sql:4' }, { part: 'flows', line: '+ shop/state:x' }]
  const cards = tableCards('recap', items, unplanned, { model, baseModel, parseTarget })
  eq(cards.map((c) => [c.name, c.isNew, c.rows.map((r) => `${r.pk ? 'PK ' : ''}${r.name}:${r.mark || '-'}`)]), [
    ['orders', false, ['PK id:-', 'total:diff', 'note:built', 'cache:unpl', 'tag:pend', 'legacy:gone']],
    ['refunds', true, ['id:pend', 'amount:pend']],
  ], 'each table as built: a column built as planned, built differently, still to build, not in the plan, removed and put back from the base; a new table from its planned columns')
  eq(tableCards('before', items.slice(2, 3), [], { model, parseTarget })[0].rows.map((r) => `${r.name}:${r.mark || '-'}`), ['id:-', 'total:-', 'note:-', 'cache:-', 'tag:add'], 'before: the table as it is, the planned column to add')
  const svg = tablesSvg(cards, { title: 't <x> & "y"' })
  ok(svg && svg.length < 131072 && !/<script/i.test(svg) && svg.includes('t &lt;x&gt; &amp; &quot;y&quot;') && /class="row-gone"/.test(svg) && /class="row-unpl"/.test(svg), 'the drawing: escaped, standalone, every mark drawn')
  const fresh = tableCards('before', items.slice(3), [], { model, parseTarget, neighbours: false })
  eq([drawsNothing(tablesSvg(fresh, { title: 'new', form: 'today' })), drawsNothing(tablesSvg(fresh, { title: 'new' })), drawsNothing(tablesSvg(cards, { title: 'today', form: 'today' }))], [true, false, false], "today's form of a table the plan adds draws nothing; its change, and a table that is there, draw something")
}

console.log('\n3 · on a real repository: before, recap, ack, list')
{
  const { findDeps } = await import('../tools/graph/lib/deps.mjs')
  if (!findDeps()) console.log('   - skipped: parser runtime not installed (npm ci --prefix tools/graph)')
  else {
    const P = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-review-')))
    const SCRIPT = path.join(HERE, 'change-review.mjs')
    const GRAPH = path.join(HERE, '..', 'tools', 'graph', 'graph.mjs')
    const env = { ...process.env, GRIMOIRE_GRAPH_FRESH_MS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' }
    const git = (...a) => { const r = spawnSync('git', ['-C', P, ...a], { encoding: 'utf8', env }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim() }
    const put = (p, s) => { mkdirSync(path.dirname(path.join(P, p)), { recursive: true }); writeFileSync(path.join(P, p), typeof s === 'string' ? s : JSON.stringify(s, null, 2) + '\n') }
    const run = (...a) => spawnSync(process.execPath, [SCRIPT, ...a, '--root', P], { encoding: 'utf8', env })
    try {
      put('src/app.js', 'export function app() { return 1 }\n')
      const map = { schema: 1, title: 'shop', states: [{ id: 'home', label: 'Home', start: true }, { id: 'cart', label: 'Cart', end: true }], steps: [{ from: 'home', to: 'cart', label: 'you open the cart' }], rules: [] }
      put('docs/architecture/shop.flows.json', map)
      put('docs/specs/2026-12-01-pay-design.md', '# Pay\n')
      const DELTA = 'docs/specs/2026-12-01-pay.delta.json'
      put(DELTA, { schema: 1, spec: 'docs/specs/2026-12-01-pay-design.md', data: [], architecture: [], flows: [
        { id: 'f-paid', op: 'add', target: 'state:paid', after: { label: 'Order paid' }, why: 'the user sees the order went through', slice: 1, origin: 'planned' },
        { id: 'f-pay', op: 'add', target: 'step:cart->paid', after: { label: 'you pay' }, why: 'paying from the cart', slice: 1, origin: 'planned' },
        { id: 'f-cart', op: 'change', target: 'state:cart', after: { label: 'Your cart' }, why: 'the cart is the user\'s', slice: 2, origin: 'planned' },
      ] })
      git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'base')
      const ix = spawnSync(process.execPath, ['--no-warnings', GRAPH, 'index', '--root', P], { encoding: 'utf8', env })
      ok(ix.status === 0, `the project indexes (${ix.stderr.trim().slice(-160)})`)
      put('tasks.json', [{ id: 't1', title: 'pay from the cart', slice: 1 }, { id: 't2', title: 'rename the cart', slice: 2 }])
      const b = run('before', '--delta', DELTA, '--tasks', path.join(P, 'tasks.json'), '--id', 'pay-1')
      ok(b.status === 0 && /before pay-1: 3 planned change\(s\) · 3 to acknowledge/.test(b.stdout), `before: three planned changes to acknowledge (${(b.stdout + b.stderr).trim().slice(0, 300)})`)
      const before = JSON.parse(readFileSync(path.join(P, '.grimoire/changes/pay-1/before.json'), 'utf8'))
      eq(before.items.map((i) => [i.id, i.part, i.state, i.slice]), [['f-paid', 'flows', 'pending', 1], ['f-pay', 'flows', 'pending', 1], ['f-cart', 'flows', 'pending', 2]], 'before: each change pending, in its slice')
      const md = readFileSync(path.join(P, '.grimoire/changes/pay-1/before.md'), 'utf8')
      ok(/### slice 1\n\n- task t1: pay from the cart\n\n\*\*User flows\*\*\n\n- `f-paid` add `state:paid` · \*\*pending\*\*/.test(md) && /now → planned: label "Cart" → "Your cart"/.test(md), `before.md: each batch with its tasks and changes, a change with now → planned (${md.slice(0, 500)})`)

      // the branch: two changes built (one another way), one not, one state nobody planned
      git('switch', '-q', '-c', 'feat')
      put('docs/architecture/shop.flows.json', { ...map, states: [...map.states, { id: 'paid', label: 'Order paid', end: true }, { id: 'help', label: 'Help', end: true }], steps: [...map.steps, { from: 'cart', to: 'paid', label: 'you pay now' }, { from: 'home', to: 'help', label: 'you ask for help' }] })
      git('commit', '-qam', 'pay')
      put('result.json', { done: [{ id: 't1' }], needsAttention: [{ id: 't2' }], blocked: [], replans: 0 })
      const rc = run('recap', '--delta', DELTA, '--base', 'main', '--tasks', path.join(P, 'tasks.json'), '--result', path.join(P, 'result.json'), '--id', 'pay-1')
      ok(rc.status === 0, `recap runs (${(rc.stdout + rc.stderr).trim().slice(0, 400)})`)
      const recap = JSON.parse(readFileSync(path.join(P, '.grimoire/changes/pay-1/recap.json'), 'utf8'))
      eq(recap.items.map((i) => [i.id, i.state]), [['f-paid', 'planned-built'], ['f-pay', 'built-differently'], ['f-cart', 'pending']], 'recap: built as planned, built another way, not built')
      eq(recap.drift.map((d) => d.kind), ['built-differently', 'not-built', 'unplanned', 'unplanned', 'needs-attention'], 'recap: the drift, in reading order: what was built differently, not built, done outside the plan, and the task that needs attention')
      ok(recap.drift.some((d) => d.text.includes('state:help')) && recap.drift.some((d) => /planned → built: label "you pay" → "you pay now"/.test(d.text)), `recap: the unplanned state and how the step differs are named (${recap.drift.map((d) => d.text).join(' | ').slice(0, 400)})`)

      // acknowledging: one change, then the rest and the report
      const one = run('ack', '--id', 'pay-1', '--change=f-paid', '--by', 'Ada') // the pane's form
      ok(one.status === 0 && /acknowledged by Ada at .*: change\(s\) f-paid/.test(one.stdout), `ack one change (${(one.stdout + one.stderr).trim()})`)
      const d1 = JSON.parse(readFileSync(path.join(P, DELTA), 'utf8'))
      const { changeHash } = await import('../tools/graph/lib/data/delta.mjs')
      eq([d1.flows[0].ack.by, d1.flows[0].ack.hash === changeHash(d1.flows[0]), d1.flows[1].ack], ['Ada', true, undefined], 'the delta holds the acknowledgement: who, and the change\'s hash; the others untouched')
      eq(listReports(P).map((r) => [r.kind, r.toAck.map((x) => x.id), !!r.acked]), [['recap', ['f-pay', 'f-cart'], false], ['before', ['f-pay', 'f-cart'], false]], 'list: newest first, what is left to acknowledge')
      ok(run('ack', '--id', 'pay-1', '--change', 'nope').status === 1, 'a change the delta does not have is refused')
      const all = run('ack', '--id', 'pay-1', '--all', '--by', 'Ada')
      ok(all.status === 0, `ack all (${all.stdout.trim()})`)
      eq(listReports(P).map((r) => [r.toAck.length, r.acked && r.acked.by]), [[0, 'Ada'], [0, 'Ada']], 'after ack --all: nothing left, both reports acknowledged')
      ok(run('ack', '--id', '../x').status === 1 && run('recap', '--base', '-x').status === 2, 'a report id outside the folder, and a ref git would read as an option, are refused')
      ok(run('ack', '--id', 'pay-1', '--all', '--change', 'f-pay').status === 2, '--all with --change is refused: one acknowledgement says what it covers')
      const { validateDelta } = await import('../tools/graph/lib/data/delta.mjs')
      ok(validateDelta({ schema: 1, spec: 's', data: [], architecture: [], flows: [{ id: '--all', op: 'add', target: 'state:x', after: { label: 'X' }, why: 'w', origin: 'planned' }] }).some((e) => /never starts with -/.test(e)), 'a change id that reads as an option (--all) never validates')
    } finally { rmSync(P, { recursive: true, force: true }) }
  }
}

console.log('\n4 · on a real repository: the change drawn, and the page opening on it')
{
  const { findDeps } = await import('../tools/graph/lib/deps.mjs')
  if (!findDeps()) console.log('   - skipped: parser runtime not installed (npm ci --prefix tools/graph)')
  else {
    const P = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-drawn-')))
    const REPO = path.basename(P)
    const SCRIPT = path.join(HERE, 'change-review.mjs')
    const GRAPH = path.join(HERE, '..', 'tools', 'graph', 'graph.mjs')
    const env = { ...process.env, GRIMOIRE_GRAPH_FRESH_MS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' }
    const git = (...a) => { const r = spawnSync('git', ['-C', P, ...a], { encoding: 'utf8', env }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim() }
    const put = (p, s) => { mkdirSync(path.dirname(path.join(P, p)), { recursive: true }); writeFileSync(path.join(P, p), typeof s === 'string' ? s : JSON.stringify(s, null, 2) + '\n') }
    try {
      put('src/app.js', 'export function app() { return 1 }\n')
      put('db/migrations/0001_init.sql', [
        'CREATE TABLE buyers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT, city TEXT);',
        'CREATE TABLE orders (id INTEGER PRIMARY KEY AUTOINCREMENT, buyer_id INTEGER NOT NULL REFERENCES buyers(id), total INTEGER NOT NULL);',
        'CREATE TABLE refunds (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id), amount INTEGER NOT NULL);',
        'CREATE TABLE audit (id INTEGER PRIMARY KEY AUTOINCREMENT, what TEXT);',
      ].join('\n') + '\n')
      put('docs/architecture/shop.architecture.json', { schema: 1, title: 'shop', components: [{ id: 'web', label: 'Web', type: 'frontend' }, { id: 'app', label: 'App', type: 'backend', paths: ['src'] }, { id: 'db', label: 'Orders database', type: 'database' }, { id: 'mail', label: 'Mail', type: 'external' }], connections: [{ from: 'web', to: 'app', label: 'HTTP' }, { from: 'app', to: 'db', label: 'SQL' }, { from: 'mail', to: 'web', label: 'links' }] })
      const ids = ['home', 'list', 'item', 'cart', 'pay', 'done']
      put('docs/architecture/shop.flows.json', { schema: 1, title: 'shop', states: ids.map((id, i) => ({ id, label: id[0].toUpperCase() + id.slice(1), ...(i === 0 ? { start: true } : {}), ...(i === ids.length - 1 ? { end: true } : {}) })), steps: ids.slice(1).map((id, i) => ({ from: ids[i], to: id, label: `you go to ${id}` })), rules: [] })
      put('docs/specs/2026-12-01-note-design.md', '# A note on each order\n')
      const DELTA = 'docs/specs/2026-12-01-note.delta.json'
      put(DELTA, { schema: 1, spec: 'docs/specs/2026-12-01-note-design.md',
        data: [{ id: 'd-note', op: 'add', target: `${REPO}:db/migrations/orders.note`, after: { type: 'TEXT', nullable: true }, why: 'a note on the order', slice: 1, origin: 'planned' }],
        architecture: [
          { id: 'a-queue', op: 'add', target: 'component:queue', after: { label: 'Notes queue', type: 'messagebus' }, why: 'notes sent later', slice: 1, origin: 'planned' },
          { id: 'a-send', op: 'add', target: 'connection:app->queue', after: { label: 'sends notes' }, why: 'the app queues them', slice: 1, origin: 'planned' },
        ],
        flows: [{ id: 'f-pay', op: 'change', target: 'state:pay', after: { label: 'Pay, with a note' }, why: 'the note is written while paying', slice: 1, origin: 'planned' }] })
      git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'base')
      const ix = spawnSync(process.execPath, ['--no-warnings', GRAPH, 'index', '--root', P], { encoding: 'utf8', env })
      ok(ix.status === 0, `the project indexes (${ix.stderr.trim().slice(-160)})`)
      const b = spawnSync(process.execPath, [SCRIPT, 'before', '--root', P, '--delta', DELTA, '--id', 'note-1'], { encoding: 'utf8', env })
      ok(b.status === 0, `before runs (${(b.stdout + b.stderr).trim().slice(0, 300)})`)
      const dir = path.join(P, '.grimoire/changes/note-1')
      const report = JSON.parse(readFileSync(path.join(dir, 'before.json'), 'utf8'))
      eq(report.diagrams.map((d) => [d.kind, d.file]), [['flows', 'before.flows-shop.svg'], ['tables', 'before.tables.svg'], ['arch', 'before.arch.svg']], 'the three drawings beside the report, in the order the page shows them')
      const svg = (f) => readFileSync(path.join(dir, f), 'utf8')
      const all = (text, re) => [...text.matchAll(re)].map((m) => m[1])
      const tb = svg('before.tables.svg'), fl = svg('before.flows-shop.svg'), ar = svg('before.arch.svg')
      eq(all(tb, /<g class="([^"]+)" data-tbl="([^"]+)"/g).map((c, i) => `${c}:${all(tb, /data-tbl="([^"]+)"/g)[i]}`), ['tbl t-chg:orders', 'tbl nb:buyers', 'tbl nb:refunds'], 'the tables: the changed one, and its two foreign key neighbours in gray; a table no key joins is left out')
      eq(all(tb, /data-fk="([^"]+)"/g).sort(), ['orders>buyers', 'refunds>orders'], 'the foreign key lines between them')
      ok(/<g class="row-add">/.test(tb) && />note</.test(tb) && /\+ 3 more/.test(tb) && /\+ 1 more/.test(tb), 'the planned column marked to add; a neighbour shows its keys and counts the rest')
      eq(all(fl, /data-id="([^"]+)"/g), ['cart', 'pay', 'done'], 'the flow: the changed state and one step either side')
      ok(/>\+3 states</.test(fl), 'the rest of the map counted')
      eq(all(ar, /<g class="([^"]*)" data-id="([^"]+)"/g), ['nb', 'nb', 'nb', 'm-prop'], 'the architecture: the new component green, what it joins and one hop around in gray')
      eq(all(ar, /data-id="([^"]+)"/g), ['web', 'app', 'db', 'queue'], 'the change and one hop around it')
      ok(/>\+1 component</.test(ar) && /left out: Mail/.test(ar), 'the rest of the diagram counted and named')
      eq(report.diagrams.map((d) => d.alt), ['shop, user flows: 1 to change', 'orders: 1 to add; 2 neighbours in gray', 'shop, architecture: 2 proposed, not built'], 'each with words for a surface that draws no SVG')
      eq(report.diagrams.map((d) => d.today), [
        { title: 'shop: today', file: 'before.flows-shop.today.svg', alt: 'shop, user flows, with no change marked' },
        { title: 'The table this plan changes: today', file: 'before.tables.today.svg', alt: 'orders, with no change marked; 2 neighbours in gray' },
        { title: 'shop: today', file: 'before.arch.today.svg', alt: 'shop, architecture, with no change marked' },
      ], "each drawing's today form beside it, for the videos")
      const tt = svg('before.tables.today.svg'), ft = svg('before.flows-shop.today.svg'), at = svg('before.arch.today.svg')
      ok(!/class="row-add"/.test(tt) && !/>note</.test(tt) && /data-tbl="orders"/.test(tt), 'the tables today: the planned column is not there yet, and no mark')
      eq(all(ft, /data-id="([^"]+)"/g), ['cart', 'pay', 'done'], 'the flow today: the same states, around the change')
      ok(!/class="[^"]*m-chg/.test(ft) && /class="[^"]*m-chg/.test(fl), 'with no change mark, where the change form has one')
      eq(all(at, /data-id="([^"]+)"/g), ['web', 'app', 'db'], 'the architecture today: the component the plan adds is not there')
      const { stubPage, dataOf } = await import('../tools/graph/tests/data-kit.mjs')
      const html = readFileSync(path.join(dir, 'before.html'), 'utf8')
      eq(dataOf(html).view.review.drawings.map((d) => [d.kind, d.svg === svg(report.diagrams.find((x) => x.kind === d.kind).file)]), [['flows', true], ['tables', true], ['arch', true]], 'the page carries the same drawings')
      const pg = await stubPage(html, '')
      const rv = pg.find((n) => n.attrs && n.attrs.class === 'review')
      eq([rv.kids[0].attrs.class, rv.kids[1].attrs.class], ['rvhead', 'rvdraw'], 'the page\'s first view is the drawings, under its heading')
      eq(pg.all((n) => n.attrs && n.attrs['data-place']).map((n) => n.attrs['data-place']), ['screens', 'flow', 'data', 'architecture'], 'screens, flow, data, architecture, in that order')
      ok(/No designed screen yet/.test(pg.textOf(pg.find((n) => n.attrs && n.attrs['data-place'] === 'screens'))), 'the screens: an empty place for now')
      ok(pg.find((n) => n.tagName === 'DETAILS') && /The plan, batch by batch/.test(pg.textOf(pg.find((n) => n.tagName === 'DETAILS'))), 'the batch-by-batch list folded under the drawings')
    } finally { rmSync(P, { recursive: true, force: true }) }
  }
}

console.log('\n4b · the designed screens: before, beside today; the recap, beside what was built')
{
  // The design beside the delta, drawn with no Chrome (REEL_CHROME names none): each designed side says
  // why it is not drawn. The pictures themselves are scripts/design-render.test.mjs's, which drives Chrome.
  const { findDeps } = await import('../tools/graph/lib/deps.mjs')
  if (!findDeps()) console.log('   - skipped: parser runtime not installed (npm ci --prefix tools/graph)')
  else {
    const P = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-screens-')))
    const H = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-sigma-hub-')))
    const SCRIPT = path.join(HERE, 'change-review.mjs')
    const GRAPH = path.join(HERE, '..', 'tools', 'graph', 'graph.mjs')
    const env = { ...process.env, REEL_CHROME: path.join(H, 'no-chrome'), GRIMOIRE_GRAPH_FRESH_MS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' }
    const git = (...a) => { const r = spawnSync('git', ['-C', P, ...a], { encoding: 'utf8', env }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim() }
    const put = (p, s) => { mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(p, typeof s === 'string' || Buffer.isBuffer(s) ? s : JSON.stringify(s, null, 2) + '\n') }
    const run = (...a) => spawnSync(process.execPath, [SCRIPT, ...a, '--root', P], { encoding: 'utf8', env })
    try {
      put(path.join(P, 'src/app.js'), 'export function app() { return 1 }\n')
      put(path.join(P, 'docs/architecture/shop.flows.json'), { schema: 1, title: 'shop', states: [{ id: 'home', label: 'Home', start: true }, { id: 'list', label: 'List', end: true }], steps: [{ from: 'home', to: 'list', label: 'you open the list' }], rules: [] })
      put(path.join(P, 'docs/specs/2026-12-03-look-design.md'), '# A new look\n')
      const DELTA = 'docs/specs/2026-12-03-look.delta.json'
      put(path.join(P, DELTA), { schema: 1, spec: 'docs/specs/2026-12-03-look-design.md', data: [], architecture: [], flows: [{ id: 'f-list', op: 'change', target: 'state:list', after: { label: 'Your list' }, why: 'the list is the user\'s', slice: 1, origin: 'planned' }] })
      // the design beside the delta: today's home, the home and the list changed, a new settings screen
      const DESIGN = path.join(P, 'docs/specs/2026-12-03-look.design')
      cpSync(path.join(HERE, 'fixtures/design/render-ok'), DESIGN, { recursive: true })
      const side = JSON.parse(readFileSync(path.join(DESIGN, 'design.json'), 'utf8'))
      side.canvas = { slug: 'canvas-slug-1', version: 'v1', synced: {} }
      side.boards = {
        'Card.dc.html': { role: 'today', state: 'sigma://garden/ios/screens-home--default', route: '/home', source: { artboard: 'sigma/design/garden/screens/project/screens-home--default.dc.html', treeHash: 'h1' } },
        'Holes.dc.html': { role: 'changed', state: 'sigma://garden/ios/screens-home--default', route: '/home' },
        'For.dc.html': { role: 'changed', state: 'sigma://garden/ios/screens-list--default', route: '/list' },
        'Page.dc.html': { role: 'new', state: null, route: '/settings' },
      }
      put(path.join(DESIGN, 'design.json'), side)
      git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'base')
      const ix = spawnSync(process.execPath, ['--no-warnings', GRAPH, 'index', '--root', P], { encoding: 'utf8', env })
      ok(ix.status === 0, `the project indexes (${ix.stderr.trim().slice(-160)})`)

      // a --design that names no design folder is refused before the report's folder is made
      const bad = run('before', '--delta', DELTA, '--design', 'docs/specs/nope.design', '--id', 'look-bad')
      eq([bad.status, bad.stderr.trim()], [1, 'change-review: --design docs/specs/nope.design: no canvas.json there: not a design folder'], 'a bad --design: refused, and says why')
      ok(!existsSync(path.join(P, '.grimoire/changes/look-bad')), 'a bad --design leaves no empty report folder behind')

      const b = run('before', '--delta', DELTA, '--id', 'look-1')
      ok(b.status === 0, `before runs (${(b.stdout + b.stderr).trim().slice(0, 300)})`)
      const dir = path.join(P, '.grimoire/changes/look-1')
      const before = JSON.parse(readFileSync(path.join(dir, 'before.json'), 'utf8'))
      const notDrawn = { png: null, size: null, cause: { kind: 'no-chrome', text: `REEL_CHROME names ${path.join(H, 'no-chrome')}, which does not exist` } }
      const board = (file, title, role, state, route, today = null) => ({ file, title, role, state, route, designed: notDrawn, today })
      eq(before.design, {
        folder: 'docs/specs/2026-12-03-look.design', canvas: 'canvas-slug-1', why: null,
        boards: [
          board('Holes.dc.html', 'Holes', 'changed', 'sigma://garden/ios/screens-home--default', '/home', { file: 'Card.dc.html', png: null }),
          board('For.dc.html', 'For', 'changed', 'sigma://garden/ios/screens-list--default', '/list'),
          board('Card.dc.html', 'Card', 'today', 'sigma://garden/ios/screens-home--default', '/home'),
          board('Page.dc.html', 'Page', 'new', null, '/settings'),
        ],
      }, 'before: the design beside the delta, each artboard with its render and the today artboard of its state; the built side is the recap\'s')
      const bmd = readFileSync(path.join(dir, 'before.md'), 'utf8')
      ok(bmd.includes('## The designed screens\n\nThe design `docs/specs/2026-12-03-look.design` (canvas `canvas-slug-1`).\n\n- `Holes.dc.html` (changed, sigma://garden/ios/screens-home--default): not drawn: REEL_CHROME names') && bmd.includes(' · today: `Card.dc.html`'), `before.md: each designed screen in words (${bmd.slice(0, 300)})`)

      // the capture after the build: the home screen holds a picture, the list was never captured
      const capture = path.join(H, 'sigma', 'captures', 'garden')
      const picture = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
      put(path.join(H, 'grimoire.config.json'), { repos: [{ name: 'garden', path: '.' }], sigma: { apps: [{ name: 'garden', repo: '.', kind: 'rn', build: 'sigma/garden.build.json' }] } })
      put(path.join(capture, 'images', 'aa11.png'), picture)
      put(path.join(capture, 'manifest.json'), { version: 1, commit: 'c0ffee', treeHash: 't', dirty: false, platforms: {}, stories: [
        { id: 'screens-home--default', title: 'Home', name: 'Default', level: 'screen', platform: 'ios', status: 'captured', durationMs: 1, image: { hash: 'aa11', width: 1170, height: 2532 }, tree: null, failure: null, clip: null, quarantine: null },
      ] })
      const rc = run('recap', '--delta', DELTA, '--base', 'main', '--id', 'look-1', '--sigma', H)
      ok(rc.status === 0, `recap runs (${(rc.stdout + rc.stderr).trim().slice(0, 300)})`)
      const recap = JSON.parse(readFileSync(path.join(dir, 'recap.json'), 'utf8'))
      const built = recap.design.boards.map((x) => [x.file, x.built])
      eq(built, [
        ['Holes.dc.html', { app: 'garden', platform: 'ios', state: 'screens-home--default', image: 'design/built/garden-ios-screens-home--default.png', size: { width: 1170, height: 2532 }, missing: null }],
        ['For.dc.html', { app: 'garden', platform: 'ios', state: 'screens-list--default', image: null, size: null, missing: 'the capture holds no state screens-list--default on ios: it was never captured, or it no longer exists' }],
        ['Card.dc.html', null],
        ['Page.dc.html', { app: null, platform: null, state: null, image: null, size: null, missing: 'a new screen: no state of the catalog has its route /settings yet: build it, then capture it' }],
      ], 'recap: each designed screen beside the picture of its state after the build; a state the capture lacks is missing, and says why')
      ok(readFileSync(path.join(dir, 'design/built/garden-ios-screens-home--default.png')).equals(picture), 'the built picture copied beside the report, so it reads alone')
      eq(recap.design.states, [{ app: 'garden', platform: 'ios', ids: ['screens-home--default', 'screens-list--default'] }], 'the states the design names, for `sigma recapture --states`')
      eq(recap.drift.filter((d) => d.kind === 'design-missing').map((d) => d.text), [
        'screen For.dc.html (sigma://garden/ios/screens-list--default): the capture holds no state screens-list--default on ios: it was never captured, or it no longer exists',
        'screen Page.dc.html (/settings): a new screen: no state of the catalog has its route /settings yet: build it, then capture it',
      ], 'recap: each designed screen the capture lacks is drift, with its reason')
      ok(/^A screen the design names is not in the capture/.test(recap.explain['design-missing']), 'and the kind says what it means and what to do')
      const rmd = readFileSync(path.join(dir, 'recap.md'), 'utf8')
      ok(rmd.includes('## Designed beside built') && rmd.includes(' · built: `design/built/garden-ios-screens-home--default.png`') && rmd.includes(' · built: missing: the capture holds no state screens-list--default'), 'recap.md: designed beside built, in words')

      const { stubPage } = await import('../tools/graph/tests/data-kit.mjs')
      const html = readFileSync(path.join(dir, 'recap.html'), 'utf8')
      ok(/img-src data:;/.test(html), 'the page admits inline pictures, and only those')
      const pg = await stubPage(html, '')
      const place = pg.find((n) => n.attrs && n.attrs['data-place'] === 'screens')
      const screens = pg.all((n) => n.attrs && n.attrs['data-screen'])
      eq(screens.map((n) => n.attrs['data-screen']), ['Holes.dc.html', 'For.dc.html', 'Page.dc.html'], 'the page: each new or changed screen, today\'s own artboard left out')
      const under = (n, pred, out = []) => { if (n && typeof n === 'object') { if (pred(n)) out.push(n); for (const k of n.kids || []) under(k, pred, out) } return out }
      const sides = (n) => under(n, (x) => x.attrs && x.attrs['data-side']).map((x) => [x.attrs['data-side'], under(x, (y) => y.tagName === 'IMG').length ? 'picture' : pg.textOf(x)])
      eq(screens.map(sides), [
        [['designed', `Not drawnREEL_CHROME names ${path.join(H, 'no-chrome')}, which does not existdocs/specs/2026-12-03-look.design/Holes.dc.html · canvas canvas-slug-1Designed`], ['built', 'picture']],
        [['designed', `Not drawnREEL_CHROME names ${path.join(H, 'no-chrome')}, which does not existdocs/specs/2026-12-03-look.design/For.dc.html · canvas canvas-slug-1Designed`], ['built', 'Missingthe capture holds no state screens-list--default on ios: it was never captured, or it no longer existsBuilt']],
        [['designed', `Not drawnREEL_CHROME names ${path.join(H, 'no-chrome')}, which does not existdocs/specs/2026-12-03-look.design/Page.dc.html · canvas canvas-slug-1Designed`], ['built', 'Missinga new screen: no state of the catalog has its route /settings yet: build it, then capture itBuilt']],
      ], 'designed beside built: a picture, or a card saying why it is missing; a designed side not drawn names its artboard and its canvas')
      eq(under(screens[0], (y) => y.tagName === 'IMG')[0].attrs.src, `data:image/png;base64,${picture.toString('base64')}`, 'the built picture inline')
      ok(place && pg.all((n) => n.attrs && n.attrs['data-place']).map((n) => n.attrs['data-place'])[0] === 'screens', 'the recap draws the screens first, then the flow')
    } finally { rmSync(P, { recursive: true, force: true }); rmSync(H, { recursive: true, force: true }) }
  }
}

console.log('\n4c · the designed screens: a render that could not run says why; the page inlines at most so many bytes of pictures')
{
  const T = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-designof-')))
  try {
    // design.mjs render exits 1 only when an artboard is not drawn: a design it cannot read at all is
    // exit 2, and its one line on stderr is the reason, never a pair run on a render that never happened
    const broken = path.join(T, 'broken.design')
    mkdirSync(broken, { recursive: true })
    writeFileSync(path.join(broken, 'canvas.json'), '{ not json')
    const report = path.join(T, 'report1')
    mkdirSync(report, { recursive: true })
    eq(designOf('before', broken, { root: T, dir: report }), { folder: 'broken.design', canvas: null, why: 'design.mjs render failed: design render: canvas.json: not JSON', boards: [] }, 'a design the render cannot read: the render\'s own reason')
    // a crash (a file the staging copy cannot take) is exit 2 too, its message surfaced
    const made = spawnSync('mkfifo', [path.join(T, 'x')], { encoding: 'utf8' })
    if (made.error) console.log('   - skipped: the crash case needs mkfifo')
    else {
      rmSync(path.join(T, 'x'), { force: true })
      const crash = path.join(T, 'crash.design')
      cpSync(path.join(HERE, 'fixtures/design/render-faults'), crash, { recursive: true })
      spawnSync('mkfifo', [path.join(crash, 'pipe')])
      const got = designOf('before', crash, { root: T, dir: path.join(T, 'report2') })
      ok(/^design\.mjs render failed: design render: \S/.test(got.why) && !/\n/.test(got.why) && got.boards.length === 0, `a render that crashes: its stderr in the reason, on one line (${got.why})`)
    }

    // the page's pictures inline up to a cap: past it, a side is a card that says so, with its path
    const dir = path.join(T, 'report3')
    mkdirSync(path.join(dir, 'design', 'built'), { recursive: true })
    for (const f of ['design/A.png', 'design/B.png', 'design/built/a.png', 'design/built/b.png']) writeFileSync(path.join(dir, f), Buffer.alloc(10, 1))
    const side = (png) => ({ png, size: { width: 120, height: 80 }, cause: null })
    const design = { folder: 'docs/specs/x.design', canvas: 'c1', why: null, boards: [
      { file: 'A.dc.html', title: 'A', role: 'changed', state: 's-a', route: null, designed: side('design/A.png'), today: null, built: { app: 'g', platform: 'ios', state: 's-a', image: 'design/built/a.png', size: null, missing: null } },
      { file: 'B.dc.html', title: 'B', role: 'changed', state: 's-b', route: null, designed: side('design/B.png'), today: null, built: { app: 'g', platform: 'ios', state: 's-b', image: 'design/built/b.png', size: null, missing: null } },
    ] }
    const shown = screensOf('recap', design, dir, { maxInline: 25 }).map((s) => [s.file, [s.designed.src ? 'inline' : s.designed.why, s.beside.src ? 'inline' : s.beside.why]])
    eq(shown, [
      ['A.dc.html', ['inline', 'inline']],
      ['B.dc.html', ['too large to inline: design/B.png (the page inlines at most 25 bytes of pictures)', 'too large to inline: design/built/b.png (the page inlines at most 25 bytes of pictures)']],
    ], 'past the cap, each picture is a card: too large to inline, and its path')
    eq(screensOf('recap', design, dir).map((s) => [!!s.designed.src, !!s.beside.src]), [[true, true], [true, true]], 'under the 8 MB default, every picture inline')
    eq(MAX_INLINE_BYTES, 8 * 1048576, 'the default cap: 8 MB of pictures a page')
  } finally { rmSync(T, { recursive: true, force: true }) }
}

console.log('\n5 · a repository\'s branch read from the checkout it lives in (--checkout <repo>=<dir>)')
{
  const { findDeps } = await import('../tools/graph/lib/deps.mjs')
  if (!findDeps()) console.log('   - skipped: parser runtime not installed (npm ci --prefix tools/graph)')
  else {
    // a hub whose config names one checkout of `shop`, on main; the branch is built in a worktree beside it
    const P = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-hub-')))
    const W = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-wt-')))
    const SCRIPT = path.join(HERE, 'change-review.mjs')
    const GRAPH = path.join(HERE, '..', 'tools', 'graph', 'graph.mjs')
    const env = { ...process.env, GRIMOIRE_GRAPH_FRESH_MS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' }
    const git = (dir, ...a) => { const r = spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8', env }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim() }
    const put = (p, s) => { mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(p, typeof s === 'string' ? s : JSON.stringify(s, null, 2) + '\n') }
    const run = (...a) => spawnSync(process.execPath, [SCRIPT, ...a, '--root', P], { encoding: 'utf8', env })
    const SHOP = path.join(P, 'shop')
    try {
      put(path.join(P, 'grimoire.config.json'), { repos: [{ name: 'shop', path: 'shop' }], graph: {} })
      put(path.join(SHOP, 'src/app.js'), 'export function app() { return 1 }\n')
      put(path.join(SHOP, 'db/migrations/0001_init.sql'), 'CREATE TABLE orders (id INTEGER PRIMARY KEY AUTOINCREMENT, total INTEGER NOT NULL);\n')
      git(SHOP, 'init', '-q', '-b', 'main'); git(SHOP, 'add', '-A'); git(SHOP, 'commit', '-qm', 'base')
      git(SHOP, 'worktree', 'add', '-q', '-b', 'feat', W)
      put(path.join(W, 'db/migrations/0002_note.sql'), 'ALTER TABLE orders ADD COLUMN note TEXT;\n')
      git(W, 'add', '-A'); git(W, 'commit', '-qm', 'note')
      const featHead = git(W, 'rev-parse', '--short', 'HEAD')
      put(path.join(P, 'docs/specs/2026-12-02-note-design.md'), '# A note on each order\n')
      const DELTA = 'docs/specs/2026-12-02-note.delta.json'
      put(path.join(P, DELTA), { schema: 1, spec: 'docs/specs/2026-12-02-note-design.md', architecture: [],
        data: [{ id: 'd-note', op: 'add', target: 'shop:db/migrations/orders.note', after: { type: 'TEXT', nullable: true }, why: 'a note on the order', slice: 1, origin: 'planned' }] })
      const ix = spawnSync(process.execPath, ['--no-warnings', GRAPH, 'index', '--root', P], { encoding: 'utf8', env })
      ok(ix.status === 0, `the hub indexes (${ix.stderr.trim().slice(-160)})`)
      const hubDb = path.join(P, '.grimoire/graph/graph.db')
      const hubBytes = readFileSync(hubDb)

      // the configured checkout holds main: the column is not there
      const plain = run('recap', '--delta', DELTA, '--base', 'main', '--id', 'plain')
      ok(plain.status === 0, `recap on the configured checkout runs (${(plain.stdout + plain.stderr).trim().slice(0, 300)})`)
      const p = JSON.parse(readFileSync(path.join(P, '.grimoire/changes/plain/recap.json'), 'utf8'))
      eq([p.items.map((i) => [i.id, i.state]), (p.checkouts || []).map((c) => [c.repo, c.path, c.branch, c.given])], [[['d-note', 'pending']], [['shop', SHOP, 'main', false]]], 'the configured checkout: the column still pending, and the report names the checkout it read, on main')

      // the same recap pointed at the worktree reads the branch
      const moved = run('recap', '--delta', DELTA, '--base', 'main', '--id', 'moved', '--checkout', `shop=${W}`)
      ok(moved.status === 0, `recap with --checkout runs (${(moved.stdout + moved.stderr).trim().slice(0, 300)})`)
      const m = JSON.parse(readFileSync(path.join(P, '.grimoire/changes/moved/recap.json'), 'utf8'))
      eq([m.items.map((i) => [i.id, i.state]), (m.checkouts || []).map((c) => [c.repo, c.path, c.branch, c.head, c.given])], [[['d-note', 'planned-built']], [['shop', W, 'feat', featHead, true]]], 'with --checkout shop=<worktree>: the column built as planned, read from the worktree on feat at its head')
      ok(moved.stdout.includes(`checkout: shop ${W} (feat @ ${featHead}, given with --checkout)`), `the command names the checkout it read (${moved.stdout.trim().slice(0, 300)})`)
      const md = readFileSync(path.join(P, '.grimoire/changes/moved/recap.md'), 'utf8')
      ok(md.includes(`Checkouts read: \`shop\` at \`${W}\` (feat @ ${featHead}, given with --checkout)`), `recap.md names it under the title (${md.slice(0, 300)})`)
      const { dataOf } = await import('../tools/graph/tests/data-kit.mjs')
      const html = readFileSync(path.join(P, '.grimoire/changes/moved/recap.html'), 'utf8')
      eq([dataOf(html).view.review.checkouts, html.includes(W)], [[{ repo: 'shop', branch: 'feat', head: featHead, given: true }], false], 'the page, which may be shared, names the checkout by repository, branch and head, never its local path')
      ok(Buffer.compare(readFileSync(hubDb), hubBytes) === 0, "the hub's own index is left as it was: the worktree's is kept apart")
      const again = run('recap', '--delta', DELTA, '--base', 'main', '--id', 'again')
      ok(again.status === 0 && JSON.parse(readFileSync(path.join(P, '.grimoire/changes/again/recap.json'), 'utf8')).items[0].state === 'pending', 'and a recap without --checkout still reads the configured checkout')

      // refused: a repository the config does not name, a directory that is not there, a pair without =
      const unknown = run('recap', '--delta', DELTA, '--checkout', `api=${W}`)
      ok(unknown.status === 2 && /no repository "api" in grimoire\.config\.json \(repos: shop\)/.test(unknown.stderr), `an unknown repository is refused, with the ones there are (${unknown.stderr.trim()})`)
      const gone = run('recap', '--delta', DELTA, '--checkout', `shop=${path.join(W, 'nowhere')}`)
      ok(gone.status === 2 && /the checkout of shop is not a directory/.test(gone.stderr), `a directory that is not there is refused (${gone.stderr.trim()})`)
      const bare = run('recap', '--delta', DELTA, '--checkout', W)
      ok(bare.status === 2 && /--checkout <repo>=<dir>/.test(bare.stderr), `a value without <repo>= is refused as a usage error (${bare.stderr.trim()})`)
      const twice = run('recap', '--delta', DELTA, '--checkout', `shop=${W}`, '--checkout', `shop=${SHOP}`)
      ok(twice.status === 2 && /--checkout names shop twice/.test(twice.stderr), `a repository given twice is refused, not the last one kept (${twice.stderr.trim()})`)

      // the graph itself: graph.mjs changes --checkout, and the graph_changes tool's `checkout`
      const gc = spawnSync(process.execPath, ['--no-warnings', GRAPH, 'changes', '--delta', DELTA, '--base', 'main', '--checkout', `shop=${W}`, '--root', P], { encoding: 'utf8', env })
      ok(gc.status === 0 && /planned and built {2}d-note/.test(gc.stdout) && gc.stdout.includes(`Checkout: shop read from ${W} (feat @ ${featHead}), in place of the configured one`), `graph.mjs changes --checkout reads the worktree and says so (${(gc.stdout + gc.stderr).trim().slice(0, 300)})`)
      const gcBad = spawnSync(process.execPath, ['--no-warnings', GRAPH, 'changes', '--checkout', `api=${W}`, '--root', P], { encoding: 'utf8', env })
      ok(gcBad.status === 2 && /no repository "api"/.test(gcBad.stderr), `graph.mjs changes: an unknown repository is a usage error (${gcBad.stderr.trim()})`)
      const { call, TOOLS } = await import('../tools/graph/lib/commands.mjs')
      const param = TOOLS.find((t) => t.name === 'graph_changes').params.checkout
      eq([param && param.type, param && param.items && param.items.type], ['array', 'string'], 'the graph_changes tool takes checkout: a list of <repo>=<dir>')
      const viaTool = await call('graph_changes', { delta: DELTA, base: 'main', checkout: [`shop=${W}`] }, { root: P })
      ok(/planned and built {2}d-note/.test(viaTool) && viaTool.includes(`Checkout: shop read from ${W}`), `graph_changes with checkout, as the MCP server calls it, reads the worktree (${viaTool.slice(0, 300)})`)
      const toolBad = await call('graph_changes', { delta: DELTA, checkout: [`shop=${W}`, `shop=${SHOP}`] }, { root: P }).then(() => null, (e) => e)
      ok(toolBad && toolBad.code === 'EBADCHECKOUT' && /--checkout names shop twice/.test(toolBad.message), `graph_changes refuses a repository given twice (${toolBad && toolBad.message})`)
      const both = await call('graph_changes', { delta: DELTA, checkout: [`shop=${W}`] }, { root: P, checkouts: { shop: W } }).then(() => null, (e) => e)
      ok(both && both.code === 'EBADCHECKOUT' && /checkout given twice/.test(both.message), `a checkout from the caller and one as the argument is refused, not one silently kept (${both && both.message})`)
      const notTaken = await call('graph_status', { checkout: [`shop=${W}`] }, { root: P }).then(() => null, (e) => e)
      ok(notTaken && notTaken.code === 'EBADCHECKOUT' && /graph_status takes no checkout/.test(notTaken.message), `a tool without checkout refuses it (${notTaken && notTaken.message})`)
      const cliNotTaken = spawnSync(process.execPath, ['--no-warnings', GRAPH, 'status', '--checkout', `shop=${W}`, '--root', P], { encoding: 'utf8', env })
      ok(cliNotTaken.status === 2 && /status takes no --checkout/.test(cliNotTaken.stderr), `graph.mjs status --checkout is a usage error (${cliNotTaken.stderr.trim()})`)
      const cliBare = spawnSync(process.execPath, ['--no-warnings', GRAPH, 'changes', '--root', P, '--checkout'], { encoding: 'utf8', env })
      ok(cliBare.status === 2 && /--checkout needs <repo>=<dir>/.test(cliBare.stderr), `a trailing --checkout says what it needs (${cliBare.stderr.trim()})`)

      // a stale checkout index is refreshed before the answer, and the answer still names the checkout
      writeFileSync(path.join(W, 'src', 'extra.js'), 'export function extraThing() { return 1 }\n')
      const gcStale = spawnSync(process.execPath, ['--no-warnings', GRAPH, 'changes', '--delta', DELTA, '--base', 'main', '--checkout', `shop=${W}`, '--root', P], { encoding: 'utf8', env })
      ok(gcStale.status === 0 && gcStale.stdout.includes(`Checkout: shop read from ${W} (feat @ ${featHead})`), `after a refresh, the answer still opens with the checkout (${(gcStale.stdout + gcStale.stderr).trim().slice(0, 300)})`)

      // one process (a long-lived MCP server): a checkout call does not spare the hub its staleness probe
      writeFileSync(path.join(SHOP, 'src', 'later.js'), 'export function laterThing() { return 2 }\n')
      await call('graph_changes', { delta: DELTA, base: 'main', checkout: [`shop=${W}`] }, { root: P })
      const hubAfter = await call('graph_search', { query: 'laterThing' }, { root: P })
      ok(/later\.js/.test(hubAfter), `the hub's own call right after probes its own index and sees the new file (${hubAfter.slice(0, 200)})`)

      // a new checkouts index prunes those unused for 14 days; one used since, and its own, stay
      const CK = path.join(P, '.grimoire/graph/checkouts')
      const inUse = readdirSync(CK).filter((d) => /^[0-9a-f]{12}$/.test(d))
      ok(inUse.length === 1 && existsSync(path.join(CK, inUse[0], 'used')), `the worktree's index is the one under checkouts/, marked as used (${inUse.join(', ')})`)
      const day = 86_400_000, t = Date.now()
      for (const [name, age] of [['aaaaaaaaaaaa', 15 * day], ['bbbbbbbbbbbb', 13 * day]]) {
        mkdirSync(path.join(CK, name), { recursive: true })
        writeFileSync(path.join(CK, name, 'graph.db'), '')
        writeFileSync(path.join(CK, name, 'used'), '')
        for (const f of ['graph.db', 'used', '.']) utimesSync(path.join(CK, name, f), new Date(t - age), new Date(t - age))
      }
      mkdirSync(path.join(CK, 'notes'), { recursive: true })
      utimesSync(path.join(CK, 'notes'), new Date(t - 30 * day), new Date(t - 30 * day))
      const W2 = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-wt2-')))
      try {
        git(SHOP, 'worktree', 'add', '-q', '-b', 'feat2', W2)
        const second = run('recap', '--delta', DELTA, '--base', 'main', '--id', 'second', '--checkout', `shop=${W2}`)
        ok(second.status === 0, `a recap on a second worktree runs (${(second.stdout + second.stderr).trim().slice(0, 200)})`)
        const left = readdirSync(CK).sort()
        eq([left.includes('aaaaaaaaaaaa'), left.includes('bbbbbbbbbbbb'), left.includes(inUse[0]), left.includes('notes'), left.filter((d) => /^[0-9a-f]{12}$/.test(d)).length], [false, true, true, true, 3],
          'writing a new one removes the index unused for 15 days, keeps the one used 13 days ago and the first worktree\'s, and leaves what is not an index alone')
      } finally { rmSync(W2, { recursive: true, force: true }) }

      // one process: a hub call, then within seconds a checkout the hub's index was just seeded into
      const W3 = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-wt3-')))
      try {
        rmSync(W3, { recursive: true, force: true })
        git(SHOP, 'worktree', 'add', '-q', '-b', 'feat3', W3, 'feat')
        const hubFirst = await call('graph_changes', { delta: DELTA, base: 'main' }, { root: P })
        ok(/pending {2}d-note/.test(hubFirst), `the hub's call answers from main (${hubFirst.slice(0, 200)})`)
        const third = await call('graph_changes', { delta: DELTA, base: 'main', checkout: [`shop=${W3}`] }, { root: P })
        ok(/planned and built {2}d-note/.test(third) && third.includes(`Checkout: shop read from ${W3} (feat3 @ ${featHead})`), `a new checkout index is probed and refreshed, never answered from the hub's seed, and names the checkout (${third.slice(0, 300)})`)

        // the set's index removed between the seed and the read (a concurrent prune): built again
        const { loadProject } = await import('../tools/graph/lib/project.mjs')
        const { openIndex } = await import('../tools/graph/lib/commands.mjs')
        const { runIndex } = await import('../tools/graph/lib/run.mjs')
        const pj = loadProject(P, { checkouts: { shop: W3 } })
        rmSync(path.dirname(pj.dbPath), { recursive: true, force: true })
        const { _probedIndexes } = await import('../tools/graph/lib/commands.mjs')
        ok(_probedIndexes().includes(pj.dbPath), 'the set was just probed: the next answer would skip its probe')
        const db = await openIndex(pj, () => {})
        ok(db && existsSync(pj.dbPath), 'an index removed under the reader is seeded and indexed again, then opened')
        if (db) db.close()
        const rebuilt = await call('graph_changes', { delta: DELTA, base: 'main', checkout: [`shop=${W3}`] }, { root: P })
        ok(/planned and built {2}d-note/.test(rebuilt), `the rebuilt index is the feat3 checkout's, refreshed, never the hub's seed answered within the probe window (${rebuilt.slice(0, 300)})`)

        // another process indexing the set while it is rebuilt: wait for its lock, bounded
        const setDir = path.dirname(pj.dbPath), lock = path.join(setDir, 'index.lock')
        // the lock is held until the waiter is seen polling, then released: the wait is exercised, never raced
        const busyAgain = () => { rmSync(setDir, { recursive: true, force: true }); mkdirSync(setDir, { recursive: true }); writeFileSync(lock, String(process.pid)) }
        const opened = (d) => d && typeof d.close === 'function' && (d.close(), true)
        busyAgain()
        let polls = 0
        const waited = await openIndex(pj, () => {}, { waitMs: 20_000, onWait: () => { polls++; rmSync(lock, { force: true }) } }).then((d) => d, (e) => e)
        ok(opened(waited) && polls === 1, `a rebuild that finds the set's index busy waits for the lock, seen polling once, then builds and opens it (${polls} poll(s) ${waited && waited.message || ''})`)

        // a holder killed mid-index leaves its lock: a dead pid is a released lock, never a wait to the end
        const dead = spawnSync(process.execPath, ['-e', '0']).pid
        busyAgain()
        let deadPolls = 0
        const t0 = Date.now()
        const reaped = await openIndex(pj, () => {}, { waitMs: 20_000, onWait: () => { deadPolls++; writeFileSync(lock, String(dead)) } }).then((d) => d, (e) => e)
        ok(opened(reaped) && deadPolls === 1 && Date.now() - t0 < 15_000, `a lock whose holder died is released at the next poll (${deadPolls} poll(s), ${Date.now() - t0} ms ${reaped && reaped.message || ''})`)

        // the holder re-ran for the busy run's pending mark and left the index fresh: no second index
        busyAgain()
        const lines = []
        const built = await openIndex(pj, (l) => lines.push(l), { waitMs: 20_000, onWait: async () => {
          rmSync(lock, { force: true })
          const r = await runIndex(P, { checkouts: { shop: W3 } }) // the other holder: clears the pending mark, indexes the set
          if (r.error || r.busy) throw new Error(`the stand-in holder failed: ${r.error || 'busy'}`)
        } }).then((d) => d, (e) => e)
        ok(opened(built) && lines.includes('the other index built it meanwhile'), `a fresh index the holder built is opened without indexing it twice (${lines.slice(-3).join(' | ')} ${built && built.message || ''})`)
        rmSync(setDir, { recursive: true, force: true }); mkdirSync(setDir, { recursive: true }); writeFileSync(lock, String(process.pid))
        const held = await openIndex(pj, () => {}, { waitMs: 300 }).then(() => null, (e) => e)
        ok(held && /another index of these checkouts is running/.test(held.message), `a lock still held past the wait is said, never "could not be built" (${held && held.message})`)
        rmSync(setDir, { recursive: true, force: true })

        // a tool without checkout takes null or an empty list as none
        const noneNull = await call('graph_status', { checkout: null }, { root: P }).then((t) => t, (e) => e)
        const noneEmpty = await call('graph_status', { checkout: [] }, { root: P }).then((t) => t, (e) => e)
        ok(typeof noneNull === 'string' && typeof noneEmpty === 'string', `checkout: null and checkout: [] on graph_status are no checkout (${noneNull.message || ''} ${noneEmpty.message || ''})`)

        // a prune that removes a set forgets when it was probed
        const wSet = loadProject(P, { checkouts: { shop: W } })
        ok(_probedIndexes().includes(wSet.dbPath), 'the first worktree\'s set was probed in this process')
        const ago = new Date(Date.now() - 20 * 86_400_000)
        for (const f of readdirSync(path.dirname(wSet.dbPath))) utimesSync(path.join(path.dirname(wSet.dbPath), f), ago, ago)
        utimesSync(path.dirname(wSet.dbPath), ago, ago)
        const W4 = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-wt4-')))
        try {
          rmSync(W4, { recursive: true, force: true })
          git(SHOP, 'worktree', 'add', '-q', '-b', 'feat4', W4, 'feat')
          await call('graph_changes', { delta: DELTA, base: 'main', checkout: [`shop=${W4}`] }, { root: P })
          eq([existsSync(path.dirname(wSet.dbPath)), _probedIndexes().includes(wSet.dbPath)], [false, false], 'the set a prune removed is no longer remembered as probed')
        } finally { rmSync(W4, { recursive: true, force: true }) }
      } finally { rmSync(W3, { recursive: true, force: true }) }

      // a set nothing seeds (no index anywhere): "not built", and its folder is not left behind
      const Q = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-hubq-')))
      const QW = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-wtq-')))
      try {
        put(path.join(Q, 'grimoire.config.json'), { repos: [{ name: 'app', path: 'app' }], graph: {} })
        put(path.join(Q, 'app/src/a.js'), 'export function a() { return 1 }\n')
        git(path.join(Q, 'app'), 'init', '-q', '-b', 'main'); git(path.join(Q, 'app'), 'add', '-A'); git(path.join(Q, 'app'), 'commit', '-qm', 'base')
        rmSync(QW, { recursive: true, force: true })
        git(path.join(Q, 'app'), 'worktree', 'add', '-q', '-b', 'side', QW)
        const nb = await call('graph_changes', { checkout: [`app=${QW}`] }, { root: Q })
        const qck = path.join(Q, '.grimoire/graph/checkouts')
        eq([/has not been built/.test(nb), existsSync(qck) ? readdirSync(qck) : []], [true, []], `nothing seeds the set: not built, and no folder holding only \`used\` is left (${nb.slice(0, 120)})`)
      } finally { rmSync(Q, { recursive: true, force: true }); rmSync(QW, { recursive: true, force: true }) }
    } finally {
      rmSync(P, { recursive: true, force: true })
      rmSync(W, { recursive: true, force: true })
    }
  }
}

console.log('\n5b · pruning never takes an index being written')
{
  const { pruneCheckouts } = await import('../tools/graph/lib/freshness.mjs')
  const CK = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-ck-')))
  try {
    const day = 86_400_000, t = Date.now(), old = new Date(t - 20 * day)
    const mk = (name, files, { dirAge = null, fileAge = null } = {}) => {
      const d = path.join(CK, name); mkdirSync(d, { recursive: true })
      for (const f of files) { writeFileSync(path.join(d, f), ''); if (fileAge) utimesSync(path.join(d, f), fileAge, fileAge) }
      if (dirAge) utimesSync(d, dirAge, dirAge)
    }
    mk('111111111111', ['graph.db.seed.1.x.tmp'])
    mk('222222222222', ['graph.db.seed.2.y.tmp'], { dirAge: old })
    mk('333333333333', ['graph.db', 'used'], { dirAge: old, fileAge: old })
    mk('444444444444', ['graph.db', 'used', 'index.lock'], { dirAge: old, fileAge: old })
    mk('555555555555', [], { dirAge: old })
    const removed = pruneCheckouts({ checkouts: [{ name: 'shop', abs: CK }], dbPath: path.join(CK, 'ffffffffffff', 'graph.db') }, { now: t })
    eq([removed.sort(), readdirSync(CK).sort()], [['333333333333', '555555555555'], ['111111111111', '222222222222', '444444444444']],
      'a fresh folder holding only a seed\'s .tmp is kept, so is an old folder whose .tmp is fresh and one an indexer holds; an old index and an old empty folder go')
    // a set nothing seeded holds only `used`: removed, unless a seeder has started there since
    const { dropUnbuilt } = await import('../tools/graph/lib/freshness.mjs')
    const setOf = (name) => ({ checkouts: [{ name: 'shop', abs: CK }], dbPath: path.join(CK, name, 'graph.db') })
    mk('666666666666', ['used']); mk('777777777777', ['used', 'graph.db.seed.7.z.tmp']); mk('888888888888', ['used', 'index.lock'])
    for (const n of ['666666666666', '777777777777', '888888888888']) dropUnbuilt(setOf(n))
    eq(['666666666666', '777777777777', '888888888888'].map((n) => existsSync(path.join(CK, n))), [false, true, true], 'dropUnbuilt removes a folder holding only `used`, never one with a seed\'s .tmp or a lock')
  } finally { rmSync(CK, { recursive: true, force: true }) }
}

console.log('\n6 · open: the page in the browser, on a tab through a page of one line beside it')
{
  const { openReview, openerFor, TAB_OF } = await import('./change-review.mjs')
  const ROOT = mkdtempSync(path.join(tmpdir(), 'cr-open-'))
  try {
    const dir = path.join(ROOT, '.grimoire', 'changes', 'pay-1')
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, 'before.html'), '<!doctype html>before')
    const ran = []
    const run = (argv) => { ran.push(argv); return { status: 0 } }
    const opener = openerFor('darwin')
    const plain = openReview({ root: ROOT, id: 'pay-1', run, opener })
    eq([plain.opened, ran.at(-1)], [path.join(dir, 'before.html'), ['open', path.join(dir, 'before.html')]], 'no tab: the page itself, through the system\'s opener')
    const onTab = openReview({ root: ROOT, id: 'pay-1', kind: 'before', tab: TAB_OF.arch, run, opener })
    const shim = path.join(dir, 'before.architecture.html')
    eq([onTab.opened, ran.at(-1)], [shim, ['open', shim]], 'a tab: the page of one line beside it is what the opener gets')
    ok(readFileSync(shim, 'utf8').includes('<meta http-equiv="refresh" content="0; url=before.html#architecture">'), '… which moves the browser to the page\'s anchor for the tab (the drawing\'s model: tables → data, arch → architecture)')
    eq(openReview({ root: ROOT, id: 'pay-1', tab: 'review', run, opener }).opened, path.join(dir, 'before.html'), 'the review tab is what the page opens on: no page of its own')
    writeFileSync(path.join(dir, 'recap.html'), '<!doctype html>recap')
    eq(openReview({ root: ROOT, id: 'pay-1', run, opener }).opened, path.join(dir, 'recap.html'), 'no kind: the newest page, the recap once the run ended')
    eq([openerFor('linux')('/f.html'), openerFor('win32')('/f.html')], [['xdg-open', '/f.html'], ['cmd', '/c', 'start', '', '/f.html']], 'the opener elsewhere: xdg-open, start')
    const refused = (args, re, m) => { try { openReview({ root: ROOT, run, opener, ...args }); ok(false, m) } catch (e) { ok(re.test(e.message), `${m} (${e.message})`) } }
    refused({ id: '../pay-1' }, /--id names a report/, 'an id that leaves the reports is refused')
    refused({ id: 'pay-1', tab: 'files' }, /--tab is one of review, data, architecture, flows/, 'a tab the page has not is refused')
    refused({ id: 'pay-1', kind: 'after' }, /--kind is one of before, recap/, 'a kind that is no report is refused')
    refused({ id: 'pay-2' }, /no page for report pay-2/, 'a report with no page says so')
    refused({ id: 'pay-1', run: () => ({ status: 1 }) }, /the opener did not open .*recap\.html \(exit 1\)/, 'an opener that fails says so')
    const cli = spawnSync(process.execPath, [path.join(HERE, 'change-review.mjs'), 'open', '--root', ROOT, '--id', 'pay-1', '--tab', 'nope'], { encoding: 'utf8' })
    ok(cli.status === 1 && /--tab is one of/.test(cli.stderr), 'the command line says what is wrong and exits 1, opening nothing')
  } finally { rmSync(ROOT, { recursive: true, force: true }) }
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
