// ════════════════════════════════════════════════════════════════════════════
//  Tests — the code graph: the language servers beside it (lib/lsp.mjs)
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node tools/graph/tests/lsp.test.mjs
//
//  1. Cargo roots: workspaces and the crates outside any, members folded in, vendored trees skipped
//  2. the project plugin: written only when a crate sits deeper than rust-analyzer looks; a re-run
//     keeps what is there, bumps the version only on a change, and gives the user's commands
//  3. the call sites: calls the index resolved across files, one per file, the name's column
//  4. which server serves which extension: the project's own first, then the official plugin of
//     each extension the index holds
//  5. a server started as Claude Code starts one (fixtures/lsp/fake-server.mjs): its root and working
//     directory, its initializationOptions, env and settings, a server still loading, an answer in the
//     call's own file, a crash, a missing binary; then the whole check over an index
//
//  No parser runtime: the index of 3 and 5 is written by hand.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cargoRoots, planPlugin, writePlugin, nameColumn, pickSites, knownServers, serversFor, checkServer, checkProject, sectionOf, FAILING } from '../lib/lsp.mjs'
import { openStore } from '../lib/store.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const FAKE = path.join(HERE, 'fixtures', 'lsp')
let PASS = 0, FAIL = 0
const section = (t) => console.log(`\n── ${t}`)
const eq = (got, want, what) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (ok) PASS++; else FAIL++
  console.log(`   ${ok ? '✓' : '✗'} ${what}${ok ? '' : `\n       got:  ${JSON.stringify(got)}\n       want: ${JSON.stringify(want)}`}`)
}
const SANDBOX = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-lsp-')))
const put = (root, rel, text) => { const f = path.join(root, rel); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, text) }
const project = (name, files, repos) => {
  const root = path.join(SANDBOX, name)
  for (const [rel, text] of Object.entries(files)) put(root, rel, text)
  return { root, repos: repos.map((r) => ({ name: path.basename(r), path: r, abs: path.join(root, r) })) }
}
const WS = '[workspace]\nmembers = ["crates/a"]\n'
const PKG = '[package]\nname = "x"\n'

section('1. Cargo roots')
{
  const p = project('hub', {
    'repositories/api/Cargo.toml': WS,
    'repositories/api/crates/a/Cargo.toml': PKG,
    'repositories/app/native/Cargo.toml': PKG,
    'repositories/app/node_modules/dep/Cargo.toml': PKG,
    'repositories/app/target/debug/build/Cargo.toml': PKG,
    'tools/Cargo.toml': PKG,
  }, ['repositories/api', 'repositories/app'])
  eq(cargoRoots(p.root, p.repos), [
    { file: 'repositories/api/Cargo.toml', workspace: true, depth: 2 },
    { file: 'repositories/app/native/Cargo.toml', workspace: false, depth: 3 },
  ], 'a workspace and a crate outside any, relative to the project root; a member, node_modules and target are not roots, and a folder outside the repositories is not read')
  const one = project('single', { 'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n', 'crates/a/Cargo.toml': PKG, 'crates/b/Cargo.toml': PKG }, ['.'])
  eq(cargoRoots(one.root, one.repos), [{ file: 'Cargo.toml', workspace: true, depth: 0 }], 'a root workspace holds every crate below it')
}

