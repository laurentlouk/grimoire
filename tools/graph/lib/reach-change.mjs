// grimoire graph · the reach a design recorded against what the branch changed. roast's closing sweep
// (skills/roast, "Sweep what the design reaches") reads every hit of the graph on what the design
// changes and records each one in the delta's `reach` list: what a slice changes, what was read and
// stays as it is, what is out of scope. Once the code is built, graph_changes --delta compares that
// list with the branch, so code the design never looked at cannot change unnoticed: the same before
// and after the data model (data/delta.mjs), the architecture (arch-change.mjs) and the user flows
// (flows-change.mjs) already have.
//
// An entry: { id, target, disposition: change | unaffected | out-of-scope, why, guarantee?, slice?,
// origin: planned | unplanned, ack? }. Its target names what the graph names, the path as its answers
// print it (the repository's folder first in a project of several):
//   def:<path>#<qualified name>    a definition          def:api/src/session.ts#Session.refresh
//   file:<path>                    a file, code or not   file:api/config/default.yml
// A route or a configuration key the sweep found is recorded as the definition or the file that holds
// it: those are what a diff changes.
//
// `guarantee`, optional: on a path the design gives a new caller, what the old caller's flow
// guarantees that the path never checks (roast, "A new caller reaches the path it calls"). One entry
// per guarantee. It is printed with the entry and is part of its hash, like the rest.
//
// States, as the other parts': planned-built (a `change` the branch changed; an `unaffected` or
// `out-of-scope` one it left alone), pending (a `change` it has not changed yet), built-differently (an
// `unaffected` or `out-of-scope` one it changed anyway). A type's entry is hit by its members' changes
// too, a file's by its definitions'. Unplanned: a definition the branch modified, removed or moved, and
// a definition still naming a contract it changed (a caller, a value use, a subtype), that no entry
// names. Never an added definition (new code has no reach to plan), test code, a type touched only
// through its members' lines, or a file that is not code. Every line is a lead: read the code it names.
import { langOf } from './langs.mjs'
import { readDiff, diffDefinitions } from './change.mjs'
import { unresolved } from './reach.mjs'
import { changeHash } from './data/delta.mjs'

export const DISPOSITIONS = ['change', 'unaffected', 'out-of-scope']
const KEYS = ['id', 'target', 'disposition', 'why', 'guarantee', 'slice', 'origin', 'ack']
const ORIGINS = ['planned', 'unplanned']
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const str = (x) => typeof x === 'string' && x.trim() !== ''
const q = (x) => { const s = JSON.stringify(x) ?? String(x); return s.length > 80 ? `${s.slice(0, 79)}…` : s }

