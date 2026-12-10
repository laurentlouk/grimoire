// grimoire graph · tests for `graph changes --base <ref> --json` (lib/measured.mjs, spec 2026-12-09 D11):
// a branch's changes against its base, as a delta of its own with `origin: "measured"`.
//   Run:  node tools/graph/tests/changes-json.test.mjs
//
//  What this locks down, on a real repository with one table added on a branch:
//    • the JSON is a delta that validates: the table added (its columns, key, index and foreign
//      key in the delta's words), a column added to a table the base has, a diagram's component and
//      line, and a user flows map's state and step, each with origin "measured" and no acknowledgement
//    • `measured` names the base given, each repository's merge base and head, and what was left out
//    • --spec sets the delta's spec; without it, the spec says what it was measured against
//    • the text answer is unchanged by the JSON form
//    • a branch with no change is an empty delta; no base that resolves fails with why, never JSON
//      that reads as an answer; --json with --delta is refused; --repo leaves the diagrams out
//    • a measured delta is no design: --delta refuses it; a refresh that fails, a busy index and a base
//      with no merge base fail the JSON form with why, never JSON read from a stale index
//    • the conversions alone: a removed table keeps its `before`, a modified column states only what
//      changed, an attribute no change takes is named in `left`
//    • the measured invariants: validateDelta and appendChanges refuse a measured change acknowledged,
//      outside a measured delta, or appended, and a measured delta holding another change
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')

// Grammars run under V8's Liftoff-only wasm tier (see lib/indexer.mjs): the CLI is run with it.
const { findDeps } = await import('../lib/deps.mjs')
if (!findDeps()) {
  if (process.env.CI) { console.log('   ✗ FAIL: parser runtime missing (run npm ci --prefix tools/graph)'); process.exit(1) }
  console.log('   - skipped: parser runtime not installed (npm ci --prefix tools/graph)')
  process.exit(0)
}
const D = await import('../lib/data/delta.mjs')
const M = await import('../lib/measured.mjs')

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (got, want, m) => ok(JSON.stringify(got) === JSON.stringify(want), `${m}${JSON.stringify(got) === JSON.stringify(want) ? '' : `\n       got:  ${JSON.stringify(got)}\n       want: ${JSON.stringify(want)}`}`)

const P = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-measured-')))
const put = (p, s) => { mkdirSync(path.dirname(path.join(P, p)), { recursive: true }); writeFileSync(path.join(P, p), s) }
const git = (...a) => spawnSync('git', ['-C', P, ...a], { encoding: 'utf8' })
const commit = (m) => { git('add', '-A'); git('-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-qm', m) }
const cliEnv = (env, ...a) => spawnSync(process.execPath, ['--no-warnings', '--liftoff-only', path.join(ROOT, 'graph.mjs'), ...a, '--root', P], { encoding: 'utf8', env: { ...process.env, GRIMOIRE_GRAPH_FRESH_MS: '0', ...env } })
const cli = (...a) => cliEnv({}, ...a)
const arch = (components, connections) => JSON.stringify({ title: 'Library', components, connections }, null, 2)
const flows = (states, steps) => JSON.stringify({ title: 'Borrowing', states, steps }, null, 2)