section('2. The project plugin')
{
  const p = project("o'hub", { 'repositories/api/Cargo.toml': WS, 'repositories/api/crates/a/Cargo.toml': PKG, 'repositories/app/native/Cargo.toml': PKG }, ['repositories/api', 'repositories/app'])
  const plan = planPlugin(p.root, p.repos)
  eq([plan.needed, plan.id, plan.files.map((f) => `${f.status} ${f.path}`)], [true, 'o-hub-lsp@o-hub-lsp', [
    'added .claude/lsp/.claude-plugin/marketplace.json',
    'added .claude/lsp/o-hub-lsp/.claude-plugin/plugin.json',
    'added .claude/lsp/o-hub-lsp/.lsp.json',
    'added .claude/lsp/o-hub-lsp/README.md',
  ]], 'crates deeper than one folder: a marketplace, a plugin, its servers and a README, named after the project')
  const servers = JSON.parse(plan.files.find((f) => f.path.endsWith('.lsp.json')).text)
  eq(servers, { 'rust-analyzer': { command: 'rust-analyzer', extensionToLanguage: { '.rs': 'rust' }, initializationOptions: { linkedProjects: ['repositories/api/Cargo.toml', 'repositories/app/native/Cargo.toml'] } } }, 'rust-analyzer linked to each root, relative to the project root')
  eq(plan.commands.install, [
    `cd '${SANDBOX}/o'\\''hub' && claude plugin marketplace add '${SANDBOX}/o'\\''hub/.claude/lsp'`,
    `cd '${SANDBOX}/o'\\''hub' && claude plugin install o-hub-lsp@o-hub-lsp --scope local`,
    `cd '${SANDBOX}/o'\\''hub' && claude plugin disable rust-analyzer-lsp@claude-plugins-official --scope local`,
  ], 'the install commands are quoted for the shell, and switch the official Rust plugin off for this project')
  eq(plan.commands.update, [], 'a first write has nothing to update')
  writePlugin(plan)
  const again = planPlugin(p.root, p.repos)
  eq([again.changed, again.files.every((f) => f.status === 'same'), again.commands.update], [false, true, []], 'a re-run on the same code changes nothing')

  // The user's plugin: another server, a field of their own, the crates in their own order.
  const lspFile = path.join(p.root, '.claude/lsp/o-hub-lsp/.lsp.json')
  const mine = { 'rust-analyzer': { ...servers['rust-analyzer'], initializationOptions: { linkedProjects: ['repositories/app/native/Cargo.toml', 'repositories/api/Cargo.toml'], cargo: { features: 'all' } } }, go: { command: 'gopls', extensionToLanguage: { '.go': 'go' } } }
  writeFileSync(lspFile, JSON.stringify(mine, null, 2))
  eq(planPlugin(p.root, p.repos).files.find((f) => f.path.endsWith('.lsp.json')).status, 'same', 'the same crates in another order, with the user\'s own fields and servers, are no change')
  put(p.root, 'repositories/app/tools/gen/Cargo.toml', PKG)
  const grown = planPlugin(p.root, p.repos)
  const next = JSON.parse(grown.files.find((f) => f.path.endsWith('.lsp.json')).text)
  eq(next.go, mine.go, 'another server is kept as it is')
  eq(next['rust-analyzer'].initializationOptions, { linkedProjects: ['repositories/api/Cargo.toml', 'repositories/app/native/Cargo.toml', 'repositories/app/tools/gen/Cargo.toml'], cargo: { features: 'all' } }, 'a new crate rewrites linkedProjects and keeps the other startup options')
  eq(grown.files.map((f) => f.status), ['changed', 'changed', 'changed', 'same'], 'a change bumps the plugin and its listing; the README is never rewritten')
  eq(JSON.parse(grown.files[1].text).version, '0.1.1', 'the version moves by a patch, so Claude Code loads the new copy')
  eq(grown.commands.update.map((c) => c.split(' && ')[1]), ['claude plugin marketplace update o-hub-lsp', 'claude plugin update o-hub-lsp@o-hub-lsp --scope local'], 'a change gives the update commands too')

  const flat = project('flat', { 'api/Cargo.toml': PKG, 'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n', 'crates/a/Cargo.toml': PKG }, ['.'])
  const none = planPlugin(flat.root, flat.repos)
  eq([none.needed, none.files.length], [false, 0], 'every root at the project root or one folder below: no plugin')
  const loose = project('loose', { 'crates/a/Cargo.toml': PKG, 'crates/b/Cargo.toml': PKG }, ['.'])
  eq(planPlugin(loose.root, loose.repos).needed, true, 'a single repository with crates two folders down and no workspace needs one too')
  const kept = project('kept', { 'repositories/api/Cargo.toml': WS, 'repositories/api/crates/a/Cargo.toml': PKG }, ['repositories/api'])
  put(kept.root, '.claude/lsp/.claude-plugin/marketplace.json', JSON.stringify({ name: 'team', owner: { name: 'us' }, plugins: [{ name: 'team-lsp', source: './team-lsp', version: '1.2.0' }] }))
  put(kept.root, '.claude/lsp/team-lsp/.claude-plugin/plugin.json', JSON.stringify({ name: 'team-lsp', version: '1.2.0', description: 'ours' }))
  put(kept.root, '.claude/lsp/team-lsp/.lsp.json', JSON.stringify({ ts: { command: 'typescript-language-server', extensionToLanguage: { '.ts': 'typescript' } } }))
  const k = planPlugin(kept.root, kept.repos)
  eq([k.id, JSON.parse(k.files[1].text), JSON.parse(k.files[0].text).plugins[0].version], ['team-lsp@team', { name: 'team-lsp', version: '1.2.1', description: 'ours' }, '1.2.1'], 'an existing plugin keeps its names and description; the server is added to it')
}

