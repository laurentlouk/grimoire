// grimoire graph · tests for an architecture diagram's rules: "this component never uses that one",
// checked against the index with no model call.
//   Run:  node tools/graph/tests/arch-rules.test.mjs
//
//  What this locks down:
//    • a rule's shape: from and to name two components, a message says what to do instead, allow is
//      a list of path globs; a connection drawn where a rule forbids one is an error
//    • every use the index shows from the code of `from` to the code of `to` is reported once per
//      file pair, at the first line recorded, with the message: calls, imports, a package of `to`'s
//      `imports`; a guessed link and a test file never count
//    • a use from an allowed file is counted as left to move, never an error; the check passes
//    • on a branch, only the uses the base did not have are new (newFindings)
//    • the CLI: `architecture check` exits 1 on a broken rule, naming path:line and the message
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const A = await import('../lib/arch.mjs')

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (got, want, m) => ok(JSON.stringify(got) === JSON.stringify(want), `${m}${JSON.stringify(got) === JSON.stringify(want) ? '' : ` (got ${JSON.stringify(got)})`}`)

// A hand-built index: files are nodes too (node_id); symbols live in files.
function index({ extraEdges = [], extraImports = [] } = {}) {
  const files = [
    ['src/ui/view.js', 0], ['src/ui/legacy.js', 0], ['src/core/order.js', 0], ['src/db/store.js', 0], ['src/db/pool.js', 0], ['src/ui/view.test.js', 1],
  ].map(([p, t], i) => ({ id: i + 1, repo: 'shop', path: p, lang: 'javascript', is_test: t, node_id: 100 + i + 1 }))
  const nodes = files.map((f) => ({ id: 200 + f.id, file_id: f.id })) // one symbol per file
  const sym = (p) => 200 + files.find((f) => f.path === p).id
  const fnode = (p) => files.find((f) => f.path === p).node_id
  const edges = [
    { src: fnode('src/ui/view.js'), dst: fnode('src/core/order.js'), kind: 'IMPORTS', confidence: 'resolved', line: 1 },
    { src: fnode('src/core/order.js'), dst: fnode('src/db/store.js'), kind: 'IMPORTS', confidence: 'resolved', line: 2 },
    { src: sym('src/ui/view.js'), dst: sym('src/db/store.js'), kind: 'CALLS', confidence: 'resolved', line: 14 },
    { src: fnode('src/ui/view.js'), dst: fnode('src/db/store.js'), kind: 'IMPORTS', confidence: 'resolved', line: 3 },
    { src: fnode('src/ui/legacy.js'), dst: fnode('src/db/pool.js'), kind: 'IMPORTS', confidence: 'resolved', line: 5 },
    { src: sym('src/ui/view.js'), dst: sym('src/db/pool.js'), kind: 'CALLS', confidence: 'ambiguous', line: 20 }, // a guess: never counted
    { src: fnode('src/ui/view.test.js'), dst: fnode('src/db/store.js'), kind: 'IMPORTS', confidence: 'resolved', line: 1 }, // a test: never held to a rule
    ...extraEdges.map((e) => ({ ...e, src: typeof e.src === 'string' ? fnode(e.src) : e.src, dst: typeof e.dst === 'string' ? fnode(e.dst) : e.dst })),
  ]
  const imports = [{ file_id: 1, source: './core/order.js', line: 1 }, { file_id: 2, source: 'pg', line: 2 }, ...extraImports]
  return { repos: ['shop'], files, nodes, edges, imports }
}
const DOC = (rules, extra = {}) => ({
  schema: 1, title: 'Shop',
  components: [
    { id: 'ui', label: 'UI', type: 'frontend', paths: ['src/ui'] },
    { id: 'core', label: 'Core', type: 'backend', paths: ['src/core'] },
    { id: 'db', label: 'Store', type: 'database', paths: ['src/db'], imports: ['pg'] },
  ],
  connections: [{ from: 'ui', to: 'core' }, { from: 'core', to: 'db' }],
  rules, ...extra,
})
const RULE = { from: 'ui', to: 'db', message: 'go through core: the UI never reaches the store' }

