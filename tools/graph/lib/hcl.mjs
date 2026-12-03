// grimoire graph · Terraform and Terragrunt (HCL) in the code graph. The pinned parser runtime has
// no grammar for them: the syntax tree is the data model's hand-written reader's (data/readers/hcl.mjs),
// bounded in size, depth and time. A file it refuses is a file node alone.
//
// parseHcl reads one file. Its definitions, as Terraform names them:
//   resource "t" "n"  → `resource`  t.n          data "t" "n" → `data`      data.t.n
//   module "m"        → `module`    module.m     variable "v" → `variable`  var.v
//   output "o"        → `output`    output.o     locals { l = … } → `local` local.l (each one)
//   provider "p"      → `provider`  provider.p   (Terragrunt) dependency "d" → `dependency` dependency.d
// and, as refs of kind `hcl` (linkHcl reads them once every file is in):
//   ref       a reference in an expression: `var.v`, `local.l`, `module.m.o`, `data.t.n`, `t.n`,
//             `dependency.d.outputs.o`, `include.i.locals.l`, in strings' `${…}` too
//   source    a module block's `source`; tg-source: a Terragrunt `terraform { source }`
//   input     an argument of a module block, a key of Terragrunt's `inputs = { … }`: a variable of
//             the module it is given to
//   config    a Terragrunt dependency's `config_path`; include: `find_in_parent_folders("x")`, an
//             include's `path`, `read_terragrunt_config(…)`
//
// linkHcl turns them into edges, by address and directory (a Terraform module is its directory):
// CALLS from the definition holding a reference to the one it names (a module's input to the
// module's variable, `module.m.o` to the module's output, a Terragrunt input to its source's
// variable, `dependency.d.outputs.o` to the output of d's source), IMPORTS from a file to the files
// it reads (a module's source, a dependency's unit, an included file). A source outside the
// repository (a registry, `git::`) links nothing; its `//sub/dir` is tried in the repository.
import path from 'node:path'
import { parseHcl as readHcl } from './data/readers/hcl.mjs'

const MAX_SYMBOLS = 20_000, MAX_REFS = 60_000

// a block's definition: [kind, name, qualified name] from its type and labels; null for one of none
const DEFINES = {
  resource: (l) => (l.length >= 2 ? ['resource', `${l[0]}.${l[1]}`, `${l[0]}.${l[1]}`] : null),
  data: (l) => (l.length >= 2 ? ['data', `${l[0]}.${l[1]}`, `data.${l[0]}.${l[1]}`] : null),
  module: (l) => (l.length >= 1 ? ['module', l[0], `module.${l[0]}`] : null),
  variable: (l) => (l.length >= 1 ? ['variable', l[0], `var.${l[0]}`] : null),
  output: (l) => (l.length >= 1 ? ['output', l[0], `output.${l[0]}`] : null),
  provider: (l) => (l.length >= 1 ? ['provider', l[0], `provider.${l[0]}`] : null),
  dependency: (l) => (l.length >= 1 ? ['dependency', l[0], `dependency.${l[0]}`] : null),
}
// a module block's arguments Terraform itself reads: no variable of the module
const MODULE_META = new Set(['source', 'version', 'count', 'for_each', 'providers', 'depends_on', 'lifecycle'])
// a reference's root: a named one (`var.v` …), else a resource's type (a provider's type has a `_`)
const ROOTS = new Set(['var', 'local', 'module', 'data', 'dependency', 'include'])
const RESOURCE_TYPE = /^[a-z][a-z0-9]*_[a-z0-9_]*[a-z0-9]$/

// A source or a path as it is kept: a path in the repository as written; of any other (a registry,
// `git::https://…`, which may carry a credential) only its `//sub/dir`, the part the repository may hold
function kept(v) {
  if (v == null) return null
  if (/^(\.\.?\/|\.\.?$|\/|\$\{\s*get_(repo_root|terragrunt_dir)\(\s*\)\s*\})/.test(v)) return v
  const sub = v.indexOf('//', v.indexOf('://') >= 0 ? v.indexOf('://') + 3 : 0)
  return sub >= 0 ? `remote//${v.slice(sub + 2).replace(/\?.*$/, '')}` : null
}

