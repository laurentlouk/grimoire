// grimoire graph · queries. Every answer is plain text an agent can act on: one line per symbol,
// with its kind, a project-relative `path:line` to open, and for edges how the name was resolved.
// The graph is a map for research (what relates to what, how far a change reaches). It is never
// the source of truth for what code does: that is read in the code, at the path:line given here.
import { langOf, isContract } from './langs.mjs'
import { hclAddresses } from './hcl.mjs'
import { reconcile, elementsOf, storeSummary, schemaDrift, SCHEMA_DRIFT, isClient } from './data/reconcile.mjs'
import { bindingHow } from './data/binding.mjs'
import { byFunction, siteHow, isRead, isWrite, isUnknown, capList, CAP, LABELS, FANOUT } from './data/access.mjs'
import { kvIndex, projectionText } from './data/model.mjs'
import { diffModels, itemText } from './data/diff.mjs'
import { parseDelta, parseTarget, deltaStates, changeText, diffText, STATE_TEXT } from './data/delta.mjs'
import { refineModel, refineCheck } from './data/check.mjs'
import { NOT_DECLARED, sqlFunctions, queryConflicts, queriesFrom, fnDetail } from './data/queries.mjs'
import { templatesOf, indexesOf, streamsOf, redisFunctions, ttlText, shownName, NO_QUERY, ASSEMBLED } from './data/redis.mjs'
import { formOf } from './data/readers/redis-cmd.mjs'
import { modelLinks, LEAD_SAYS, lackText } from './data/links.mjs'
import { docRoots } from './docs.mjs'
import { GUESSES, guessSql, HIDDEN_GUESSES } from './resolve.mjs'
import { keyAnswer, readsOf, readsLines, explainedLines } from './config.mjs'
import { dispatchStarts, dispatchLines, unresolved, unresolvedLines, unindexed, unindexedLines, mentions, mentionLines, TEST_EDGES, TEST_DEPTH } from './reach.mjs'
import { routesServedBy, routeLines, routeTitle } from './route-graph.mjs'

export const FOOTER = 'Leads, not facts: edges are resolved by name from syntax. Open path:line before relying on any of it.'
export const DATA_FOOTER = 'Leads, not facts: read from migrations and generated files (or deduced from the SQL or the cache commands the code sends, labelled inferred), never from a database. Open path:line before relying on any of it.'
export const CHANGES_FOOTER = 'Leads, not facts: both sides are read from migrations and generated files (the base through git at its commit, nothing checked out), never from a database, and a rename is only ever a candidate. Open path:line before relying on any of it.'
// with an architecture part (arch-change.mjs): what it reads, said too
export const ARCH_CHANGES_FOOTER = 'Leads, not facts: both sides are read from migrations and generated files (the base through git at its commit, nothing checked out), never from a database, and a rename is only ever a candidate; the architecture from the saved diagrams and the check, by name. Open path:line before relying on any of it.'
export const DELTA_FOOTER = 'Leads, not facts: the states are computed from migrations and generated files (the base through git at its commit), never from a database, and never written into the delta. Open path:line before relying on any of it.'
export const ARCH_DELTA_FOOTER = 'Leads, not facts: the states are computed from migrations and generated files (the base through git at its commit), never from a database (the architecture\'s from the saved diagrams), and never written into the delta. Open path:line before relying on any of it.'

// What the data model's text answers print comes from the project's files: a name holding a line
// break or another control character could forge a line of the answer. Every such string is shown
// JSON-quoted ("a\n  + b"), on its own line; the others as they are. clean() maps a whole result
// (a model, a diff, delta states), keeping what it shares shared.
const CTRL = /[\u0000-\u001f\u007f\u2028\u2029]/
export function clean(x, seen = new Map()) {
  if (typeof x === 'string') return CTRL.test(x) ? JSON.stringify(x) : x
  if (x === null || typeof x !== 'object') return x
  if (seen.has(x)) return seen.get(x)
  if (Array.isArray(x)) { const out = []; seen.set(x, out); for (const v of x) out.push(clean(v, seen)); return out }
  const out = {}
  seen.set(x, out)
  for (const k of Object.keys(x)) out[k] = clean(x[k], seen)
  return out
}

// How a data model change reads, shared by graph_changes and the page (render.mjs packs the same words).
// the call lines cited per caller (callSites); the rest are counted
const MAX_SITES = 10
const plural = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`
export const changeVal = (attr, v, at = (p) => p) => (Array.isArray(v) ? v.map(at).join(', ') : attr === 'nullable' ? (v ? 'nullable' : 'not null') : attr === 'unique' ? (v ? 'unique' : 'not unique') : attr === 'partial' ? (v ? 'partial' : 'whole') : attr === 'enabled' ? (v === true ? 'on' : v === false ? 'off' : 'not said') : v === null || v === undefined || v === '' ? 'none' : String(v))
export const CHANGE_KIND = { field: 'column', key: 'key', index: 'index', relation: 'foreign key' }
// a relation its client enforces is no foreign key (data/reconcile.mjs): its changes say so
export const CLIENT_RELATION = 'relation enforced by the client'
export const changeKind = (c) => (c.kind === 'relation' && isClient(c.after || c.before || {}) ? CLIENT_RELATION : CHANGE_KIND[c.kind])
// what graph_data and the page say of one (the schema declares it; no foreign key in the database)
export const CLIENT_SAYS = 'declared by the schema, enforced by the client: no foreign key in the database'
const typeOf = (x) => x.type?.raw ?? x.type
// A key-value table's elements in words (graph_data, graph_changes): a key, an index, the table.
export const kvKeyText = (k) => (k.role === 'ttl' ? `TTL (${k.parts.length ? k.parts.join(', ') : 'no attribute'})${k.enabled === true ? ' on' : k.enabled === false ? ' off' : typeof k.enabled === 'string' ? ` ${k.enabled}` : ''}` : `${k.role} (${k.parts.join(', ')})`)
export const kvIndexText = (i) => [i.kind === 'lsi' ? 'local' : 'global', i.partition.length ? `partition (${i.partition.join(', ')})` : null, i.sort.length ? `sort (${i.sort.join(', ')})` : null, projectionText(i) || 'projection not said'].filter(Boolean).join(' · ')
export const kvTableText = (e) => `${e.billing || 'billing not said'} · ${e.stream ? `stream ${e.stream}` : 'no stream'}`
// One element of a change, as graph_changes lists it (`dialect`: its store's).
export function describe(c, el, dialect = null) {
  const kv = dialect === 'dynamodb'
  // a key space's template, index, channel and their fields (data/redis.mjs)
  if (dialect === 'redis' && c.kind === 'entity') return el.kind === 'index' ? `${el.name}  search index ON ${el.on ?? '?'}${el.prefixes?.length ? ` PREFIX ${el.prefixes.join(' ')}` : ''}, ${plural(el.fields.length, 'field')}` : el.kind === 'channel' ? `${el.name}  channel${el.pattern ? ' pattern' : ''}` : `${el.name}  key template, ${el.type || 'type unknown'}${el.fields.length ? `, ${plural(el.fields.length, 'field')}` : ''}`
  if (dialect === 'redis' && c.kind === 'field') return `${c.entity}.${el.name}  ${el.type?.raw ? `${el.type.raw}${el.as ? ` AS ${el.as}` : ''}` : el.how === 'path' ? 'JSON path' : el.how === 'stream' ? 'stream entry field' : 'hash field'}`
  if (c.kind === 'entity') return `${el.name}  ${el.kind}${el.kind === 'table' || el.fields.length ? `, ${plural(el.fields.length, kv ? 'attribute' : 'column')}` : ''}${kv ? `, ${kvTableText(el)}` : ''}`
  if (c.kind === 'field' && kv && el.item && el.sources.every((s) => s.kind === 'code')) return `${c.entity}.${el.name}  item field, ${itemText(el)}`
  if (c.kind === 'field' && kv) return `${c.entity}.${el.name}  attribute ${typeOf(el)}${el.nullable ? '' : ', a key of the table'}${el.item ? `; item: ${itemText(el)}` : ''}`
  if (c.kind === 'field') return `${c.entity}.${el.name}  column ${typeOf(el)}, ${el.nullable ? 'nullable' : 'not null'}${el.default !== null && el.default !== undefined ? `, default ${el.default}` : ''}${el.generated ? `, generated ${el.generated}` : ''}`
  if (c.kind === 'key' && kv) return `${c.entity} ${kvKeyText(el)}${el.role === 'ttl' ? '' : ' key'}`
  if (c.kind === 'key') return `${c.entity} ${el.role} key (${el.parts.join(', ')})`
  if (c.kind === 'index' && kvIndex(el)) return `${c.entity} index ${el.name} ${kvIndexText(el)}`
  if (c.kind === 'index') return `${c.entity} index ${el.name}${el.unique ? ' unique' : ''} (${el.columns.join(', ')})${el.partial ? ' partial' : ''}`
  if (isClient(el)) return `${c.entity} relation (${el.columns.join(', ')}) → ${el.to}(${el.toColumns.join(', ')}), enforced by the client`
  return `${c.entity} foreign key (${el.columns.join(', ')}) → ${el.to}(${el.toColumns.join(', ')})`
}
export const renameText = (s, r) => {
  const word = r.kind === 'entity' ? (s.changes[r.from[0]].before.kind || 'table') : changeKind(s.changes[r.from[0]])
  const names = (list) => list.map((i) => s.changes[i].name).join(', ')
  return r.ambiguous ? `possible renames, ambiguous, not decided: ${word}s ${names(r.from)} → ${names(r.to)}${r.entity ? ` in ${r.entity}` : ''} (each with the ${r.shape.replace('same ', '')}: any may pair)`
    : `possible rename, not decided: ${word} ${names(r.from)} → ${names(r.to)}${r.entity ? ` in ${r.entity}` : ''} (${r.shape})`
}
// The base in words: `main (baseBranch in grimoire.config.json) at 1a2b3c4d5e, its merge base with
// HEAD`. A commit given as the base is named by its first 10 digits, and not again after "at".
export const refName = (ref) => (/^[0-9a-f]{40}$/i.test(ref) ? ref.slice(0, 10) : ref)
export function baseText(base) {
  const ats = [...new Set(base.repos.map((r) => r.at))]
  const merged = base.repos.some((r) => r.at !== r.commit)
  const isCommit = /^[0-9a-f]{7,40}$/i.test(base.ref) && base.repos.every((r) => r.commit.startsWith(base.ref.toLowerCase()))
  const at = ats.length > 1 ? ` at ${base.repos.map((r) => `${r.at.slice(0, 10)} in ${r.name}`).join(', ')} (each repository's merge base with its HEAD)`
    : isCommit && !merged ? '' : ` at ${ats[0].slice(0, 10)}${merged ? ', its merge base with HEAD' : ''}`
  return `${refName(base.ref)} (${base.from})${at}`
}
const CLASSY = "'class','struct','interface','trait','enum','protocol','module','object','type','namespace'"
const FAILED_SHOWN = 20
const MAX_TARGETS = 5

// The code graph's symbol around a key-value call (data/access.mjs): the innermost function, method or
// constructor of the index holding its line, with its callers counted; null when none holds it.
export function symbolAt(db) {
  const st = db.prepare("SELECT n.id, n.qualname, n.line FROM nodes n JOIN files f ON f.id = n.file_id WHERE f.repo = ? AND f.path = ? AND n.kind IN ('function','method','constructor') AND n.line <= ? AND n.end_line >= ? ORDER BY (n.end_line - n.line) ASC, n.line DESC LIMIT 1")
  const callers = db.prepare("SELECT count(*) c FROM edges WHERE dst = ? AND kind = 'CALLS'")
  const memo = new Map()
  return (s) => {
    const k = `${s.repo}\0${s.path}\0${s.line}`
    if (!memo.has(k)) { const n = st.get(s.repo, s.path, s.line, s.line); memo.set(k, n ? { key: `#${n.id}`, name: n.qualname, line: n.line, callers: callers.get(n.id).c } : null) }
    return memo.get(k)
  }
}

export class Graph {
  constructor(db) {
    this.db = db
    this.roots = new Map(db.prepare('SELECT name, root FROM repos').all().map((r) => [r.name, r.root]))
    this.q = (sql, ...a) => db.prepare(sql).all(...a)
    this.one = (sql, ...a) => db.prepare(sql).get(...a)
  }

  // ── presentation ──
  loc(n) { const root = this.roots.get(n.repo); const p = root && root !== '.' ? `${root}/${n.path}` : n.path; return n.kind === 'file' ? p : `${p}:${n.line}` }
  row(n, extra = '') { return `${n.kind === 'file' ? n.path : n.qualname}  ${n.kind}${n.is_test ? ' test' : ''}  ${this.loc(n)}${extra ? '  ' + extra : ''}` }
  node(id) { return this.one('SELECT n.*, f.repo, f.path, f.lang FROM nodes n JOIN files f ON f.id = n.file_id WHERE n.id = ?', id) }