section('3. The call sites')
eq(nameColumn('  let x = helper(a)', 'helper'), 11, 'the column of the name, 1-based')
eq(nameColumn('helper(helper(a))', 'helper'), null, 'a name twice on its line: no column')
eq(nameColumn('helpers(a)', 'helper'), null, 'only a whole word')
eq(nameColumn('$helper(a) + helper(b)', 'helper'), 14, 'a $ is part of a name: $helper is another name')
const db = await openStore(path.join(SANDBOX, 'graph.db'))
const idx = project('indexed', {
  'repositories/api/src/main.rs': 'fn main() {\n    run(1);\n}\n',
  'repositories/api/src/lib.rs': 'pub fn run(x: u8) {}\npub fn twice() {}\n',
  'repositories/api/src/twice.rs': 'fn t() { twice(); twice(); }\n',
  'repositories/api/src/guess.rs': 'fn g() { run(2); }\n',
  'repositories/api/src/again.rs': 'fn h() {\n    run(3);\n}\n',
  'repositories/api/tests/it.rs': 'fn t() { run(4); }\n',
  'repositories/web/src/a.ts': 'go()\n',
  'repositories/web/src/b.ts': 'export function go() {}\n',
}, ['repositories/api', 'repositories/web'])
{
  const file = db.prepare('INSERT INTO files(id, repo, path, lang, is_test) VALUES(?, ?, ?, ?, ?)')
  const node = db.prepare('INSERT INTO nodes(id, file_id, kind, name, line, end_line) VALUES(?, ?, ?, ?, ?, ?)')
  const edge = db.prepare("INSERT INTO edges(src, dst, kind, confidence, line) VALUES(?, ?, 'CALLS', ?, ?)")
  ;[[1, 'api', 'src/main.rs', 0], [2, 'api', 'src/lib.rs', 0], [3, 'api', 'src/twice.rs', 0], [4, 'api', 'src/guess.rs', 0], [5, 'api', 'src/again.rs', 0], [6, 'api', 'tests/it.rs', 1], [7, 'web', 'src/a.ts', 0], [8, 'web', 'src/b.ts', 0]]
    .forEach(([id, repo, p, t]) => file.run(id, repo, p, p.endsWith('.ts') ? 'typescript' : 'rust', t))
  ;[[11, 1, 'function', 'main', 1, 3], [21, 2, 'function', 'run', 1, 1], [22, 2, 'function', 'twice', 2, 2], [31, 3, 'function', 't', 1, 1], [41, 4, 'function', 'g', 1, 1], [51, 5, 'function', 'h', 1, 3], [61, 6, 'function', 't', 1, 1], [71, 7, 'file', 'a.ts', 1, 1], [81, 8, 'function', 'go', 1, 1]]
    .forEach((r) => node.run(...r))
  edge.run(11, 21, 'import', 2) // main.rs → lib.rs
  edge.run(11, 11, 'same-file', 1) // never across files
  edge.run(31, 22, 'qualified', 1) // the name twice on its line
  edge.run(41, 21, 'ambiguous', 1) // a name guess
  edge.run(51, 21, 'typed', 2) // again.rs → lib.rs
  edge.run(61, 21, 'import', 1) // a test
  edge.run(71, 81, 'import', 1) // a.ts → b.ts
}
const loaded = { root: idx.root, repos: idx.repos }
eq(pickSites(db, loaded, new Set(['.rs']), 5).map((s) => `${s.file}:${s.line}:${s.col} ${s.name} → ${s.expect.file}:${s.expect.from}-${s.expect.to}`), [
  'repositories/api/src/again.rs:2:5 run → repositories/api/src/lib.rs:1-1',
  'repositories/api/src/main.rs:2:5 run → repositories/api/src/lib.rs:1-1',
], 'calls resolved into another file, one per file, relative to the project root; never a guess, a same-file call, a name twice on its line, a test or another extension')
eq(pickSites(db, loaded, new Set(['.rs', '.ts']), 1).map((s) => s.file), ['repositories/api/src/again.rs', 'repositories/web/src/a.ts'], 'at most perRepo calls per repository')