// ── targets ──
const badPath = (p) => !p || /^\s|\s$/.test(p) || p.startsWith('/') || p.split('/').includes('..') || p.includes('#')
export function parseReachTarget(t) {
  const no = { error: `${q(t)} is no reach target: def:<path>#<qualified name> or file:<path>` }
  if (typeof t !== 'string') return no
  let m = /^def:([^#]*)#(.*)$/.exec(t)
  if (m) return badPath(m[1]) || !str(m[2]) ? no : { kind: 'def', path: m[1], qualname: m[2] }
  m = /^file:(.*)$/.exec(t)
  if (m) return badPath(m[1]) ? no : { kind: 'file', path: m[1] }
  return no
}
export const isReachTarget = (t) => typeof t === 'string' && /^(def|file):/.test(t)

// What a reach entry states: [errors] (data/delta.mjs validateDelta, appendChanges)
export function reachEntryErrors(c) {
  if (!isObj(c)) return ['a reach entry is an object { id, target, disposition, why, origin, … }']
  const out = []
  for (const k of Object.keys(c)) if (!KEYS.includes(k)) out.push(`unknown key ${q(k)} (a reach entry has ${KEYS.join(', ')})`)
  if (!str(c.id)) out.push('id: a non-empty string, unique in the file')
  else if (c.id.startsWith('-')) out.push('id: never starts with - (a command would read it as an option)')
  const t = parseReachTarget(c.target)
  if (t.error) out.push(`target: ${t.error}`)
  if (!DISPOSITIONS.includes(c.disposition)) out.push(`disposition ${q(c.disposition)} is not one of ${DISPOSITIONS.join(', ')}`)
  if (!str(c.why)) out.push('why: say what the design does with it: the slice that changes it, or why it is unaffected or out of scope')
  if (c.guarantee !== undefined && !str(c.guarantee)) out.push('guarantee: what the old caller\'s flow guarantees that the path never checks, a non-empty string (or leave it out)')
  if (!ORIGINS.includes(c.origin)) out.push(`origin ${q(c.origin)} is not one of ${ORIGINS.join(', ')}`)
  if (c.slice !== undefined && !(Number.isInteger(c.slice) && c.slice > 0) && !str(c.slice)) out.push('slice: the plan slice that changes it, a number or a name')
  if (c.ack !== undefined && !(isObj(c.ack) && str(c.ack.by) && str(c.ack.at) && str(c.ack.hash) && Object.keys(c.ack).every((k) => ['by', 'at', 'hash'].includes(k)))) out.push('ack: { by, at, hash }, written when the entry is acknowledged')
  return out
}

// ── the branch's side ──
// What the branch changed against its base, as the reach compares it: the definitions it changed,
// the files it changed, and the definitions still naming a contract it changed (removed, moved, a
// new signature) that it did not change itself. Paths as the graph prints them.
// → { defs: [{ op, path, oldPath?, qualname, test }], files: [path], reached: [{ path, qualname, via, test? }] }
export function branchReach(g, project, base) {
  const files = readDiff(base, project, null)
  const isCode = (p) => { const l = p && langOf(p); return !!l && l !== 'other' }
  const { live } = diffDefinitions(g, project, files.filter((f) => isCode(f.path || f.oldPath)))
  const at = (repo, p) => g.loc({ repo, path: p, kind: 'file' })
  const defs = live.map((c) => {
    if (c.op === '-') return { op: '-', path: at(c.file.repo, c.file.oldPath), qualname: c.was.qualname, test: !!c.was.is_test }
    const n = c.node
    const oldPath = c.op === '>' ? at(c.file.repo, c.file.oldPath) : c.file.oldPath && c.file.oldPath !== c.file.path ? at(c.file.repo, c.file.oldPath) : null
    return { op: c.op, path: at(n.repo, n.path), ...(oldPath ? { oldPath } : {}), qualname: n.qualname, test: !!n.is_test }
  })
  const changedFiles = [...new Set(files.flatMap((f) => [f.path && at(f.repo, f.path), f.oldPath && at(f.repo, f.oldPath)].filter(Boolean)))]
  const changedIds = new Set(live.filter((c) => c.node).map((c) => c.node.id))
  const reached = [], seen = new Set()
  for (const c of live.filter((x) => x.op === '-' || x.op === '>' || x.sig)) {
    const via = (c.node || c.was).qualname
    // a removed definition has no node left: the call sites resolution left unlinked still name it
    const users = c.op === '-'
      ? unresolved(g, [{ id: -1, name: c.was.name, qualname: c.was.qualname, kind: c.was.kind, lang: langOf(c.file.oldPath), repo: c.file.repo, path: c.file.oldPath, line: -1, parent_id: null }]).map((x) => x.src)
      : g.q("SELECT s.id FROM edges e JOIN nodes s ON s.id = e.src WHERE e.dst = ? AND e.kind IN ('CALLS','REFERENCES','EXTENDS','IMPLEMENTS') GROUP BY s.id ORDER BY min(e.rowid)", c.node.id).map((r) => g.node(r.id))
    for (const n of users) {
      if (!n || n.kind === 'file' || !n.path || changedIds.has(n.id)) continue
      const r = { path: at(n.repo, n.path), qualname: n.qualname, via, ...(n.is_test ? { test: true } : {}) }
      const k = `${r.path}#${r.qualname}`
      if (!seen.has(k)) { seen.add(k); reached.push(r) }
    }
  }
  return { defs, files: changedFiles, reached }
}

// ── the states ──
// `name` is `of` itself or one of its members (Session.refresh in Session, auth::Token::verify in auth::Token)
const within = (name, of) => name === of || (name.startsWith(of) && /^(\.|::)/.test(name.slice(of.length)))
const OP_WORD = { '+': 'added', '-': 'removed', '~': 'modified', '>': 'moved' }
const inFile = (d, p) => d.path === p || d.oldPath === p

// What the branch did to one target: [text]
function hitsOf(t, branch) {
  if (t.kind === 'def') return branch.defs.filter((d) => inFile(d, t.path) && within(d.qualname, t.qualname)).map((d) => (d.op === '>' ? `moved ${d.qualname}: ${d.oldPath} → ${d.path}` : `${OP_WORD[d.op]} ${d.qualname}`))
  const defs = branch.defs.filter((d) => inFile(d, t.path)).map((d) => (d.op === '>' ? `moved ${d.qualname}: ${d.oldPath} → ${d.path}` : `${OP_WORD[d.op]} ${d.qualname}`))
  return defs.length ? defs : branch.files.includes(t.path) ? ['file changed'] : []
}

// The state of each reach entry against the branch (null: no base to compare against), and what the
// branch reached that no entry names.
// → { changes: [{ id, change, state, ack, hits, warn, t }], unplanned: [{ sign, target, text }], counts }
export function reachDeltaStates(list, branch) {
  const changes = (list || []).map((c) => {
    const t = parseReachTarget(c.target)
    const out = { id: c.id, change: c, state: 'pending', ack: c.ack ? (c.ack.hash === changeHash(c) ? 'acked' : 'stale') : null, hits: [], warn: null, t }
    if (t.error) { out.warn = t.error; return out }
    if (branch) out.hits = hitsOf(t, branch)
    out.state = c.disposition === 'change' ? (out.hits.length ? 'planned-built' : 'pending') : out.hits.length ? 'built-differently' : 'planned-built'
    return out
  })
  const unplanned = []
  if (branch) {
    const covered = (p, oldPath, qualname) => changes.some((r) => !r.t.error && (r.t.path === p || (oldPath && r.t.path === oldPath)) && (r.t.kind === 'file' || within(qualname, r.t.qualname)))
    const seen = new Set()
    const add = (x) => { if (!seen.has(x.target)) { seen.add(x.target); unplanned.push(x) } }
    // a type whose lines changed only through a member's: its member stands for it
    const throughMember = (d) => d.op === '~' && branch.defs.some((m) => m !== d && m.path === d.path && m.qualname !== d.qualname && within(m.qualname, d.qualname))
    for (const d of branch.defs) {
      if (d.op === '+' || d.test || throughMember(d) || covered(d.path, d.oldPath, d.qualname)) continue
      add({ sign: d.op === '-' ? '-' : '~', target: `def:${d.path}#${d.qualname}`, text: d.op === '-' ? 'removed' : d.op === '>' ? `moved from ${d.oldPath}` : 'modified' })
    }
    for (const r of branch.reached) {
      if (r.test || covered(r.path, null, r.qualname)) continue
      add({ sign: '~', target: `def:${r.path}#${r.qualname}`, text: `names ${r.via}, whose contract changed` })
    }
  }
  const counts = { 'planned-built': 0, pending: 0, 'built-differently': 0, unplanned: unplanned.length, acked: 0, stale: 0, unacked: 0 }
  for (const r of changes) { counts[r.state]++; counts[r.ack === 'acked' ? 'acked' : r.ack === 'stale' ? 'stale' : 'unacked']++ }
  return { changes, unplanned, counts }
}

const STATE_WORD = { 'planned-built': 'planned and built', pending: 'pending', 'built-differently': 'built differently' }
// The lines of the answer, as graph_changes' other parts read (scripts/change-review.mjs readAnswer).
export function reachDeltaLines(s, { against = true } = {}) {
  const n = s.changes.length
  const out = [`Reach: ${n} ${n === 1 ? 'entry' : 'entries'} in the delta`]
  for (const r of s.changes) {
    const c = r.change
    out.push(`  ${STATE_WORD[r.state]}  ${r.id}  ${c.disposition} ${c.target}`)
    if (r.warn) out.push(`    ⚠ ${r.warn}`)
    else if (!against) out.push('    not compared: no base to compare the branch against')
    else if (c.disposition === 'change') out.push(r.hits.length ? `    changed in the branch: ${r.hits.join('; ')}` : '    not changed in the branch')
    else out.push(r.hits.length ? `    changed in the branch, though the design says ${c.disposition}: ${r.hits.join('; ')}` : '    left as it was')
    if (c.guarantee !== undefined) out.push(`    guarantee: ${c.guarantee}`)
    out.push(`    why: ${c.why}${c.slice !== undefined ? ` · slice ${c.slice}` : ''} · ${r.ack === 'acked' ? `acknowledged by ${c.ack.by} at ${c.ack.at}` : r.ack === 'stale' ? 'stale: acknowledged, then edited' : 'not acknowledged'}`)
  }
  if (against) {
    out.push(s.unplanned.length ? `Unplanned (${s.unplanned.length}): changed or reached by the branch, on no entry of the reach` : 'Unplanned: none, the branch changed and reached only what the reach names')
    for (const x of s.unplanned) out.push(`  ${x.sign} ${x.target}  ${x.text}`)
  }
  const k = s.counts
  out.push(`Summary: ${k['planned-built']} planned and built · ${k.pending} pending · ${k['built-differently']} built differently${against ? ` · ${k.unplanned} unplanned` : ''} · ${k.acked} acknowledged · ${k.stale} stale · ${k.unacked} not acknowledged`)
  return out
}