// parseHcl(src, isTest) → { symbols, refs (kind `hcl`), imports: [] }, as extract.mjs returns them
export function parseHcl(src, isTest = false) {
  const symbols = [], refs = [], imports = []
  let tree
  try { tree = readHcl(src) } catch { return { symbols, refs, imports } } // refused: the file node alone
  const text = tree.text
  const sym = (s) => { if (symbols.length >= MAX_SYMBOLS) return -1; symbols.push({ isTest, parent: -1, container: null, ...s }); return symbols.length - 1 }
  const ref = (name, qual, owner, line) => { if (refs.length < MAX_REFS && qual) refs.push({ kind: 'hcl', name, qual: String(qual).slice(0, 200), qtype: null, src: owner, line }) }
  // a string's text as written (a template keeps its `${…}`), for a source or a path
  const raw = (x) => (!x ? null : x.t === 'lit' ? (typeof x.v === 'string' ? x.v : null) : x.t === 'tpl' ? text.slice(x.s, x.e).replace(/^"|"$/g, '') : null)

  // the references in an expression; `local`: the names a `for` or a `dynamic` block binds there
  const refsIn = (x, owner, local, depth = 0) => {
    if (!x || typeof x !== 'object' || depth > 200) return
    if (Array.isArray(x)) { for (const y of x) refsIn(y, owner, local, depth + 1); return }
    if (x.t === 'get' || x.t === 'var' || x.t === 'index' || x.t === 'splat') {
      // a chain: its root and the names after it, up to an index or a splat
      const steps = []
      let y = x
      const keys = []
      while (y && (y.t === 'get' || y.t === 'index' || y.t === 'splat')) {
        if (y.t === 'get') steps.unshift(y.name)
        else { steps.length = 0; if (y.t === 'index') keys.push(y.key); else for (const o of y.ops || []) if (o.key) keys.push(o.key) }
        y = y.x
      }
      for (const k of keys) refsIn(k, owner, local, depth + 1)
      if (!y) return
      if (y.t !== 'var') { refsIn(y, owner, local, depth + 1); return }
      if (local.has(y.name)) return
      if (ROOTS.has(y.name) && steps.length) ref('ref', [y.name, ...steps.slice(0, 4)].join('.'), owner, y.line)
      else if (RESOURCE_TYPE.test(y.name) && steps.length) ref('ref', `${y.name}.${steps[0]}`, owner, y.line)
      return
    }
    if (x.t === 'call') {
      // `find_in_parent_folders("x")`, `read_terragrunt_config("path")`: a file this one reads
      const a = x.args && x.args[0]
      if (x.name === 'find_in_parent_folders') ref('include', `find_in_parent_folders:${(a && raw(a)) || 'terragrunt.hcl'}`, -1, x.line)
      else if (x.name === 'read_terragrunt_config' && a && a.t === 'lit') ref('include', kept(raw(a)), -1, x.line)
      refsIn(x.args, owner, local, depth + 1)
      return
    }
    if (x.t === 'for') {
      const inner = new Set(local)
      if (x.k) inner.add(x.k)
      if (x.v) inner.add(x.v)
      refsIn(x.coll, owner, local, depth + 1)
      for (const part of [x.key, x.value, x.cond, x.body]) refsIn(part, owner, inner, depth + 1)
      return
    }
    for (const k in x) if (k !== 'line' && k !== 's' && k !== 'e' && k !== 't') { const v = x[k]; if (v && typeof v === 'object') refsIn(v, owner, local, depth + 1) }
  }

  // a block's body: its attributes' references, its nested blocks' (a `dynamic "x"` binds `x`, or its `iterator`)
  const bodyRefs = (body, owner, local, skip = null) => {
    for (const it of body.items) {
      if (it.t === 'attr') { if (!(skip && skip(it))) refsIn(it.expr, owner, local); continue }
      let inner = local
      if (it.type === 'dynamic' && it.labels[0]) {
        const iter = it.body.items.find((a) => a.t === 'attr' && a.name === 'iterator' && a.expr.t === 'var')
        inner = new Set(local); inner.add(iter ? iter.expr.name : it.labels[0])
      }
      bodyRefs(it.body, owner, inner)
    }
  }
  const NONE = new Set()

  for (const it of tree.body.items) {
    if (it.t === 'attr') {
      // Terragrunt's `inputs = { k = … }`: each key a variable of the unit's source
      if (it.name === 'inputs' && it.expr.t === 'object') for (const item of it.expr.items) if (item.key && item.key.t === 'lit' && typeof item.key.v === 'string') ref('input', item.key.v, -1, item.line)
      refsIn(it.expr, -1, NONE)
      continue
    }
    const def = DEFINES[it.type] ? DEFINES[it.type](it.labels) : null
    // a signature is the header alone: a value is never kept (a local may hold a credential)
    const idx = def ? sym({ kind: def[0], name: def[1], qualname: def[2], line: it.line, endLine: it.end, signature: `${it.type} ${it.labels.map((l) => JSON.stringify(l)).join(' ')} {` }) : -1
    const attr = (name) => it.body.items.find((a) => a.t === 'attr' && a.name === name)
    if (it.type === 'locals') {
      for (const a of it.body.items) {
        if (a.t !== 'attr') continue
        const own = sym({ kind: 'local', name: a.name, qualname: `local.${a.name}`, line: a.line, endLine: a.end, signature: `${a.name} = …` })
        refsIn(a.expr, own, NONE)
      }
      continue
    }
    if (it.type === 'module' && idx >= 0) {
      for (const a of it.body.items) if (a.t === 'attr') {
        if (a.name === 'source') ref('source', kept(raw(a.expr)), idx, a.line)
        else if (!MODULE_META.has(a.name)) ref('input', a.name, idx, a.line)
      }
    }
    if (it.type === 'terraform') { const a = attr('source'); if (a) ref('tg-source', kept(raw(a.expr)), -1, a.line) }
    if (it.type === 'dependency' && idx >= 0) { const a = attr('config_path'); if (a) ref('config', kept(raw(a.expr)), idx, a.line) }
    if (it.type === 'include') { const a = attr('path'); if (a && a.expr.t !== 'call') ref('include', kept(raw(a.expr)), -1, a.line) }
    // a `moved` block's `from`: an address that no longer exists
    bodyRefs(it.body, idx, NONE, it.type === 'moved' ? (a) => a.name === 'from' : null)
  }
  return { symbols, refs, imports }
}

