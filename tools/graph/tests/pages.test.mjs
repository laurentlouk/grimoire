// grimoire graph · tests for the three pages that stand on their own, each its own .html:
//   discovery   the schemas and data models, the architecture and the user flows as they are
//               (graph.mjs render --view discovery → discovery.html)
//   before      one run's plan before it applies: its batches, the plan drawn over each model, the
//               user flows rules as the plan would leave them (change-review.mjs before → before.html)
//   after       what the run built and what drifted, explained (change-review.mjs recap → recap.html)
//   Run:  node tools/graph/tests/pages.test.mjs
//
//  What this locks down, per page, on one real repository (a SQL store, an architecture diagram, a
//  user flows map, a design's delta of data, architecture and flows changes across two batches):
//    • each page is its own file, self-contained (no outside URL), titled for what it is, with only
//      its own tabs, opening on the right one
//    • discovery draws today's model: no delta, no base, no overlay note
//    • before: each batch with its tasks and changes (to build), the delta drawn over the Data and
//      Architecture tabs and over the user flows map (a proposed state as a ghost), and the rule the
//      plan would break, named with its path, before anything is built
//    • after: the drift grouped by kind with what each kind means; each planned change's state; the
//      map with a change built differently and a state nobody planned marked
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataOf, stubPage } from './data-kit.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const GRAPH = path.join(HERE, '..', 'graph.mjs')
const REVIEW = path.join(HERE, '..', '..', '..', 'scripts', 'change-review.mjs')
let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (got, want, m) => ok(JSON.stringify(got) === JSON.stringify(want), `${m}${JSON.stringify(got) === JSON.stringify(want) ? '' : ` (got ${JSON.stringify(got)})`}`)

const { findDeps } = await import('../lib/deps.mjs')
if (!findDeps()) { console.log('   - skipped: parser runtime not installed (npm ci --prefix tools/graph)'); process.exit(0) }