console.log('\n1 · the rule\'s shape')
{
  eq(A.validate(DOC([RULE])).errors, [], 'a rule naming two components with a message validates')
  eq(A.validate(DOC([{ from: 'ui', to: 'nope' }, { from: 'ui', to: 'ui', message: 'x' }, { from: 'core', to: 'db', message: 'x', allow: 'src' }])).errors, [
    'rules[0] (ui ↛ nope): to names no component',
    'rules[0] (ui ↛ nope): message required: what to do instead, so the one who breaks it can fix the cause',
    'rules[1] (ui ↛ ui): a rule is between two components',
    'rules[2] (core ↛ db): allow must be a list of path globs',
    'connections[1] (core → db): drawn, and a rule forbids it',
  ], 'unknown component, missing message, a self rule, allow not a list; a drawn line a rule forbids')
  eq(A.validate(DOC([RULE, RULE])).errors, ['rules[1] (ui ↛ db): stated twice'], 'the same rule twice')
  eq(A.validate(DOC('x')).errors, ['rules: must be a list'], 'rules must be a list')
}

console.log('\n2 · the uses a rule forbids')
{
  const idx = index()
  const v = A.ruleViolations(DOC([RULE]), idx)
  eq(v.map((x) => [x.src, x.line, x.dst, x.allowed]), [
    ['src/ui/legacy.js', 2, 'package pg', false],
    ['src/ui/legacy.js', 5, 'src/db/pool.js', false],
    ['src/ui/view.js', 3, 'src/db/store.js', false],
  ], 'per file pair, the first line the index records (the import at 3, not the call at 14); a package of the store\'s imports; the guess and the test are left out')
  eq(v[2].text, 'src/ui/view.js:3 uses src/db/store.js, and the rule ui ↛ db forbids it: go through core: the UI never reaches the store', 'each one says where, what and what to do instead')
  const a = A.analyze(DOC([RULE]), idx)
  eq(a.errors.filter((e) => e.startsWith('rule ')).length, 3, 'analyze: each one is an error, so the check fails')
  ok(a.info.includes('rule ui ↛ db: 3 use(s) break it'), 'and the info line counts them')
  const f = A.findings(DOC([RULE]), idx).filter((x) => x.kind === 'forbidden')
  eq(f.map((x) => [x.key, x.target]), [
    ['forbidden:ui>db:src/ui/legacy.js>package pg', 'connection:ui->db'],
    ['forbidden:ui>db:src/ui/legacy.js>src/db/pool.js', 'connection:ui->db'],
    ['forbidden:ui>db:src/ui/view.js>src/db/store.js', 'connection:ui->db'],
  ], 'findings: one forbidden finding per use, keyed by its file pair')
  eq(A.ruleViolations(DOC([]), idx), [], 'no rule, nothing to report')
  ok(!A.findings(DOC([RULE]), idx).some((x) => x.kind === 'undrawn' && x.target === 'connection:ui->db') && !a.warnings.some((w) => w.startsWith('ui uses db')),
    'a link the rule forbids is the rule\'s error, never also an undrawn line')
  ok(A.findings(DOC([]), idx).some((x) => x.kind === 'undrawn' && x.target === 'connection:ui->db'), 'without the rule it is an undrawn line, as before')
}

console.log('\n3 · allowed files are left to move, never errors')
{
  const doc = DOC([{ ...RULE, allow: ['src/ui/legacy.js'] }])
  const a = A.analyze(doc, index())
  eq(a.errors, ['rule ui ↛ db: src/ui/view.js:3 uses src/db/store.js, and the rule ui ↛ db forbids it: go through core: the UI never reaches the store'], 'the allowed file\'s two uses are not errors')
  ok(a.info.includes('rule ui ↛ db: 1 use(s) break it; 2 allowed use(s) left to move off it (src/ui/legacy.js)'), 'they are counted as left to move, with the file')
  const all = A.analyze(DOC([{ ...RULE, allow: ['src/ui/*'] }]), index())
  ok(!all.errors.some((e) => e.startsWith('rule ')) && all.info.includes('rule ui ↛ db: holds; 3 allowed use(s) left to move off it (src/ui/legacy.js, src/ui/view.js)'), 'every user allowed: the rule holds, 3 left')
  ok(!A.findings(doc, index()).some((x) => x.kind === 'forbidden' && x.src === 'src/ui/legacy.js'), 'an allowed use is no finding')
}

