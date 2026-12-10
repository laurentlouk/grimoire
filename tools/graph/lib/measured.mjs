// grimoire graph · a branch's changes against its base, written as a delta (spec 2026-12-09 D11): what
// `graph changes --base <ref> --json` prints. A prototype variant has no design delta of its own: its
// delta is measured from its branch, so video in can draw A against B from what each one built.
//
// The answer is a delta (data/delta.mjs), every change with `origin: "measured"` and no acknowledgement:
//   { schema: 1, spec, measured: { base, repos: [{ name, at, head }], skipped: [name], left: [Left] },
//     data: [Change], architecture: [Change], flows: [Change] }
//   data           the data model's diff (data/diff.mjs diffModels): an element added is an `add` with
//                  `after` in the delta's own words, one removed a `remove` with its `before`, one
//                  modified a `change` with the attributes it changed. The elements of a table added
//                  or removed are its `after` (or `before`), never changes of their own. A possible
//                  rename stays a removal and an addition: a measure never decides one.
//   architecture   the saved diagrams at the base against the branch's (arch-change.mjs diffDiagrams).
//                  The check's findings on the code are not changes of a diagram: they are left out.
//   flows          the user flows maps at the base against the branch's, element by element: a map
//                  added or removed lists each of its states, steps and rules.
//   measured.left  what the delta's words cannot state, each with why: an attribute no change takes
//                  (a foreign key's enforcement, a key-value declaration's file), or an element its
//                  validation refuses. Nothing is guessed: it is named and left out.
// Ids: D1… for data, A1… for the architecture, F1… for the flows, in the diff's order.
import { targetOf, validateDelta } from './data/delta.mjs'
import { flowTargetOf, ATTRS as FLOW_ATTRS } from './flows-change.mjs'

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const str = (x) => typeof x === 'string' && x.trim() !== ''
const typeOf = (x) => x.type?.raw ?? x.type
// a list shown as "a, b" by the diff, back to its names
const names = (v) => (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(', ') : [])
const has = (v) => v !== undefined && v !== null

// ── the data model ──
const fieldAfter = (f) => ({ type: typeOf(f), nullable: !!f.nullable, ...(has(f.default) ? { default: f.default } : {}), ...(has(f.generated) ? { generated: f.generated } : {}) })
function indexAfter(i) {
  if (i.kind === 'gsi' || i.kind === 'lsi') {
    return { kind: i.kind, ...(i.partition?.length ? { partition: [...i.partition] } : {}), ...(i.sort?.length ? { sort: [...i.sort] } : {}), ...(i.projection ? { projection: i.projection } : {}), ...(i.include?.length ? { include: [...i.include] } : {}) }
  }
  return { columns: [...i.columns], ...(i.unique ? { unique: true } : {}), ...(i.partial ? { partial: true } : {}) }
}
const relationAfter = (r) => ({ ...(has(r.onDelete) ? { onDelete: r.onDelete } : {}), ...(has(r.onUpdate) ? { onUpdate: r.onUpdate } : {}) })
// An element of the model as a change's `after` (or `before`): what an addition states (delta.mjs).
function elementAfter(kind, el) {
  if (kind === 'field') return fieldAfter(el)
  if (kind === 'index') return indexAfter(el)
  if (kind === 'relation') { const a = relationAfter(el); return Object.keys(a).length ? a : undefined }
  if (kind === 'key') return el.role === 'ttl' && typeof el.enabled === 'boolean' ? { enabled: el.enabled } : undefined
  // a table: its columns, keys, indexes (never the one an engine builds for a foreign key) and foreign keys
  const out = { ...(el.kind && el.kind !== 'table' ? { kind: el.kind } : {}), fields: (el.fields || []).map((f) => ({ name: f.name, ...fieldAfter(f) })) }
  const keys = (el.keys || []).map((k) => ({ role: k.role, parts: [...k.parts], ...(k.role === 'ttl' && typeof k.enabled === 'boolean' ? { enabled: k.enabled } : {}) }))
  const indexes = (el.indexes || []).filter((i) => !i.implicit).map((i) => ({ name: i.name, ...indexAfter(i) }))
  const relations = (el.relations || []).map((r) => ({ columns: [...r.columns], to: r.to, toColumns: [...r.toColumns], ...relationAfter(r) }))
  if (keys.length) out.keys = keys
  if (indexes.length) out.indexes = indexes
  if (relations.length) out.relations = relations
  if (has(el.billing)) out.billing = el.billing
  if (el.stream !== undefined && (el.billing !== undefined || el.stream !== null)) out.stream = el.stream
  return out
}
// A modified element's attributes in the delta's words: { after, left: [attr] } (left: no change takes it).
function changedAfter(kind, attrs) {
  const after = {}, left = []
  for (const a of attrs) {
    if (a.in !== undefined || a.attr === 'declared in' || a.attr === 'item' || a.attr === 'enforced' || a.attr === 'dialect') { left.push(a.attr); continue }
    if (kind === 'index' && (a.attr === 'columns' || a.attr === 'partition' || a.attr === 'sort')) after[a.attr] = names(a.after)
    else if (kind === 'index' && a.attr === 'projection') {
      const m = /^INCLUDE \((.*)\)$/.exec(a.after || '')
      if (m) Object.assign(after, { projection: 'INCLUDE', include: names(m[1]) })
      else after.projection = a.after
    } else if (kind === 'entity' && a.attr === 'prefixes') after.prefixes = names(a.after)
    else after[a.attr] = a.after
  }
  return { after, left }
}
// a change is checked as it will sit: in a measured delta (its block's contents do not matter here)
const ALONE = { base: '-', repos: [], skipped: [], left: [] }
const one = (c) => validateDelta({ schema: 1, spec: '-', measured: ALONE, data: [c], architecture: [] })