// The addresses a ref of kind `hcl` names (query.mjs cites every line a definition is named at):
// `var.v.x` → var.v; `module.m.o` → module.m, output.o; `dependency.d.outputs.o` → dependency.d,
// output.o; `include.i.locals.l` → local.l; `t.n.attr` → t.n; an input `k` → var.k
export function hclAddresses(name, qual) {
  if (name === 'input') return [`var.${qual}`]
  if (name !== 'ref') return []
  const s = String(qual).split('.')
  if (s[0] === 'var' || s[0] === 'local') return [`${s[0]}.${s[1]}`]
  if (s[0] === 'data') return [`data.${s[1]}.${s[2]}`]
  if (s[0] === 'module') return [`module.${s[1]}`, ...(s[2] ? [`output.${s[2]}`] : [])]
  if (s[0] === 'dependency') return [`dependency.${s[1]}`, ...(s[2] === 'outputs' && s[3] ? [`output.${s[3]}`] : [])]
  if (s[0] === 'include') return s[2] === 'locals' && s[3] ? [`local.${s[3]}`] : []
  return [`${s[0]}.${s[1]}`]
}

// ── linking ──
// A module source or a unit's path, as a directory of the repository (posix, relative to its root),
// or null when it is outside it. `//sub` (Terragrunt, git): the part after `//` under the part before.
function localDir(dir, source, knownDirs) {
  let s = String(source || '').trim()
  if (!s) return null
  s = s.replace(/\$\{\s*get_repo_root\(\s*\)\s*\}\/?/g, '/').replace(/\$\{\s*get_terragrunt_dir\(\s*\)\s*\}/g, '.').replace(/\?.*$/, '')
  const sub = s.indexOf('//', s.indexOf('://') >= 0 ? s.indexOf('://') + 3 : 0)
  let base = s, rest = ''
  if (sub >= 0) { base = s.slice(0, sub); rest = s.slice(sub + 2) }
  if (/^(\.\.?\/|\.\.?$|\/)/.test(base)) {
    const d = path.posix.normalize(base.startsWith('/') ? base.slice(1) || '.' : path.posix.join(dir, base, rest))
    const out = base.startsWith('/') ? path.posix.normalize(path.posix.join(base.slice(1) || '.', rest)) : d
    return out.startsWith('..') ? null : out.replace(/\/$/, '') || '.'
  }
  // a registry or git source: its `//sub/dir`, when the repository holds a directory of that path
  if (rest) { const r = rest.replace(/\/$/, ''); if (knownDirs.has(r)) return { guess: r } }
  return null
}