console.log('\n4 · on a branch, only the new uses')
{
  const base = index()
  const branch = index({ extraEdges: [{ src: 'src/ui/view.js', dst: 'src/db/pool.js', kind: 'IMPORTS', confidence: 'resolved', line: 4 }] })
  const fresh = A.newFindings(DOC([RULE]), branch, base).filter((x) => x.kind === 'forbidden')
  eq(fresh.map((x) => x.text), ['src/ui/view.js:4 uses src/db/pool.js, and the rule ui ↛ db forbids it: go through core: the UI never reaches the store'], 'the one use the branch added, not the three the base had')
}

console.log('\n5 · property: a rule never reports a pair the index does not link, and every linked pair once')
{
  let seed = 11
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n) }
  let bad = 0
  for (let k = 0; k < 300; k++) {
    const base = index()
    const prod = base.files.filter((f) => !f.is_test)
    const edges = []
    for (let i = 0; i < 1 + rnd(12); i++) {
      const s = prod[rnd(prod.length)], d = prod[rnd(prod.length)]
      edges.push({ src: s.node_id, dst: d.node_id, kind: ['IMPORTS', 'CALLS'][rnd(2)], confidence: rnd(4) ? 'resolved' : 'unique-name', line: 1 + rnd(50) })
    }
    const idx = { ...base, edges, imports: [] }
    const v = A.ruleViolations(DOC([RULE]), idx)
    const path = (id) => idx.files.find((f) => f.node_id === id).path
    const want = new Set(edges.filter((e) => e.confidence === 'resolved' && path(e.src).startsWith('src/ui/') && path(e.dst).startsWith('src/db/')).map((e) => `${path(e.src)}>${path(e.dst)}`))
    const got = v.map((x) => `${x.src}>${x.dst}`)
    const lineOk = v.every((x) => x.line === Math.min(...edges.filter((e) => e.confidence === 'resolved' && path(e.src) === x.src && path(e.dst) === x.dst).map((e) => e.line)))
    if (got.length !== want.size || !got.every((g) => want.has(g)) || !lineOk) bad++
  }
  eq(bad, 0, 'seed 11, 300 random link sets: exactly the resolved ui→db file pairs, each at its lowest line')
}

console.log('\n6 · the CLI fails on a broken rule')
{
  const { findDeps } = await import('../lib/deps.mjs')
  if (!findDeps()) console.log('   - skipped: parser runtime not installed (npm ci --prefix tools/graph)')
  else {
    const P = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-rules-')))
    try {
      const put = (p, s) => { mkdirSync(path.dirname(path.join(P, p)), { recursive: true }); writeFileSync(path.join(P, p), s) }
      put('src/core/order.js', "import { save } from '../db/store.js'\nexport function order(x) { return save(x) }\n")
      put('src/db/store.js', 'export function save(x) { return x }\n')
      put('src/ui/view.js', "import { order } from '../core/order.js'\nexport function view(x) { return order(x) }\n")
      put('docs/architecture/shop.architecture.json', JSON.stringify(DOC([RULE], { components: DOC().components.map((c) => ({ ...c, imports: undefined })) }), null, 2))
      const cli = (...a) => spawnSync(process.execPath, ['--no-warnings', '--liftoff-only', path.join(ROOT, 'graph.mjs'), ...a, '--root', P], { encoding: 'utf8', env: { ...process.env, GRIMOIRE_GRAPH_FRESH_MS: '0' } })
      const ix = cli('index')
      ok(ix.status === 0, `the project indexes (${ix.stderr.trim().slice(-200)})`)
      const clean = cli('architecture', 'check')
      ok(clean.status === 0 && /rule ui ↛ db: holds/.test(clean.stdout), `the rule holds: exit 0 (${clean.stdout.trim().slice(0, 300)})`)
      put('src/ui/view.js', "import { order } from '../core/order.js'\nimport { save } from '../db/store.js'\nexport function view(x) { return save(order(x)) }\n")
      const broke = cli('architecture', 'check')
      ok(broke.status === 1 && /error: rule ui ↛ db: src\/ui\/view\.js:2 uses src\/db\/store\.js, and the rule ui ↛ db forbids it: go through core/.test(broke.stdout), `a new import breaks it: exit 1, at path:line, with the message (${broke.stdout.trim().slice(0, 400)})`)
    } finally { rmSync(P, { recursive: true, force: true }) }
  }
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
