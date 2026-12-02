// grimoire graph · what a branch did to the user flows maps, and the state of each flows change a
// design's delta proposes: the same machinery as the architecture's (arch-change.mjs) and the data
// model's (data/delta.mjs), for the maps of docs/architecture/*.flows.json (flows.mjs).
//
// A delta's `flows` list holds changes in the delta's own shape ({ id, op, target, after?, why, slice?,
// origin, ack? }); a target names one element of one map:
//   [<map>/]state:<id>                     a state                  checkout/state:paid
//   [<map>/]step:<from>-><to>[#<label>]    a step, by its ends (and its label when two share them)
//   [<map>/]rule:<id>                      a rule
// <map> is the map's file name without .flows.json; it may be left out when one map holds the element.
// `after` is the element in the map's own words: a state { label, group?, start?, end?, screen?,
// feature?, note? } (add: label), a step { label, when?, by?, feature?, note? } (add: label), a rule
// { says, never | always | after } (add: says and one of the three).
// States, as an architecture change's: planned-built (the map has it as planned; a removal: gone),
// pending (not drawn yet; a change: the map still has it as it was), built-differently (drawn another
// way: planned → built). Unplanned: what the branch changed in the maps that no change names.
import { existsSync } from 'node:fs'
import path from 'node:path'
import { readFlows, SUFFIX } from './flows.mjs'
import { ID } from './arch.mjs'
import { changeHash } from './data/delta.mjs'
import { diagramsAt } from './arch-change.mjs'

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const str = (x) => typeof x === 'string' && x.trim() !== ''
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
export const ATTRS = { state: ['label', 'group', 'start', 'end', 'screen', 'feature', 'note'], step: ['label', 'when', 'by', 'feature', 'note'], rule: ['says', 'never', 'always', 'after'] }
const norm = (attr, v) => (attr === 'start' || attr === 'end' ? !!v : attr === 'by' ? v || 'user' : v === undefined ? null : v)