// ctx: { refs (kind hcl, with src_id, file_id, name, qual, line), nodes, fileById, emit }
export function linkHcl({ refs, nodes, fileById, emit }) {
  const hclFiles = [...fileById.values()].filter((f) => f.family === 'hcl')
  if (!hclFiles.length) return { calls: 0, resolved: 0 }
  const knownDirs = new Set(hclFiles.map((f) => f.dir))
  const byDir = new Map() // dir → kind|name → [nodes]
  const nodeOf = new Map()
  for (const n of nodes) {
    const f = fileById.get(n.file_id)
    if (!f || f.family !== 'hcl' || n.kind === 'file') continue
    nodeOf.set(n.id, n)
    if (!byDir.has(f.dir)) byDir.set(f.dir, new Map())
    const k = `${n.kind}|${n.name}`, m = byDir.get(f.dir)
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(n)
  }
  const find = (dir, kind, name) => (byDir.get(dir)?.get(`${kind}|${name}`)) || []
  // a `terraform test` file (`*.tftest.hcl`) in a module's `tests/` names the module's definitions
  const scopeOf = (f) => (/\.tftest\.hcl$/.test(f.path) && path.posix.basename(f.dir) === 'tests' ? path.posix.dirname(f.dir) || '.' : f.dir)
  const filesIn = (dir) => hclFiles.filter((f) => f.dir === dir)
  const dirOf = (fid) => fileById.get(fid)?.dir
  // a module block's source directory; a Terragrunt unit's (its terragrunt.hcl's) source directory
  const moduleDir = new Map(), unitSource = new Map(), guessed = new Set()
  for (const r of refs) {
    if (r.name === 'source') { const d = localDir(dirOf(r.file_id), r.qual, knownDirs); if (d) { moduleDir.set(r.src_id, d.guess || d); if (d.guess) guessed.add(r.src_id) } }
    if (r.name === 'tg-source') { const d = localDir(dirOf(r.file_id), r.qual, knownDirs); if (d) { unitSource.set(dirOf(r.file_id), d.guess || d); if (d.guess) guessed.add(`u:${dirOf(r.file_id)}`) } }
  }
  const depDir = new Map() // a dependency's node → the unit directory it reads
  for (const r of refs) if (r.name === 'config') { const d = localDir(dirOf(r.file_id), r.qual, knownDirs); if (d && !d.guess) depDir.set(r.src_id, d) }
  // includes: `find_in_parent_folders("x")` from a unit: the nearest `x` above its directory
  const fileByPath = new Map(hclFiles.map((f) => [f.path, f]))
  const parentFile = (dir, name) => {
    let d = path.posix.dirname(dir === '.' ? '' : dir)
    for (let k = 0; k < 20; k++) {
      const p = d === '.' || d === '' ? name : `${d}/${name}`
      if (fileByPath.has(p)) return fileByPath.get(p)
      if (d === '.' || d === '' || d === '/') return null
      d = path.posix.dirname(d)
    }
    return null
  }
  const includeFile = new Map() // file id → include label → the file it includes (by the line's order)
  const stats = { calls: 0, resolved: 0 }
  const link = (src, dst, kind, conf, line) => { emit(src, dst, kind, conf, line); stats.resolved++ }
  const READS = new Set(['source', 'tg-source', 'config', 'include'])
  // the files each file reads first (an include's locals are read through them), then the rest
  for (const r of [...refs.filter((x) => READS.has(x.name)), ...refs.filter((x) => !READS.has(x.name))]) {
    const f = fileById.get(r.file_id)
    if (!f) continue
    const src = r.src_id
    if (r.name === 'source' || r.name === 'tg-source') {
      const d = r.name === 'source' ? moduleDir.get(src) : unitSource.get(f.dir)
      stats.calls++
      if (d) for (const g of filesIn(d)) link(f.node_id, g.node_id, 'IMPORTS', guessed.has(r.name === 'source' ? src : `u:${f.dir}`) ? 'import-guess' : 'import', r.line)
      continue
    }
    if (r.name === 'config') {
      const d = depDir.get(src)
      stats.calls++
      const unit = d && fileByPath.get(d === '.' ? 'terragrunt.hcl' : `${d}/terragrunt.hcl`)
      if (unit) link(f.node_id, unit.node_id, 'IMPORTS', 'import', r.line)
      continue
    }
    if (r.name === 'include') {
      stats.calls++
      const name = r.qual.startsWith('find_in_parent_folders:') ? r.qual.slice('find_in_parent_folders:'.length) : null
      const lit = name ? null : path.posix.normalize(path.posix.join(f.dir, r.qual)) // `path = "../root.hcl"`
      const g = name ? parentFile(f.dir, path.posix.basename(name)) : fileByPath.get(lit) || null
      if (g) { link(f.node_id, g.node_id, 'IMPORTS', 'import', r.line); if (!includeFile.has(f.id)) includeFile.set(f.id, []); includeFile.get(f.id).push({ line: r.line, file: g }) }
      continue
    }
    if (r.name === 'input') {
      stats.calls++
      // a module block's argument → its source's variable; a Terragrunt input → the unit source's
      const d = src && nodeOf.get(src)?.kind === 'module' ? moduleDir.get(src) : unitSource.get(f.dir)
      for (const v of d ? find(d, 'variable', r.qual) : []) link(src || f.node_id, v.id, 'CALLS', 'qualified', r.line)
      continue
    }
    if (r.name !== 'ref') continue
    stats.calls++
    const segs = r.qual.split('.')
    const from = src || f.node_id
    const dir = scopeOf(f)
    let hit = []
    if (segs[0] === 'var') hit = find(dir, 'variable', segs[1])
    else if (segs[0] === 'local') hit = find(dir, 'local', segs[1])
    else if (segs[0] === 'data') hit = segs.length >= 3 ? find(dir, 'data', `${segs[1]}.${segs[2]}`) : []
    else if (segs[0] === 'module') {
      const mods = find(dir, 'module', segs[1])
      hit = [...mods]
      // `module.m.o`: the output o of m's source
      if (segs[2]) for (const mo of mods) { const d = moduleDir.get(mo.id); if (d) hit.push(...find(d, 'output', segs[2])) }
    } else if (segs[0] === 'dependency') {
      const deps = find(dir, 'dependency', segs[1])
      hit = [...deps]
      // `dependency.d.outputs.o`: the output o of the module d's unit applies
      if (segs[2] === 'outputs' && segs[3]) for (const dp of deps) { const u = depDir.get(dp.id); const d = u && unitSource.get(u); if (d) hit.push(...find(d, 'output', segs[3])) }
    } else if (segs[0] === 'include') {
      // `include.env.locals.l`: the local l of the file the include `env` reads (by its label's order)
      if (segs[2] === 'locals' && segs[3]) for (const inc of includeFile.get(f.id) || []) hit.push(...find(inc.file.dir, 'local', segs[3]).filter((n) => n.file_id === inc.file.id))
    } else hit = find(dir, 'resource', `${segs[0]}.${segs[1]}`)
    for (const n of hit) if (n.id !== from) link(from, n.id, 'CALLS', 'qualified', r.line)
  }
  return stats
}