const P = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-pages-')))
const REPO = path.basename(P)
const env = { ...process.env, GRIMOIRE_GRAPH_FRESH_MS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' }
const git = (...a) => { const r = spawnSync('git', ['-C', P, ...a], { encoding: 'utf8', env }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim() }
const put = (p, s) => { mkdirSync(path.dirname(path.join(P, p)), { recursive: true }); writeFileSync(path.join(P, p), typeof s === 'string' ? s : JSON.stringify(s, null, 2) + '\n') }
const node = (...a) => spawnSync(process.execPath, ['--no-warnings', ...a], { encoding: 'utf8', env })
// PAGES_OUT=<dir>: keep a copy of each page, to look at it in a browser
const keep = (name, html) => { if (process.env.PAGES_OUT) { mkdirSync(process.env.PAGES_OUT, { recursive: true }); writeFileSync(path.join(process.env.PAGES_OUT, name), html) } }
// a review's diagram: a standalone SVG document Claude Code's Svg element takes (no script, no outside
// reference, under its 128 KB limit)
const svgOk = (svg) => /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(svg) && svg.endsWith('</svg>') && !/<script|\son[a-z]+=|href=["']?https?:/i.test(svg) && svg.length <= 131072
const diagrams = (id, kind) => { const r = JSON.parse(readFileSync(path.join(P, `.grimoire/changes/${id}/${kind}.json`), 'utf8')); return r.diagrams.map((d) => ({ ...d, svg: readFileSync(path.join(P, `.grimoire/changes/${id}`, d.file), 'utf8') })) }
const selfContained = (html) => !/\b(src|href)=["']?(https?:)?\/\//i.test(html) && !/<link\b/i.test(html)
const DELTA = 'docs/specs/2026-12-01-pay.delta.json'

try {
  put('src/app.js', 'export function app() { return 1 }\n')
  put('db/migrations/0001_orders.sql', 'CREATE TABLE orders (id INTEGER PRIMARY KEY AUTOINCREMENT, total INTEGER NOT NULL);\n')
  put('docs/architecture/shop.architecture.json', { schema: 1, title: 'shop', components: [{ id: 'app', label: 'App', type: 'backend', paths: ['src'] }, { id: 'db', label: 'Orders database', type: 'database' }], connections: [{ from: 'app', to: 'db', label: 'SQL', via: 'SQL' }] })
  const MAP = { schema: 1, title: 'shop: what a buyer goes through', states: [{ id: 'home', label: 'Home', start: true }, { id: 'cart', label: 'Cart' }, { id: 'paid', label: 'Order paid', end: true }], steps: [{ from: 'home', to: 'cart', label: 'you open the cart' }, { from: 'cart', to: 'paid', label: 'you pay' }],
    rules: [{ id: 'pay-from-cart', says: 'An order is paid only from the cart', after: { state: 'paid', requires: ['cart'] } }] }
  put('docs/architecture/shop.flows.json', MAP)
  put('docs/specs/2026-12-01-pay-design.md', '# Pay faster\n')
  put(DELTA, { schema: 1, spec: 'docs/specs/2026-12-01-pay-design.md',
    data: [{ id: 'd-note', op: 'add', target: `${REPO}:db/migrations/orders.note`, after: { type: 'TEXT', nullable: true }, why: 'a note on the order', slice: 1, origin: 'planned' }],
    architecture: [{ id: 'a-queue', op: 'add', target: 'component:queue', after: { label: 'Receipts queue', type: 'messagebus' }, why: 'receipts sent later', slice: 2, origin: 'planned' }],
    flows: [
      { id: 'f-help', op: 'add', target: 'state:help', after: { label: 'Help', end: true }, why: 'a way to ask', slice: 1, origin: 'planned' },
      { id: 'f-one-tap', op: 'add', target: 'step:home->paid', after: { label: 'you buy in one tap' }, why: 'buy without the cart', slice: 1, origin: 'planned' },
      { id: 'f-paid', op: 'change', target: 'state:paid', after: { label: 'Order paid, receipt sent' }, why: 'say the receipt went', slice: 2, origin: 'planned' },
    ] })
  put('tasks.json', [{ id: 'T1', title: 'one-tap buy and a note', slice: 1 }, { id: 'T2', title: 'receipts', slice: 2 }])
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'base')
  const ix = node(GRAPH, 'index', '--root', P)
  ok(ix.status === 0, `the project indexes (${ix.stderr.trim().slice(-160)})`)

  console.log('\n1 · discovery: the models as they are, a page of its own')
  {
    const r = node(GRAPH, 'render', '--view', 'discovery', '--root', P)
    const file = r.stdout.trim()
    ok(r.status === 0 && file.endsWith('discovery.html') && existsSync(file), `graph.mjs render --view discovery writes discovery.html (${(r.stdout + r.stderr).trim().slice(-200)})`)
    const html = readFileSync(file, 'utf8'), D = dataOf(html)
    keep('discovery.html', html)
    ok(selfContained(html) && /<title>grimoire discovery: schemas, models, architecture, user flows<\/title>/.test(html), 'self-contained, and titled for what it is')
    eq([D.view.kind, D.view.tabs, D.data.deltas.length, !!D.data.changes.quiet, D.data.stores.map((s) => s.id), (D.arch || []).filter((a) => a.file).map((a) => a.file), D.flows.map((f) => [f.file, !!f.overlay])],
      ['discovery', ['data', 'architecture', 'flows'], 0, true, [`${REPO}:db/migrations`], ['docs/architecture/shop.architecture.json'], [['docs/architecture/shop.flows.json', false]]], 'today\'s schemas, diagrams and maps; no delta, no base, no overlay')
    const pg = await stubPage(html, '')
    eq(pg.find((n) => n.tagName === 'NAV').kids.map((b) => b.attrs['data-ctl']), ['tab-data', 'tab-architecture', 'tab-flows'], 'its own three tabs, opening on the schemas')
    const t = pg.text()
    ok(/Discovery/.test(t) && /Schemas and data models/.test(t) && !/No change overlay/.test(t) && !pg.ctl('data-delta') && !pg.ctl('tab-review'), 'headed Discovery, no overlay switch and no overlay note, no review tab')
  }

  console.log('\n2 · before: the plan, batch by batch, drawn before it applies')
  {
    const r = node(REVIEW, 'before', '--root', P, '--delta', DELTA, '--tasks', path.join(P, 'tasks.json'), '--id', 'run-1')
    const file = path.join(P, '.grimoire/changes/run-1/before.html')
    ok(r.status === 0 && r.stdout.trim().split('\n').pop() === file && existsSync(file), `change-review.mjs before writes before.html beside its report (${(r.stdout + r.stderr).trim().slice(-300)})`)
    const html = readFileSync(file, 'utf8'), D = dataOf(html)
    keep('before.html', html)
    ok(selfContained(html) && /<title>grimoire: before it runs: 2026-12-01-pay-design<\/title>/.test(html), 'self-contained, titled with the plan')
    eq([D.view.kind, D.view.tabs, D.view.review.kind, D.view.review.items.map((i) => [i.id, i.part, i.state, i.slice])],
      ['before', ['review', 'data', 'architecture', 'flows'], 'before', [['d-note', 'data', 'pending', 1], ['a-queue', 'architecture', 'pending', 2], ['f-help', 'flows', 'pending', 1], ['f-one-tap', 'flows', 'pending', 1], ['f-paid', 'flows', 'pending', 2]]], 'its review: every planned change, to build, in its batch')
    const map = D.flows[0]
    eq([map.overlay.marks.states, map.overlay.marks.steps, map.overlay.plannedRules.map((x) => [x.id, x.holds])], [{ help: 'prop', paid: 'chg' }, [null, null, 'prop'], [['pay-from-cart', false]]], 'the map with the plan over it: a proposed state and step as ghosts, a state to change; the rule the plan breaks')
    const pg = await stubPage(html, '')
    eq(pg.find((n) => n.tagName === 'NAV').kids.map((b) => b.attrs['data-ctl']), ['tab-review', 'tab-data', 'tab-architecture', 'tab-flows'], 'its own tabs, opening on the plan')
    const t = pg.text()
    ok(/Before it runs/.test(t) && /Batch 1/.test(t) && /Batch 2/.test(t) && /one-tap buy and a note/.test(t) && /to build/.test(t) && /the plan breaks it/.test(t) && /once the plan is built: the user reaches paid without cart/.test(t), 'the plan tab: each batch, its tasks and changes, and the rule the plan breaks, with its path')
    pg.press('tab-data')
    ok(pg.ctl('data-delta') && pg.ctl('data-delta').attrs['aria-pressed'] === 'true', 'the Data tab opens with the plan drawn over the schemas')
    const dg = diagrams('run-1', 'before')
    for (const d of dg) keep(d.file, d.svg)
    eq(dg.map((d) => [d.kind, d.file, svgOk(d.svg)]), [['flows', 'before.flows-shop.svg', true], ['tables', 'before.tables.svg', true], ['arch', 'before.arch.svg', true]], 'its diagrams beside it: the user flows map with the plan over it, the table it changes, and the architecture it changes, each a standalone SVG')
    const [fl, tb, ar] = dg
    ok(/<g class="m-prop" data-id="queue"/.test(ar.svg) && />\+2 components</.test(ar.svg) && /a-queue: add/.test(ar.svg), 'the architecture: the proposed component, the rest of the diagram counted')
    const p0 = await stubPage(html, ''), rv = p0.find((n) => n.attrs && n.attrs.class === 'review')
    eq([rv.kids[1].attrs.class, p0.all((n) => n.attrs && n.attrs['data-place']).map((n) => n.attrs['data-place']), rv.kids.some((n) => n.tagName === 'DETAILS')], ['rvdraw', ['screens', 'flow', 'data', 'architecture'], true], 'the page opens on the change drawn: screens, flow, data, architecture; the batches folded under them')
    ok(/class="m-prop"/.test(fl.svg) && /class="m-chg"/.test(fl.svg) && /proposed, not built/.test(fl.svg) && /f-one-tap: add/.test(fl.svg), 'the map: the proposed step and state as ghosts, the state to change, each change named in its tooltip')
    ok(/>orders</.test(tb.svg) && /class="row-add"/.test(tb.svg) && />note</.test(tb.svg) && />PK id</.test(tb.svg) && /d-note: add/.test(tb.svg), 'the table: its columns as they are, and the planned column marked to add')
    eq([fl.alt, tb.alt], ['shop: what a buyer goes through, user flows: 2 proposed, not built; 1 to change', 'orders: 1 to add'], 'each with a description for a surface that draws no SVG')
    pg.press('tab-flows')
    ok(pg.ctl('flows-overlay') && pg.ctl('flows-overlay').attrs['aria-pressed'] === 'true' && /Once the plan is built, a rule breaks/.test(pg.text()), 'the User flows tab opens with the plan over the map, and says which rule it breaks')
  }

  console.log('\n3 · after: what was built, what drifted, and why it matters')
  {
    git('switch', '-q', '-c', 'feat')
    put('db/migrations/0002_note.sql', 'ALTER TABLE orders ADD COLUMN note TEXT;\n')
    put('docs/architecture/shop.flows.json', { ...MAP, states: [...MAP.states.map((s) => (s.id === 'paid' ? { ...s, label: 'Paid' } : s)), { id: 'help', label: 'Help', end: true }, { id: 'faq', label: 'Questions answered', end: true }], steps: [...MAP.steps, { from: 'home', to: 'faq', label: 'you read the questions' }] })
    git('add', '-A'); git('commit', '-qm', 'build')
    node(GRAPH, 'index', '--root', P)
    put('result.json', { done: [{ id: 'T1' }], needsAttention: [{ id: 'T2' }], replans: 0 })
    const r = node(REVIEW, 'recap', '--root', P, '--delta', DELTA, '--base', 'main', '--tasks', path.join(P, 'tasks.json'), '--result', path.join(P, 'result.json'), '--id', 'run-1')
    const file = path.join(P, '.grimoire/changes/run-1/recap.html')
    ok(r.status === 0 && existsSync(file), `change-review.mjs recap writes recap.html, apart from before.html (${(r.stdout + r.stderr).trim().slice(-300)})`)
    ok(existsSync(path.join(P, '.grimoire/changes/run-1/before.html')), 'the before page stays as it was written')
    const html = readFileSync(file, 'utf8'), D = dataOf(html)
    keep('recap.html', html)
    ok(selfContained(html) && /<title>grimoire: built and drifted: 2026-12-01-pay-design<\/title>/.test(html), 'self-contained, titled built and drifted')
    eq(D.view.review.items.map((i) => [i.id, i.state]), [['d-note', 'planned-built'], ['a-queue', 'pending'], ['f-help', 'planned-built'], ['f-one-tap', 'pending'], ['f-paid', 'built-differently']], 'each planned change against the branch')
    eq([...new Set(D.view.review.drift.map((d) => d.kind))], ['not-built', 'built-differently', 'unplanned', 'needs-attention'], 'the drift, by kind')
    const map = D.flows[0]
    eq([map.overlay.marks.states, map.overlay.marks.steps], [{ help: 'built', paid: 'diff', faq: 'unpl' }, [null, null, 'unpl', 'prop']], 'the map: built as planned, built differently, what nobody planned, and the planned step still a ghost')
    const pg = await stubPage(html, '')
    const t = pg.text()
    ok(/Built and drifted/.test(t) && /What drifted/.test(t) && /built differently/.test(t) && /The design planned one shape and the branch built another/.test(t) && /changed outside the plan/.test(t) && /1\/2/.test(t) && /needs attention/.test(t), 'the review tab: the drift grouped by kind, each with what it means and what to do; 1 of 2 tasks landed, the other needing attention')
    pg.press('tab-flows')
    ok(pg.ctl('flows-overlay').attrs['aria-pressed'] === 'true' && /not in the plan/.test(pg.text()), 'the User flows tab draws what was built against the plan')
    const dg = diagrams('run-1', 'recap')
    for (const d of dg) keep(d.file, d.svg)
    eq(dg.map((d) => [d.kind, d.file, svgOk(d.svg)]), [['flows', 'recap.flows-shop.svg', true], ['tables', 'recap.tables.svg', true], ['arch', 'recap.arch.svg', true]], 'its diagrams: what was built, over the map, on the table and on the architecture')
    const p0 = await stubPage(html, ''), rv = p0.find((n) => n.attrs && n.attrs.class === 'review')
    const order = rv.kids.map((n) => (n.attrs && n.attrs.class) || n.tagName.toLowerCase())
    ok(order.indexOf('rvdraw') > order.findIndex((c) => c === 'section') && order.indexOf('rvdraw') < order.indexOf('rvfold'), `the after page: the drift first, then planned against built drawn, the batches folded (${order.join(' ')})`)
    const [fl, tb] = dg
    ok(/class="m-built"/.test(fl.svg) && /class="m-diff"/.test(fl.svg) && /class="m-unpl"/.test(fl.svg) && /class="m-prop"/.test(fl.svg), 'the map: built as planned, built differently, not in the plan, and the step still to build')
    ok(/class="row-built"/.test(tb.svg) && />note</.test(tb.svg), 'the table: the planned column, built')
  }
} finally { rmSync(P, { recursive: true, force: true }) }

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