section('4. Which server serves which extension')
const official = path.join(SANDBOX, 'official')
put(official, '.claude-plugin/marketplace.json', JSON.stringify({ name: 'claude-plugins-official', plugins: [
  { name: 'rust-analyzer-lsp', source: './plugins/rust-analyzer-lsp', lspServers: { 'rust-analyzer': { command: 'rust-analyzer', extensionToLanguage: { '.rs': 'rust' } } } },
  { name: 'typescript-lsp', source: './plugins/typescript-lsp', lspServers: { typescript: { command: 'typescript-language-server', args: ['--stdio'], extensionToLanguage: { '.ts': 'typescript', '.tsx': 'typescriptreact' } } } },
  { name: 'pyright-lsp', source: './plugins/pyright-lsp', lspServers: { pyright: { command: 'pyright-langserver', extensionToLanguage: { '.py': 'python' } } } },
  { name: 'formatter', source: './plugins/formatter' },
] }))
{
  const own = project('owned', {}, [])
  put(own.root, '.claude/lsp/.claude-plugin/marketplace.json', JSON.stringify({ name: 'owned-lsp', plugins: [{ name: 'owned-lsp', source: './owned-lsp' }] }))
  put(own.root, '.claude/lsp/owned-lsp/.lsp.json', JSON.stringify({ 'rust-analyzer': { command: 'rust-analyzer', extensionToLanguage: { '.rs': 'rust' } } }))
  const known = knownServers(own.root, { officialMarket: official })
  eq(known.map((k) => `${k.plugin}:${k.id}`), ['owned-lsp@owned-lsp:rust-analyzer', 'rust-analyzer-lsp@claude-plugins-official:rust-analyzer', 'typescript-lsp@claude-plugins-official:typescript', 'pyright-lsp@claude-plugins-official:pyright'], "the project's own servers, then the official ones; a plugin with none is not listed")
  eq(serversFor(known, new Set(['.rs', '.ts'])).map((s) => `${s.plugin} ${s.exts.join(' ')}`), ['owned-lsp@owned-lsp .rs', 'typescript-lsp@claude-plugins-official .ts .tsx'], "one server per extension, the project's own first; no server for a language the index lacks")
}