try {
  put('package.json', JSON.stringify({ name: 'library' }))
  put('src/books.js', 'export function list(db) {\n  return db.all()\n}\n')
  put('db/migrations/0001_init.sql', 'CREATE TABLE books (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  title TEXT NOT NULL\n);\n')
  put('docs/architecture/system.architecture.json', arch([{ id: 'web', label: 'Web', type: 'frontend', paths: ['src'] }, { id: 'db', label: 'Database', type: 'database', paths: ['db'] }], [{ from: 'web', to: 'db', label: 'SQL' }]))
  put('docs/architecture/app.flows.json', flows([{ id: 'shelf', label: 'The shelf', start: true }, { id: 'book', label: 'A book' }], [{ from: 'shelf', to: 'book', label: 'Open a book' }]))
  git('init', '-q', '-b', 'main'); commit('base')
  const base = git('rev-parse', 'HEAD').stdout.trim()

  console.log('\n1 · a branch with no change')
  git('checkout', '-qb', 'feature')
  ok(cli('index').status === 0, 'the repository indexes')
  {
    const r = cli('changes', '--base', 'main', '--json')
    const doc = JSON.parse(r.stdout)
    eq(doc, { schema: 1, spec: 'measured against main', measured: { base: 'main', repos: [{ name: path.basename(P), at: base, head: base }], skipped: [], left: [] }, data: [], architecture: [], flows: [] }, `an empty delta, measured against main (${r.status} ${r.stderr.trim().slice(-200)})`)
    eq(D.validateDelta(doc), [], 'it validates as a delta')
  }

  console.log('\n2 · one table added on the branch')
  put('db/migrations/0002_loans.sql', 'CREATE TABLE loans (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  book_id INTEGER NOT NULL REFERENCES books(id),\n  due_on TEXT\n);\nCREATE INDEX loans_book ON loans(book_id);\nALTER TABLE books ADD COLUMN isbn TEXT;\n')
  put('docs/architecture/system.architecture.json', arch([{ id: 'web', label: 'Web', type: 'frontend', paths: ['src'] }, { id: 'db', label: 'Database', type: 'database', paths: ['db'] }, { id: 'mail', label: 'Reminders', type: 'worker', paths: ['src/mail'] }], [{ from: 'web', to: 'db', label: 'SQL' }, { from: 'mail', to: 'db', label: 'reads loans' }]))
  put('docs/architecture/app.flows.json', flows([{ id: 'shelf', label: 'The shelf', start: true }, { id: 'book', label: 'A book' }, { id: 'loan', label: 'Borrowed', end: true }], [{ from: 'shelf', to: 'book', label: 'Open a book' }, { from: 'book', to: 'loan', label: 'Borrow it' }]))
  commit('loans')
  const head = git('rev-parse', 'HEAD').stdout.trim()
  const text = cli('changes', '--base', 'main')
  const r = cli('changes', '--base', 'main', '--json', '--spec', 'docs/prototypes/2026-12-10-loans/a-design.md')
  let doc = null
  try { doc = JSON.parse(r.stdout) } catch (e) { ok(false, `the answer is JSON (${e.message}): ${r.stdout.slice(0, 300)} ${r.stderr.slice(-300)}`) }
  const store = `${path.basename(P)}:db/migrations`
  eq(doc, {
    schema: 1,
    spec: 'docs/prototypes/2026-12-10-loans/a-design.md',
    measured: { base: 'main', repos: [{ name: path.basename(P), at: base, head }], skipped: [], left: [] },
    data: [
      { id: 'D1', op: 'add', target: `${store}/books.isbn`, after: { type: 'TEXT', nullable: true }, why: 'added: measured on the branch', origin: 'measured' },
      { id: 'D2', op: 'add', target: `${store}/loans`, after: { fields: [{ name: 'id', type: 'INTEGER', nullable: false }, { name: 'book_id', type: 'INTEGER', nullable: false }, { name: 'due_on', type: 'TEXT', nullable: true }], keys: [{ role: 'primary', parts: ['id'] }], indexes: [{ name: 'loans_book', columns: ['book_id'] }], relations: [{ columns: ['book_id'], to: 'books', toColumns: ['id'], onDelete: 'no action', onUpdate: 'no action' }] }, why: 'added: measured on the branch', origin: 'measured' },
    ],
    architecture: [
      { id: 'A1', op: 'add', target: 'component:mail', after: { label: 'Reminders', type: 'worker', paths: ['src/mail'] }, why: 'added in docs/architecture/system.architecture.json: measured on the branch', origin: 'measured' },
      { id: 'A2', op: 'add', target: 'connection:mail->db', after: { label: 'reads loans' }, why: 'added in docs/architecture/system.architecture.json: measured on the branch', origin: 'measured' },
    ],
    flows: [
      { id: 'F1', op: 'add', target: 'app/state:loan', after: { label: 'Borrowed', end: true }, why: 'added: measured on the branch', origin: 'measured' },
      { id: 'F2', op: 'add', target: 'app/step:book->loan#Borrow it', after: { label: 'Borrow it' }, why: 'added: measured on the branch', origin: 'measured' },
    ],
  }, `graph changes --json: the table added, the column, the diagram's component and line, the map's state and step (${r.status})`)
  eq(doc && D.validateDelta(doc), [], 'it validates as a delta')
  ok(doc && [...doc.data, ...doc.architecture, ...doc.flows].every((c) => c.origin === 'measured' && c.ack === undefined), 'every change is measured, none acknowledged')
  ok(r.stderr === '', `nothing on stderr (${r.stderr.trim()})`)
  // the text answer is what it was: its own words and footer, no JSON
  ok(text.status === 0 && /^Data model against main \(given\) at [0-9a-f]{10}: 1 store changed · 2 added · 0 removed · 0 modified · 0 possible renames$/.test(text.stdout.split('\n')[0]), `the text answer is unchanged (${text.stdout.split('\n')[0]})`)
  ok(!text.stdout.trimStart().startsWith('{') && /Leads, not facts/.test(text.stdout), 'the text answer keeps its footer')

  console.log('\n3 · --repo, --delta and a base that does not resolve')
  {
    const one = JSON.parse(cli('changes', '--base', 'main', '--json', '--repo', path.basename(P)).stdout)
    eq([one.data.length, one.architecture, one.flows, one.measured.left], [2, [], [], [{ part: 'architecture', target: '', why: 'repo was given: the diagrams and the user flows maps span the repositories' }]], '--repo: the data model only, and the diagrams and maps said left out')
    const withDelta = cli('changes', '--base', 'main', '--json', '--delta', 'docs/specs/x.delta.json')
    eq([withDelta.status, withDelta.stdout, withDelta.stderr.trim()], [1, '', 'graph: json measures the branch against its base: it takes no delta'], '--json with --delta is refused')
    const none = cli('changes', '--base', 'no-such-branch', '--json')
    eq([none.status, none.stdout], [1, ''], 'a base that does not resolve: no JSON at all')
    ok(/graph: the base "no-such-branch" does not resolve to a commit/.test(none.stderr), `… and why, on stderr (${none.stderr.trim()})`)
  }

  console.log('\n3b · a measured delta is no design, and the JSON form is never read from a stale index')
  {
    // --delta given a measured delta: refused, since it states what a branch holds, not a design
    put('docs/specs/2026-12-10-loans.delta.json', JSON.stringify(doc, null, 2))
    const asDesign = cli('changes', '--base', 'main', '--delta', 'docs/specs/2026-12-10-loans.delta.json')
    eq([asDesign.status, asDesign.stdout, asDesign.stderr.trim()], [1, '', 'graph: docs/specs/2026-12-10-loans.delta.json is a measured delta (graph changes --json): it states what a branch holds, not a design to check a branch against'], '--delta refuses a measured delta')
    rmSync(path.join(P, 'docs/specs'), { recursive: true, force: true })
    // a refresh that fails: no JSON from the previous index, and why on stderr
    put('src/late.js', 'export const late = 1\n')
    const hook = path.join(P, '..', `${path.basename(P)}-fail-worker.mjs`)
    writeFileSync(hook, "if ((process.argv[1] || '').endsWith('worker.mjs')) { console.error('the indexer broke'); process.exit(3) }\n")
    const failed = cliEnv({ NODE_OPTIONS: `--import=${pathToFileURL(hook).href}` }, 'changes', '--base', 'main', '--json')
    rmSync(hook, { force: true })
    eq([failed.status, failed.stdout], [1, ''], 'a refresh that fails: no JSON at all')
    ok(/^graph: the index could not be refreshed \(indexer exited 3: the indexer broke\): a measured delta is never read from a stale index$/m.test(failed.stderr), `… and why, on stderr (${failed.stderr.trim().slice(-300)})`)
    // a busy index: the same
    const lock = path.join(P, '.grimoire', 'graph', 'index.lock')
    writeFileSync(lock, String(process.pid))
    const busy = cli('changes', '--base', 'main', '--json')
    rmSync(lock, { force: true })
    eq([busy.status, busy.stdout], [1, ''], 'a busy index: no JSON at all')
    ok(/^graph: another index of this project is running: measure again once it has finished, since a measured delta is never read from a stale index$/m.test(busy.stderr), `… and why, on stderr (${busy.stderr.trim().slice(-300)})`)
    const again = cli('changes', '--base', 'main', '--json')
    eq([again.status, JSON.parse(again.stdout || 'null')?.data.length], [0, 2], 'once the index is free, it measures as before')
    // a base with no merge base (an orphan branch, a shallow clone): refused, never measured from the base itself
    git('checkout', '-q', '--orphan', 'lone'); commit('lone'); git('checkout', '-q', 'feature')
    const lone = cli('changes', '--base', 'lone', '--json')
    eq([lone.status, lone.stdout], [1, ''], 'a base with no merge base: no JSON at all')
    ok(/^graph: lone and HEAD have no merge base in [^ ]+ \(an orphan branch, or a shallow clone: fetch its history\): a measured delta needs one$/m.test(lone.stderr), `… and why, on stderr (${lone.stderr.trim()})`)
  }
} finally { rmSync(P, { recursive: true, force: true }) }

