// grimoire graph · the language servers beside the graph: what setup's code intelligence writes and checks.
//   lsp plugin  the project plugin a layout needs when an official plugin's server, started on the project
//               root, would not find the code. One case today: rust-analyzer finds a Cargo.toml only at the
//               root and one folder below, so deeper crates (a hub's repositories/<repo>/…) are named in its
//               linkedProjects. The other servers official plugins start resolve from the root as they are
//               (gopls finds a go.mod deeper down; typescript-language-server falls back to the TypeScript
//               installed beside it, and tsserver finds each file's tsconfig.json by walking up).
//   lsp check   starts each server the project would use, the way Claude Code starts a plugin's server: the
//               project root as its rootUri and its working directory, the plugin's initializationOptions,
//               workspace/configuration answered from its settings. Then it asks where a few calls go: calls
//               the index resolved across files without a name guess. A server that answers none of them
//               across files sees syntax only. The project's own plugin is the repository's to write, so
//               its servers start only from the copy the user installed, as Claude Code starts them.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, mkdirSync, realpathSync, statSync, lstatSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { listPaths, readRepoText, SKIP_DIRS } from './project.mjs'
import { mainCheckout } from '../../../scripts/project-config.mjs'

export const PLUGIN_DIR = '.claude/lsp'
export const OFFICIAL = 'claude-plugins-official'
// rust-analyzer looks for a Cargo.toml at the root and one folder below; deeper ones it never loads.
export const RUST_DEPTH = 1
// The confidences of a call the index resolved across files without guessing its target by name.
export const RESOLVED = ['import', 'qualified', 'typed', 'same-package']

const posix = (p) => p.split(path.sep).join('/')
const slugOf = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'project'
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')) } catch { return null } }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const shq = (s) => `'${String(s).replaceAll("'", "'\\''")}'`
const real = (p) => { try { return realpathSync(p) } catch { return path.resolve(p) } }
// The plugin's and marketplace's names go into the commands the user runs, and its source is the folder
// `--write` writes to. An existing marketplace.json is the repository's to write, so each must be plain:
// a letter or digit, then letters, digits, `.`, `_` or `-`. Such a name holds nothing a shell reads and
// no `..` that leaves the folder. Anything else is refused, before a command is printed or a file written.
const PLAIN = /^[a-z0-9][a-z0-9._-]*$/i
const plain = (what, s) => {
  if (typeof s === 'string' && PLAIN.test(s)) return s
  throw new Error(`${what} ${JSON.stringify(s)} is not a plain name (letters, digits, '.', '_', '-'): lsp plugin writes nothing`)
}
// A path the plugin is written to goes through no symbolic link below the project root (below the plugin
// folder when --dir puts it elsewhere): the repository can point one anywhere, and mkdir and write follow
// it. Checked when planning, and again just before each write.
const outside = (rel) => rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)
function noLink(root, base, abs) {
  const from = outside(path.relative(root, base)) ? base : root
  let at = from
  for (const part of path.relative(from, abs).split(path.sep).filter(Boolean)) {
    at = path.join(at, part)
    let st
    try { st = lstatSync(at) } catch { return } // the rest does not exist yet: mkdir makes plain folders
    if (st.isSymbolicLink()) throw new Error(`${posix(path.relative(root, at))} is a symbolic link: lsp plugin writes nothing through one`)
  }
}

// ── lsp plugin ─────────────────────────────────────────────────────────────────────────────────────