// data/diff.mjs diffModels' answer → { changes, left }
export function measuredData(diff, why = 'measured on the branch') {
  const changes = [], left = []
  for (const sd of diff?.stores || []) {
    for (const c of sd.changes) {
      const el = c.after || c.before
      const target = targetOf(sd.id, c.entity, c.kind, el)
      let change
      if (c.change === 'added') { const after = elementAfter(c.kind, c.after); change = { op: 'add', target, ...(after !== undefined ? { after } : {}) } }
      else if (c.change === 'removed') { const before = elementAfter(c.kind, c.before); change = { op: 'remove', target, ...(isObj(before) ? { before } : {}) } }
      else {
        const { after, left: out } = changedAfter(c.kind, c.attrs)
        for (const attr of out) left.push({ part: 'data', target, why: `${attr}: no change of a delta states it` })
        if (!Object.keys(after).length) continue
        change = { op: 'change', target, after }
      }
      const word = c.change === 'added' ? 'added' : c.change === 'removed' ? 'removed' : `modified (${Object.keys(change.after).join(', ')})`
      const full = { id: '', ...change, why: `${word}: ${why}`, origin: 'measured' }
      const errors = one({ ...full, id: 'x' })
      if (errors.length) { left.push({ part: 'data', target, why: errors[0].replace(/^data\[0\] \(x\): /, '') }); continue }
      changes.push(full)
    }
  }
  changes.forEach((c, i) => { c.id = `D${i + 1}` })
  return { changes, left }
}

// ── the architecture ──
const ARCH_AFTER = { component: ['label', 'type', 'sublabel', 'paths', 'imports', 'sources', 'note', 'tag', 'repo'], connection: ['label', 'variant', 'via', 'note'], boundary: ['kind', 'wraps'] }
const pick = (kind, el, only = null) => Object.fromEntries(ARCH_AFTER[kind].filter((k) => (!only || only.includes(k)) && has(el[k])).map((k) => [k, el[k]]))
// arch-change.mjs diffDiagrams' answer → { changes, left }
export function measuredArchitecture(diagrams, why = 'measured on the branch') {
  const changes = [], left = []
  for (const f of diagrams?.files || []) {
    for (const c of f.changes) {
      let change
      if (c.change === 'added') change = { op: 'add', target: c.target, after: pick(c.kind, c.after) }
      else if (c.change === 'removed') change = { op: 'remove', target: c.target }
      else {
        const after = pick(c.kind, c.after, c.attrs.map((a) => a.attr))
        // an attribute the branch took away has no value to state: a list is empty, a text is ''
        for (const a of c.attrs) if (!(a.attr in after) && ARCH_AFTER[c.kind].includes(a.attr) && !['variant', 'kind', 'type'].includes(a.attr)) after[a.attr] = Array.isArray(a.before) ? [] : ''
        if (!Object.keys(after).length) { left.push({ part: 'architecture', target: c.target, why: `${c.attrs.map((a) => a.attr).join(', ')}: taken away, with no value to state` }); continue }
        change = { op: 'change', target: c.target, after }
      }
      if (change.op === 'add' && c.kind === 'connection' && !Object.keys(change.after).length) delete change.after
      const word = c.change === 'added' ? 'added' : c.change === 'removed' ? 'removed' : `modified (${Object.keys(change.after).join(', ')})`
      const full = { id: '', ...change, why: `${word} in ${f.file}: ${why}`, origin: 'measured' }
      const errors = validateDelta({ schema: 1, spec: '-', measured: ALONE, data: [], architecture: [{ ...full, id: 'x' }] })
      if (errors.length) { left.push({ part: 'architecture', target: c.target, why: errors[0].replace(/^architecture\[0\] \(x\): /, '') }); continue }
      // the same element drawn in two diagrams is one change: the first diagram's
      if (changes.some((x) => x.target === full.target && x.op === full.op)) continue
      changes.push(full)
    }
  }
  changes.forEach((c, i) => { c.id = `A${i + 1}` })
  return { changes, left }
}