  // ── finding what the caller means ──
  // `#12`, `path/to/file.ts`, `path/to/file.ts:42`, `Type.method` / `Type::method`, or a bare name.
  find(spec, { repo = null, kindFilter = null } = {}) {
    spec = String(spec || '').trim()
    if (!spec) return []
    const R = repo ? ' AND f.repo = ?' : ''
    const ra = repo ? [repo] : []
    const base = 'SELECT n.*, f.repo, f.path, f.lang FROM nodes n JOIN files f ON f.id = n.file_id WHERE '
    if (/^#\d+$/.test(spec)) return [this.node(Number(spec.slice(1)))].filter(Boolean)
    const pl = /^(.+?\.[A-Za-z0-9]+)(?::(\d+))?$/.exec(spec)
    if (pl && langOf(pl[1])) {
      const file = this.fileByPath(pl[1], repo)
      if (file) {
        if (!pl[2]) return [this.node(file.node_id)]
        const inner = this.one(`${base} n.file_id = ? AND n.kind != 'file' AND n.line <= ? AND n.end_line >= ? ORDER BY (n.end_line - n.line) ASC LIMIT 1`, file.id, Number(pl[2]), Number(pl[2]))
        return [inner || this.node(file.node_id)]
      }
    }
    const kf = kindFilter ? ` AND n.kind IN (${kindFilter})` : " AND n.kind != 'file'"
    const qual = spec.replace(/::|#|->/g, '.')
    if (qual.includes('.')) {
      const hits = this.q(`${base} (n.qualname = ? OR n.qualname LIKE ?)${kf}${R} ORDER BY n.is_test, f.path LIMIT 20`, qual, `%.${qual}`, ...ra)
      if (hits.length) return hits
    }
    return this.q(`${base} n.name = ?${kf}${R} ORDER BY n.is_test, f.path LIMIT 20`, qual.split('.').pop(), ...ra)
  }
  fileByPath(p, repo) {
    p = p.replace(/^\.\//, '')
    for (const [name, root] of this.roots) {
      if (repo && name !== repo) continue
      const rel = root !== '.' && p.startsWith(root + '/') ? p.slice(root.length + 1) : p
      const f = this.one('SELECT * FROM files WHERE repo = ? AND path = ?', name, rel)
      if (f) return f
    }
    return this.one(`SELECT * FROM files WHERE path LIKE ?${repo ? ' AND repo = ?' : ''} ORDER BY length(path) LIMIT 1`, `%${p}`, ...(repo ? [repo] : []))
  }
  // Resolve a spec to target nodes, or explain why not (none / too many).
  targets(spec, opts) {
    const hits = this.find(spec, opts)
    if (!hits.length) return { error: `No symbol or file matches "${spec}". Try graph_search with a fragment of the name.` }
    if (hits.length > MAX_TARGETS) return { error: `"${spec}" matches ${hits.length} symbols; narrow it with Type.name, path:line or #id:\n` + hits.map((h) => `  #${h.id}  ${this.row(h)}`).join('\n') }
    const note = hits.length > 1 ? `"${spec}" matches ${hits.length} symbols; showing all of them (narrow with Type.name, path:line or #id).` : ''
    return { hits, note }
  }

  // ── traversal ──
  // Breadth-first over edges of `kinds`, `dir` = 'in' (who points here) or 'out'. Returns
  // Map(id → { depth, via: parent id, conf, line, kind: the edge's }). At one depth a call wins over a
  // reference, so a definition both calling and naming the target reads as its caller.
  walk(startIds, kinds, dir, depth, strict = false) {
    const K = kinds.map((k) => `'${k}'`).join(',') + ')' + (strict ? ` AND confidence NOT IN ${guessSql(HIDDEN_GUESSES)}` : '')
    const sql = dir === 'in' ? `SELECT src AS id, confidence, line, kind FROM edges WHERE dst = ? AND kind IN (${K} ORDER BY kind = 'REFERENCES'` : `SELECT dst AS id, confidence, line, kind FROM edges WHERE src = ? AND kind IN (${K} ORDER BY kind = 'REFERENCES'`
    const st = this.db.prepare(sql)
    const seen = new Map(startIds.map((id) => [id, { depth: 0, via: null }]))
    let frontier = startIds
    for (let d = 1; d <= depth && frontier.length; d++) {
      const next = []
      for (const id of frontier) for (const e of st.all(id)) if (!seen.has(e.id)) { seen.set(e.id, { depth: d, via: id, conf: e.confidence, line: e.line, kind: e.kind }); next.push(e.id) }
      frontier = next
    }
    return seen
  }
  // Where `src` calls `dst`: the CALLS edge keeps one line per pair (the first call), so the caller's
  // other calls by that name are added, but for a line an edge gives to another definition of it.
  // Every line where src calls dst: the edge's own (the first), and the other calls of the name the
  // caller makes (under an import's alias too: `import { disconnect as grpcDisconnect }`), but a call
  // the graph linked to another definition of that name
  callSites(src, dst, line) {
    if (!src || src.kind === 'file' && !line) return ''
    const names = [dst.name]
    for (const r of this.q('SELECT i.names FROM imports i JOIN files f ON f.id = i.file_id WHERE f.repo = ? AND f.path = ?', src.repo, src.path)) {
      let ns = []
      try { ns = JSON.parse(r.names || '[]') } catch { ns = [] }
      for (const n of ns) { const eq = String(n).indexOf('='); if (eq > 0 && String(n).slice(eq + 1) === dst.name) names.push(String(n).slice(0, eq)) }
    }
    const other = new Set(this.q(`SELECT e.line FROM edges e JOIN nodes d ON d.id = e.dst WHERE e.src = ? AND e.kind = 'CALLS' AND d.name IN (${names.map(() => '?').join(',')}) AND e.dst != ?`, src.id, ...names, dst.id).map((r) => r.line))
    // Terraform: the refs naming the definition's address (`var.v`, `dependency.d.outputs.o` …)
    const refs = dst.lang === 'hcl'
      ? this.q("SELECT line, more, name, qual FROM refs WHERE src_id = ? AND kind = 'hcl' AND name IN ('ref', 'input')", src.id).filter((r) => hclAddresses(r.name, r.qual).includes(dst.qualname))
      : this.q(`SELECT line, more FROM refs WHERE src_id = ? AND name IN (${names.map(() => '?').join(',')}) AND kind IN ('call','new','macro')`, src.id, ...names)
    const lines = [line]
    for (const r of refs) if (!(other.has(r.line) && r.line !== line)) lines.push(r.line, ...(r.more ? r.more.split(',').map(Number) : []))
    const all = [...new Set(lines.filter(Boolean))].sort((a, b) => a - b)
    const at = (l) => this.loc({ repo: src.repo, path: src.path, kind: 'x', line: l })
    return all.slice(0, MAX_SITES).map(at).join(', ') + (all.length > MAX_SITES ? `, … ${all.length - MAX_SITES} more` : '')
  }

  tree(start, kinds, dir, depth, strict = false, limit = 80) {
    const K = kinds.map((k) => `'${k}'`).join(',') + ')' + (strict ? ` AND confidence NOT IN ${guessSql(HIDDEN_GUESSES)}` : '')
    const order = `ORDER BY confidence IN ${guessSql(HIDDEN_GUESSES)}, line`
    const sql = dir === 'in' ? `SELECT src AS id, confidence, line, kind FROM edges WHERE dst = ? AND kind IN (${K} ${order}` : `SELECT dst AS id, confidence, line, kind FROM edges WHERE src = ? AND kind IN (${K} ${order}`
    const st = this.db.prepare(sql)
    const out = [], seen = new Set([start.id])
    let count = 0
    const rec = (id, d) => {
      if (d > depth) return
      const from = this.node(id)
      for (const e of st.all(id)) {
        if (count >= limit) return
        const n = this.node(e.id)
        const again = seen.has(e.id)
        // a call is cited where it is, not where its caller starts
        const site = e.kind === 'CALLS' ? (dir === 'in' ? this.callSites(n, from, e.line) : this.callSites(from, n, e.line)) : ''
        out.push(`${'  '.repeat(d)}${this.row(n, `[${e.confidence}]${again ? ' ↺' : ''}${site ? `  call at ${site}` : ''}`)}`)
        count++
        if (!again) { seen.add(e.id); rec(e.id, d + 1) }
      }
    }
    rec(start.id, 1)
    return { lines: out, truncated: count >= limit }
  }

  // ── commands ──
  status(fresh) {
    const repos = this.q('SELECT * FROM repos ORDER BY name')
    if (!repos.length) return 'The graph is empty: run graph_index.'
    const lines = []
    for (const r of repos) {
      const langs = this.q('SELECT lang, count(*) c FROM files WHERE repo = ? GROUP BY lang ORDER BY c DESC', r.name).map((l) => `${l.lang} ${l.c}`).join(', ')
      const counts = this.one("SELECT count(*) c FROM nodes n JOIN files f ON f.id = n.file_id WHERE f.repo = ? AND n.kind != 'file'", r.name).c
      const edges = this.q('SELECT e.kind, count(*) c FROM edges e JOIN nodes n ON n.id = e.src JOIN files f ON f.id = n.file_id WHERE f.repo = ? GROUP BY e.kind', r.name).map((e) => `${e.kind} ${e.c}`).join(', ')
      const calls = JSON.parse(this.one('SELECT value FROM meta WHERE key = ?', `calls:${r.name}`)?.value || '{"calls":0,"resolved":0}')
      const byConf = this.q("SELECT e.confidence, count(*) c FROM edges e JOIN nodes n ON n.id = e.src JOIN files f ON f.id = n.file_id WHERE f.repo = ? AND e.kind = 'CALLS' GROUP BY e.confidence ORDER BY c DESC", r.name)
      const conf = byConf.map((e) => `${e.confidence} ${e.c}`).join(', ')
      lines.push(`${r.name}  (${r.root})  indexed ${r.indexed_at}${r.head ? ` at ${r.head.slice(0, 10)}` : ''}${fresh && fresh[r.name] ? `  ${fresh[r.name]}` : ''}`)
      lines.push(`  files: ${langs}`)
      const over = JSON.parse(this.one('SELECT value FROM meta WHERE key = ?', `oversized:${r.name}`)?.value || '[]')
      if (over.length) lines.push(`  not indexed, over the size cap (graph.maxFileKB): ${over.slice(0, 5).map((o) => `${o.path} (${Math.round(o.size / 1024)} KB)`).join(', ')}${over.length > 5 ? `, … ${over.length - 5} more` : ''}: callers, impact and diff read them as text`)
      lines.push(`  symbols: ${counts}   edges: ${edges || 'none'}`)
      lines.push(`  call sites resolved: ${calls.resolved}/${calls.calls}${conf ? ` (${conf})` : ''}`)
      const n = byConf.reduce((a, e) => a + e.c, 0), guessed = byConf.filter((e) => GUESSES.includes(e.confidence)).reduce((a, e) => a + e.c, 0)
      if (n) lines.push(`  name guesses: ${Math.round((100 * guessed) / n)}% of ${n} call links (${GUESSES.join(' + ')})`)
      const contract = this.q("SELECT f.lang, count(*) c FROM nodes n JOIN files f ON f.id = n.file_id WHERE f.repo = ? AND f.lang IN ('graphql','proto') AND n.kind != 'file' GROUP BY f.lang", r.name)
      if (contract.length) {
        const impl = this.one("SELECT count(*) c, sum(e.confidence = 'contract-name') g FROM edges e JOIN nodes n ON n.id = e.src JOIN files f ON f.id = n.file_id WHERE f.repo = ? AND e.kind = 'IMPLEMENTS' AND e.confidence IN ('contract','contract-name')", r.name)
        lines.push(`  API contracts: ${contract.map((c) => `${c.lang} ${c.c} definitions`).join(', ')}; ${impl.c} implementation link(s) from code${impl.g ? ` (${impl.g} by name only, contract-name)` : ''}`)
      }
      const cfg = (() => { try { return this.one("SELECT count(DISTINCT key) k, sum(role = 'read') r, sum(role = 'declare') d FROM config WHERE repo = ? AND role IN ('read', 'declare', 'map')", r.name) } catch { return null } })()
      if (cfg && cfg.k) lines.push(`  configuration keys: ${cfg.k} (${cfg.r || 0} reads, ${cfg.d || 0} declarations: graph_config)`)
      const data = this.q('SELECT key, extractor, facts, error FROM data_facts WHERE repo = ? ORDER BY key', r.name)
      if (data.length) {
        const facts = data.map((x) => (x.facts ? JSON.parse(x.facts) : null))
        const decls = facts.flatMap((f) => (f ? f.declarations : []))
        const code = facts.filter((f) => f && f.code).length // source files read for item shapes (data/binding.mjs)
        const calls = facts.filter((f) => f && f.access?.sites?.length).length // and for access patterns (data/access.mjs)
        const sql = facts.filter((f) => f && f.queries?.sites?.length).length // and for the SQL they send (data/queries.mjs)
        const kvc = facts.filter((f) => f && f.redis?.sites?.length).length // and for the commands they send a key-value cache (data/redis.mjs)
        const stopped = decls.filter((d) => d.partial).length, failed = data.filter((x) => x.error)
        lines.push(`  data: ${new Set(decls.map((d) => d.store)).size} store(s) (graph_data)${code ? `, ${code} source file(s) read for item shapes` : ''}${calls ? `, ${calls} for access patterns` : ''}${sql ? `, ${sql} source file(s) read for the SQL they send` : ''}${kvc ? `, ${kvc} for the cache commands they send` : ''}${stopped ? `, ${stopped} replay(s) stopped early` : ''}${failed.length ? `; ${failed.length} extractor failure(s): ${failed.slice(0, 3).map((x) => `${x.extractor} on ${this.dloc({ repo: r.name, path: x.key })}: ${x.error}`).join('; ')}` : ''}`)
      }
    }
    const base = (() => { try { return JSON.parse(this.one("SELECT value FROM meta WHERE key = 'base'")?.value || 'null') } catch { return null } })()
    if (base) lines.push(`based on ${base.branch || 'the main checkout'} (${base.checkout})${base.rebasedAt ? `, last re-based ${base.rebasedAt}` : ''}`)
    return lines.join('\n')
  }

  search({ query, kind, repo, limit = 30 }) {
    const qv = String(query || '').trim()
    if (!qv) return 'Give a name or a fragment of one.'
    // several words: each in the qualified name or the path, ranked by how many land in the name
    const words = qv.split(/\s+/).filter(Boolean)
    if (words.length > 1) return this.searchWords(words, { kind, repo, limit })
    const like = qv.includes('*') ? qv.replace(/\*/g, '%') : `%${qv}%`
    const args = [like, like]
    let where = "(n.name LIKE ? OR n.qualname LIKE ?) AND n.kind != 'file'"
    if (/[/\\]|\.[a-z]{1,5}$/.test(qv) || isContract(qv)) { where = "(f.path LIKE ?) AND n.kind = 'file'"; args.length = 0; args.push(like) }
    if (kind) { where += ' AND n.kind = ?'; args.push(kind) }
    if (repo) { where += ' AND f.repo = ?'; args.push(repo) }
    const exact = qv.replace(/\*/g, '')
    const rows = this.q(`SELECT n.*, f.repo, f.path FROM nodes n JOIN files f ON f.id = n.file_id WHERE ${where}
      ORDER BY (n.name = ?) DESC, (n.name LIKE ?) DESC, n.is_test, length(n.qualname), f.path LIMIT ?`, ...args, exact, `${exact}%`, Math.min(Number(limit) || 30, 200))
    const data = this.searchData(qv, repo)
    if (!rows.length && !data.length) return `Nothing named like "${qv}". The graph only knows definitions in indexed languages; fall back to grep for strings, config and docs.`
    return [...rows.map((n) => `#${n.id}  ${this.row(n)}${n.signature ? `\n      ${n.signature}` : ''}`), ...data].join('\n')
  }
  // The data model's tables and columns named like a fragment (or a `*` pattern), any letter case, by
  // their name or the Drizzle variable or key code names them by: graph_impact and graph_data take them.
  searchData(qv, repo = null, limit = 20) {
    if (/[/\\]/.test(qv) || !this.factsHold(qv)) return [] // a path, or a name no data fact holds
    const dm = this.dataModel()
    if (!dm) return []
    const esc = (x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(qv.includes('*') ? `^${qv.split('*').map(esc).join('.*')}$` : esc(qv), 'i')
    const out = []
    for (const st of dm.model.stores) {
      if (repo && st.repo !== repo) continue
      for (const e of st.entities) {
        const v = dm.names.get(e.id)
        const at = (x) => (x.sources?.[0] ? this.dloc({ repo: x.sources[0].repo ?? st.repo, path: x.sources[0].path, line: x.sources[0].line }) : '')
        if (re.test(e.name) || [...(v?.vars || [])].some((x) => re.test(x))) out.push(`  ${e.kind || 'table'}  ${e.id}${v?.vars.size && ![...v.vars].includes(e.name) ? ` (${[...v.vars].join(', ')} in code)` : ''}  ${at(e)}`)
        const keyOf = new Map([...(v?.keys || [])].map(([k, c]) => [c, k]))
        for (const f of e.fields) if (re.test(f.name) || (keyOf.has(f.name) && re.test(keyOf.get(f.name)))) out.push(`  column  ${e.id}.${f.name}${keyOf.has(f.name) && keyOf.get(f.name) !== f.name ? ` (${keyOf.get(f.name)} in code)` : ''}  ${typeOf(f) || ''}  ${at(f)}`)
      }
    }
    if (!out.length) return []
    return [`Data model, named like it (graph_impact and graph_data take these):`, ...out.slice(0, limit), ...(out.length > limit ? [`  … and ${out.length - limit} more`] : [])]
  }

  // Each word must appear in the qualified name or the path; candidates are then ranked in JS: a word
  // starting a name segment (`setAcks` for "ack": a camelCase hump, after `_`, `.` or `-`) scores
  // above one inside it (`pack`), a word in the name above one only in the path.
  searchWords(words, { kind, repo, limit = 30 }) {
    const pats = words.map((w) => `%${w.replace(/\*/g, '%')}%`)
    const args = []
    let where = "n.kind != 'file'"
    for (const p of pats) { where += ' AND (n.qualname LIKE ? OR f.path LIKE ?)'; args.push(p, p) }
    if (kind) { where += ' AND n.kind = ?'; args.push(kind) }
    if (repo) { where += ' AND f.repo = ?'; args.push(repo) }
    const cands = this.q(`SELECT n.*, f.repo, f.path FROM nodes n JOIN files f ON f.id = n.file_id WHERE ${where} LIMIT 2000`, ...args)
    if (!cands.length) return `Nothing holds all of ${words.map((w) => `"${w}"`).join(', ')} in its name or path. Try fewer words, or one fragment.`
    const segs = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[\s._\-/:]+/)
    const score = (n) => {
      const names = segs(n.qualname), paths = segs(n.path)
      let x = 0
      for (const w of words.map((v) => v.toLowerCase().replace(/\*/g, ''))) {
        if (names.some((p) => p === w)) x += 4
        else if (names.some((p) => p.startsWith(w))) x += 3
        else if (n.qualname.toLowerCase().includes(w)) x += 1
        else if (paths.some((p) => p.startsWith(w))) x += 0.5
      }
      return x - (n.is_test ? 0.25 : 0) - n.qualname.length / 1000
    }
    const rows = cands.map((n) => [score(n), n]).sort((a, b) => b[0] - a[0] || (a[1].path < b[1].path ? -1 : 1)).slice(0, Math.min(Number(limit) || 30, 200)).map(([, n]) => n)
    return rows.map((n) => `#${n.id}  ${this.row(n)}${n.signature ? `\n      ${n.signature}` : ''}`).join('\n')
  }

  symbol({ symbol, repo }) {
    const t = this.targets(symbol, { repo })
    if (t.error) return t.error
    return [t.note, ...t.hits.map((n) => {
      const lines = [`#${n.id}  ${this.row(n)}`]
      if (n.signature) lines.push(`  ${n.signature}`)
      if (n.parent_id) { const p = this.node(n.parent_id); lines.push(`  member of ${this.row(p)}`) }
      const members = this.q('SELECT n.*, f.repo, f.path FROM nodes n JOIN files f ON f.id = n.file_id WHERE n.parent_id = ? ORDER BY n.line LIMIT 40', n.id)
      if (members.length) lines.push(`  members: ${members.map((m) => `${m.name}:${m.line}`).join(', ')}`)
      const count = (sql) => this.one(sql, n.id).c
      const cin = count("SELECT count(*) c FROM edges WHERE dst = ? AND kind = 'CALLS'")
      const cout = count("SELECT count(*) c FROM edges WHERE src = ? AND kind = 'CALLS'")
      const rin = count("SELECT count(*) c FROM edges WHERE dst = ? AND kind = 'REFERENCES'")
      const sup = this.q("SELECT e.kind, d.qualname FROM edges e JOIN nodes d ON d.id = e.dst WHERE e.src = ? AND e.kind IN ('EXTENDS','IMPLEMENTS')", n.id)
      const sub = count("SELECT count(*) c FROM edges WHERE dst = ? AND kind IN ('EXTENDS','IMPLEMENTS')")
      // the test files reaching it (reach.mjs TEST_EDGES: calls, a definition passing it as a value, its
      // route by URL or navigation, a test file importing a module whose top level registers it)
      const tests = new Set([...this.walk([n.id], TEST_EDGES, 'in', TEST_DEPTH).keys()].map((id) => this.node(id)).filter((x) => x.is_test && x.id !== n.id).map((x) => x.file_id))
      const served = routesServedBy(this, [n.id])
      if (served.length) lines.push(`  routes: ${served.slice(0, 6).map((r) => `${routeTitle(r)} (#r${r.id})`).join(', ')}${served.length > 6 ? `, … ${served.length - 6} more` : ''}`)
      lines.push(`  callers ${cin} · callees ${cout}${rin ? ` · referenced as a value by ${rin}` : ''}${sup.length ? ` · ${sup.map((s) => `${s.kind.toLowerCase()} ${s.qualname}`).join(', ')}` : ''}${sub ? ` · subtypes ${sub}` : ''} · test files reaching it ${tests.size}`)
      return lines.join('\n')
    })].filter(Boolean).join('\n\n')
  }

  // project: when given, a caller's answer also reads the files too large to index (reach.mjs unindexed)
  calls({ symbol, repo, depth = 1, strict = false }, dir, project = null) {
    const t = this.targets(symbol, { repo })
    if (t.error) return t.error
    const d = Math.max(1, Math.min(Number(depth) || 1, 5))
    const out = [t.note].filter(Boolean)
    for (const n of t.hits) {
      const { lines, truncated } = this.tree(n, ['CALLS'], dir, d, !!strict)
      // a function passed or stored as a value (a route's handler, a task, a signal's receiver): apart
      // from the calls, one level, since what the value is called through is not in the graph
      const refs = this.q(`SELECT e.${dir === 'in' ? 'src' : 'dst'} AS id, e.confidence, e.line FROM edges e WHERE e.${dir === 'in' ? 'dst' : 'src'} = ? AND e.kind = 'REFERENCES'${strict ? " AND e.confidence != 'ambiguous'" : ''} ORDER BY e.line LIMIT 40`, n.id).map((e) => ({ ...e, node: this.node(e.id) }))
      out.push(`${dir === 'in' ? 'Callers of' : 'Called by'} ${this.row(n)} — depth ${d}`)
      out.push(lines.length ? lines.join('\n') : `  none found${dir === 'in' ? (refs.length ? ' (it is passed as a value: see below)' : ' (dynamic dispatch, callbacks, reflection and cross-repo calls are invisible to the graph: grep the name before concluding it is unused)') : ''}`)
      if (truncated) out.push('  … truncated; lower the depth or query a narrower symbol')
      if (refs.length) {
        out.push(dir === 'in' ? `Passed or stored as a value by (by reference: it may be called through them, the graph does not see where):` : `Functions it passes or stores as a value (by reference):`)
        for (const e of refs) out.push(`  ${this.row(e.node, `[${e.confidence}]`)}`)
      }
      // what the edges miss, so the answer does not stop at them: the callers of the declarations it
      // implements or overrides (a call typed to the trait lands here), then the calls by its name whose
      // receiver the graph could not type, which only reading can settle
      if (dir === 'in') {
        const node = this.node(n.id)
        const ups = dispatchStarts(this, [node]).info.flatMap((x) => x.up)
        for (const u of ups) {
          const via = this.tree(u.node, ['CALLS'], 'in', 1, !!strict)
          out.push(`Through ${this.row(u.node)} (${u.type.kind} ${u.type.qualname}, which it implements or overrides): a call typed to it may land here${via.lines.length ? '' : '; none linked'}`, ...via.lines)
        }
        out.push(...unresolvedLines(this, unresolved(this, [node, ...ups.map((u) => u.node)])))
        if (project) out.push(...unindexedLines(this, unindexed(this, project, [node, ...ups.map((u) => u.node)])))
      }
    }
    return out.join('\n')
  }

  hierarchy({ symbol, repo, depth = 3 }) {
    const t = this.targets(symbol, { repo, kindFilter: CLASSY })
    if (t.error) return t.error
    const out = [t.note].filter(Boolean)
    for (const n of t.hits) {
      const up = this.tree(n, ['EXTENDS', 'IMPLEMENTS'], 'out', depth)
      const down = this.tree(n, ['EXTENDS', 'IMPLEMENTS'], 'in', depth)
      out.push(this.row(n), '  supertypes:', up.lines.length ? up.lines.map((l) => '  ' + l).join('\n') : '    none in the index', '  subtypes / implementors:', down.lines.length ? down.lines.map((l) => '  ' + l).join('\n') : '    none in the index')
    }
    return out.join('\n')
  }

  // Blast radius: everything that reaches the target through calls, inheritance and (for files)
  // imports, grouped by file, with the tests on those paths and the files that co-change with it;
  // then what the edges cannot show (reach.mjs): dispatch through supertypes, overrides and
  // implementations, call sites resolution left unlinked, and the name's other mentions in the
  // project (with a project; `mentions: false` leaves them out).
  impact({ target, repo, depth = 3, strict = false, mentions: text = true }, project = null) {
    const withText = text !== false && text !== 'false'
    // a data entity the spec names (a table, `store/table`, `repo:store/table`, a column `table.column`,
    // `db:` or `data:` before it to name only the data model): its own impact, and the code's when a
    // definition holds the name too
    const data = this.dataFind(target, repo)
    if (data.only || data.hits.length) {
      const t = data.only ? { error: 'data only' } : this.targets(target, { repo })
      const d = Math.max(1, Math.min(Number(depth) || 3, 6))
      if (!data.hits.length) return `No data entity matches "${target}". graph_data lists the stores and their tables.`
      const out = []
      if (!t.error) out.push(`"${target}" names ${data.hits.length === 1 ? 'a data entity' : `${data.hits.length} data entities`} and ${plural(t.hits.length, 'code definition')}: the data model's impact first, then the code's (db:${target} names the data alone).`)
      out.push(...this.dataImpact(data, { depth: d, strict: !!strict, project, text: withText }))
      if (!t.error) out.push('', ...[t.note, `Impact of ${t.hits.map((h) => this.row(h)).join(' + ')} — depth ${d}`].filter(Boolean), ...this.reachLines(t.hits, { depth: d, strict: !!strict, project, text: withText }))
      else if (!data.only && !t.error.startsWith('No symbol')) out.push('', `The code: ${t.error}`)
      return out.join('\n')
    }
    const t = this.targets(target, { repo })
    const d0 = Math.max(1, Math.min(Number(depth) || 3, 6))
    // a configuration key (`AUTH_JWT_SECRET`, `auth.secret`): who reads it, what it sets and who reads
    // that (config.mjs), the reach of those readers, then its other mentions, the lines the config
    // index holds for it left out (the view above explains them). A code definition holding the name
    // too (a settings class's `APP_PORT` field) is answered after it, as a data entity's is.
    const key = String(target).trim()
    const a = (!t.error || t.error.startsWith('No symbol or file')) && /^[A-Za-z_][\w.:-]*$/.test(key) ? keyAnswer(this, key, repo || null) : null
    if (a) {
      const out = []
      if (!t.error) out.push(`"${target}" names a configuration key and ${plural(t.hits.length, 'code definition')}: the key's impact first, then the code's.`)
      out.push(`Impact of the configuration key ${a.lines[0]} — depth ${d0}`, ...a.lines.slice(1).map((l) => `  ${l}`))
      const readers = [...new Map(a.readers.filter((r) => r.node_id).map((r) => [r.node_id, r])).keys()].map((id) => this.node(id)).filter(Boolean)
      if (readers.length) out.push(`What reaches its readers (${readers.length}):`, ...this.reachLines(readers, { depth: d0, strict: !!strict, project: null, text: false, config: false }))
      const explained = explainedLines(this, [key])
      if (t.error && project && withText) {
        const m = mentions(this, project, [{ term: key, targets: [{ id: -1, name: key, kind: 'function', repo: null, path: null, line: -1 }] }], { explained })
        if (m.searched.length) out.push('Its name as text, the reads and declarations above left out:', ...mentionLines(this, m))
      }
      if (!t.error) out.push('', ...[t.note, `Impact of ${t.hits.map((h) => this.row(h)).join(' + ')} — depth ${d0}`].filter(Boolean), ...this.reachLines(t.hits, { depth: d0, strict: !!strict, project, text: withText, explained }))
      return out.join('\n')
    }
    // no definition by that name (code the index does not see, another language, a name being
    // introduced): its mentions are still what a grep would find, sorted
    if (t.error && t.error.startsWith('No symbol or file') && project && withText) {
      const name = String(target).trim().split(/[/\\]/).pop().split(/::|\.|#|->|:/).filter(Boolean).pop() || ''
      const m = mentions(this, project, [{ term: name, targets: [{ id: -1, name, kind: 'function', repo: null, path: null, line: -1 }] }])
      return [t.error, ...(m.searched.length ? [`Its name as text, since no definition holds it:`, ...mentionLines(this, m)] : [])].join('\n')
    }
    if (t.error) return t.error
    const d = Math.max(1, Math.min(Number(depth) || 3, 6))
    const out = [t.note, `Impact of ${t.hits.map((h) => this.row(h)).join(' + ')} — depth ${d}`].filter(Boolean)
    out.push(...this.reachLines(t.hits, { depth: d, strict: !!strict, project, text: withText }))
    return out.join('\n')
  }
  // ── the data model's entities as targets (graph_impact, graph_search) ──
  // The model, once per answer: the facts reconciled (no refine file: a target is what was extracted),
  // and each Drizzle table's variable and column keys (what code names them by).
  // Does any data fact hold this text (as a whole JSON string when `whole`)? Any letter case.
  factsHold(text, whole = false) {
    const esc = String(text).replace(/[\\%_]/g, (c) => `\\${c}`).replace(/\*/g, '%')
    return !!this.one("SELECT 1 x FROM data_facts WHERE facts LIKE ? ESCAPE '\\' LIMIT 1", whole ? `%"${esc}"%` : `%${esc}%`)
  }
  dataModel() {
    if (this._dm !== undefined) return this._dm
    const rows = this.factRows()
    if (!rows.length) return (this._dm = null)
    const model = clean(reconcile(rows, { roots: [...this.roots].map(([name, root]) => ({ name, rel: root || '.' })) }))
    const names = new Map() // entity id → { vars, keys: Map(key → column) }
    for (const r of rows) {
      if (!/^drizzle-ts@/.test(r.extractor)) continue
      for (const d of r.facts.declarations || []) for (const e of d.entities || []) {
        const id = `${r.repo}:${d.store}/${e.name}`
        if (!names.has(id)) names.set(id, { vars: new Set(), keys: new Map() })
        if (e.var) names.get(id).vars.add(e.var)
        for (const f of e.fields || []) if (f.key) names.get(id).keys.set(f.key, f.name)
      }
    }
    return (this._dm = { model, names })
  }
  // A spec as data entities: { hits: [{ st, e, f: field | null }], only: the spec said `db:` or `data:` }.
  // Names: an entity's id (`repo:store/table`), `store/table`, its name (in any letter case) or the
  // Drizzle variable code names it by; a column after a dot, by its name or its Drizzle key.
  dataFind(spec, repo = null) {
    let s = String(spec || '').trim()
    const pre = /^(db|data):(.+)$/i.exec(s)
    const only = !!pre && !this.roots.has(pre[1])
    if (only) s = pre[2].trim()
    // (a name no data fact holds is no entity: the model is not reconciled for it)
    const last = (x) => x.split(/[/:]/).pop()
    const probes = [...new Set([s, last(s), s.includes('.') ? last(s.slice(0, s.lastIndexOf('.'))) : null].filter(Boolean))]
    const dm = probes.some((p) => this.factsHold(p, true)) ? this.dataModel() : null
    if (!dm) return { hits: [], only }
    const lower = (x) => String(x).toLowerCase()
    const ents = dm.model.stores.filter((st) => !repo || st.repo === repo).flatMap((st) => st.entities.map((e) => ({ st, e })))
    const named = (x, n) => {
      const v = dm.names.get(x.e.id)
      return x.e.id === n || `${x.st.name}/${x.e.name}` === n || lower(x.e.name) === lower(n) || lower(`${x.st.name}/${x.e.name}`) === lower(n) || !!(v && v.vars.has(n))
    }
    let hits = ents.filter((x) => named(x, s)).map((x) => ({ ...x, f: null }))
    if (!hits.length && s.includes('.')) {
      const at = s.lastIndexOf('.'), head = s.slice(0, at), col = s.slice(at + 1)
      hits = ents.filter((x) => named(x, head)).flatMap((x) => {
        const v = dm.names.get(x.e.id)
        const name = v?.keys.get(col) ?? col
        const f = x.e.fields.find((y) => y.name === name) || x.e.fields.find((y) => lower(y.name) === lower(name))
        return f ? [{ ...x, f }] : []
      })
    }
    return { hits: hits.slice(0, MAX_TARGETS), only, more: Math.max(0, hits.length - MAX_TARGETS) }
  }
  // The functions reading and writing an entity (or naming a column), from whatever code reaches it:
  // the SQL and the Drizzle queries in code, the key-value SDK calls, a key-value cache's commands.
  //   → [{ name, key, repo, path, line, callers, says }]
  dataUsers(model, st, e, f = null) {
    const sym = symbolAt(this.db)
    const verb = (x) => [x.reads ? 'reads' : null, x.writes ? 'writes' : null].filter(Boolean).join(' · ') || 'names it'
    if (st.dialect === 'redis') return f ? [] : this.redisFns(model, e.queries?.sites || [], e.id).map((x) => ({ ...x, says: `${verb(x)} (${x.kinds.join(', ')})` }))
    if (e.access) return f ? [] : byFunction(e.access.sites.map((k) => model.access.sites[k]).filter(Boolean), sym).map((x) => ({ ...x, says: x.ops.join(', ') }))
    let list = (e.queries?.sites || []).map((k) => model.queries?.sites[k]).filter(Boolean)
    if (f) list = list.filter((x) => (x.columns || []).some((c) => c.entity === e.id && c.name === f.name))
    return sqlFunctions(list, sym, e.id).map((x) => {
      const mine = list.filter((y) => (sym(y)?.key ?? `${y.repo}\0${y.path}\0${y.fn ?? y.line}`) === x.key)
      const hows = f ? [...new Set(mine.flatMap((y) => y.columns.filter((c) => c.entity === e.id && c.name === f.name).map((c) => c.how)))] : []
      const more = f ? (hows.length ? `names it in ${hows.join(', ')}` : '') : fnDetail(x)
      return { ...x, says: `${verb(x)} (${x.kinds.join(', ')})${more ? ` · ${more}` : ''}` }
    })
  }
  dataImpact(data, { depth = 3, strict = false, project = null, text = true } = {}) {
    const dm = this.dataModel(), model = dm.model
    const out = []
    if (data.hits.length > 1) out.push(`${data.hits.length} data entities match${data.more ? ` (and ${data.more} more)` : ''}: ${data.hits.map((x) => (x.f ? `${x.e.id}.${x.f.name}` : x.e.id)).join(', ')}; each follows (narrow with repo:store/table).`)
    const starts = new Map()
    for (const { st, e, f } of data.hits) {
      const kind = f ? 'column' : e.kind || 'table'
      out.push(`Impact of ${kind} ${f ? `${e.id}.${f.name}` : e.id}  (${st.dialect || 'dialect unknown'}${f ? `; ${typeOf(f) || 'type unknown'}, ${f.nullable === null ? 'nullability unknown' : f.nullable ? 'nullable' : 'not null'}` : ''}) — depth ${depth}`)
      const el = f || e
      out.push(`  declared at ${(el.sources || []).map((x) => `${this.dloc({ repo: x.repo ?? st.repo, path: x.path, line: x.line })} [${x.kind}]`).join(' · ') || 'no source'}`)
      // what else in the model the change touches: its keys, indexes, foreign keys both ways
      const has = (cols) => !f || cols.includes(f.name)
      const keys = e.keys.filter((k) => has(k.parts)), idx = e.indexes.filter((i) => has(i.columns || []))
      const rels = e.relations.filter((r) => has(r.columns))
      const by = st.entities.flatMap((o) => o.relations.filter((r) => r.to === e.name && (!f || r.toColumns.includes(f.name))).map((r) => [o, r]))
      if (keys.length) out.push(`  keys: ${keys.map((k) => `${k.role} (${k.parts.join(', ')})`).join(' · ')}`)
      if (idx.length) out.push(`  indexes: ${idx.map((i) => `${i.name}${i.unique ? ' unique' : ''} (${(i.columns || []).join(', ')})`).join(' · ')}`)
      if (rels.length) out.push(`  references: ${rels.map((r) => `(${r.columns.join(', ')}) → ${r.to}(${r.toColumns.join(', ')})${isClient(r) ? ' [relation enforced by the client]' : ''}`).join(' · ')}`)
      if (by.length) out.push(`  referenced by: ${by.map(([o, r]) => `${o.name} (${r.columns.join(', ')}) → (${r.toColumns.join(', ')})${isClient(r) ? ' [relation enforced by the client]' : ''}`).join(' · ')}`)
      const fns = this.dataUsers(model, st, e, f)
      const label = f ? 'Queries naming it' : 'Read and written by'
      out.push(fns.length ? `${label} (inferred from the queries in code; ${plural(fns.length, 'function')}):` : `${label}: none found in the queries the data extractors read (SQL built elsewhere, another repository or a script may still reach it)`)
      for (const x of fns.slice(0, CAP)) out.push(`  ${x.name}  ${x.says}  ${this.dloc({ repo: x.repo, path: x.path, line: x.line })}${x.callers !== null && x.callers !== undefined ? ` · ${plural(x.callers, 'caller')}` : ''}`)
      if (fns.length > CAP) out.push(`  … and ${plural(fns.length - CAP, 'more function')} (the first ${CAP} listed)`)
      for (const x of fns) { const id = /^#(\d+)$/.exec(x.key || '')?.[1]; if (id && !starts.has(id)) { const n = this.node(Number(id)); if (n) starts.set(id, n) } }
    }
    // what reaches the functions that read and write it: the code graph's own impact of them
    if (starts.size) { const r = this.reachLines([...starts.values()], { depth, strict, project, text: false }); const cut = r.findIndex((l) => /^Changes together/.test(l)); out.push(`What reaches those functions (calls, inheritance, imports; depth ${depth}):`, ...(cut < 0 ? r : r.slice(0, cut))) }
    // its names as text: where code, config and docs mention the table (a column's name is too common to search)
    if (project && text) {
      const terms = [...new Set(data.hits.filter((x) => !x.f).flatMap((x) => [x.e.name.split('.').pop(), ...(dm.names.get(x.e.id)?.vars || [])]))].filter((t) => t.length >= 3)
      if (terms.length) {
        // (the lines its declarations and the queries read already explain are left out)
        const decl = data.hits.filter((x) => !x.f).flatMap((x) => (x.e.sources || []).map((y) => ({ id: -1, name: '', kind: 'table', repo: y.repo ?? x.st.repo, path: y.path, line: y.line })))
        const seen = data.hits.flatMap((x) => (x.e.queries?.sites || []).map((k) => model.queries?.sites[k]).filter(Boolean)).flatMap((y) => (y.lines || [y.line]).map((line) => ({ ref: { repo: y.repo, path: y.path, line } })))
        const m = mentions(this, project, terms.map((term) => ({ term, targets: decl.length ? decl.map((d) => ({ ...d, name: term })) : [{ id: -1, name: term, kind: 'function', repo: null, path: null, line: -1 }] })), { sites: seen })
        if (m.searched.length) out.push(...mentionLines(this, m))
      }
    }
    return out
  }

  // The impact of a set of nodes: reached code by file, tests, dispatch, unresolved sites, mentions,
  // co-change. `skipFiles`: files left out of the listing; `members: false` walks from the hits
  // alone, not from a file's definitions or a type's members (a diff lists the changed ones itself).
  // `explained`: lines the answer explains otherwise (a configuration key's view printed above), left
  // out of the mentions. `config`, `sites`, `routes`, `cochange` false: those parts are not computed
  // (an answer that does not print them: graph_diff reads the reach and the dispatch alone).
  reachData(hits, { depth = 3, strict = false, project = null, text = true, skipFiles = null, members = true, config: withConfig = true, explained = null, sites: withSites = true, routes: withRoutes = true, cochange: withCochange = true } = {}) {
    let start = hits.map((h) => h.id)
    const files = new Set(hits.map((h) => h.file_id))
    for (const h of hits) {
      if (!members) continue
      if (h.kind === 'file') start = start.concat(this.q("SELECT id FROM nodes WHERE file_id = ? AND kind != 'file'", h.file_id).map((r) => r.id))
      else start = start.concat(this.q('SELECT id FROM nodes WHERE parent_id = ?', h.id).map((r) => r.id)) // a type's members
    }
    const disp = dispatchStarts(this, hits.filter((h) => h.kind !== 'file'))
    start = [...new Set(start.concat(disp.extra))]
    const reached = this.walk(start, ['CALLS', 'REFERENCES', 'EXTENDS', 'IMPLEMENTS', 'IMPORTS', 'ROUTES_TO'], 'in', depth, strict)
    // the routes these definitions handle (or their class does): reached by URL or by navigation
    const routes = withRoutes ? routesServedBy(this, [...new Set([...start, ...hits.filter((h) => h.parent_id).map((h) => h.parent_id)])]) : []
    const byFile = new Map()
    const tests = []
    for (const [id, info] of reached) {
      if (info.depth === 0) continue
      const n = this.node(id)
      if (n.is_test) { tests.push([n, info]); continue }
      const key = `${n.repo}|${n.path}`
      if (skipFiles && skipFiles.has(key)) continue
      if (!byFile.has(key)) byFile.set(key, [])
      byFile.get(key).push([n, info])
    }
    const named = hits.filter((h) => h.kind !== 'file')
    const sites = withSites ? unresolved(this, named) : []
    let text_ = null, ambiguous = []
    if (project && text) {
      const terms = new Map()
      for (const h of hits) {
        const term = h.kind === 'file' ? h.name : h.kind === 'constructor' && h.parent_id ? this.node(h.parent_id)?.name : h.name
        if (!term) continue
        if (!terms.has(term)) terms.set(term, [])
        terms.get(term).push(h)
      }
      // the names other definitions share: a mention may be any of them
      for (const [term, ts] of terms) {
        if (ts[0].kind === 'file') continue
        const n = this.one("SELECT count(*) c FROM nodes WHERE name = ? AND kind != 'file'", term).c
        if (n > 1) ambiguous.push({ name: term, n })
      }
      // a route's declaration naming its handler (`component={X}`, `router.get('/a', x)`) is explained by the route
      const declared = routes.map((x) => ({ ref: { repo: x.repo, path: x.fpath, line: x.line } }))
      text_ = mentions(this, project, [...terms].map(([term, targets]) => ({ term, targets })), { sites: [...sites, ...declared], explained })
    }
    const cochange = []
    if (withCochange) for (const fid of files) {
      const f = this.one('SELECT repo, path FROM files WHERE id = ?', fid)
      for (const c of this.q('SELECT b, n FROM cochange WHERE repo = ? AND a = ? ORDER BY n DESC LIMIT 8', f.repo, f.path)) cochange.push({ repo: f.repo, from: f.path, path: c.b, n: c.n })
    }
    let config = []
    if (withConfig) try { config = readsOf(this, hits) } catch {} // an index without the table
    return { byFile, tests, dispatch: disp.info, sites, mentions: text_, ambiguous, cochange, routes, config }
  }
  reachLines(hits, opts = {}) {
    const r = this.reachData(hits, opts)
    const out = []
    if (!r.byFile.size && !r.tests.length && !r.sites.length && !r.dispatch.length && !r.routes.length) out.push('  nothing in the index reaches it (dynamic dispatch, config wiring and other repositories are invisible to the edges: see the mentions below)')
    const groups = [...r.byFile.values()].sort((a, b) => Math.min(...a.map(([, i]) => i.depth)) - Math.min(...b.map(([, i]) => i.depth)))
    for (const g of groups.slice(0, 60)) {
      const f = g[0][0]
      const syms = g.filter(([n]) => n.kind !== 'file').sort((a, b) => a[1].depth - b[1].depth)
      out.push(`  ${this.loc({ ...f, kind: 'file' })}  (distance ${Math.min(...g.map(([, i]) => i.depth))})`)
      for (const [n, i] of syms.slice(0, 8)) out.push(`    ${n.qualname}:${n.line}  d${i.depth} [${i.conf}]${i.kind === 'REFERENCES' ? ' by reference' : ''}`)
      // the file's top-level code calling it or naming it as a value (`app.get('/', handler)`)
      for (const [, i] of g.filter(([n, i]) => n.kind === 'file' && (i.kind === 'CALLS' || i.kind === 'REFERENCES')).slice(0, 1)) out.push(`    top level:${i.line}  d${i.depth} [${i.conf}]${i.kind === 'REFERENCES' ? ' by reference' : ''}`)
      if (syms.length > 8) out.push(`    … ${syms.length - 8} more`)
    }
    if (groups.length > 60) out.push(`  … ${groups.length - 60} more files`)
    out.push(...dispatchLines(this, r.dispatch))
    if (r.routes.length) {
      out.push(`Routes it handles (${r.routes.length}; a call site naming the route reaches it: [route] above, its tests below):`)
      for (const x of r.routes.slice(0, 10)) out.push(...routeLines(this, x, { indent: '  ', limit: 10 }))
      if (r.routes.length > 10) out.push(`  … ${r.routes.length - 10} more (graph_routes)`)
    }
    const looseTests = r.sites.filter((x) => x.src?.is_test).length
    out.push(r.tests.length ? `Tests on these paths (${r.tests.length}):` : looseTests ? `Tests on these paths: none linked; ${looseTests} unlinked call site(s) in tests, below` : 'Tests on these paths: none found by the graph (search the test tree by name before concluding it is untested)')
    for (const [n, i] of r.tests.sort((a, b) => a[1].depth - b[1].depth).slice(0, 25)) out.push(`  ${this.row(n, `d${i.depth}`)}`)
    out.push(...unresolvedLines(this, r.sites))
    out.push(...readsLines(this, r.config))
    if (r.mentions) out.push(...mentionLines(this, r.mentions, { ambiguous: r.ambiguous }))
    if (r.cochange.length) out.push('Changes together with (git history):', ...r.cochange.map((c) => `  ${this.loc({ repo: c.repo, path: c.path, kind: 'file' })}  ${c.n} shared commits`))
    return out
  }

  file({ path: p, repo }) {
    const f = this.fileByPath(String(p || ''), repo)
    if (!f) return `No indexed file matches "${p}".`
    const fn = this.node(f.node_id)
    const out = [`${this.loc(fn)}  ${f.lang}${f.is_test ? ', test' : ''}`]
    const syms = this.q("SELECT n.*, f.repo, f.path FROM nodes n JOIN files f ON f.id = n.file_id WHERE n.file_id = ? AND n.kind != 'file' ORDER BY n.line", f.id)
    const depth = (n) => { let d = 0; for (let c = n; c.parent_id; c = syms.find((s) => s.id === c.parent_id) || {}) d++; return d }
    out.push('Outline:', ...(syms.length ? syms.slice(0, 120).map((n) => `${'  '.repeat(depth(n) + 1)}${n.name}  ${n.kind}${n.is_test ? ' test' : ''}  :${n.line}`) : ['  (no symbols extracted)']))
    const imps = this.q("SELECT d.id FROM edges e JOIN nodes d ON d.id = e.dst WHERE e.src = ? AND e.kind = 'IMPORTS'", f.node_id).map((r) => this.node(r.id))
    const ext = this.q('SELECT source FROM imports WHERE file_id = ? AND resolved = 0', f.id).map((r) => r.source)
    const unindexed = this.q('SELECT source FROM imports WHERE file_id = ? AND resolved < 0', f.id).map((r) => r.source) // a file of the repository the index does not hold (an image, JSON)
    out.push('Imports:', ...imps.map((n) => `  ${this.loc(n)}`), ...(unindexed.length ? [`  files outside the index: ${[...new Set(unindexed)].join(', ')}`] : []), ...(ext.length ? [`  external: ${[...new Set(ext)].join(', ')}`] : []), ...(imps.length || ext.length || unindexed.length ? [] : ['  none']))
    const by = this.q("SELECT s.id FROM edges e JOIN nodes s ON s.id = e.src WHERE e.dst = ? AND e.kind = 'IMPORTS'", f.node_id).map((r) => this.node(r.id))
    out.push('Imported by:', ...(by.length ? by.slice(0, 40).map((n) => `  ${this.loc(n)}`) : ['  none in the index']))
    const cc = this.q('SELECT b, n FROM cochange WHERE repo = ? AND a = ? ORDER BY n DESC LIMIT 8', f.repo, f.path)
    if (cc.length) out.push('Changes together with:', ...cc.map((c) => `  ${this.loc({ repo: f.repo, path: c.b, kind: 'file' })}  ${c.n} commits`))
    return out.join('\n')
  }

  // ── the data model (lib/data): stores, entities of one store, one entity ──
  dloc(s) { const root = this.roots.get(s.repo); const p = root && root !== '.' ? (s.path === '.' ? root : `${root}/${s.path}`) : s.path; return s.line ? `${p}:${s.line}` : p }
  // the facts of every repository (or one), as reconcile takes them
  factRows(repo = null) {
    const R = repo ? ' AND repo = ?' : '', ra = repo ? [repo] : []
    return this.q(`SELECT repo, extractor, facts FROM data_facts WHERE facts IS NOT NULL${R} ORDER BY repo, key, extractor`, ...ra).map((r) => ({ repo: r.repo, extractor: r.extractor, facts: JSON.parse(r.facts) }))
  }
  // the production code's imports, for the gaps (data/check.mjs)
  prodImports(repo = null) {
    const R = repo ? ' AND f.repo = ?' : '', ra = repo ? [repo] : []
    return this.q(`SELECT f.repo, f.path, i.source FROM imports i JOIN files f ON f.id = i.file_id WHERE f.is_test = 0${R} ORDER BY f.repo, f.path, i.source`, ...ra)
  }
  // the model, the project's refine files' equivalences applied, and the refine check (data/check.mjs)
  refined(project, repo = null) {
    return refineModel(this.factRows(repo), project, { imports: this.prodImports(repo), roots: project && project.root ? docRoots(project) : [] })
  }
  data({ store, entity, repo }, project = null) {
    const R = repo ? ' AND repo = ?' : '', ra = repo ? [repo] : []
    const r = this.refined(project, repo || null)
    // limited to one repository, the refine files' claims (they span the repositories) are not said:
    // a claim about another would read as drift
    const model = clean(r.model), refine = r.refine && !repo ? clean(r.refine) : null
    const failed = clean(this.q(`SELECT repo, key, extractor, error FROM data_facts WHERE error IS NOT NULL${R} ORDER BY repo, key`, ...ra))
    if (entity) return this.dataEntity(model, String(entity), refine)
    if (store) return this.dataStore(model, String(store), refine)
    const NONE = 'No data store found: no folder of SQL migrations (.sql files that create or alter tables), no Drizzle snapshot, no Drizzle TypeScript schema, no Prisma schema, no table declaration (a CreateTable input, a CloudFormation, SAM or Serverless table resource, a Terraform aws_dynamodb_table), no SQL sent from code and no key-value cache command sent from code in the indexed repositories.'
    if (!model.stores.length && !failed.length && !refine) return NONE
    const out = model.stores.length || failed.length ? [`Data stores (${model.stores.length}), read from migrations, snapshots, schemas and table declarations${model.stores.some((s) => s.inferred) ? ', or deduced from the SQL the code sends (inferred)' : ''}${model.stores.some((s) => s.dialect === 'redis') ? ', or read from the commands the code sends a key-value cache (inferred)' : ''}:`] : [NONE]
    for (const st of model.stores) {
      out.push(`${st.id}  ${st.dialect || 'dialect unknown'}  ${storeSummary(st)}`)
      for (const d of st.declarations) {
        const how = d.stopped ? `replayed to ${this.dloc({ repo: st.repo, ...d.stopped })}: ${d.error}` : d.status === 'not-read' ? `not read: ${d.label}` : d.label
        out.push(`  ${d.kind}  ${d.extractor}  ${how}  ${this.dloc({ repo: d.repo ?? st.repo, path: d.path })}`)
        for (const n of d.notes) out.push(`    note: ${n}`)
      }
      if (st.inferred) out.push(`  reached through: ${st.inferred.clients.join(', ') || 'no client import read'}`, `  ${NOT_DECLARED}`)
      if (st.dialect === 'redis') out.push(...this.redisStoreHead(st))
      if (st.drizzle) {
        if (st.drizzle.calls) out.push(`  inferred  Drizzle queries in code: ${plural(st.drizzle.calls, 'call')} in ${plural(st.drizzle.files, 'file')} read or write its tables`)
        for (const m of st.drizzle.runtime || []) out.push(`  migrations applied at run time: ${m.call} at ${this.dloc(m)}${m.fn ? ` in ${m.fn}` : ''}${m.source ? ` (given ${m.source}: the folder this store replays)` : ''}`)
      }
      if (st.queries) out.push(`  inferred  queries in code attached (${st.queries.why}): ${plural(st.queries.statements, 'statement')} in ${plural(st.queries.files, 'file')}${queryConflicts(st) ? `, ${plural(queryConflicts(st), '[inferred] conflict')} where they name what the declarations lack` : ', naming nothing the declarations lack'}`)
      if (st.dialectFrom) out.push(`  dialect: ${this.dialectFrom(st.repo, st.dialectFrom)}`)
    }
    out.push(...this.dataItems(model), ...this.dataAccess(model), ...this.dataQueries(model), ...this.dataRedis(model))
    if (failed.length) out.push(`Extractor failures (${failed.length}), their facts are missing:`, ...failed.map((f) => `  ${f.extractor} on ${this.dloc({ repo: f.repo, path: f.key })}: ${f.error}`))
    out.push(...this.dataRefine(refine))
    return out.join('\n')
  }
  // ── what the refine files claim (data/check.mjs), re-checked now: refined, never extracted ──
  cite(s) { return s.repo ? `${this.dloc({ repo: s.repo, path: s.path, line: s.start })}${s.end && s.end !== s.start ? `-${s.end}` : ''}` : s.cite }
  claimLine(c) {
    const src = c.sources.length ? `  — ${c.sources.map((s) => this.cite(s)).join(' · ')}` : ''
    const note = c.notes.length ? ` (${c.notes.join('; ')})` : ''
    if (c.kind === 'equivalence') return `  equivalence  ${c.text}  refined: one logical table${c.group ? ` (${c.group})` : ''}, ${plural(c.conflicts, 'conflict')} across its declarations${src}`
    if (c.kind === 'store') return `  store  ${c.text}  refined (graph_data with the store lists them)`
    return `  ${c.kind}  ${c.text}  refined${note}${src}`
  }
  driftLine(d) { return `  ${d.file} ${d.at}${d.line ? ` (line ${d.line})` : ''}  ${d.kind}  ${d.text}: ${d.why.join('; ')}` }
  dataRefine(refine) {
    if (!refine) return []
    const out = []
    if (refine.files.length) {
      const holds = refine.claims.filter((c) => c.ok).length
      out.push(`Refined (${plural(refine.files.length, 'refine file')} beside the diagrams, re-checked now; refined, never extracted): ${plural(holds, 'claim')} hold${holds === 1 ? 's' : ''} · ${plural(refine.drift.length, 'drift')}`)
      for (const f of refine.files) {
        if (f.errors.length) { out.push(`  ${f.file}  does not validate (${plural(f.errors.length, 'error')}), not read:`, ...f.errors.slice(0, 20).map((e) => `    ${e}`)); continue }
        out.push(`  ${f.file}${f.title ? `  ${f.title}` : ''}  ${plural(f.claims.length, 'claim')}`)
        // a claim that fails is drift, listed apart and never as a fact; a store holds what it can
        for (const c of f.claims) if (c.ok || (c.kind === 'store' && !c.reasons.length)) out.push(this.claimLine(c))
      }
    }
    if (refine.drift.length) out.push(`Drift (${refine.drift.length}): claims the code no longer supports, never trusted (fix the refine file: /grimoire:data-model):`, ...refine.drift.map((d) => this.driftLine(d)))
    if (refine.gaps.length) {
      out.push(`Gaps (${refine.gaps.length}): datastores the code reaches through client imports, with no extractor and no refine entry (the map is not complete):`)
      for (const g of refine.gaps) out.push(`  ${g.label}  ${g.sources.join(', ')}  ${g.files.map((f) => this.dloc(f)).join(' · ')}${g.n > g.files.length ? ` and ${g.n - g.files.length} more` : ''}`)
    }
    return out
  }
  // the refined facts about one entity, and its drift
  refinedAbout(refine, id) {
    if (!refine) return []
    const about = (c) => [c.from, c.to, c.entity].includes(id) || (c.entities || []).includes(id) || (c.members || []).includes(id)
    const mine = refine.claims.filter((c) => c.kind !== 'store' && about(c))
    const ok = mine.filter((c) => c.ok), bad = refine.drift.filter((d) => mine.some((c) => !c.ok && c.file === d.file && c.at === d.at))
    return [...(ok.length ? [`Refined (${ok.length}), from the refine files, re-checked now (refined, never extracted):`, ...ok.map((c) => this.claimLine(c))] : []),
      ...(bad.length ? [`Drift (${bad.length}): refined claims about it the code no longer supports, never trusted:`, ...bad.map((d) => this.driftLine(d))] : [])]
  }
  // a store a refine file describes: its entities and fields with their citations, its drift apart
  refinedStore(s) {
    const out = [`${s.id}  ${s.storeKind}  refined: described by citation in ${s.file} (${s.at}), no extractor reads it${s.label ? `  ${s.label}` : ''}`]
    if (s.why) out.push(`  why: ${s.why}`)
    if (s.imports.length) out.push(`  reached through: ${s.imports.join(', ')}`)
    if (s.reasons.length) return [...out, `  Drift: ${s.reasons.join('; ')}: never trusted`].join('\n')
    for (const e of s.entities.filter((x) => x.ok)) {
      out.push(`  ${e.name}${e.kind ? `  ${e.kind}` : ''}  refined  — ${this.cite(e.source)}${e.note ? `  (${e.note})` : ''}`)
      for (const f of e.fields.filter((x) => x.ok)) out.push(`    ${f.name}${f.type ? `  ${f.type}` : ''}  — ${this.cite(f.source)}${f.note ? `  (${f.note})` : ''}`)
    }
    const bad = s.entities.flatMap((e) => [...(e.ok ? [] : [[e.name, e.source.why]]), ...e.fields.filter((f) => !f.ok).map((f) => [`${e.name}.${f.name}`, f.source.why])])
    if (bad.length) out.push(`Drift (${bad.length}): never trusted:`, ...bad.map(([n, why]) => `  ${n}  ${why}`))
    return out.join('\n')
  }
  // the logical tables declared in several places, and the item types code converts, bound or not
  dataItems(model) {
    const out = []
    if (model.itemsError) out.push(`Item shapes: ${model.itemsError}; the stores above are as declared`)
    const lg = model.logical || []
    if (lg.length) {
      out.push(`Logical tables (${lg.length}), one table declared in several places (the same name template, or an exact name a template matches on its literal parts; never by a guess, never by a bare name across repositories):`)
      for (const g of lg) out.push(`  ${g.name}  ${g.members.join(' + ')}  (${g.via})${g.conflicts.length ? `  [${plural(g.conflicts.length, 'conflict')} across them]` : ''}`)
    }
    const items = model.items || []
    if (!items.length) return out
    const bound = items.filter((it) => it.bound.length)
    out.push(`Item types (${items.length}), the types code converts to or from an item: ${bound.length} bound to a table, ${items.length - bound.length} unbound`)
    const by = new Map()
    for (const b of model.bindings || []) { if (!by.has(b.item)) by.set(b.item, []); by.get(b.item).push(b) }
    for (const repo of [...new Set(items.map((it) => it.repo))]) {
      for (const it of items.filter((x) => x.repo === repo)) {
        const bs = by.get(it.id) || []
        const what = !bs.length ? 'unbound: no table name or environment variable pairs with its conversions'
          : bs[0].confidence === 'ambiguous' ? `ambiguous: ${bs.map((b) => b.table).join(' | ')} (${bindingHow(bs[0])})`
          : `→ ${bs[0].table}  ${bs[0].confidence} (${bindingHow(bs[0])})`
        out.push(`  ${it.id}  ${what}  ${this.dloc(it)}`)
        for (const n of it.notes || []) out.push(`    note: ${n}`)
      }
    }
    if (model.unresolved?.length) out.push(`  (${plural(model.unresolved.length, 'conversion')} of a type with no single definition: ${[...new Set(model.unresolved.map((u) => u.type))].slice(0, 6).join(', ')})`)
    return out
  }
  // the access patterns (data/access.mjs), in one line: graph_data with an entity says the rest
  dataAccess(model) {
    if (model.accessError) return [`Access patterns: ${model.accessError}`]
    const a = model.access
    if (!a) return []
    const lost = a.sites.length - a.placed - (a.spread || 0)
    return [`Access patterns (inferred from key-value SDK calls; leads, never verdicts): ${plural(a.sites.length, 'call')} in ${plural(a.files, 'file')}, ${a.placed} reaching a table${a.spread ? `, ${a.spread} that could reach more than ${FANOUT} (counted on each, not listed)` : ''}${lost ? `, ${lost} no table found for` : ''}; ${plural(a.leads, 'index', 'indexes')} with no access found (graph_data with a table lists them)`]
  }
  // a key-value table's access: each index with the functions that query it, or a lead; the functions
  // reading and writing it, through the code graph's symbols. Each list keeps its first CAP functions.
  dataEntityAccess(model, e) {
    const a = e.access, sites = model.access?.sites || []
    if (!a) return []
    const sym = symbolAt(this.db)
    const fnLine = (f) => {
      const via = capList([...new Set(f.sites.map(siteHow))], LABELS, ' · ')
      const lines = f.sites.map((s) => s.line)
      return `${f.name}  ${f.ops.join(' · ')}${f.writes.length ? ` (writes ${capList(f.writes, 8, ', ')})` : ''}  ${this.dloc({ repo: f.repo, path: f.path, line: f.line })}  (${lines.length === 1 ? 'the call at line' : 'the calls at lines'} ${capList(lines, 5, ', ')}; ${via})${f.callers !== null ? ` · ${plural(f.callers, 'caller')}` : ''}${f.test ? '  (test code)' : ''}`
    }
    const more = (n, indent) => (n > CAP ? [`${indent}… and ${plural(n - CAP, 'more function')} (the first ${CAP} listed)`] : [])
    const out = ['Access (inferred from the key-value SDK calls of the indexed repositories; leads, never verdicts):']
    const fanned = (n) => `${plural(n, 'call')} name${n === 1 ? 's' : ''} an index of this name but could reach more than ${FANOUT} tables: counted, not attributed (not a lead)`
    for (const i of a.indexes) {
      const fns = byFunction(i.sites.map((k) => sites[k]), sym)
      if (!fns.length) { out.push(`  index ${i.name}  ${i.lead || fanned(i.spread)}`); continue }
      out.push(`  index ${i.name}  ${i.lead ? `${i.lead}; ` : ''}queried by ${plural(fns.length, 'function')}${i.spread ? `; and ${fanned(i.spread)}` : ''}:`)
      for (const f of fns.slice(0, CAP)) {
        const via = f.sites.find((s) => s.indexAt)?.indexAt
        out.push(`    ${fnLine(f)}${via ? `; its name from ${via.text} at ${this.dloc(via)}` : ''}`)
      }
      out.push(...more(fns.length, '    '))
    }
    if (!a.indexes.length) out.push('  no secondary index declared')
    const all = byFunction(a.sites.map((k) => sites[k]), sym)
    const reads = all.filter((f) => f.sites.some(isRead)).length, writes = all.filter((f) => f.sites.some(isWrite)).length, unknown = all.filter((f) => f.sites.some(isUnknown)).length
    out.push(all.length ? `Reads and writes (${plural(all.length, 'function')}: ${reads} reading, ${writes} writing${unknown ? `, ${unknown} of unknown kind` : ''}), each with what its calls do:` : 'Reads and writes: no key-value call found reaching this table')
    for (const f of all.slice(0, CAP)) out.push(`  ${fnLine(f)}`)
    out.push(...more(all.length, '  '))
    if (a.spread) out.push(`  + ${plural(a.spread, 'call')} that could reach this table among more than ${FANOUT}: counted, not listed`)
    if (a.note) out.push(`  note: ${a.note}`)
    return out
  }
  dialectFrom(repo, f) {
    const at = f.path ? this.dloc({ repo, path: f.path, line: f.line }) : ''
    return f.how === 'stated' ? `stated at ${at}` : f.how === 'sniffed' ? `sniffed: ${f.marker} at ${at}` : f.how === 'supabase' ? 'Supabase migrations are Postgres'
      : f.how === 'folder' ? `its folder's name: ${f.marker}`
      : f.how === 'client' ? `its client: ${f.source} at ${at}` : f.how === 'repository' ? `the repository's client: ${f.source} at ${at}` : f.how === 'hint' ? `a type naming it: ${f.marker} at ${at}` : 'set in grimoire.config.json (graph.data.migrations)'
  }
  // the SQL the code sends (data/queries.mjs), in one line: graph_data with a store or a table says the rest
  dataQueries(model) {
    const out = []
    if (model.queriesError) out.push(`Queries in code: ${model.queriesError}`)
    const q = model.queries
    const deduced = model.stores.filter((s) => s.inferred).length
    if (q && (q.files || q.statements || q.tests || deduced)) out.push(`Queries in code (inferred from the SQL the code sends; leads, never verdicts): ${plural(q.statements, 'statement')} in ${plural(q.files, 'file')}, ${plural(deduced, 'store')} deduced, ${plural(q.attached.length, 'store')} declared they attach to${q.tests ? `; ${plural(q.tests, 'call')} in test code not read` : ''}`)
    if (model.drizzleError) out.push(`Drizzle queries in code: ${model.drizzleError}`)
    const z = model.drizzle
    if (z) {
      const tables = new Set(model.stores.flatMap((s) => s.entities.filter((e) => e.queries?.sites?.some((k) => q.sites[k]?.call === 'drizzle')).map((e) => e.id))).size
      out.push(`Drizzle queries in code (inferred from the query builder's and the relational API's calls; leads, never verdicts): ${plural(z.placed, 'call')} in ${plural(z.files, 'file')} reaching ${plural(tables, 'table')}${z.unresolved ? `; ${plural(z.unresolved, 'table name')} no schema table resolves` : ''}${z.ambiguous ? `; ${plural(z.ambiguous, 'name')} several schemas declare (not attached)` : ''}${z.dynamic ? `; ${plural(z.dynamic, 'table')} code computes (not named)` : ''}${z.tests ? `; ${plural(z.tests, 'call')} in test code not read` : ''}`)
      for (const u of z.unresolvedAt.slice(0, 8)) out.push(`  unresolved: ${u.name ?? '?'}  ${this.dloc(u)}${u.fn ? ` in ${u.fn}` : ''}`)
      if (z.unresolvedAt.length > 8) out.push(`  … and ${plural(z.unresolvedAt.length - 8, 'more place')}`)
      for (const m of z.runtime) out.push(`  migrations applied at run time, no store found for them: ${m.call} at ${this.dloc(m)}${m.source ? ` (given ${m.source})` : ''}`)
    }
    return out
  }
  // the functions reading and writing a table through the SQL they send, through the code graph's symbols
  dataEntityQueries(model, e) {
    const all = (e.queries?.sites || []).map((k) => model.queries.sites[k]).filter(Boolean)
    if (!e.queries) return []
    const fns = sqlFunctions(all, symbolAt(this.db), e.id)
    const reads = fns.filter((f) => f.reads).length, writes = fns.filter((f) => f.writes).length
    const out = [fns.length ? `Reads and writes, from ${queriesFrom(fns)} (inferred; ${plural(fns.length, 'function')}: ${reads} reading, ${writes} writing):` : 'Reads and writes: no query in code reaches this table']
    for (const f of fns.slice(0, CAP)) { const more = fnDetail(f); out.push(`  ${f.name}  ${[f.reads ? 'reads' : null, f.writes ? 'writes' : null].filter(Boolean).join(' · ') || 'names it'} (${f.kinds.join(', ')})  ${this.dloc({ repo: f.repo, path: f.path, line: f.line })}  (${f.lines.length === 1 ? 'the call at line' : 'the calls at lines'} ${f.lines.join(', ')})${f.callers !== null ? ` · ${plural(f.callers, 'caller')}` : ''}${more ? ` · ${more}` : ''}`) }
    if (fns.length > CAP) out.push(`  … and ${plural(fns.length - CAP, 'more function')} (the first ${CAP} listed)`)
    return out
  }
  // a table deduced from the queries in code: what the code shows of it, and what stays unknown
  dataInferredEntity(model, st, e) {
    const cites = (x) => `${this.sources(st.repo, x.sources)}${x.more ? ` and ${plural(x.more, 'more statement')}` : ''}`
    const out = [`${e.id}  ${e.kind}  (${st.dialect || 'dialect unknown'}; deduced from the queries in code, not declared)`, `  seen at ${cites(e)} [inferred ${st.declarations[0].extractor}]`]
    out.push(`Columns seen in code (${e.fields.length}): type, nullability and default unknown${e.fields.some((f) => f.casts.length) ? ' (a cast is the only type the code states)' : ''}:`)
    for (const f of e.fields) out.push(`  ${f.name}  ${f.casts.length ? `cast to ${f.casts.map((c) => c.type).join(' | ')}` : 'type unknown'}  seen in ${f.seen.join(', ') || 'a statement'}${f.lookup ? `  used in lookups (${f.lookup.join(', ')})` : ''}  — ${cites(f)}`)
    if (e.keys.length) out.push(`Unique keys from ON CONFLICT (${e.keys.length}):`, ...e.keys.map((k) => `  unique (${k.parts.join(', ')})  — ${cites(k)}`))
    if (e.relations.length) out.push(`Relations inferred from a join (${e.relations.length}), never a foreign key:`, ...e.relations.map((r) => `  (${r.columns.join(', ')}) → ${r.to}(${r.toColumns.join(', ')})${r.direction === 'as written' ? '  (direction as written: neither side is an id)' : ''}  — ${cites(r)}`))
    if (e.lookups.length) out.push(`Lookup columns (${e.lookups.length}): used in lookups, a lead for an index, never one:`, ...e.lookups.map((l) => `  ${l.columns.join(', ')}  ${l.how.join(', ')}  — ${cites(l)}`))
    out.push(...this.dataEntityQueries(model, e), `Unknown: ${NOT_DECLARED.replace(/^not declared: /, '')}`, 'Conflicts: none (a deduced store compares with nothing)')
    return out.join('\n')
  }
  // ── a key-value cache's key space (data/redis.mjs) ──
  // what the list says under a key space: its clients, its instance, its database index, what stays unknown
  redisStoreHead(st) {
    const ks = st.keyspace, out = []
    if (ks.clients.length || ks.files) out.push(`  reached through: ${ks.clients.join(', ') || 'no client import read'}`)
    if (ks.instance) out.push(...this.redisInstance(ks))
    else if (ks.files) out.push(`  instance: none wired to it by the infrastructure or a Compose file: the key space of ${st.repo} alone (inferred)`)
    if (ks.ambiguous) for (const a of ks.ambiguous) out.push(`  instance: ${a.repo} reads a variable several instances are wired through (${a.instances.join(', ')}): not grouped`)
    if (ks.shared) for (const a of ks.shared) out.push(`  instance: ${a.instances.join(', ')} sets ${a.env}, which ${a.readers.join(', ')} all read, and names no repository: not grouped (no evidence ties one of them to it)`)
    const dbs = [...new Map(ks.dbs.filter((d) => d.db !== null).map((d) => [d.db, d])).values()]
    if (dbs.length) out.push(`  database: ${dbs.map((d) => `${d.db} (${d.how === 'url' ? 'a connection URL' : d.how === 'select' ? 'SELECT' : 'a client option'} at ${this.dloc({ repo: d.repo, path: d.path, line: d.line })})`).join(', ')}`)
    if (ks.files) out.push(`  not declared: ${ks.unknown.replace(/^deduced from the commands the code sends, not declared: /, '')}`)
    return out
  }
  redisInstance(ks) {
    const i = ks.instance
    const val = (v) => (v === null || v === undefined ? 'not stated' : typeof v === 'object' && v.expr ? `${v.expr} (unknown)` : String(v))
    const out = [`  instance: ${i.label || i.id}  ${i.kind}  engine ${val(i.engine)}${i.version ? ` ${val(i.version)}` : ''} · modules ${i.modules?.length ? `${i.modules.join(', ')}${i.modulesFrom ? ` (${i.modulesFrom})` : ''}` : 'none stated'} · maxmemory-policy ${val(i.eviction)} · persistence ${val(i.persistence)} · keyspace notifications ${val(i.notifications)} · databases ${val(i.databases)}  — ${this.dloc({ repo: i.repo, path: i.path, line: i.line })} [infra ${i.extractor}]`]
    for (const w of ks.wired || []) out.push(`    wired to ${w.repo} through ${w.env}${w.at ? ` (set at ${this.dloc({ repo: w.at.repo ?? i.repo, path: w.at.path, line: w.at.line })})` : ''}`)
    if (ks.evictionLead) out.push(`    ${ks.evictionLead}`)
    return out
  }
  // the key spaces in one line
  dataRedis(model) {
    if (model.redisError) return [`Key spaces in code: ${model.redisError}`]
    const r = model.redis
    if (!r) return []
    const spaces = model.stores.filter((s) => s.dialect === 'redis').length
    return [`Key spaces in code (inferred from the commands the code sends a key-value cache; leads, never verdicts): ${plural(r.commands, 'command')} in ${plural(r.files, 'file')}, ${plural(spaces, 'key space')}${r.dyn ? `; ${plural(r.dyn, 'key')} code builds wholly counted, never named` : ''}${r.tests ? `; ${plural(r.tests, 'call')} in test code not read` : ''}`]
  }
  redisFns(model, ids, entity) {
    const list = ids.map((k) => model.redis?.sites?.[k]).filter(Boolean)
    return redisFunctions(list, symbolAt(this.db), entity)
  }
  redisFnLines(fns, verb = null) {
    return fns.slice(0, CAP).map((f) => `  ${f.name}  ${verb || [f.reads ? 'reads' : null, f.writes ? 'writes' : null].filter(Boolean).join(' · ') || 'names it'} (${f.kinds.join(', ')})  ${this.dloc({ repo: f.repo, path: f.path, line: f.line })}  (${f.lines.length === 1 ? 'the call at line' : 'the calls at lines'} ${f.lines.join(', ')})${f.callers !== null ? ` · ${plural(f.callers, 'caller')}` : ''}`).concat(fns.length > CAP ? [`  … and ${plural(fns.length - CAP, 'more function')} (the first ${CAP} listed)`] : [])
  }
  redisStore(model, st) {
    const out = [`${st.id}  redis  ${storeSummary(st)}`, ...this.redisStoreHead(st)]
    const cites = (x) => `${this.sources(st.repo, x.sources)}${x.more ? ` and ${plural(x.more, 'more')}` : ''}`
    const ts = templatesOf(st)
    out.push(ts.length ? `Key templates (${ts.length}), each part code fills in a placeholder:` : 'Key templates: none read')
    for (const e of ts) {
      const fns = this.redisFns(model, e.redis.sites, e.id)
      const parts = [e.type || 'type unknown', e.fields.length ? `fields: ${e.fields.map((f) => f.name).join(', ')}` : null, e.ttl ? `lifetime ${ttlText(e.ttl)}` : e.lead ? 'no expiry found (lead)' : null, e.coveredBy.length ? `indexed by ${e.coveredBy.join(', ')}` : null, fns.length ? `${plural(fns.length, 'function')} (${fns.filter((f) => f.reads).length} reading, ${fns.filter((f) => f.writes).length} writing)` : null].filter(Boolean)
      out.push(`  ${e.name}  ${parts.join(' · ')}  ${cites(e)}${e.conflicts.length ? `  [${plural(e.conflicts.length, 'conflict')}]` : ''}`)
    }
    const ix = indexesOf(st)
    if (ix.length) out.push(`Search indexes (${ix.length}):`)
    for (const x of ix) out.push(`  ${shownName(x)}  ${x.declared ? `ON ${x.on}${x.prefixes.length ? ` PREFIX ${x.prefixes.join(' ')}` : ''} · ${plural(x.fields.length, 'field')}${x.assembled ? ' (assembled in code)' : ''} · covers ${x.covers.join(', ') || 'no template read'}` : 'its creation not read'} · ${x.lead ? 'no access found (lead)' : plural(x.queries.sites.length, 'query', 'queries')}  ${cites(x)}${x.conflicts.length ? `  [${plural(x.conflicts.length, 'conflict')}]` : ''}`)
    const ch = st.keyspace.channels
    if (ch.length) out.push(`Channels (${ch.length}):`)
    for (const c of ch) out.push(`  ${c.name}${c.pattern ? ' (pattern)' : ''}  ${plural(c.pub.length, 'publisher')} · ${plural(c.sub.length, 'subscriber')}${c.psub ? ` · matched by ${c.psub.join(', ')}` : ''}${c.repos.length > 1 ? ` · across ${c.repos.join(', ')}` : ''}  ${cites(c)}`)
    const sts = streamsOf(st)
    if (sts.length) out.push(`Streams (${sts.length}):`)
    for (const e of sts) out.push(`  ${e.name}  ${e.groups?.length ? `groups: ${e.groups.map((g) => `${g.name}${g.consumers.length ? ` (consumers ${g.consumers.join(', ')})` : ''}`).join('; ')}` : 'no consumer group read'}  ${cites(e)}`)
    return out.join('\n')
  }
  redisEntity(model, st, e) {
    const cites = (x) => `${this.sources(st.repo, x.sources)}${x.more ? ` and ${plural(x.more, 'more')}` : ''}`
    const ex = st.declarations[0]?.extractor || 'redis-commands'
    if (e.kind === 'channel') {
      const c = st.keyspace.channels.find((x) => x.name === e.label) || { pub: [], sub: [] }
      const pub = this.redisFns(model, c.pub, null), sub = this.redisFns(model, c.sub, null)
      return [`${e.id}  ${e.pattern ? 'channel pattern' : 'channel'}  (redis; from the commands in code, not declared)`, `  seen at ${cites(e)} [inferred ${ex}]`, `Publishers (${pub.length}):`, ...this.redisFnLines(pub, 'publishes'), `Subscribers (${sub.length}):`, ...this.redisFnLines(sub, 'subscribes')].join('\n')
    }
    if (e.kind === 'index') {
      const out = [`${e.id}  search index  (redis; ${e.declared ? `declared by code: a literal FT.CREATE at ${this.dloc({ repo: e.created.repo, path: e.created.path, line: e.created.line })}` : 'its creation not read: only queried'})`, `  seen at ${cites(e)} [${e.declared ? 'code' : 'inferred'} ${ex}]`]
      if (e.declared) out.push(`  ON ${e.on} · ${e.prefixes.length ? `PREFIX ${e.prefixes.join(' ')}` : 'no PREFIX (every key of its type)'}${e.filter ? ' · a FILTER (its expression not kept)' : ''} · covers ${e.covers.join(', ') || 'no template read'}${e.aliases ? ` · aliases ${e.aliases.join(', ')}` : ''}`)
      out.push(`Schema (${e.fields.length})${e.declared ? ':' : ': not read'}`, ...e.fields.map((f) => `  ${f.name}${f.as ? ` AS ${f.as}` : ''}  ${f.type.raw || 'type code builds'}${f.opts.length ? `  ${f.opts.join(' ')}` : ''}  — ${cites(f)}`))
      if (e.assembled) out.push(`  … ${ASSEMBLED}`)
      if (e.past) out.push(`  … and ${plural(e.past, 'more field')} (the first ${e.fields.length} kept)`)
      const fns = this.redisFns(model, e.queries.sites, e.id)
      out.push(fns.length ? `Queries (${plural(fns.length, 'function')}, from the commands the code sends: inferred):` : `Queries: ${NO_QUERY}`, ...this.redisFnLines(fns, 'queries'))
      out.push(e.conflicts.length ? `Conflicts (${e.conflicts.length}): two FT.CREATE of this name disagree; each side is kept` : 'Conflicts: none', ...e.conflicts.flatMap((c) => c.values.map((v) => `  ${v.value} — ${cites(v)}`)))
      return out.join('\n')
    }
    const out = [`${e.id}  key template  (redis; ${st.keyspace.instance ? `instance ${st.keyspace.instance.label || st.keyspace.instance.id}` : 'inferred'} from the commands in code, not declared)`, `  seen at ${cites(e)} [inferred ${ex}]`]
    if (e.names.length > 1) out.push(`  also written as: ${e.names.filter((n) => n !== e.name).join(', ')}`)
    out.push(`Type: ${e.types.length ? e.types.map((t) => `${t.type} — ${cites(t)}`).join(' | ') : 'unknown (only key commands: DEL, EXPIRE, EXISTS …)'}`)
    if (e.fields.length) out.push(`Fields (${e.fields.length}), names the code writes literally:`, ...e.fields.map((f) => `  ${f.name}  ${f.how === 'path' ? 'JSON path' : f.how === 'stream' ? 'stream entry field' : 'hash field'}  — ${cites(f)}`))
    out.push(e.ttl ? `Lifetime: ${ttlText(e.ttl)} — ${cites(e.ttl)}` : e.lead ? `Lifetime: ${e.lead}` : 'Lifetime: none set (only read in the indexed code)')
    if (e.coveredBy.length) out.push(`Indexed by: ${e.coveredBy.join(', ')}`)
    if (e.globs.length) out.push(`Read by globs: ${e.globs.join(', ')}`)
    if (e.groups?.length) out.push(`Consumer groups (${e.groups.length}):`, ...e.groups.map((g) => `  ${g.name}${g.created ? ' (created in code)' : ''}${g.consumers.length ? `  consumers: ${g.consumers.join(', ')}` : ''}  — ${cites(g)}`))
    const fns = this.redisFns(model, e.redis.sites, e.id)
    out.push(fns.length ? `Reads and writes, from the commands the code sends (inferred; ${plural(fns.length, 'function')}: ${fns.filter((f) => f.reads).length} reading, ${fns.filter((f) => f.writes).length} writing):` : 'Reads and writes: none read', ...this.redisFnLines(fns))
    out.push(e.conflicts.length ? `Conflicts (${e.conflicts.length}): the commands disagree on its type (WRONGTYPE at run time); each side is kept` : 'Conflicts: none', ...e.conflicts.map((c) => `  ${c.attr}: ${c.values.map((v) => `${v.value} — ${cites(v)}`).join(' | ')}`))
    return out.join('\n')
  }
  sources(repo, list) { return list.map((s) => this.dloc({ repo: s.repo ?? repo, path: s.path, line: s.line })).join(' · ') }
  findStore(model, spec) {
    const hits = model.stores.filter((s) => s.id === spec || s.name === spec)
    return hits.length ? hits : model.stores.filter((s) => s.id.toLowerCase() === spec.toLowerCase() || s.name.toLowerCase() === spec.toLowerCase())
  }
  dataStore(model, spec, refine = null) {
    const hits = this.findStore(model, spec)
    const described = !hits.length && refine ? refine.stores.filter((s) => s.id === spec || s.name === spec) : []
    if (described.length === 1) return this.refinedStore(described[0])
    if (!hits.length) return `No data store "${spec}". Stores: ${[...model.stores.map((s) => s.id), ...(refine ? refine.stores.map((s) => `${s.id} (refined)`) : [])].join(', ') || 'none'}.`
    if (hits.length > 1) return `"${spec}" names ${hits.length} stores; give one as repo:folder: ${hits.map((s) => s.id).join(', ')}`
    const [st] = hits
    if (st.dialect === 'redis') return [this.redisStore(model, st), ...this.linkLines(model, refine, st)].join('\n')
    const out = [`${st.id}  ${st.dialect || 'dialect unknown'}  ${storeSummary(st)}`]
    const kv = st.dialect === 'dynamodb'
    if (st.inferred) {
      // deduced from the queries in code: what each table shows, never what it declares
      out.push(`  ${NOT_DECLARED}`)
      for (const e of st.entities) {
        const parts = [plural(e.fields.length, 'column') + ' seen', ...e.keys.map((k) => `unique (${k.parts.join(', ')})`), e.relations.length ? `joins → ${[...new Set(e.relations.map((r) => r.to))].join(', ')}` : null, e.lookups.length ? plural(e.lookups.length, 'lookup column') : null].filter(Boolean)
        out.push(`  ${e.name}  ${e.kind}  ${parts.join(' · ')}  ${this.sources(st.repo, e.sources)}${e.more ? ` and ${plural(e.more, 'more statement')}` : ''}`)
      }
      out.push(...this.linkLines(model, refine, st)) // what the page draws on it, leads included
      return out.join('\n')
    }
    if (st.queries) for (const c of st.queries.conflicts) out.push(`  [inferred] ${c.label}  named in code, absent from the declarations  — ${this.sources(st.repo, c.values[0].sources)}`)
    for (const e of st.entities) {
      const pk = e.keys.find((k) => k.role === 'primary')
      const conflicts = elementsOf(e).reduce((a, [, x]) => a + x.conflicts.length, 0)
      const count = (kind) => e.indexes.filter((i) => i.kind === kind).length
      const itemOnly = e.fields.filter((f) => f.item && f.sources.every((s) => s.kind === 'code')).length
      const parts = kv ? [plural(e.fields.length - itemOnly, 'attribute'), itemOnly ? plural(itemOnly, 'item field') : null, ...e.keys.map(kvKeyText), count('gsi') ? plural(count('gsi'), 'GSI') : null, count('lsi') ? plural(count('lsi'), 'LSI') : null, kvTableText(e)].filter(Boolean)
        : [`${e.fields.length} field${e.fields.length === 1 ? '' : 's'}`, pk ? `primary (${pk.parts.join(', ')})` : e.kind === 'table' ? 'no primary key' : null, e.indexes.length ? `${e.indexes.length} index${e.indexes.length === 1 ? '' : 'es'}` : null, e.relations.some((r) => !isClient(r)) ? `foreign keys → ${[...new Set(e.relations.filter((r) => !isClient(r)).map((r) => r.to))].join(', ')}` : null, e.relations.some(isClient) ? `relations → ${[...new Set(e.relations.filter(isClient).map((r) => r.to))].join(', ')} (enforced by the client)` : null, e.bookkeeping ? "a migration tool's own record (not compared)" : null].filter(Boolean)
      const items = (e.bound || []).map((b) => `${b.type} (${b.confidence})`)
      out.push(`  ${e.name}  ${e.kind}  ${parts.join(' · ')}  ${this.sources(st.repo, e.sources)}${conflicts ? `  [${conflicts} conflict${conflicts === 1 ? '' : 's'}]` : ''}${items.length ? `  items: ${items.join(', ')}` : ''}${e.logical ? `  [one table with ${e.logical.members.filter((m) => m !== e.id).join(', ')}]` : ''}`)
      // the classes a code model maps to the table (an ORM's entity or model), each at its line
      if (!kv) for (const s of e.sources.filter((x) => x.kind === 'code' && x.as)) out.push(`    ${s.as}  ${this.dloc({ repo: s.repo ?? st.repo, path: s.path, line: s.line })}`)
    }
    // the enums a code model declares
    for (const en of st.enums || []) out.push(`  enum ${en.name}  ${en.values.join(' | ')}  ${this.sources(st.repo, en.sources)}`)
    out.push(...this.linkLines(model, refine, st))
    return out.join('\n')
  }
  // ── the links no key states (data/links.mjs): name leads, their rivals, and the links to other
  // stores (leads, refined relations, lineage), for a store or one of its entities ──
  linkLines(model, refine, st, e = null) {
    const L = modelLinks(model, refine ? refine.claims : []).get(st.id)
    if (!L) return []
    const mine = (x) => !e || x.from === e.name || x.to === e.name
    const refinedHere = (L.refined || []).filter(mine)
    const leads = L.leads.filter(mine), rivals = L.rivals.filter((x) => !e || x.from === e.name), stubs = L.stubs.filter((x) => !e || x.from === e.name)
    const out = []
    const col = (c) => (c === null || c === undefined ? '' : `(${c})`)
    // each list capped, the rest counted: a store with thousands of id-like columns stays readable
    const LINKS_SHOWN = 60
    const cap = (xs) => xs.slice(0, LINKS_SHOWN)
    const more = (xs) => (xs.length > LINKS_SHOWN ? [`  … ${xs.length - LINKS_SHOWN} more`] : [])
    if (leads.length) out.push(`Leads (${leads.length}), from a name ending in id: ${LEAD_SAYS}`, ...cap(leads).map((x) => `  ${x.from}${col(x.column)} → ${x.to}${col(x.toColumn)}  lead: "${x.column}" names ${x.stem}${x.sort ? `; ${lackText(x.sort)}` : ''}`), ...more(leads))
    if (refinedHere.length) out.push(`Refined on another declaration of the same logical table (${refinedHere.length}):`, ...cap(refinedHere).map((x) => `  ${x.from}(${x.columns.join(', ')}) → ${x.to}(${x.toColumns.join(', ')})  refined${x.why ? `: ${x.why}` : ''}`), ...more(refinedHere))
    if (rivals.length) out.push(`Ambiguous names (${rivals.length}): several tables share the stem, so no lead`, ...cap(rivals).map((x) => `  ${x.from}${col(x.column)} → ${x.targets.join(' | ')}  (stem ${x.stem})`), ...more(rivals))
    if (stubs.length) out.push(`Links to other stores (${stubs.length}):`, ...cap(stubs).map((x) => `  ${x.from}${col(x.column)} ${x.dir === 'out' ? '→' : '←'} ${x.store}/${x.entity}${col(x.toColumn)}  ${x.kind === 'lead' ? `lead: "${x.dir === 'out' ? x.column : x.toColumn}" names ${x.stem}${x.sort ? `; ${lackText(x.sort)}` : ''}` : x.kind === 'lineage' ? `mirrors · refined${x.why ? `: ${x.why}` : ''}` : `refined${x.why ? `: ${x.why}` : ''}`}`), ...more(stubs))
    return out
  }
  dataEntity(model, spec, refine = null) {
    const all = model.stores.flatMap((st) => st.entities.map((e) => [st, e]))
    const match = (fold) => all.filter(([, e]) => { const id = fold(e.id), s = fold(spec); return id === s || id.endsWith(`:${s}`) || id.endsWith(`/${s}`) })
    let hits = match((x) => x)
    if (!hits.length) hits = match((x) => x.toLowerCase())
    // a key template by its form, whatever its placeholders are named (`user:{id}` finds `user:{user_id}`)
    if (!hits.length) { const k = formOf(spec); hits = all.filter(([st, e]) => st.dialect === 'redis' && e.k && (e.k === k || `${st.id}/${e.k}` === k)) }
    if (!hits.length && refine) {
      // an entity of a store a refine file describes
      const ents = refine.stores.filter((s) => !s.reasons.length).flatMap((s) => s.entities.filter((e) => e.ok).map((e) => [s, e]))
      const got = ents.filter(([s, e]) => `${s.id}/${e.name}` === spec || `${s.id}/${e.name}`.endsWith(`/${spec}`))
      if (got.length === 1) {
        const [[s, e]] = got
        const fields = e.fields.filter((f) => f.ok)
        return [`${s.id}/${e.name}  ${e.kind || 'entity'}  (${s.storeKind}; refined: described by citation in ${s.file}, no extractor reads it)`, `  described at ${this.cite(e.source)} [refined]`, ...(e.note ? [`  ${e.note}`] : []),
          `Fields (${fields.length}), each at the line that shows it:`, ...fields.map((f) => `  ${f.name}${f.type ? `  ${f.type}` : ''}  — ${this.cite(f.source)}`),
          ...this.refinedAbout(refine, `${s.id}/${e.name}`)].join('\n')
      }
    }
    if (!hits.length) return `No entity "${spec}" in the data model. Try graph_data with no argument for the stores, or with a store for its entities.`
    if (hits.length > 1) return `"${spec}" names ${hits.length} entities; give store/entity or repo:store/entity: ${hits.map(([, e]) => e.id).join(', ')}`
    const [[st, e]] = hits
    if (st.inferred) return [this.dataInferredEntity(model, st, e), ...this.linkLines(model, refine, st, e), ...this.refinedAbout(refine, e.id)].join('\n')
    if (st.dialect === 'redis') return [this.redisEntity(model, st, e), ...this.linkLines(model, refine, st, e), ...this.refinedAbout(refine, e.id)].join('\n')
    const kv = st.dialect === 'dynamodb'
    const out = [`${e.id}  ${e.kind}  (${st.dialect || 'dialect unknown'})`, `  declared at ${e.sources.map((s) => `${this.dloc({ repo: st.repo, path: s.path, line: s.line })} [${s.kind} ${s.extractor}${s.as ? `, ${s.as}` : ''}]`).join(' · ')}`]
    if (kv) out.push(`  ${kvTableText(e)}`)
    if (e.nameTemplate) out.push(`  name template ${e.nameTemplate}: a part of the name is unknown (each {…}), never guessed`)
    if (e.logicalNote) out.push(`  ${e.logicalNote}`)
    if (e.unused) out.push(`  ${e.unused}`)
    const section = (title, list, line, src = (x) => x.sources) => { if (list.length) out.push(`${title} (${list.length}):`, ...list.map((x) => `  ${line(x)}  — ${this.sources(st.repo, src(x))}`)) }
    // a key-value table's attributes: what its declarations type (the item's fields are listed apart)
    const declared = (f) => f.sources.filter((s) => s.kind !== 'code')
    if (kv) section('Attributes', e.fields.filter((f) => declared(f).length), (f) => `${f.name}  ${f.type.raw}${f.nullable ? '' : '  a key of the table'}`, declared)
    else section('Fields', e.fields, (f) => `${f.name}  ${f.type.raw}  ${f.nullable ? 'null' : 'not null'}${f.default !== null ? `  default ${f.default}` : ''}${f.generated ? `  generated ${f.generated}` : ''}${f.computed ? `  computed ${f.computed}` : ''}${f.enum ? `  enum${f.enum.name ? ` ${f.enum.name}` : ''} (${f.enum.values.join(' | ')})` : ''}${f.unstated ? `  (${f.unstated.join(', ')} as written, not compared)` : ''}`)
    section('Keys', e.keys, (k) => (kv ? kvKeyText(k) : `${k.role} (${k.parts.join(', ')})`))
    section('Indexes', e.indexes, (i) => (kvIndex(i) ? `${i.name}  ${kvIndexText(i)}` : `${i.name}${i.unique ? ' unique' : ''} (${i.columns.join(', ')})${i.partial ? ' partial' : ''}${i.implicit ? ' (built for a foreign key)' : ''}`))
    section('Foreign keys', e.relations.filter((r) => !isClient(r)), (r) => `(${r.columns.join(', ')}) → ${r.to}(${r.toColumns.join(', ')})  on delete ${r.onDelete} · on update ${r.onUpdate}`)
    // a relation the schema declares and its client enforces: no foreign key in the database
    section(`Relations ${CLIENT_SAYS}`, e.relations.filter(isClient), (r) => `(${r.columns.join(', ')}) → ${r.to}(${r.toColumns.join(', ')})  ${r.onDelete === null && r.onUpdate === null ? 'no action stated (the query API\'s relation: the client joins through it, nothing enforces it)' : `on delete ${r.onDelete} · on update ${r.onUpdate} (as the client emulates them)`}`)
    if (kv) {
      const item = e.fields.filter((f) => f.item)
      const types = [...new Set(item.flatMap((f) => f.item.map((i) => i.type)))]
      const keyRole = new Map(e.keys.filter((k) => k.role !== 'ttl').flatMap((k) => k.parts.map((p) => [p, k.role])))
      const said = (i) => `${i.raw || i.kind}${i.nullable ? ', nullable' : ''}${i.default ? `, default ${i.default}` : ''}${i.values && !/^['"]/.test(i.raw || '') ? ` (${i.values.join(' | ')})` : ''}`
      if (item.length) out.push(`Item (${plural(item.length, 'field')}, as ${types.join(' and ')} ${types.length === 1 ? 'stores it' : 'store them'}; nested by dotted path):`, ...item.map((f) => {
        const depth = f.name.split('.').length - 1
        const as = f.item.length === 1 ? said(f.item[0]) : f.item.map((i) => `${i.type}: ${said(i)}`).join(' · ')
        return `  ${'  '.repeat(depth)}${f.name}  ${as}${keyRole.has(f.name) ? `  [${keyRole.get(f.name)} key]` : ''}  — ${this.sources(st.repo, f.sources.filter((s) => s.kind === 'code'))}`
      }))
      const bound = e.bound || []
      if (bound.length) {
        out.push(`Bound item types (${bound.length}): how code pairs each with this table (below convention, a lead: its rivals listed)`)
        for (const b of bound) {
          out.push(`  ${b.type}  ${b.confidence}  ${bindingHow(b)}${b.sites > 1 ? `, ${b.sites} sites` : ''}  ${this.dloc(b)}`)
          for (const x of b.evidence) out.push(`    ${x.what}  ${x.text}  ${this.dloc(x)}${x.test ? '  (test code)' : ''}`)
          if (b.rivals.length) out.push(`    rivals: ${b.rivals.map((r) => `${r.table} (${r.confidence}, ${bindingHow(r)})`).join(' · ')}`)
        }
      } else if (model.items?.length) out.push('Bound item types: none (no code converting a type names this table)')
      out.push(...this.dataEntityAccess(model, e))
    }
    // the SQL the code sends, attached to this declared table (data/queries.mjs, inferred)
    if (!kv) out.push(...this.dataEntityQueries(model, e))
    const shown = (attr, v) => (kv ? changeVal(attr, v) : v)
    // the declarations' conflicts, then what a call writes that the bound item does not state, and what
    // the queries in code name that the declarations lack (both inferred, never overriding them)
    const qcf = e.queries?.conflicts || []
    const conflicts = [...elementsOf(e).map(([label, x]) => [label, x.conflicts]), ...(e.access?.conflicts || []).map((c) => [c.label, [c]]), ...qcf.map((c) => [`[inferred] ${c.label}`, [c]])]
      .flatMap(([label, list]) => list.map((c) => `  ${label}  ${c.attr}: ${c.values.map((v) => `${shown(c.attr, v.value)} — ${v.sources.map((s) => `${this.dloc({ repo: s.repo ?? st.repo, path: s.path, line: s.line })} [${s.kind}]`).join(' · ')}${v.more ? ` and ${plural(v.more, 'more')}` : ''}`).join(' | ')}`))
    const moreCf = (e.access?.moreConflicts || 0) + (e.queries?.more || 0)
    const drift = elementsOf(e).some(([, x]) => x.conflicts.some(schemaDrift))
    const why = [e.access?.conflicts.length ? 'a call writes an attribute the bound item does not state' : null, qcf.length ? 'the queries in code name a column the declarations lack' : null].filter(Boolean)
    const moreAcc = e.access?.moreConflicts || 0, moreQ = e.queries?.more || 0
    // (the queries' coverage of the store said where their conflicts are: how they attach, how many of the tables they name it declares)
    const attachedAs = qcf.length && st.queries ? `; they attach as ${st.queries.why}` : ''
    out.push(conflicts.length ? `Conflicts (${conflicts.length + moreCf}): the declarations disagree${why.length ? `, or ${why.join(', or ')} (inferred, never overriding ${why.length === 1 && !qcf.length ? 'it' : 'them'}${attachedAs})` : ''}; each side is kept` : 'Conflicts: none', ...(drift ? [`  (${SCHEMA_DRIFT})`] : []), ...conflicts,
      ...(moreAcc ? [`  … and ${moreAcc} more written attribute${moreAcc === 1 ? '' : 's'} the item does not state (the first ${CAP} listed)`] : []), ...(moreQ ? [`  … and ${plural(moreQ, 'more column')} only the queries in code name (the first ${CAP} listed)`] : []))
    if (kv && e.logical) {
      const g = e.logical
      out.push(`One logical table: ${g.members.join(' + ')} (${g.via}); their differences are conflicts`)
      if (g.conflicts.length) out.push(`Conflicts across them (${g.conflicts.length}): each declaration kept`, ...g.conflicts.map((c) => `  ${c.label}  ${c.attr}: ${c.values.map((v) => `${changeVal(c.attr, v.value)} — ${v.sources.map((s) => `${this.dloc(s)} [${s.kind}]`).join(' · ')}`).join(' | ')}`))
      else out.push('Conflicts across them: none')
    }
    out.push(...this.linkLines(model, refine, st, e), ...this.refinedAbout(refine, e.id))
    return out.join('\n')
  }

  // ── the data model against a base (data/base.mjs reads the base, data/diff.mjs compares) ──
  // The branch side is the index (the working tree, uncommitted edits included), limited to the
  // repositories the base resolved in.
  // opts.equivalences: the refine files' (data/check.mjs), applied to the base's model too, so a diff
  // compares the code and never what a refine file groups
  currentModel(repos, opts = {}) {
    const list = [...repos]
    return reconcile(this.q(`SELECT repo, extractor, facts FROM data_facts WHERE facts IS NOT NULL AND repo IN (${list.map(() => '?').join(',')}) ORDER BY repo, key, extractor`, ...list).map((r) => ({ repo: r.repo, extractor: r.extractor, facts: JSON.parse(r.facts) })), { roots: [...this.roots].map(([name, root]) => ({ name, rel: root || '.' })), ...opts })
  }
  changes(base, at, opts = {}) {
    const d = clean(diffModels(at.model, this.currentModel(base.repos.map((r) => r.name), opts)))
    const k = d.counts
    const out = [`Data model against ${baseText(base)}: ${d.stores.length ? `${plural(k.stores, 'store')} changed · ${k.added} added · ${k.removed} removed · ${k.modified} modified · ${plural(k.renames, 'possible rename')}` : 'no change.'}`]
    for (const s of d.stores) {
      out.push(`${s.id}  ${s.dialect || 'dialect unknown'}  ${s.change === 'added' ? 'added (absent at the base)' : s.change === 'removed' ? 'removed (absent from the branch)' : 'modified'}`)
      for (const a of s.attrs) out.push(`  ~ ${a.attr}: ${changeVal(a.attr, a.before)} → ${changeVal(a.attr, a.after)}`)
      for (const c of s.changes) {
        const was = c.before && `was ${this.sources(s.repo, c.before.sources)}`, now = c.after && this.sources(s.repo, c.after.sources)
        if (c.change === 'added') out.push(`  + ${describe(c, c.after, s.dialect)}  — ${now}`)
        else if (c.change === 'removed') out.push(`  - ${describe(c, c.before, s.dialect)}  — ${was}`)
        else out.push(`  ~ ${describe(c, c.after, s.dialect)}  ${c.attrs.map((a) => `${a.attr}${a.in ? ` in ${this.dloc({ repo: s.repo, path: a.in })}` : ''}: ${changeVal(a.attr, a.before, (p) => this.dloc({ repo: s.repo, path: p }))} → ${changeVal(a.attr, a.after, (p) => this.dloc({ repo: s.repo, path: p }))}`).join('; ')}  — ${was}; now ${now}`)
      }
      for (const r of s.renames) out.push(`  ${renameText(s, r)}`)
    }
    for (const x of base.skipped) out.push(`Not compared: ${x.name} (${x.why}).`)
    // (each failure on a line, the first FAILED_SHOWN of them: a base whose code could not be read at all fails file by file)
    if (at.failed.length) out.push(`At the base, extractor failures (${at.failed.length}), their facts are missing from the comparison:`, ...at.failed.slice(0, FAILED_SHOWN).map((f) => `  ${f.extractor} on ${this.dloc({ repo: f.repo, path: f.key })}: ${f.error}`), ...(at.failed.length > FAILED_SHOWN ? [`  … and ${at.failed.length - FAILED_SHOWN} more`] : []))
    return out.join('\n')
  }

  // ── the refine files re-checked on this branch (graph_changes): refined claims, what drifts ──
  refinedChanges(project, refines) {
    if (!refines.length) return ''
    const r = clean(refineCheck(this.factRows(), refines, { roots: docRoots(project), imports: this.prodImports() }).refine)
    const holds = r.claims.filter((c) => c.ok).length, bad = r.files.filter((f) => f.errors.length)
    const out = [`Refined (${plural(r.files.length, 'refine file')} beside the diagrams), re-checked on this branch: ${plural(holds, 'claim')} hold${holds === 1 ? 's' : ''} · ${plural(r.drift.length, 'drift')}${bad.length ? ` · ${plural(bad.length, 'file')} not validating` : ''} (refined, never extracted)`]
    for (const f of bad) out.push(`  ${f.file}  does not validate: ${f.errors.slice(0, 3).join('; ')}`)
    if (r.drift.length) out.push('  What a claim cites changed: update the refine file in the same pull request (/grimoire:data-model).', ...r.drift.map((d) => this.driftLine(d)))
    return `\n\n${out.join('\n')}`
  }

  // ── a design's delta against the code (data/delta.mjs): each change's state, then the unplanned ──
  // against: { base, at } when a base resolved (the branch's diff gives the unplanned changes), else
  // { why }. The model is the index's, every repository (or `repo`).
  delta(file, against, repo = null, opts = {}) {
    const { delta, errors } = parseDelta(file.text)
    if (errors.length) return [`Delta ${file.shown} does not validate (${plural(errors.length, 'problem')}):`, ...errors.map((e) => `  ${e}`)].join('\n')
    const names = this.q('SELECT name FROM repos ORDER BY name').map((r) => r.name).filter((n) => !repo || n === repo)
    const model = this.currentModel(names, opts)
    const base = against.base ? against.at.model : null
    const diff = against.base ? diffModels(base, this.currentModel(against.base.repos.map((r) => r.name).filter((n) => !repo || n === repo), opts)) : null
    const s = clean(deltaStates({ ...delta, data: delta.data.filter((c) => !repo || parseTarget(c.target).repo === repo) }, model, { base, diff }))
    const ackText = (r) => (r.ack === 'acked' ? `acknowledged by ${r.change.ack.by} at ${r.change.ack.at}` : r.ack === 'stale' ? `stale: acknowledged by ${r.change.ack.by} at ${r.change.ack.at}, edited since` : 'not acknowledged')
    const out = [`Delta ${file.shown} (the design: ${clean(delta.spec)}), against the model${against.base ? ` and the branch against ${baseText(against.base)}` : ` (no base: ${against.why}; unplanned changes not listed)`}: ${plural(s.changes.length, 'data change')}`]
    for (const r of s.changes) {
      out.push(`  ${STATE_TEXT[r.state]}  ${r.id}  ${changeText(r.change)}${r.el && r.state !== 'pending' && r.el.sources ? `  — ${this.sources(r.st.repo, r.el.sources)}` : ''}`)
      if (r.diffs.length) out.push(`    planned → built: ${r.diffs.map((x) => diffText(x, (p) => this.dloc({ repo: r.st.repo, path: p }))).join('; ')}`)
      if (r.proposed.length) out.push(`    proposed: ${r.proposed.map((x) => diffText(x, (p) => this.dloc({ repo: r.st.repo, path: p }))).join('; ')}`)
      if (r.warn) out.push(`    ⚠ ${r.warn}`)
      out.push(`    why: ${r.change.why}${r.change.slice !== undefined ? ` · slice ${r.change.slice}` : ''}${r.change.origin === 'unplanned' ? ' · unplanned, kept by the implementer' : ''} · ${ackText(r)}`)
    }
    if (against.base) {
      out.push(s.unplanned.length ? `Unplanned (${s.unplanned.length}): in the branch, in no change of the delta` : 'Unplanned: none, every change of the branch is in the delta')
      for (const { st, c, target, on } of s.unplanned) {
        const was = c.before && `was ${this.sources(st.repo, c.before.sources)}`, now = c.after && this.sources(st.repo, c.after.sources)
        if (c.change === 'added') out.push(`  + ${target}  ${describe(c, c.after, st.dialect)}  — ${now}${on ? `  (on the table ${on} adds, beyond what it states)` : ''}`)
        else if (c.change === 'removed') out.push(`  - ${target}  ${describe(c, c.before, st.dialect)}  — ${was}`)
        else out.push(`  ~ ${target}  ${c.attrs.map((a) => `${a.attr}${a.in ? ` in ${this.dloc({ repo: st.repo, path: a.in })}` : ''}: ${changeVal(a.attr, a.before, (p) => this.dloc({ repo: st.repo, path: p }))} → ${changeVal(a.attr, a.after, (p) => this.dloc({ repo: st.repo, path: p }))}`).join('; ')}  — ${was}; now ${now}`)
      }
      for (const x of against.base.skipped) out.push(`Not compared: ${x.name} (${x.why}).`)
    }
    const k = s.counts
    out.push(`Summary: ${k['planned-built']} planned and built · ${k.pending} pending · ${k['built-differently']} built differently${against.base ? ` · ${k.unplanned} unplanned` : ''} · ${k.acked} acknowledged · ${k.stale} stale · ${k.unacked} not acknowledged`)
    return out.join('\n')
  }

  path({ from, to, repo, depth = 6, strict = false }) {
    const a = this.targets(from, { repo }), b = this.targets(to, { repo })
    if (a.error) return a.error
    if (b.error) return b.error
    const goal = new Set(b.hits.map((h) => h.id))
    const reached = this.walk(a.hits.map((h) => h.id), ['CALLS'], 'out', Math.min(Number(depth) || 6, 10), !!strict)
    const hit = [...goal].find((g) => reached.has(g))
    if (!hit) return `No call path from ${from} to ${to} within depth ${depth} in the index (it may go through dynamic dispatch, callbacks or another repository).`
    const chain = []
    for (let id = hit; id !== null; id = reached.get(id).via) chain.unshift([this.node(id), reached.get(id)])
    return [`Call path ${from} → ${to} (${chain.length - 1} hops):`, ...chain.map(([n, i], k) => `  ${k}. ${this.row(n, i.conf ? `[${i.conf}]` : '')}`)].join('\n')
  }
}

// A read-only SELECT against the schema (see store.mjs), for questions the commands do not cover.
export function sql(db, statement, limit = 200) {
  const s = String(statement || '').trim().replace(/;+\s*$/, '')
  if (!/^(select|with)\b/i.test(s) || /;/.test(s)) return 'Only a single SELECT (or WITH … SELECT) statement is allowed.'
  const rows = db.prepare(s).all()
  if (!rows.length) return '(no rows)'
  const cols = Object.keys(rows[0])
  return [cols.join('\t'), ...rows.slice(0, limit).map((r) => cols.map((c) => r[c]).join('\t')), ...(rows.length > limit ? [`… ${rows.length - limit} more rows`] : [])].join('\n')
}