// The Cargo roots under the project's repositories: each workspace, and each crate outside any workspace
// (a member is loaded with its workspace). Paths are relative to the project root, with their depth.
// A crate a workspace `exclude`s but that sits inside its folder is taken for a member: rare, and its
// workspace still loads.
export function cargoRoots(root, repos) {
  const found = new Map()
  for (const r of repos) {
    for (const rel of listPaths(r.abs)) {
      const parts = rel.split('/')
      if (parts.at(-1) !== 'Cargo.toml' || parts.slice(0, -1).some((s) => SKIP_DIRS.has(s))) continue
      const text = readRepoText(r.abs, rel)
      if (text == null) continue
      const file = posix(path.relative(root, path.join(r.abs, rel)))
      found.set(file, { file, workspace: /^\s*\[workspace\]/m.test(text) })
    }
  }
  const dirOf = (f) => path.posix.dirname(f)
  const inside = (d, w) => w === '.' || d === w || d.startsWith(`${w}/`)
  const spaces = [...found.values()].filter((c) => c.workspace).map((c) => dirOf(c.file))
  return [...found.values()]
    .filter((c) => c.workspace || !spaces.some((w) => inside(dirOf(c.file), w)))
    .map((c) => ({ ...c, depth: dirOf(c.file) === '.' ? 0 : dirOf(c.file).split('/').length }))
    .sort((a, b) => a.file.localeCompare(b.file))
}

const bump = (v) => { const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v || ''); return m ? `${m[1]}.${m[2]}.${Number(m[3]) + 1}` : '0.1.0' }
const DESCRIPTION = 'Language servers started on the project root that find its code: rust-analyzer linked to the crates below the folder it looks in.'