// ── the user flows maps ──
const statesOf = (doc) => (isObj(doc) && Array.isArray(doc.states) ? doc.states : []).filter((s) => isObj(s) && str(s.id))
const stepsOf = (doc) => (isObj(doc) && Array.isArray(doc.steps) ? doc.steps : []).filter((s) => isObj(s) && str(s.from) && str(s.to))
const rulesOf = (doc) => (isObj(doc) && Array.isArray(doc.rules) ? doc.rules : []).filter((r) => isObj(r) && str(r.id))
const KINDS = [['state', statesOf, (s) => s.id], ['step', stepsOf, (s) => `${s.from}->${s.to}#${s.label || ''}`], ['rule', rulesOf, (r) => r.id]]
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const flowAfter = (kind, el, only = null) => Object.fromEntries(FLOW_ATTRS[kind].filter((k) => (!only || only.includes(k)) && has(el[k])).map((k) => [k, el[k]]))
// the maps at the base and on the branch ([{ map, doc }], flows-change.mjs) → { changes, left }
export function measuredFlows(before, after, why = 'measured on the branch') {
  const by = (list) => new Map((list || []).filter((d) => d.doc).map((d) => [d.map, d.doc]))
  const B = by(before), A = by(after)
  const changes = []
  for (const map of [...new Set([...B.keys(), ...A.keys()])].sort()) {
    const b = B.get(map) || null, a = A.get(map) || null
    for (const [kind, of, key] of KINDS) {
      const bm = new Map(of(b).map((x) => [key(x), x])), am = new Map(of(a).map((x) => [key(x), x]))
      for (const [k, x] of am) {
        const o = bm.get(k)
        if (!o) { changes.push({ op: 'add', target: flowTargetOf(map, kind, x), after: flowAfter(kind, x), why: `added: ${why}` }); continue }
        const attrs = FLOW_ATTRS[kind].filter((attr) => !same(o[attr], x[attr]))
        if (attrs.length) changes.push({ op: 'change', target: flowTargetOf(map, kind, x), after: Object.fromEntries(attrs.map((attr) => [attr, has(x[attr]) ? x[attr] : null])), why: `modified (${attrs.join(', ')}): ${why}` })
      }
      for (const [k, x] of bm) if (!am.has(k)) changes.push({ op: 'remove', target: flowTargetOf(map, kind, x), why: `removed: ${why}` })
    }
  }
  const out = [], left = []
  for (const c of changes) {
    const full = { id: `F${out.length + 1}`, ...c, origin: 'measured' }
    const errors = validateDelta({ schema: 1, spec: '-', measured: ALONE, data: [], architecture: [], flows: [full] })
    if (errors.length) { left.push({ part: 'flows', target: c.target, why: errors[0].replace(/^flows\[0\] \([^)]*\): /, '') }); continue }
    out.push(full)
  }
  return { changes: out, left }
}

// The whole delta. base: data/base.mjs resolveBase's answer; diff, diagrams, flows: null when that part
// was not read (`repo` given, or nothing to compare), each part's `why` then in `left`.
export function measuredDelta({ spec, base, diff = null, diagrams = null, flows = null, notes = [] }) {
  const data = measuredData(diff)
  const arch = measuredArchitecture(diagrams)
  const fl = flows ? measuredFlows(flows.before, flows.after) : { changes: [], left: [] }
  return {
    schema: 1,
    spec,
    measured: {
      base: base.ref,
      repos: base.repos.map((r) => ({ name: r.name, at: r.at, head: r.head ?? null })),
      skipped: (base.skipped || []).map((x) => x.name),
      left: [...notes, ...data.left, ...arch.left, ...fl.left],
    },
    data: data.changes,
    architecture: arch.changes,
    flows: fl.changes,
  }
}
