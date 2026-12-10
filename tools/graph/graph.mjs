#!/usr/bin/env node
// grimoire graph · CLI over the same commands as the MCP server.
//   node tools/graph/graph.mjs <command> [value] [--key value …] [--root <project>]
//   commands: status · index [--full] · search <q> · symbol <s> · callers <s> [--depth n] ·
//             callees <s> · impact <target> · file <path> · hierarchy <s> · path <from> <to> · sql <select>
//             data [list [<store>] | show <entity>]: the data model (graph_data): the stores, one
//             store's entities, or one entity with its sources and conflicts
//             data check [<file>…]: re-check the refine files (default: every *.data.json in the
//             architecture directory) against the code and the model; exit 1 on drift or a file
//             that does not validate. The gaps are listed, never an error.
//             changes [--base <ref>] [--repo r]: the data model against a base (graph_changes):
//             added, removed, modified, possible renames; the base read through git.
//             --delta <file>: a design's changes, each with its state against the code, then the
//             branch's changes outside them; only a delta beside the specs of a project root
//             (docs/specs/<name>.delta.json, relative to the project root), as the MCP tool reads it
//             --json [--spec <file>]: the branch's changes against the base as a delta of their own,
//             each with origin "measured" (lib/measured.mjs): what a prototype variant's delta is
//             render --view discovery [--out <file>]: the discovery page alone (<graph dir>/discovery.html):
//             the schemas and data models, the architecture and the user flows as they are, no overlay
//             render [--out <file>] [--base <ref>] [--delta <file>]: refresh, then write the browsable
//             HTML page (default <graph dir>/graph.html) and print its path; its Data tab's change
//             overlay is against --base, else the default base (graph_changes'), and its delta
//             overlay shows --delta first (read wherever it is), else the newest beside the specs.
//             Local only: never publish it.
//             refresh: what the SubagentStop hook runs. Seeds a checkout from its base checkout's
//             index (re-basing onto it when that saves parsing), then indexes incrementally; builds the first index only when grimoire.config.json
//             has a `graph` block. Silent no-op when the graph is disabled or was never set up.
//             serve [--port n] [--delta <file>]: the same page on http://127.0.0.1, with the Docs tab
//             able to save notes and the Data tab to acknowledge a delta's changes; prints the
//             address (it carries an access token) and runs until stopped.
//             architecture draft [--out <file>] [--title t] [--force]: write a diagram drafted from
//             the graph (default <architectureDir>/system.architecture.json; never overwrites
//             without --force). architecture check [<file>…]: check diagrams against the index
//             (default: every one in the architecture directory); exit 1 on an error.
//             flows draft [--repo r] [--out <file>] [--title t] [--force]: write a user flows map per
//             app drafted from the screens the graph found (<architectureDir>/app.flows.json for one
//             app, <repo>.flows.json each for several; --repo drafts one). flows check [<file>…]:
//             check the maps (lib/flows.mjs) against the index, the feature maps and their rules; exit 1
//             on an error or a broken rule. flows touched --base <ref> [--ref <ref>] | --files a,b
//             [--json]: the states and steps a change touches, each with the path from a start that
//             reaches it, and each rule's path to replay: what a runtime verifier walks.
//             lsp plugin [--write] [--name n] [--dir d] [--json]: the project plugin rust-analyzer needs
//             when a crate sits deeper than the root and one folder below (lib/lsp.mjs), written under
//             .claude/lsp with --write; prints the commands that install it, which are the user's to run.
//             lsp check [--server s] [--calls n] [--wait s] [--json]: start each language server the
//             project would use as Claude Code starts it, ask where a few calls the index resolved go;
//             exit 1 when a server sees syntax only or fails.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { TOOLS, call } from './lib/commands.mjs'
import { loadProject } from './lib/project.mjs'
import { seed } from './lib/freshness.mjs'
import { runIndex } from './lib/run.mjs'
import { renderGraph } from './lib/render.mjs'
import { serve } from './lib/serve.mjs'
import { analyze, draftArch, loadIndex, readDiagrams, docRoots, SUFFIX } from './lib/arch.mjs'
import { openStore } from './lib/store.mjs'
import { readDelta } from './lib/docs.mjs'
import { Graph, clean } from './lib/query.mjs'
import { readRefine, readRefines, refineCheck } from './lib/data/check.mjs'
import { planPlugin, writePlugin, checkProject, FAILING, PLUGIN_DIR } from './lib/lsp.mjs'