section('5. A server started as Claude Code starts one')
const srv = project('served', { 'a.rs': 'fn main() { run(); }\n', 'b.rs': '\n\npub fn run() {}\n', 'c.rs': '' }, ['.'])
const site = { repo: 'served', file: 'a.rs', line: 1, col: 13, name: 'run', expect: { file: 'b.rs', from: 3, to: 3 } }
const fake = (opts, extra = {}) => ({ id: 'fake', plugin: 'fake-lsp@test', exts: ['.rs'], pluginRoot: FAKE, conf: { command: process.execPath, args: ['${CLAUDE_PLUGIN_ROOT}/fake-server.mjs'], extensionToLanguage: { '.rs': 'rust' }, initializationOptions: opts, ...extra } })
const fast = { root: srv.root, wait: 2, each: 1, poll: 0.1 }
const brief = (r) => [r.status, r.sites.map((s) => (s.got || []).map((g) => `${g.file}:${g.line}`).join(',') + (s.ok ? ' ok' : ''))]
{
  let r = await checkServer(fake({ target: 'b.rs:3', needEnv: 'FAKE_ROOT' }, { env: { FAKE_ROOT: '${CLAUDE_PROJECT_DIR}' } }), [site], fast)
  eq(brief(r), ['resolves', ['b.rs:3 ok']], 'the root as rootUri and working directory, the plugin root and project folder substituted, the startup options passed: the call resolves where the index puts it')
  r = await checkServer(fake({}, { settings: { fake: { answer: { target: 'b.rs:3' } } } }), [site], fast)
  eq(brief(r), ['resolves', ['b.rs:3 ok']], 'workspace/configuration is answered from the plugin\'s settings, by section')
  r = await checkServer(fake({ target: 'b.rs:3', busy: 3 }), [site], fast)
  eq(brief(r), ['resolves', ['b.rs:3 ok']], 'a server still loading (ContentModified) is asked again')
  r = await checkServer(fake({}), [site, { ...site, line: 1 }], fast)
  eq(brief(r), ['syntax-only', ['', '']], 'no answer: syntax only')
  r = await checkServer(fake({ target: 'a.rs:1' }), [site], fast)
  eq(brief(r), ['syntax-only', ['a.rs:1']], 'an answer only in the call\'s own file (the import line) is syntax only')
  r = await checkServer(fake({ target: 'c.rs:1' }), [site], fast)
  eq(brief(r), ['resolves-elsewhere', ['c.rs:1']], 'an answer in another file than the index\'s: resolves elsewhere')
  r = await checkServer(fake({ crash: 'definition' }), [site], fast)
  eq([r.status, /exited/.test(r.error)], ['failed', true], 'a server that dies: failed, with why')
  r = await checkServer(fake({ crash: 'initialize' }), [site], fast)
  eq([r.status, /exited/.test(r.error)], ['failed', true], 'a server that dies starting: failed')
  r = await checkServer(fake({}, { command: 'grimoire-no-such-server' }), [site], fast)
  eq([r.status, r.error], ['not-installed', 'grimoire-no-such-server is not on PATH'], 'a binary not on PATH: not installed, never started')
  r = await checkServer(fake({}), [], fast)
  eq(r.status, 'no-calls', 'no call to ask about: said, not failed')
  eq([...FAILING].sort(), ['failed', 'syntax-only'], 'only syntax only and failed fail the check')
  eq([sectionOf({ a: { b: 1 } }, 'a.b'), sectionOf({ a: 1 }, 'x.y'), sectionOf({ a: 1 }, '')], [1, null, { a: 1 }], 'a section is a dotted path; a missing one is null; none is the whole settings')
}
{
  // The whole check: the project's own plugin points at the fake server, the official marketplace is empty.
  put(idx.root, '.claude/lsp/.claude-plugin/marketplace.json', JSON.stringify({ name: 'indexed-lsp', plugins: [{ name: 'indexed-lsp', source: './indexed-lsp' }] }))
  put(idx.root, '.claude/lsp/indexed-lsp/fake-server.mjs', readFileSync(path.join(FAKE, 'fake-server.mjs'), 'utf8'))
  put(idx.root, '.claude/lsp/indexed-lsp/.lsp.json', JSON.stringify({ fake: { command: process.execPath, args: ['${CLAUDE_PLUGIN_ROOT}/fake-server.mjs'], extensionToLanguage: { '.rs': 'rust' }, initializationOptions: { target: 'repositories/api/src/lib.rs:1' } } }))
  const results = await checkProject(loaded, db, { officialMarket: path.join(SANDBOX, 'nowhere'), wait: 2, each: 1, poll: 0.1 })
  eq(results.map((r) => [r.plugin, r.status, r.sites.length]), [['indexed-lsp@indexed-lsp', 'resolves', 2]], "the check asks the project's own server about the index's own calls; no other server serves .ts here")
}

db.close()
rmSync(SANDBOX, { recursive: true, force: true })
console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