// ── targets ──
export function parseFlowTarget(t) {
  const m = /^(?:([a-z0-9][a-z0-9._-]*)\/)?(state|step|rule):(.+)$/.exec(String(t || ''))
  if (!m) return { error: `${JSON.stringify(t)} is not [<map>/]state:<id>, [<map>/]step:<from>-><to>[#<label>] or [<map>/]rule:<id>` }
  const [, map, kind, rest] = m
  if (kind !== 'step') return ID.test(rest) ? { map: map || null, kind, id: rest } : { error: `${JSON.stringify(rest)} is no id (${ID})` }
  const s = /^([^>#]+)->([^#]+)(?:#(.+))?$/.exec(rest)
  if (!s || !ID.test(s[1]) || !ID.test(s[2])) return { error: `${JSON.stringify(rest)} is not <from>-><to>[#<label>]` }
  return { map: map || null, kind, from: s[1], to: s[2], label: s[3] || null }
}
export const flowTargetOf = (map, kind, el) => `${map ? `${map}/` : ''}${kind}:${kind === 'step' ? `${el.from}->${el.to}${el.label ? `#${el.label}` : ''}` : el.id}`

// The problems with one flows change of a delta: [string] (what every change states is checked with it).
export function flowChangeErrors(c) {
  const out = []
  const t = parseFlowTarget(c.target)
  if (t.error) { out.push(`target: ${t.error}`); return out }
  if (c.after !== undefined && !isObj(c.after)) out.push('after: an object, the element as the design wants it')
  const a = isObj(c.after) ? c.after : null
  if (c.op === 'add') {
    if (!a) out.push(`after: what to add (${t.kind === 'rule' ? '{ says, never | always | after }' : '{ label, … }'})`)
    else if (t.kind === 'rule' ? !str(a.says) || ['never', 'always', 'after'].filter((k) => a[k] !== undefined).length !== 1 : !str(a.label)) out.push(t.kind === 'rule' ? 'after: says, and exactly one of never, always, after' : 'after: label, in the user\'s words')
  } else if (c.op === 'change') {
    if (!a || !Object.keys(a).length) out.push('after: what it changes to')
  } else if (c.op === 'rename') out.push('rename: remove the element and add the new one (an id is what the rules and steps name)')
  if (a) for (const k of Object.keys(a)) if (!ATTRS[t.kind].includes(k) && k !== 'sources') out.push(`after: unknown key ${JSON.stringify(k)} (a ${t.kind} has ${ATTRS[t.kind].join(', ')})`)
  return out
}

// ── the maps on each side ──
const stem = (file) => path.basename(file).slice(0, -SUFFIX.length)
// The working tree's maps: [{ map, file, doc } | { map, file, error }]
export function currentFlows(project) {
  if (!project.root || !existsSync(project.architectureDir)) return []
  return readFlows(project.architectureDir).map((d) => ({ ...d, map: stem(d.file) }))
}
// The maps at a base, read through git (arch-change.mjs diagramsAt, with this suffix): { list, at } | { why }
export function flowsAt(project, base) {
  const r = diagramsAt(project, base, SUFFIX)
  return r.list ? { list: r.list.map((d) => ({ ...d, map: stem(d.file) })), at: r.at } : r
}

const statesOf = (doc) => (isObj(doc) && Array.isArray(doc.states) ? doc.states : []).filter((s) => isObj(s) && str(s.id))
const stepsOf = (doc) => (isObj(doc) && Array.isArray(doc.steps) ? doc.steps : []).filter((s) => isObj(s) && str(s.from) && str(s.to))
const rulesOf = (doc) => (isObj(doc) && Array.isArray(doc.rules) ? doc.rules : []).filter((r) => isObj(r) && str(r.id))
const stepId = (s) => `${s.from}->${s.to}#${s.label || ''}`
function attrDiffs(kind, a, b, only = null) {
  const out = []
  for (const attr of only ? ATTRS[kind].filter((x) => only.includes(x)) : ATTRS[kind]) if (!same(norm(attr, a[attr]), norm(attr, b[attr]))) out.push({ attr, before: norm(attr, a[attr]), after: norm(attr, b[attr]) })
  return out
}
const describe = (kind, el) => (kind === 'state' ? `"${el.label}"` : kind === 'step' ? `${el.from} → ${el.to}: "${el.label}${el.when ? ` [${el.when}]` : ''}"` : `"${el.says}"`)

// What changed between two sets of maps: [{ map, kind, op: added | removed | modified, target, text, attrs? }]
export function diffFlows(before, after) {
  const by = (list) => new Map((list || []).filter((d) => d.doc).map((d) => [d.map, d.doc]))
  const B = by(before), A = by(after)
  const out = []
  for (const map of [...new Set([...B.keys(), ...A.keys()])].sort()) {
    const b = B.get(map), a = A.get(map)
    if (!b) { out.push({ map, kind: 'map', op: 'added', target: `${map}`, text: `map ${map} added: "${a.title || map}"` }); continue }
    if (!a) { out.push({ map, kind: 'map', op: 'removed', target: `${map}`, text: `map ${map} removed: "${b.title || map}"` }); continue }
    const pairs = [['state', statesOf, (s) => s.id], ['step', stepsOf, stepId], ['rule', rulesOf, (r) => r.id]]
    for (const [kind, of, key] of pairs) {
      const bm = new Map(of(b).map((x) => [key(x), x])), am = new Map(of(a).map((x) => [key(x), x]))
      for (const [k, x] of am) if (!bm.has(k)) out.push({ map, kind, op: 'added', target: flowTargetOf(map, kind, x), text: `${kind} added: ${describe(kind, x)}` })
      for (const [k, x] of bm) if (!am.has(k)) out.push({ map, kind, op: 'removed', target: flowTargetOf(map, kind, x), text: `${kind} removed: ${describe(kind, x)}` })
      for (const [k, x] of am) {
        if (!bm.has(k)) continue
        const d = attrDiffs(kind, bm.get(k), x)
        if (d.length) out.push({ map, kind, op: 'modified', target: flowTargetOf(map, kind, x), attrs: d, text: `${kind} ${kind === 'step' ? `${x.from} → ${x.to}` : x.id} modified: ${d.map((z) => `${z.attr} ${JSON.stringify(z.before)} → ${JSON.stringify(z.after)}`).join('; ')}` })
      }
    }
  }
  return out
}

// Where a target is in a set of maps: { map, el } | null (a step by its ends, and its label when given)
function find(list, t) {
  for (const d of list || []) {
    if (!d.doc || (t.map && d.map !== t.map)) continue
    const el = t.kind === 'state' ? statesOf(d.doc).find((s) => s.id === t.id)
      : t.kind === 'rule' ? rulesOf(d.doc).find((r) => r.id === t.id)
        : stepsOf(d.doc).find((s) => s.from === t.from && s.to === t.to && (!t.label || s.label === t.label))
    if (el) return { map: d.map, el }
  }
  return null
}

// The state of each flows change against the working tree's maps, and the branch's map changes no
// change names. → { changes: [{ id, change, state, ack, diffs, proposed, warn }], unplanned: [diff item], counts }
export function flowsDeltaStates(list, current, { before = null } = {}) {
  const changes = (list || []).map((c) => {
    const t = parseFlowTarget(c.target)
    const hash = changeHash(c)
    const out = { id: c.id, change: c, state: 'pending', ack: c.ack ? (c.ack.hash === hash ? 'acked' : 'stale') : null, diffs: [], proposed: [], warn: null, t }
    if (t.error) { out.warn = t.error; return out }
    const cur = find(current, t), was = before ? find(before, t) : null
    const only = c.after ? Object.keys(c.after) : null
    if (c.op === 'add') {
      if (cur) { out.diffs = attrDiffs(t.kind, c.after || {}, cur.el, only).map((x) => ({ attr: x.attr, planned: x.before, built: x.after })); out.state = out.diffs.length ? 'built-differently' : 'planned-built' }
    } else if (c.op === 'remove') {
      if (!cur) { out.state = 'planned-built'; if (before && !was) out.warn = 'not in the maps, nor at the base: check the target' }
    } else if (c.op === 'change') {
      if (!cur) { out.state = 'built-differently'; out.diffs = [{ attr: t.kind, planned: 'changed', built: 'absent' }] }
      else {
        const d = attrDiffs(t.kind, c.after || {}, cur.el, only)
        if (!d.length) out.state = 'planned-built'
        // pending: the map still has it as it was at the base, or, with no base to tell, as it is now
        // (nothing says it was built another way: now → planned)
        else if (!before || (was && !attrDiffs(t.kind, was.el, cur.el, only).length)) { out.state = 'pending'; out.proposed = d.map((x) => ({ attr: x.attr, now: x.after, planned: x.before })) }
        else { out.state = 'built-differently'; out.diffs = d.map((x) => ({ attr: x.attr, planned: x.before, built: x.after })) }
      }
    }
    return out
  })
  // the branch's map changes no change covers: a change covers its own element; a state's addition or
  // removal covers the steps that meet it
  let unplanned = []
  if (before) {
    const covered = (item) => changes.some((r) => {
      if (r.t.error) return false
      if (r.t.map && r.t.map !== item.map) return false
      const it = parseFlowTarget(item.target)
      if (it.error) return false
      if (it.kind === r.t.kind && (it.kind === 'step' ? it.from === r.t.from && it.to === r.t.to && (!r.t.label || r.t.label === it.label) : it.id === r.t.id)) return true
      return it.kind === 'step' && r.t.kind === 'state' && r.change.op !== 'change' && (it.from === r.t.id || it.to === r.t.id)
    })
    unplanned = diffFlows(before, current).filter((x) => x.kind !== 'map' && !covered(x))
  }
  const counts = { 'planned-built': 0, pending: 0, 'built-differently': 0, unplanned: unplanned.length, acked: 0, stale: 0, unacked: 0 }
  for (const r of changes) { counts[r.state]++; counts[r.ack === 'acked' ? 'acked' : r.ack === 'stale' ? 'stale' : 'unacked']++ }
  return { changes, unplanned, counts }
}

const STATE_WORD = { 'planned-built': 'planned and built', pending: 'pending', 'built-differently': 'built differently' }
// The lines of the answer, as graph_changes' other parts read
export function flowsDeltaLines(s, { against = true } = {}) {
  const out = [`User flows: ${s.changes.length} change(s) in the delta`]
  for (const r of s.changes) {
    out.push(`  ${STATE_WORD[r.state]}  ${r.id}  ${r.change.op} ${r.change.target}${r.change.after ? ` ${JSON.stringify(r.change.after)}` : ''}`)
    if (r.diffs.length) out.push(`    planned → built: ${r.diffs.map((x) => `${x.attr} ${JSON.stringify(x.planned)} → ${JSON.stringify(x.built)}`).join('; ')}`)
    if (r.proposed.length) out.push(`    now → planned: ${r.proposed.map((x) => `${x.attr} ${JSON.stringify(x.now)} → ${JSON.stringify(x.planned)}`).join('; ')}`)
    if (r.warn) out.push(`    ⚠ ${r.warn}`)
    out.push(`    why: ${r.change.why}${r.change.slice !== undefined ? ` · slice ${r.change.slice}` : ''} · ${r.ack === 'acked' ? `acknowledged by ${r.change.ack.by} at ${r.change.ack.at}` : r.ack === 'stale' ? 'stale: acknowledged, edited since' : 'not acknowledged'}`)
  }
  if (against) {
    out.push(s.unplanned.length ? `Unplanned (${s.unplanned.length}): in the maps of the branch, in no change of the delta` : 'Unplanned: none')
    for (const x of s.unplanned) out.push(`  ${x.op === 'added' ? '+' : x.op === 'removed' ? '-' : '~'} ${x.target}  ${x.text}`)
  }
  const k = s.counts
  out.push(`Summary: ${k['planned-built']} planned and built · ${k.pending} pending · ${k['built-differently']} built differently${against ? ` · ${k.unplanned} unplanned` : ''} · ${k.acked} acknowledged · ${k.stale} stale · ${k.unacked} not acknowledged`)
  return out
}

// ── a map with a delta drawn over it (the before and after pages) ───────────────────────────────
// Each map of the working tree, merged with what the delta proposes for it and, against a base, what
// the branch changed that no change planned, each element marked:
//   prop   proposed, not built yet: drawn as a ghost (an add pending)
//   rm     planned for removal, still there (a remove pending)
//   chg    planned to change, not yet (`now` and `planned` beside it)
//   built  planned and built
//   diff   built differently (`planned` and `built` beside it)
//   unpl   changed by the branch, in no change of the delta
//   gone   removed by the branch, in no change of the delta: put back as a ghost where it stood
// `planned` is the map as it will be once every pending change is built (removals gone, changes
// applied, additions in): its rules, checked, say what the plan would break before it runs.
// → [{ map, doc, marks: { states: { id: mark }, steps: [mark | null] }, notes: { 'state:id' | 'step:k': text }, planned }]
export function overlayFlows(current, s, { before = null } = {}) {
  const out = []
  const clone = (x) => JSON.parse(JSON.stringify(x))
  const maps = (current || []).filter((d) => d.doc && Array.isArray(d.doc.states))
  const word = (d) => d.map((x) => `${x.attr} ${JSON.stringify(x.planned ?? x.now)} → ${JSON.stringify(x.built ?? x.planned)}`).join('; ')
  for (const m of maps) {
    const doc = clone(m.doc), planned = clone(m.doc)
    doc.steps = doc.steps || []; planned.steps = planned.steps || []
    const marks = { states: {}, steps: doc.steps.map(() => null) }, notes = {}
    const stepAt = (d, t) => d.steps.findIndex((x) => x.from === t.from && x.to === t.to && (!t.label || x.label === t.label))
    // every state change first: a step the delta adds may join a state it lists after the step
    const order = [...s.changes].sort((a, b) => (a.t && a.t.kind === 'state' ? 0 : 1) - (b.t && b.t.kind === 'state' ? 0 : 1))
    for (const r of order) {
      const t = r.t
      if (!t || t.error || t.kind === 'rule') continue
      const mine = t.map ? t.map === m.map : (t.kind === 'state' ? doc.states.some((x) => x.id === t.id) : stepAt(doc, t) >= 0) || (r.state === 'pending' && r.change.op === 'add' && m === maps[0])
      if (!mine) continue
      const after = r.change.after || {}
      const mark = r.state === 'planned-built' ? 'built' : r.state === 'built-differently' ? 'diff' : r.change.op === 'add' ? 'prop' : r.change.op === 'remove' ? 'rm' : 'chg'
      if (t.kind === 'state') {
        if (mark === 'prop') { doc.states.push({ id: t.id, ...after }); planned.states.push({ id: t.id, ...after }) }
        else if (mark === 'rm') planned.states = planned.states.filter((x) => x.id !== t.id)
        else if (mark === 'chg') Object.assign(planned.states.find((x) => x.id === t.id) || {}, after)
        marks.states[t.id] = mark
        notes[`state:${t.id}`] = `${r.id}: ${r.change.op} · ${mark === 'diff' ? `planned → built: ${word(r.diffs)}` : mark === 'chg' ? `now → planned: ${word(r.proposed)}` : r.state.replace('-', ' ')} · ${r.change.why}`
      } else {
        let k = stepAt(doc, t)
        if (mark === 'prop' && k < 0) {
          if (!doc.states.some((x) => x.id === t.from) || !doc.states.some((x) => x.id === t.to)) continue
          doc.steps.push({ from: t.from, to: t.to, ...after }); marks.steps.push(null); k = doc.steps.length - 1
          planned.steps.push({ from: t.from, to: t.to, ...after })
        } else if (mark === 'rm') planned.steps = planned.steps.filter((x) => !(x.from === t.from && x.to === t.to && (!t.label || x.label === t.label)))
        else if (mark === 'chg') { const p = stepAt(planned, t); if (p >= 0) Object.assign(planned.steps[p], after) }
        if (k < 0) continue
        marks.steps[k] = mark
        notes[`step:${k}`] = `${r.id}: ${r.change.op} · ${mark === 'diff' ? `planned → built: ${word(r.diffs)}` : mark === 'chg' ? `now → planned: ${word(r.proposed)}` : r.state.replace('-', ' ')} · ${r.change.why}`
      }
    }
    if (before) {
      const was = (before.find((b) => b.map === m.map) || {}).doc
      for (const u of s.unplanned.filter((x) => x.map === m.map)) {
        const t = parseFlowTarget(u.target)
        if (t.error || t.kind === 'rule') continue
        if (t.kind === 'state') {
          if (u.op === 'removed') { const old = was && statesOf(was).find((x) => x.id === t.id); if (old) doc.states.push(clone(old)) }
          marks.states[t.id] = u.op === 'removed' ? 'gone' : 'unpl'
          notes[`state:${t.id}`] = `not in the plan: ${u.text}`
        } else {
          let k = stepAt(doc, t)
          if (u.op === 'removed' && k < 0 && doc.states.some((x) => x.id === t.from) && doc.states.some((x) => x.id === t.to)) { const old = was && stepsOf(was).find((x) => x.from === t.from && x.to === t.to && (!t.label || x.label === t.label)); if (old) { doc.steps.push(clone(old)); marks.steps.push(null); k = doc.steps.length - 1 } }
          if (k < 0) continue
          marks.steps[k] = u.op === 'removed' ? 'gone' : 'unpl'
          notes[`step:${k}`] = `not in the plan: ${u.text}`
        }
      }
    }
    out.push({ map: m.map, file: m.file, doc, marks, notes, planned })
  }
  return out
}