// `--root=/p`, and `--root /p` passed as one word, are two arguments: zsh does not split an unquoted
// variable (`R="--root /p"; graph.mjs search x $R`), and a lone word would leave --root unset, so the
// command would answer quietly from the working directory's project instead.
const argv = process.argv.slice(2).flatMap((a) => { const m = /^(--[a-z][a-z-]*)(?:=|\s+)(\S[\s\S]*)$/.exec(a); return m ? [m[1], m[2]] : [a] })
const cmd = argv.shift()
if (cmd === 'render') {
  const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : null }
  try {
    const project = loadProject(opt('root'))
    if (!project.enabled) { console.error('graph: disabled for this project (grimoire.config.json: graph.enabled = false)'); process.exit(1) }
    await seed(project)
    if (!existsSync(project.dbPath)) { console.error('graph: no index yet; build it first: node tools/graph/graph.mjs index'); process.exit(1) }
    const r = await runIndex(project.root, { onLog: (m) => process.stderr.write(m + '\n') })
    if (r.error) console.error(`graph: refresh failed, rendering the previous index: ${r.error}`)
    // --view discovery: the schemas and data models, the architecture and the user flows as they are,
    // a page of its own (discovery.html); the before and after pages are change-review.mjs's
    const view = opt('view') || 'graph'
    if (!['graph', 'discovery'].includes(view)) { console.error('graph render: --view is graph or discovery (the before and after pages: scripts/change-review.mjs)'); process.exit(1) }
    const out = path.resolve(opt('out') || path.join(path.dirname(project.dbPath), view === 'discovery' ? 'discovery.html' : 'graph.html'))
    mkdirSync(path.dirname(out), { recursive: true })
    writeFileSync(out, await renderGraph(project, { base: opt('base'), delta: opt('delta'), view }))
    console.log(out)
    process.exit(0)
  } catch (e) {
    console.error(`graph render: ${e.message}`)
    process.exit(1)
  }
}
if (cmd === 'serve') {
  const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : null }
  try {
    const project = loadProject(opt('root'))
    if (!project.enabled) { console.error('graph: disabled for this project (grimoire.config.json: graph.enabled = false)'); process.exit(1) }
    await seed(project)
    if (!existsSync(project.dbPath)) { console.error('graph: no index yet; build it first: node tools/graph/graph.mjs index'); process.exit(1) }
    const port = opt('port') === null ? 0 : Number(opt('port'))
    if (!Number.isInteger(port) || port < 0 || port > 65535) { console.error(`graph serve: --port takes a number from 0 to 65535, not ${JSON.stringify(opt('port'))}`); process.exit(1) }
    if (opt('delta')) readDelta(project, opt('delta')) // a delta that cannot be read stops it here, not on every load
    const s = await serve(project, { port, delta: opt('delta'), log: (m) => process.stderr.write(`graph serve: ${m}\n`) })
    console.log(s.url)
    console.error('graph serve: local only (127.0.0.1); the address carries its access token. Ctrl-C stops it.')
    const stop = () => s.close().then(() => process.exit(0))
    process.on('SIGINT', stop); process.on('SIGTERM', stop)
    await new Promise(() => {}) // serve until stopped
  } catch (e) {
    console.error(`graph serve: ${e.message}`)
    process.exit(1)
  }
} else if (cmd === 'architecture') {
  const sub = argv.shift()
  const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : null }
  const flags = new Set(['--out', '--title', '--root'])
  const positional = argv.filter((a, i) => !a.startsWith('--') && !flags.has(argv[i - 1]))
  try {
    const project = loadProject(opt('root'))
    if (!project.enabled) { console.error('graph: disabled for this project (grimoire.config.json: graph.enabled = false)'); process.exit(1) }
    await seed(project)
    if (!existsSync(project.dbPath)) { console.error('graph: no index yet; build it first: node tools/graph/graph.mjs index'); process.exit(1) }
    const r = await runIndex(project.root, { onLog: (m) => process.stderr.write(m + '\n') })
    if (r.error) console.error(`graph: refresh failed, using the previous index: ${r.error}`)
    const db = await openStore(project.dbPath, { readOnly: true })
    const idx = loadIndex(db)
    db.close()
    const roots = docRoots(project)
    const shown = (p) => { const r = path.relative(process.cwd(), p); return r && !r.startsWith('..') ? r : p } // relative when under the cwd
    const report = (file, doc) => {
      const a = analyze(doc, idx, roots)
      console.log(`${file}: ${a.errors.length ? `${a.errors.length} error(s)` : 'passes'}, ${a.warnings.length} warning(s)`)
      for (const e of a.errors) console.log(`  error: ${e}`)
      for (const w of a.warnings) console.log(`  warning: ${w}`)
      for (const i of a.info) console.log(`  ${i}`)
      return a.errors.length
    }
    if (sub === 'draft') {
      const out = path.resolve(opt('out') || path.join(project.architectureDir, `system${SUFFIX}`))
      if (!out.endsWith(SUFFIX)) { console.error(`graph architecture: the file must end in ${SUFFIX}, so the page finds it`); process.exit(1) }
      if (existsSync(out) && !argv.includes('--force')) { console.error(`graph architecture: ${out} exists; refine it, or draft elsewhere with --out (or --force to replace it)`); process.exit(1) }
      if (!idx.files.some((f) => !f.is_test)) { console.error('graph architecture: the index holds no production code to draft from'); process.exit(1) }
      const doc = draftArch(idx, { title: opt('title') || `${path.basename(project.root)} architecture` })
      mkdirSync(path.dirname(out), { recursive: true })
      writeFileSync(out, JSON.stringify(doc, null, 2) + '\n')
      console.log(out)
      report(shown(out), doc)
      process.exit(0)
    }
    if (sub === 'check') {
      const list = positional.length
        ? positional.map((f) => { let text; try { text = readFileSync(path.resolve(f), 'utf8') } catch (e) { return { file: f, error: `cannot be read: ${e.code || e.message}` } } try { return { file: f, doc: JSON.parse(text) } } catch (e) { return { file: f, error: `does not parse: ${e.message}` } } })
        : readDiagrams(project.architectureDir).map((d) => ({ ...d, file: shown(path.join(project.architectureDir, d.file)) }))
      if (!list.length) { console.log(`no diagram in ${shown(project.architectureDir)} yet: graph.mjs architecture draft writes one`); process.exit(0) }
      let errors = 0
      for (const d of list) {
        if (d.error) { console.log(`${d.file}: ${d.error}`); errors++; continue }
        errors += report(d.file, d.doc)
      }
      process.exit(errors ? 1 : 0)
    }
    console.error('usage: graph architecture draft [--out <file>] [--title t] [--force] | check [<file>…]')
    process.exit(1)
  } catch (e) {
    console.error(`graph architecture: ${e.message}`)
    process.exit(1)
  }
} else if (cmd === 'flows') {
  // the user flows maps (lib/flows.mjs): draft one from the graph's screens, check them, or list what a
  // change touches (the paths a runtime verifier walks)
  const sub = argv.shift()
  const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : null }
  const flags = new Set(['--out', '--title', '--root', '--base', '--ref', '--files', '--repo'])
  const positional = argv.filter((a, i) => !a.startsWith('--') && !flags.has(argv[i - 1]))
  const F = await import('./lib/flows.mjs')
  try {
    const project = loadProject(opt('root'))
    if (!project.enabled) { console.error('graph: disabled for this project (grimoire.config.json: graph.enabled = false)'); process.exit(1) }
    await seed(project)
    if (!existsSync(project.dbPath)) { console.error('graph: no index yet; build it first: node tools/graph/graph.mjs index'); process.exit(1) }
    const r = await runIndex(project.root, { onLog: (m) => process.stderr.write(m + '\n') })
    if (r.error) console.error(`graph: refresh failed, using the previous index: ${r.error}`)
    const db = await openStore(project.dbPath, { readOnly: true })
    const idx = F.loadFlowIndex(db)
    db.close()
    const roots = docRoots(project)
    const shown = (p) => { const q = path.relative(process.cwd(), p); return q && !q.startsWith('..') ? q : p }
    const readList = () => (positional.length
      ? positional.map((f) => { let text; try { text = readFileSync(path.resolve(f), 'utf8') } catch (e) { return { file: f, error: `cannot be read: ${e.code || e.message}` } } try { return { file: f, doc: JSON.parse(text) } } catch (e) { return { file: f, error: `does not parse: ${e.message}` } } })
      : F.readFlows(project.architectureDir).map((d) => ({ ...d, file: shown(path.join(project.architectureDir, d.file)) })))
    const report = (file, doc, maps = []) => {
      const a = F.analyze(doc, idx, roots, { maps })
      console.log(`${file}: ${a.errors.length ? `${a.errors.length} error(s)` : 'passes'}, ${a.warnings.length} warning(s)`)
      for (const e of a.errors) console.log(`  error: ${e}`)
      for (const w of a.warnings) console.log(`  warning: ${w}`)
      for (const i of a.info) console.log(`  ${i}`)
      return a.errors.length
    }
    if (sub === 'draft') {
      // one map per app: app.flows.json when one repository has screens, <repo>.flows.json each otherwise
      const apps = F.draftRepos(idx)
      if (!apps.length) { console.error('graph flows: the graph found no screen to draft from (a CLI or an API has none): write the map from the feature map and the README, as /grimoire:user-flows does'); process.exit(1) }
      const pick = opt('repo')
      if (pick && !apps.includes(pick)) { console.error(`graph flows: ${pick} has no screen the graph found; the apps with screens: ${apps.join(', ')}`); process.exit(1) }
      const chosen = pick ? [pick] : apps
      if (opt('out') && chosen.length > 1) { console.error(`graph flows: several apps have screens (${apps.join(', ')}): name one with --repo to write it to --out`); process.exit(1) }
      const outs = chosen.map((repo) => ({ repo, out: path.resolve(opt('out') || path.join(project.architectureDir, `${apps.length === 1 ? 'app' : repo}${F.SUFFIX}`)) }))
      for (const { out } of outs) {
        if (!out.endsWith(F.SUFFIX)) { console.error(`graph flows: the file must end in ${F.SUFFIX}, so the page finds it`); process.exit(1) }
        if (existsSync(out) && !argv.includes('--force')) { console.error(`graph flows: ${out} exists; refine it, or draft elsewhere with --out (or --force to replace it)`); process.exit(1) }
      }
      const drafted = outs.map(({ repo, out }) => ({ out, doc: F.draftFlows(idx, { repo, title: opt('title') || `${apps.length === 1 ? path.basename(project.root) : repo}: what a user goes through` }) }))
      const kept = F.readFlows(project.architectureDir).filter((d) => d.doc && !outs.some((o) => o.out === path.join(project.architectureDir, d.file))).map((d) => d.doc)
      const maps = [...kept, ...drafted.map((d) => d.doc)]
      for (const { out, doc } of drafted) {
        mkdirSync(path.dirname(out), { recursive: true })
        writeFileSync(out, JSON.stringify(doc, null, 2) + '\n')
        console.log(out)
        report(shown(out), doc, maps)
      }
      process.exit(0)
    }
    if (sub === 'check') {
      const list = readList()
      if (!list.length) { console.log(`no user flows map in ${shown(project.architectureDir)} yet: graph.mjs flows draft writes one from the screens, /grimoire:user-flows writes and refines one`); process.exit(0) }
      // every map of the folder counts for coverage, even when only some are checked
      const maps = [...new Set([...list.filter((d) => d.doc).map((d) => d.doc), ...F.readFlows(project.architectureDir).filter((d) => d.doc).map((d) => d.doc)])]
      let errors = 0
      for (const d of list) {
        if (d.error) { console.log(`${d.file}: ${d.error}`); errors++; continue }
        errors += report(d.file, d.doc, maps)
      }
      process.exit(errors ? 1 : 0)
    }
    if (sub === 'touched') {
      // the files a change made: --files a,b (repo:path or a path of the one repository), or each
      // repository's diff base...ref
      const base = opt('base'), ref = opt('ref') || 'HEAD'
      if ([base, ref].some((x) => x && x.startsWith('-'))) { console.error('graph flows touched: a ref never starts with -'); process.exit(2) }
      const names = roots.map((x) => x.name)
      let changed = []
      if (opt('files')) changed = opt('files').split(',').filter(Boolean).map((f) => { const m = /^([^:]+):(.+)$/.exec(f); return m && names.includes(m[1]) ? { repo: m[1], path: m[2] } : { repo: names[0], path: f } })
      else if (base) {
        const { spawnSync } = await import('node:child_process')
        for (const root of roots) {
          const d = spawnSync('git', ['-C', root.abs, 'diff', '--name-only', `${base}...${ref}`], { encoding: 'utf8' })
          if (d.status === 0) changed.push(...d.stdout.split('\n').filter(Boolean).map((p) => ({ repo: root.name, path: p })))
        }
      } else { console.error('usage: graph flows touched --base <ref> [--ref <ref>] | --files a,b'); process.exit(2) }
      const { globRe } = await import('../../scripts/features.mjs').catch(() => ({ globRe: null }))
      const features = new Map()
      if (globRe) for (const root of roots) { try { const fm = JSON.parse(readFileSync(path.join(root.abs, 'docs', 'features.json'), 'utf8')); for (const f of fm.features || []) features.set(f.id, (f.paths || []).map(globRe)) } catch {} }
      const list = readList().filter((d) => d.doc && !F.validate(d.doc).errors.length)
      if (!list.length) { console.log('no user flows map: walk the features the change touches, and say in your summary that the project has no docs/architecture/*.flows.json'); process.exit(0) }
      const out = list.map((d) => {
        const code = F.bindScreens(d.doc, idx)
        return { file: d.file, title: d.doc.title, touched: F.touchedFlows(d.doc, changed, { screenOf: code.screenOf, features, repos: names }), rules: F.checkRules(d.doc) }
      })
      if (argv.includes('--json')) { console.log(JSON.stringify({ changed: changed.length, maps: out }, null, 2)); process.exit(0) }
      for (const m of out) {
        console.log(`${m.file} · ${m.title}: ${changed.length} file(s) changed, ${m.touched.length} state(s) or step(s) touched`)
        for (const t of m.touched) console.log(`- ${t.kind} ${t.kind === 'state' ? `"${t.label}"` : `"${t.label}"`}: walk ${t.text}\n    via ${t.files.slice(0, 4).join(', ')}${t.files.length > 4 ? ', …' : ''}`)
        if (!m.touched.length) console.log('  (no state or step names a changed file: walk the main path once, and say the map may be missing what changed)')
        for (const r of m.rules) console.log(`  rule ${r.id} ${r.holds ? 'holds on the map' : 'breaks on the map'}: "${r.says}"${r.holds ? ': try to break it in the app' : `: replay ${r.text}`}`)
      }
      process.exit(0)
    }
    console.error('usage: graph flows draft [--repo r] [--out <file>] [--title t] [--force] | check [<file>…] | touched --base <ref> [--ref <ref>] [--json]')
    process.exit(1)
  } catch (e) {
    console.error(`graph flows: ${e.message}`)
    process.exit(1)
  }
} else if (cmd === 'refresh') {
  const i = argv.indexOf('--root')
  try {
    const project = loadProject(i >= 0 ? argv[i + 1] : null)
    if (!project.enabled) process.exit(0)
    await seed(project)
    if (!existsSync(project.dbPath) && !project.configured) process.exit(0)
    const r = await runIndex(project.root, { onLog: (m) => process.stderr.write(m + '\n') })
    console.log(r.error ? `graph refresh failed: ${r.error}` : r.busy ? 'graph refresh: another index is running' : `graph refreshed in ${(r.ms / 1000).toFixed(1)}s`)
    process.exit(r.error ? 1 : 0)
  } catch (e) {
    console.error(`graph refresh: ${e.message}`)
    process.exit(1)
  }
}
// `data check [<file>…]`: the refine files re-checked (data/check.mjs), like `architecture check`.
if (cmd === 'data' && argv[0] === 'check') {
  argv.shift()
  const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : null }
  const positional = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--root')
  try {
    const project = loadProject(opt('root'))
    if (!project.enabled) { console.error('graph: disabled for this project (grimoire.config.json: graph.enabled = false)'); process.exit(1) }
    await seed(project)
    if (!existsSync(project.dbPath)) { console.error('graph: no index yet; build it first: node tools/graph/graph.mjs index'); process.exit(1) }
    const r = await runIndex(project.root, { onLog: (m) => process.stderr.write(m + '\n') })
    if (r.error) console.error(`graph: refresh failed, using the previous index: ${r.error}`)
    const db = await openStore(project.dbPath, { readOnly: true })
    const g = new Graph(db)
    const rows = g.factRows(), imports = g.prodImports()
    db.close()
    const shown = (p) => { const x = path.relative(process.cwd(), p); return x && !x.startsWith('..') ? x : p }
    // a file is named from the project root, as graph_data and an equivalence's reference name it
    const named = (abs) => path.relative(project.root, abs).split(path.sep).join('/')
    const refines = positional.length ? positional.map((f) => readRefine(path.resolve(f), named(path.resolve(f)))) : readRefines(project.architectureDir, project.root)
    const res = clean(refineCheck(rows, refines, { roots: docRoots(project), imports }).refine)
    if (!refines.length) console.log(`no refine file in ${shown(project.architectureDir)} yet: /grimoire:data-model writes one (<name>.data.json)`)
    let bad = 0
    for (const f of res.files) {
      if (f.errors.length) { console.log(`${f.file}: does not validate, ${f.errors.length} error(s)`); for (const e of f.errors) console.log(`  error: ${e}`); bad++; continue }
      const drift = res.drift.filter((d) => d.file === f.file), holds = f.claims.filter((c) => c.ok).length
      console.log(`${f.file}: ${drift.length ? `${drift.length} drift` : 'passes'}, ${holds} of ${f.claims.length} claim(s) hold`)
      for (const d of drift) console.log(`  drift: ${d.at}${d.line ? ` (line ${d.line})` : ''} ${d.kind} ${d.text}: ${d.why.join('; ')}`)
      for (const c of f.claims) for (const n of c.notes) console.log(`  note: ${c.at} ${n}`)
      bad += drift.length
    }
    const loc = (x) => { const root = project.repos.find((y) => y.name === x.repo); const rel = root ? path.relative(project.root, root.abs) : ''; return rel ? `${rel}/${x.path}` : x.path }
    for (const gp of res.gaps) console.log(`gap: ${gp.label} (${gp.sources.join(', ')}) is imported in ${gp.files.map(loc).join(', ')}${gp.n > gp.files.length ? ` and ${gp.n - gp.files.length} more` : ''}: no extractor reads it and no refine file describes it`)
    process.exit(bad ? 1 : 0)
  } catch (e) {
    console.error(`graph data check: ${e.message}`)
    process.exit(1)
  }
}
// `lsp plugin` and `lsp check`: setup's code intelligence (lib/lsp.mjs).
if (cmd === 'lsp') {
  const sub = argv.shift()
  const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null }
  const flag = (k) => argv.includes(`--${k}`)
  const usage = 'usage: graph lsp plugin [--write] [--name n] [--dir d] [--json] | check [--server s] [--calls n] [--wait s] [--dir d] [--json]'
  if (!['plugin', 'check'].includes(sub)) { console.error(usage); process.exit(2) }
  try {
    const project = loadProject(opt('root'))
    const dir = opt('dir') || PLUGIN_DIR
    if (sub === 'plugin') {
      const plan = planPlugin(project.root, project.repos, { dir, name: opt('name') })
      const write = flag('write')
      if (write) writePlugin(plan)
      if (flag('json')) { console.log(JSON.stringify({ ...plan, files: plan.files.map(({ abs, ...f }) => f) }, null, 2)); process.exit(0) }
      if (!plan.roots.length) console.log('No Cargo.toml in the repositories: rust-analyzer has nothing to find.')
      else {
        console.log(`Cargo roots (rust-analyzer looks at the project root and one folder below):`)
        for (const c of plan.roots) console.log(`  ${c.file}  depth ${c.depth}${c.workspace ? ', workspace' : ''}`)
        console.log(plan.needed ? `rust-analyzer needs linkedProjects: ${plan.deep.length} of them sit deeper than it looks.` : 'rust-analyzer finds each of them from the project root.')
      }
      if (!plan.files.length) { console.log('No project plugin needed.'); process.exit(0) }
      console.log(`\nPlugin ${plan.id} in ${path.relative(project.root, plan.dir) || '.'}${write ? ' (written)' : ' (dry run: --write writes it)'}:`)
      for (const f of plan.files) console.log(`  ${f.status.padEnd(7)} ${f.path}`)
      const lsp = plan.files.find((f) => f.path.endsWith('.lsp.json'))
      if (lsp.status !== 'same') console.log(`\n${lsp.path}:\n${lsp.text}`)
      console.log(`\nOnce per machine, the user runs (they write the user's own settings):\n${plan.commands.install.map((c) => `  ${c}`).join('\n')}`)
      if (plan.commands.update.length) console.log(`\nAfter this change, on a machine that has it installed:\n${plan.commands.update.map((c) => `  ${c}`).join('\n')}`)
      console.log('\nThen restart the Claude sessions in this project.')
      process.exit(0)
    }
    if (!existsSync(project.dbPath)) { console.error('graph lsp check: no index yet: run `graph index` first'); process.exit(1) }
    const db = await openStore(project.dbPath, { readOnly: true })
    const wait = Number(opt('wait')) || 300
    const results = await checkProject(project, db, { dir, perRepo: Number(opt('calls')) || 2, wait, only: opt('server') })
    if (flag('json')) console.log(JSON.stringify(results, null, 2))
    else {
      if (!results.length) console.log('No language server to check: the index holds no file a known server reads.')
      const says = {
        resolves: (r) => `resolves: ${r.sites.filter((s) => s.ok).length} of ${r.sites.length} calls land where the index puts them`,
        'resolves-elsewhere': () => 'answers across files, but never where the index puts the call: read those lines before trusting either',
        'syntax-only': () => `syntax only: no call resolved into another file (the first one waited ${wait} s)`,
        failed: (r) => `failed: ${r.error}`,
        'not-installed': (r) => `not installed: ${r.error}`,
        unchecked: (r) => `unchecked: ${r.error}`,
        refused: (r) => `refused: ${r.error}`,
        'no-calls': () => 'no call the index resolved across files to ask it about',
      }
      for (const r of results) {
        console.log(`${r.id} · ${r.plugin} · ${r.exts.join(' ')}\n  ${says[r.status](r)}`)
        for (const s of r.sites) console.log(`    ${s.file}:${s.line}:${s.col} ${s.name} → ${s.got ? s.got.map((g) => `${g.file}:${g.line}`).join(', ') : s.error || 'no answer'}${s.ok ? '  ok' : `  (index: ${s.expect.file}:${s.expect.from})`}`)
      }
    }
    process.exit(results.some((r) => FAILING.has(r.status)) ? 1 : 0)
  } catch (e) {
    console.error(`graph lsp ${sub}: ${e.message}`)
    process.exit(1)
  }
}
// `data list [<store>]` and `data show <entity>`: graph_data's two questions, as subcommands.
if (cmd === 'data' && ['list', 'show'].includes(argv[0])) {
  const sub = argv.shift()
  if (argv[0] && !argv[0].startsWith('--')) argv.push(sub === 'show' ? '--entity' : '--store', argv.shift())
  else if (sub === 'show') { console.error('usage: graph data show <entity>  (books, drizzle/books or repo:drizzle/books)'); process.exit(1) }
}
const tool = cmd && cmd !== 'serve' && cmd !== 'architecture' && TOOLS.find((t) => t.name === `graph_${cmd}`)
if (!tool) {
  console.log(`usage: graph <command> [value] [--key value]\n\n${TOOLS.map((t) => `  ${t.name.slice(6).padEnd(12)} ${t.description.split('. ')[0]}.`).join('\n')}
  ${'render'.padEnd(12)} Refresh, then write the browsable page and print its path.
  ${'serve'.padEnd(12)} Serve the page on 127.0.0.1, with notes editable in its Docs tab and a delta's changes acknowledged in its Data tab.
  ${'architecture'.padEnd(12)} draft: write a diagram drafted from the graph · check: check diagrams against the index.
  ${'data check'.padEnd(12)} Re-check the refine files (docs/architecture/*.data.json) against the code and the model; exit 1 on drift.
  ${'lsp'.padEnd(12)} plugin: the project plugin rust-analyzer needs for deep crates · check: does each language server resolve from the project root.`)
  process.exit(cmd ? 1 : 0)
}
const args = {}
let root = null
// the list options some command takes (--checkout): any other command refuses them, never ignores them
const ARRAY_KEYS = new Set(TOOLS.flatMap((t) => Object.keys(t.params).filter((k) => t.params[k].type === 'array')))
const positional = []
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]
  if (!a.startsWith('--')) { positional.push(a); continue }
  const key = a.slice(2)
  const next = argv[i + 1]
  const val = next === undefined || next.startsWith('--') ? true : (i++, next)
  if (key === 'root') root = val
  else if (ARRAY_KEYS.has(key) && tool.params[key]?.type !== 'array') { console.error(`graph: ${cmd} takes no --${key}`); process.exit(2) }
  else if (tool.params[key]?.type === 'array') {
    // repeatable: --checkout a=x --checkout b=y
    if (val === true) { console.error(`graph: --${key} needs ${key === 'checkout' ? '<repo>=<dir>' : 'a value'}`); process.exit(2) }
    args[key] = [...(args[key] || []), val]
  }
  else args[key] = tool.params[key]?.type === 'integer' ? Number(val) : val
}
for (const [k, v] of (tool.required || Object.keys(tool.params).filter((k) => tool.params[k].type === 'string')).map((k, i) => [k, positional[i]])) if (v !== undefined && args[k] === undefined) args[k] = v
try {
  console.log(await call(tool.name, args, { root, log: (m) => process.stderr.write(m + '\n') }))
} catch (e) {
  console.error(`graph: ${e.message}`)
  process.exit(e.code === 'EBADCHECKOUT' ? 2 : 1) // a malformed, repeated or unknown --checkout is a usage error
}