console.log('\n4 · the conversions alone')
{
  const st = (changes) => ({ stores: [{ id: 'api:db', repo: 'api', name: 'db', dialect: 'postgres', change: 'modified', attrs: [], changes, renames: [] }] })
  const col = (name, type, nullable, extra = {}) => ({ name, type: { raw: type }, nullable, default: null, generated: null, ...extra })
  const table = { name: 'members', kind: 'table', fields: [col('id', 'uuid', false), col('email', 'text', false, { default: "''" })], keys: [{ role: 'primary', parts: ['id'] }], indexes: [{ name: 'members_fk', columns: ['id'], implicit: true }], relations: [] }
  eq(M.measuredData(st([{ kind: 'entity', change: 'removed', entity: 'members', before: table, after: null, attrs: [] }])), {
    changes: [{ id: 'D1', op: 'remove', target: 'api:db/members', before: { fields: [{ name: 'id', type: 'uuid', nullable: false }, { name: 'email', type: 'text', nullable: false, default: "''" }], keys: [{ role: 'primary', parts: ['id'] }] }, why: 'removed: measured on the branch', origin: 'measured' }],
    left: [],
  }, 'a table removed keeps its before, never the index an engine builds')
  eq(M.measuredData(st([{ kind: 'field', change: 'modified', entity: 'members', before: col('email', 'text', false), after: col('email', 'varchar(320)', true), attrs: [{ attr: 'type', before: 'text', after: 'varchar(320)' }, { attr: 'nullable', before: false, after: true }] }])).changes, [
    { id: 'D1', op: 'change', target: 'api:db/members.email', after: { type: 'varchar(320)', nullable: true }, why: 'modified (type, nullable): measured on the branch', origin: 'measured' },
  ], 'a column modified states only what changed')
  const fk = { columns: ['owner_id'], to: 'members', toColumns: ['id'], onDelete: null, onUpdate: null }
  eq(M.measuredData(st([{ kind: 'relation', change: 'modified', entity: 'loans', before: fk, after: { ...fk, kind: 'client' }, attrs: [{ attr: 'enforced', before: 'database', after: 'client' }] }])), {
    changes: [],
    left: [{ part: 'data', target: 'api:db/loans/fk:(owner_id)->members(id)', why: 'enforced: no change of a delta states it' }],
  }, 'an attribute no change takes is named in left, never guessed')
  eq(M.measuredData(st([{ kind: 'entity', change: 'added', entity: 'empty', before: null, after: { name: 'empty', kind: 'table', fields: [], keys: [], indexes: [], relations: [] }, attrs: [] }])).left, [
    { part: 'data', target: 'api:db/empty', why: 'after: a table\'s fields [] is not valid: it takes a list of one or more columns, each { name, type, nullable, default?, generated? }' },
  ], 'a table the delta cannot state (no column) is left out with why')
  eq(M.measuredFlows([{ map: 'app', doc: { states: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], steps: [{ from: 'a', to: 'b', label: 'Go' }] } }], [{ map: 'app', doc: { states: [{ id: 'a', label: 'Home' }], steps: [] } }]).changes, [
    { id: 'F1', op: 'change', target: 'app/state:a', after: { label: 'Home' }, why: 'modified (label): measured on the branch', origin: 'measured' },
    { id: 'F2', op: 'remove', target: 'app/state:b', why: 'removed: measured on the branch', origin: 'measured' },
    { id: 'F3', op: 'remove', target: 'app/step:a->b#Go', why: 'removed: measured on the branch', origin: 'measured' },
  ], 'a map: a state relabelled, a state and its step removed')
  eq(M.measuredArchitecture({ files: [{ file: 'docs/architecture/system.architecture.json', changes: [
    { kind: 'component', change: 'modified', target: 'component:web', before: { id: 'web', label: 'Web', type: 'frontend', note: 'old' }, after: { id: 'web', label: 'Site', type: 'frontend' }, attrs: [{ attr: 'label', before: 'Web', after: 'Site' }, { attr: 'note', before: 'old', after: '' }] },
    { kind: 'connection', change: 'removed', target: 'connection:web->db', before: { from: 'web', to: 'db' }, after: null, attrs: [] },
  ] }] }).changes, [
    { id: 'A1', op: 'change', target: 'component:web', after: { label: 'Site', note: '' }, why: 'modified (label, note) in docs/architecture/system.architecture.json: measured on the branch', origin: 'measured' },
    { id: 'A2', op: 'remove', target: 'connection:web->db', why: 'removed in docs/architecture/system.architecture.json: measured on the branch', origin: 'measured' },
  ], 'a component relabelled and its note taken away, a line removed')
  eq(D.validateDelta({ schema: 1, spec: 's', data: [], architecture: [], measured: { base: 'main', repos: [{ name: 'api', at: 'abc' }], skipped: [], left: [], extra: 1 } }), [
    'measured: unknown key "extra" (it has base, repos, skipped, left)',
    'measured.repos: a list of { name, at, head }, each repository compared',
  ], 'a measured block is checked: its keys and its repositories')

  // the measured invariants, as validateDelta and appendChanges hold them
  const DELTA = (extra = {}) => ({ schema: 1, spec: 's', data: [], architecture: [], ...extra })
  const BLOCK = { base: 'main', repos: [], skipped: [], left: [] }
  const ch = (origin, extra = {}) => ({ id: 'D1', op: 'add', target: 'api:db/members.nickname', after: { type: 'text', nullable: true }, why: 'w', origin, ...extra })
  const ACK = { by: 'someone', at: '2026-12-10T00:00:00Z', hash: 'x' }
  eq(D.validateDelta(DELTA({ measured: BLOCK, data: [ch('measured', { ack: ACK })] })), ['data[0] (D1): ack: a measured change is never acknowledged: it states what a branch holds, not a plan'], 'a measured change acknowledged is refused')
  eq(D.validateDelta(DELTA({ data: [ch('measured')] })), ['data[0] (D1): origin "measured" belongs in a measured delta, which graph changes --json writes with its measured block'], 'a measured change outside a measured delta is refused')
  eq(D.validateDelta(DELTA({ measured: BLOCK, data: [ch('planned')] })), ['data[0] (D1): origin "planned": a measured delta holds only measured changes'], 'a measured delta holding a planned change is refused')
  const planned = JSON.stringify(DELTA({ data: [ch('planned')] }), null, 2)
  const r = D.appendChanges(planned, [{ ...ch('measured'), id: 'D2' }])
  eq([r.added, r.refused], [[], [{ id: 'D2', errors: ['origin "measured": a measured change is never appended: graph changes --json writes a measured delta whole'] }]], 'delta-append refuses a measured change')
  const into = D.appendChanges(JSON.stringify(DELTA({ measured: BLOCK })), [{ ...ch('unplanned'), id: 'D2' }])
  eq([into.text, into.errors], [null, ['a measured delta is written whole by graph changes --json: nothing is appended to it']], 'delta-append refuses to write into a measured delta')
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
if (FAIL) process.exit(1)