// What `lsp plugin` would write under <root>/.claude/lsp. It keeps what is there: the marketplace's and
// the plugin's names and fields, and every server but rust-analyzer's linkedProjects, which follow the code.
export function planPlugin(root, repos, { dir = PLUGIN_DIR, name = null } = {}) {
  const base = path.resolve(root, dir)
  const market = readJson(path.join(base, '.claude-plugin', 'marketplace.json'))
  const entry = (market?.plugins || []).find((p) => typeof p?.source === 'string' && existsSync(path.join(base, p.source, '.lsp.json'))) || null
  const plugin = name || entry?.name || `${slugOf(path.basename(mainCheckout(root) || root))}-lsp`
  const marketName = market?.name || plugin
  plain('the plugin name', plugin)
  plain('the marketplace name', marketName)
  const source = entry?.source || `./${plugin}`
  const pdir = path.join(base, source)
  const inside = path.relative(base, pdir)
  if (!inside || outside(inside)) throw new Error(`the plugin's source ${JSON.stringify(source)} is not a folder inside ${posix(path.relative(root, base)) || '.'}: lsp plugin writes nothing`)
  const roots = cargoRoots(root, repos)
  const deep = roots.filter((c) => c.depth > RUST_DEPTH)
  const current = readJson(path.join(pdir, '.lsp.json'))
  const servers = structuredClone(current || {})
  const rustKey = Object.keys(servers).find((k) => servers[k]?.extensionToLanguage?.['.rs']) || 'rust-analyzer'
  const plan = { root, dir: base, plugin, marketplace: marketName, id: `${plugin}@${marketName}`, roots, deep, needed: deep.length > 0, files: [], changed: false, commands: { install: [], update: [] } }
  // Nothing deeper than rust-analyzer looks, and no plugin of the project's own: nothing to write.
  if (!deep.length && !servers[rustKey]) return plan
  if (roots.length) {
    const was = servers[rustKey] || {}
    const had = was.initializationOptions?.linkedProjects
    const want = roots.map((c) => c.file)
    // The same crates in another order are no change: the list keeps the order it was written in.
    const linkedProjects = Array.isArray(had) && same([...had].sort(), [...want].sort()) ? had : want
    servers[rustKey] = { command: 'rust-analyzer', extensionToLanguage: { '.rs': 'rust' }, ...was, initializationOptions: { ...was.initializationOptions, linkedProjects } }
  }
  const changed = !current || !same(current, servers)
  const pjson = readJson(path.join(pdir, '.claude-plugin', 'plugin.json'))
  const version = !pjson ? '0.1.0' : changed ? bump(pjson.version) : pjson.version
  const manifest = { name: plugin, version, description: DESCRIPTION, ...pjson, ...(pjson ? { version } : {}) }
  const listing = { name: plugin, source, description: manifest.description, version, category: 'development' }
  const nextMarket = market
    ? { ...market, plugins: (market.plugins || []).map((p) => (p === entry ? { ...p, version } : p)).concat(entry ? [] : [listing]) }
    : { name: marketName, owner: { name: path.basename(mainCheckout(root) || root) }, metadata: { description: 'Claude Code plugins of this project, written by grimoire setup.' }, plugins: [listing] }
  const file = (rel, value, { once = false } = {}) => {
    const abs = path.join(base, rel)
    noLink(root, base, abs)
    const text = typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`
    const had = existsSync(abs) ? readFileSync(abs, 'utf8') : null
    const parsed = (t) => { try { return JSON.parse(t) } catch { return undefined } }
    const status = had === null ? 'added' : once || had === text || (typeof value !== 'string' && same(parsed(had), value)) ? 'same' : 'changed'
    plan.files.push({ path: posix(path.relative(root, abs)), abs, status, text })
  }
  file('.claude-plugin/marketplace.json', nextMarket)
  file(path.join(source, '.claude-plugin', 'plugin.json'), manifest)
  file(path.join(source, '.lsp.json'), servers)
  file(path.join(source, 'README.md'), readme(plugin), { once: true })
  plan.changed = plan.files.some((f) => f.status !== 'same')
  // The commands are per machine and the user's: they write the user's own settings. Run from the main
  // checkout, so a worktree's removal never takes the marketplace's folder with it.
  const home = mainCheckout(root) || root
  const cd = `cd ${shq(home)} && `
  plan.commands = {
    install: [`${cd}claude plugin marketplace add ${shq(path.join(home, path.relative(root, base)))}`, `${cd}claude plugin install ${plan.id} --scope local`]
      .concat(servers[rustKey] ? [`${cd}claude plugin disable rust-analyzer-lsp@${OFFICIAL} --scope local`] : []),
    update: plan.changed && current ? [`${cd}claude plugin marketplace update ${marketName}`, `${cd}claude plugin update ${plan.id} --scope local`] : [],
  }
  return plan
}

export function writePlugin(plan) {
  for (const f of plan.files) {
    if (f.status === 'same') continue
    noLink(plan.root, plan.dir, f.abs)
    mkdirSync(path.dirname(f.abs), { recursive: true })
    writeFileSync(f.abs, f.text)
  }
}

const readme = (plugin) => `# ${plugin}

Code intelligence for this project, written by grimoire setup. Claude Code reaches it through the \`LSP\` tool: go to definition, find references, implementations, and the errors after each edit.

## Why a plugin of the project's own

Claude Code starts each language server on the project root. rust-analyzer looks for a \`Cargo.toml\` only there and one folder below, and this project's crates sit deeper. The official \`rust-analyzer-lsp\` would answer syntax only here.

So this plugin names each crate in \`linkedProjects\`, in \`.lsp.json\`, relative to the project root. Each file extension gets one server, so the official Rust plugin is switched off for this project.

## Install (per machine)

The binary is per machine: \`rustup component add rust-analyzer\`. Then, from the project's main folder:

\`\`\`bash
claude plugin marketplace add "$PWD/.claude/lsp"
claude plugin install <plugin>@<marketplace> --scope local
claude plugin disable rust-analyzer-lsp@${OFFICIAL} --scope local
\`\`\`

The names are in \`.claude-plugin/marketplace.json\`. Restart the Claude sessions here to load the plugin.

## When a crate is added or moved

Re-run grimoire setup: it rewrites \`linkedProjects\` from the code, bumps the version, and gives the two update commands.

To check that each server resolves from the project root: \`node <grimoire>/tools/graph/graph.mjs lsp check\`.
`

// ── lsp check ──────────────────────────────────────────────────────────────────────────────────────

const configDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
const listed = (market) => (Array.isArray(market?.plugins) ? market.plugins : [])

// A plugin's servers: its .lsp.json, or lspServers in its plugin.json or its marketplace entry.
function serversOf(pluginDir, inline) {
  const fromFile = (f) => readJson(path.join(pluginDir, f))
  const v = inline ?? fromFile(path.join('.claude-plugin', 'plugin.json'))?.lspServers ?? fromFile('.lsp.json')
  if (typeof v === 'string') return readJson(path.resolve(pluginDir, v)) || {}
  return v && typeof v === 'object' ? v : {}
}
const startable = (servers) => Object.entries(servers).filter(([, conf]) => conf && typeof conf.command === 'string' && conf.extensionToLanguage && typeof conf.extensionToLanguage === 'object')

// The plugins installed for this project, by id, each with its installed copy: the folder Claude Code
// starts its servers from (<config>/plugins/installed_plugins.json, the user's own file). An entry at user
// scope serves every project. One at project or local scope serves its own folder: the project root, or its
// main checkout when the root is a worktree. The entry of this project's own is preferred to the user's.
export function installedPlugins(root, { config = configDir() } = {}) {
  const record = readJson(path.join(config, 'plugins', 'installed_plugins.json'))
  const plugins = record?.plugins && typeof record.plugins === 'object' ? record.plugins : {}
  const here = new Set([root, mainCheckout(root) || root].map(real))
  const out = new Map()
  for (const [id, entries] of Object.entries(plugins)) {
    const fits = (Array.isArray(entries) ? entries : []).filter((e) => typeof e?.installPath === 'string'
      && (e.projectPath == null || (typeof e.projectPath === 'string' && here.has(real(e.projectPath)))))
    const e = fits.find((x) => x.projectPath != null) || fits[0]
    if (e) out.set(id, e.installPath)
  }
  return out
}

// The servers of the project's own plugins (<root>/.claude/lsp), then those of the official marketplace as
// this machine has it cached. Each: { id, plugin, conf, pluginRoot, own }.
// The project's folder is the repository's to write, so nothing it names is started from there. A plugin
// of its own installed here is read from its installed copy, as Claude Code reads it. Two cases keep only
// the extensions the folder declares, and start nothing; each gets a line that says why:
// - notInstalled: the plugin is not installed here;
// - emptyCopy: it is installed, but its copy holds no server. Its servers then sit only in its marketplace
//   entry, which is the repository's to write, or the copy is gone. A project marketplace named like the
//   official one is not read this way: the official entries below are read from this machine's cache.
export function knownServers(root, { dir = PLUGIN_DIR, config = configDir(), officialMarket = path.join(config, 'plugins', 'marketplaces', OFFICIAL) } = {}) {
  const out = []
  const base = path.resolve(root, dir)
  const market = readJson(path.join(base, '.claude-plugin', 'marketplace.json'))
  const installed = installedPlugins(root, { config })
  for (const p of listed(market)) {
    const plugin = `${p?.name}@${market.name}`
    const copy = installed.get(plugin)
    const pdir = typeof p?.source === 'string' ? path.resolve(base, p.source) : base
    const declared = () => startable(serversOf(pdir, p?.lspServers))
      .map(([id, conf]) => ({ id, plugin, conf: { extensionToLanguage: conf.extensionToLanguage }, pluginRoot: null, own: true }))
    if (!copy) { out.push(...declared().map((s) => ({ ...s, notInstalled: true }))); continue }
    const servers = startable(serversOf(copy))
    for (const [id, conf] of servers) out.push({ id, plugin, conf, pluginRoot: copy, own: true })
    if (!servers.length && market.name !== OFFICIAL) out.push(...declared().map((s) => ({ ...s, emptyCopy: copy })))
  }
  const official = readJson(path.join(officialMarket, '.claude-plugin', 'marketplace.json'))
  for (const p of listed(official)) {
    const pdir = typeof p?.source === 'string' ? path.resolve(officialMarket, p.source) : null
    for (const [id, conf] of startable(serversOf(pdir || officialMarket, p?.lspServers))) out.push({ id, plugin: `${p.name}@${official.name}`, conf, pluginRoot: pdir, own: false })
  }
  return out
}

// One server per file extension, as Claude Code assigns them: the project's own first, then the official
// plugin of each extension the index holds that none of those covers. A plugin of the project's own that is
// not installed keeps its line but claims no extension: Claude Code does not know it, so the official
// server it would use for those extensions is checked too.
export function serversFor(known, exts) {
  const taken = new Set(), chosen = []
  for (const s of [...known.filter((k) => k.own), ...known.filter((k) => !k.own)]) {
    const mine = Object.keys(s.conf.extensionToLanguage).map((e) => e.toLowerCase()).filter((e) => !taken.has(e))
    if (!s.own && !mine.some((e) => exts.has(e))) continue
    if (!mine.length) continue
    if (!s.notInstalled) for (const e of mine) taken.add(e)
    chosen.push({ ...s, exts: mine })
  }
  return chosen
}

const extOf = (f) => { const m = /(\.[^./]+)$/.exec(f); return m ? m[1].toLowerCase() : '' }
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// The column (1-based) of a call's name on its line, when the name is there once as a whole word.
export function nameColumn(text, name) {
  if (!text || !name) return null
  const hits = [...text.matchAll(new RegExp(`(?<![\\w$])${escapeRe(name)}(?![\\w$])`, 'g'))]
  return hits.length === 1 ? hits[0].index + 1 : null
}

// Up to `perRepo` calls per repository in files of these extensions, one per file: calls the index
// resolved into another file without guessing, each with where it puts the target.
export function pickSites(db, project, exts, perRepo = 2) {
  const rows = db.prepare(`SELECT fs.repo AS repo, fs.path AS file, e.line AS line, d.name AS name, fd.repo AS drepo, fd.path AS dfile, d.line AS dline, d.end_line AS dend
    FROM edges e JOIN nodes s ON s.id = e.src JOIN nodes d ON d.id = e.dst JOIN files fs ON fs.id = s.file_id JOIN files fd ON fd.id = d.file_id
    WHERE e.kind = 'CALLS' AND e.confidence IN (${RESOLVED.map((c) => `'${c}'`).join(',')}) AND fs.id <> fd.id AND fs.is_test = 0
    ORDER BY fs.repo, fs.path, e.line`).all()
  const abs = new Map(project.repos.map((r) => [r.name, r.abs]))
  const texts = new Map(), per = new Map(), used = new Set(), sites = []
  const lineOf = (repo, file, n) => {
    const key = `${repo}\0${file}`
    if (!texts.has(key)) texts.set(key, readRepoText(abs.get(repo), file)?.split('\n') ?? null)
    return texts.get(key)?.[n - 1] ?? null
  }
  for (const r of rows) {
    const key = `${r.repo}\0${r.file}`
    if (!exts.has(extOf(r.file)) || used.has(key) || (per.get(r.repo) || 0) >= perRepo || !abs.has(r.repo) || !abs.has(r.drepo)) continue
    const col = nameColumn(lineOf(r.repo, r.file, r.line), r.name)
    if (col == null) continue
    used.add(key)
    per.set(r.repo, (per.get(r.repo) || 0) + 1)
    const rel = (repo, f) => posix(path.relative(project.root, path.join(abs.get(repo), f)))
    sites.push({ repo: r.repo, file: rel(r.repo, r.file), line: r.line, col, name: r.name, expect: { file: rel(r.drepo, r.dfile), from: r.dline, to: Math.max(r.dend || r.dline, r.dline) } })
  }
  return sites
}

export function onPath(command, env = process.env) {
  if (command.includes('/') || command.includes('\\')) return existsSync(command)
  const exts = process.platform === 'win32' ? (env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : ['']
  return (env.PATH || '').split(path.delimiter).filter(Boolean).some((d) => exts.some((x) => { try { return statSync(path.join(d, command + x)).isFile() } catch { return false } }))
}

// workspace/configuration's answer for one section: the value at that dotted path of the plugin's settings.
export const sectionOf = (settings, section) => (section ? section.split('.').reduce((o, k) => (o == null ? undefined : o[k]), settings) : settings) ?? null

// A minimal LSP client over a started server: framed JSON-RPC, requests with a time limit, and the
// server's own requests answered (workspace/configuration from the settings, anything else with null).
export function lspClient(child, { settings } = {}) {
  let buf = Buffer.alloc(0), id = 0, dead = null
  const waiting = new Map()
  const send = (m) => { if (!dead) { const s = JSON.stringify({ jsonrpc: '2.0', ...m }); child.stdin.write(`Content-Length: ${Buffer.byteLength(s)}\r\n\r\n${s}`) } }
  const fail = (why) => { dead ??= why; for (const r of waiting.values()) r({ error: { message: dead } }); waiting.clear() }
  child.stdin.on('error', () => {})
  child.on('error', (e) => fail(e.code === 'ENOENT' ? `${e.path || 'the command'} was not found` : e.message))
  child.on('exit', (code, signal) => fail(`the server exited (${signal || `code ${code}`})`))
  child.stdout.on('data', (d) => {
    buf = Buffer.concat([buf, d])
    for (;;) {
      const h = buf.indexOf('\r\n\r\n')
      if (h < 0) return
      const m = /Content-Length:\s*(\d+)/i.exec(buf.subarray(0, h).toString('latin1'))
      if (!m) { buf = buf.subarray(h + 4); continue }
      const end = h + 4 + Number(m[1])
      if (buf.length < end) return
      let msg = null
      try { msg = JSON.parse(buf.subarray(h + 4, end).toString('utf8')) } catch {}
      buf = buf.subarray(end)
      if (!msg) continue
      if (msg.method && msg.id != null) send({ id: msg.id, result: msg.method === 'workspace/configuration' ? (msg.params?.items || []).map((it) => sectionOf(settings, it.section)) : null })
      else if (msg.id != null && waiting.has(msg.id)) { const r = waiting.get(msg.id); waiting.delete(msg.id); r(msg) }
    }
  })
  const request = (method, params, ms = 30000) => new Promise((resolve) => {
    if (dead) return resolve({ error: { message: dead } })
    const i = ++id
    const t = setTimeout(() => { waiting.delete(i); resolve({ error: { message: `no answer to ${method} in ${ms / 1000} s`, timeout: true } }) }, ms)
    waiting.set(i, (msg) => { clearTimeout(t); resolve(msg) })
    send({ id: i, method, params })
  })
  return { request, notify: (method, params) => send({ method, params }), dead: () => dead }
}

const RETRY = new Set([-32801, -32802]) // ContentModified, ServerCancelled: asked again, the server is still loading
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Variables that change which program runs, or make it load or run code beyond the command it names. No
// official plugin sets one. A server whose config does is refused, never started, even from an installed
// copy. PATH is one: the check finds the command on its own PATH, but the server would be started with the
// plugin's, which could point into the project.
export const LOADER_ENV = new RegExp(`^(?:${[
  'PATH', 'PATHEXT', // where a bare command is looked up
  'LD_\\w+', 'DYLD_\\w+', // a preload library
  'BASH_ENV', 'ENV', 'ZDOTDIR', 'BASH_FUNC_.+', 'SHELLOPTS', 'BASHOPTS', 'PROMPT_COMMAND', 'PS4', // a shell's startup
  'NODE_OPTIONS', 'NODE_PATH',
  'PYTHONSTARTUP', 'PYTHONPATH', 'PYTHONHOME', 'PYTHONUSERBASE',
  'PERL5OPT', 'PERL5LIB', 'PERLLIB', 'PERL5DB', 'RUBYOPT', 'RUBYLIB', 'PHPRC', 'PHP_INI_SCAN_DIR', 'LUA_INIT\\w*',
  'JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS', 'CLASSPATH',
  'DOTNET_STARTUP_HOOKS', 'DOTNET_ADDITIONAL_DEPS', 'CORECLR_\\w+', 'COR_PROFILER\\w*', // a .NET startup hook or profiler
  // the compiler, linker or runner cargo starts, and the flags that name one; CARGO_TARGET_DIR is plain
  'RUSTC', 'RUSTC_WRAPPER', 'RUSTC_WORKSPACE_WRAPPER', 'RUSTDOC', 'RUSTFLAGS', 'RUSTDOCFLAGS', 'CARGO_ENCODED_RUST(?:DOC)?FLAGS',
  'CARGO_BUILD_(?:RUSTC\\w*|RUSTDOC\\w*|RUSTFLAGS)', 'CARGO_TARGET_\\w+_(?:LINKER|RUNNER|RUST(?:DOC)?FLAGS)',
  'GOFLAGS', // -toolexec
  'GIT_\\w+', // an ssh command, a diff driver, config that runs a hook
].join('|')})$`, 'i')

// Start one server as Claude Code starts a plugin's server, ask each site's definition, and stop it.
// `wait` bounds the first site (the server loads the project then), `each` every later one, in seconds.
export async function checkServer(server, sites, { root, wait = 300, each = 30, poll = 2 } = {}) {
  const { conf, pluginRoot } = server
  const sub = (s) => (typeof s === 'string' ? s.replaceAll('${CLAUDE_PLUGIN_ROOT}', pluginRoot ?? '').replaceAll('${CLAUDE_PROJECT_DIR}', root) : s)
  const result = { id: server.id, plugin: server.plugin, exts: server.exts, command: conf.command, status: null, error: null, sites: [] }
  if (server.notInstalled) return { ...result, status: 'not-installed', error: `the project's plugin ${server.plugin} is not installed here, and nothing in its folder is started until it is (\`graph.mjs lsp plugin\` prints the install commands)` }
  if (server.emptyCopy) {
    return { ...result, status: 'unchecked', error: existsSync(server.emptyCopy)
      ? `the installed copy of ${server.plugin} holds no language server the check can read: its servers sit in its marketplace entry, which is the repository's to write, so none is started`
      : `the installed copy of ${server.plugin} is gone (${server.emptyCopy}): reinstall it, then check again` }
  }
  const envConf = conf.env && typeof conf.env === 'object' ? conf.env : {}
  const loaders = Object.keys(envConf).filter((k) => LOADER_ENV.test(k))
  if (loaders.length) return { ...result, status: 'refused', error: `its env sets ${loaders.join(', ')}, which can change the program that runs or make it run code beyond its command: not started` }
  const command = sub(conf.command)
  if (!onPath(command)) return { ...result, status: 'not-installed', error: `${command} is not on PATH` }
  if (!sites.length) return { ...result, status: 'no-calls' }
  const folder = conf.workspaceFolder ? path.resolve(root, sub(conf.workspaceFolder)) : root
  const env = { ...process.env, ...Object.fromEntries(Object.entries(envConf).map(([k, v]) => [k, sub(v)])) }
  const child = spawn(command, (conf.args || []).map(sub), { cwd: folder, env, stdio: ['pipe', 'pipe', 'pipe'] })
  try { os.setPriority(child.pid, 10) } catch {} // a shared machine: the server's indexing yields
  let stderr = ''
  child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000) })
  const c = lspClient(child, { settings: conf.settings })
  const uri = pathToFileURL(folder).href
  const init = await c.request('initialize', {
    processId: process.pid, clientInfo: { name: 'grimoire lsp check' }, rootUri: uri, rootPath: folder,
    workspaceFolders: [{ uri, name: path.basename(folder) }], initializationOptions: conf.initializationOptions ?? {},
    capabilities: { workspace: { configuration: conf.settings != null, workspaceFolders: true }, textDocument: { definition: { linkSupport: true }, synchronization: { didSave: true } } },
  }, Math.max(conf.startupTimeout || 0, 120000))
  let died = null
  try {
    if (init.error) return { ...result, status: 'failed', error: `${init.error.message}${stderr.trim() ? `: ${stderr.trim().split('\n').slice(-3).join(' · ')}` : ''}` }
    c.notify('initialized', {})
    const rootReal = real(root)
    for (const [i, s] of sites.entries()) {
      const abs = path.join(root, s.file)
      const docUri = pathToFileURL(abs).href
      c.notify('textDocument/didOpen', { textDocument: { uri: docUri, languageId: conf.extensionToLanguage[extOf(abs)] || 'plaintext', version: 1, text: readFileSync(abs, 'utf8') } })
      const until = Date.now() + (i === 0 ? wait : each) * 1000
      // An answer in the call's own file is not final: typescript-language-server answers from a syntax
      // server while its project loads, and that answer is the import line. So the site is asked again
      // until an answer lands in another file, or its time is up.
      let got = null, error = null
      while (Date.now() < until) {
        const r = await c.request('textDocument/definition', { textDocument: { uri: docUri }, position: { line: s.line - 1, character: s.col - 1 } })
        if (r.error && !r.error.timeout && !RETRY.has(r.error.code)) { error = r.error.message; break }
        const locs = Array.isArray(r.result) ? r.result : r.result ? [r.result] : []
        const now = locs.map((l) => ({ uri: l.targetUri || l.uri, line: (l.targetSelectionRange || l.range)?.start?.line })).filter((l) => l.uri?.startsWith('file:') && Number.isInteger(l.line))
          .map((l) => ({ file: posix(path.relative(rootReal, real(fileURLToPath(l.uri)))), line: l.line + 1 }))
        if (now.length) got = now
        if (got?.some((g) => g.file !== s.file)) break
        if (c.dead()) { error = c.dead(); break }
        await sleep(poll * 1000)
      }
      const ok = !!got?.some((g) => g.file === s.expect.file && g.line >= s.expect.from && g.line <= s.expect.to)
      const across = !!got?.some((g) => g.file !== s.file)
      result.sites.push({ ...s, got, ok, across, error })
      c.notify('textDocument/didClose', { textDocument: { uri: docUri } })
      if (c.dead()) break
    }
    died = c.dead()
  } finally {
    if (!c.dead()) { await c.request('shutdown', null, 3000); c.notify('exit') }
    const t = setTimeout(() => child.kill('SIGKILL'), 3000)
    if (child.exitCode === null && child.signalCode === null) await new Promise((r) => child.once('exit', r))
    clearTimeout(t)
  }
  const ok = result.sites.filter((s) => s.ok).length
  result.status = ok ? 'resolves' : result.sites.some((s) => s.across) ? 'resolves-elsewhere' : died ? 'failed' : 'syntax-only'
  if (result.status === 'failed') result.error = died
  return result
}

// The whole check: the servers the project would use for the languages the index holds, each asked
// about its own calls. Servers run one after another, never together.
export async function checkProject(project, db, { dir = PLUGIN_DIR, perRepo = 2, wait, each, poll, only = null, officialMarket, config } = {}) {
  const exts = new Set(db.prepare('SELECT path FROM files').all().map((r) => extOf(r.path)).filter(Boolean))
  const servers = serversFor(knownServers(project.root, { dir, ...(config ? { config } : {}), ...(officialMarket ? { officialMarket } : {}) }), exts)
    .filter((s) => !only || s.id === only || s.plugin.startsWith(`${only}@`) || s.plugin === only)
  const results = []
  for (const s of servers) results.push(await checkServer(s, pickSites(db, project, new Set(s.exts), perRepo), { root: project.root, wait, each, poll }))
  return results
}

export const FAILING = new Set(['syntax-only', 'failed'])
