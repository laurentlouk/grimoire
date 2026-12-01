// grimoire graph · user flows: the product drawn from the user's side. Where an architecture diagram
// (arch.mjs) shows the parts of the system and what each calls, a flows map shows what a person goes
// through: the states they see (a screen, a message, a result: "Summary shown", "Signed out") and the
// steps that move them from one to the next (what they do, or what happens to them: "you run summary
// for a month", "the file cannot be read"), each tied to the code that serves it. Rules the team
// agrees to ("a stack trace is never shown", "from anywhere, the user can get back home") are checked
// on the map, each broken one with the shortest path of steps that breaks it: a path the runtime
// verifier replays against the running app, where it either happens (a bug) or does not (the map is
// wrong, and is fixed). An example of a chart drawn in the operator's words was the inspiration; the
// format, the checks and the page are grimoire's own (no dependency, no compatibility promise).
//
// The file: docs/architecture/<name>.flows.json (the graph.architectureDir setting moves it), 2-space JSON
//   { schema: 1, title, summary?, app?,
//     groups?: [{ id, label, color? }]                     phases of the journey, coloured (COLORS)
//     states: [{ id, label, group?, start?, end?, screen?, feature?, sources?: ['repo:path:line'], note? }]
//     steps:  [{ from, to, label, when?, by?: user | app, feature?, sources?, note? }]
//     rules?: [{ id, says, never: [state…] }            the user never reaches one of these
//              | { id, says, always: state }           from every state reached, this one can be reached
//              | { id, says, after: { state, requires: [state…] } }]   this state only after one of those
//     hidden?: [string] }                                 the steps the drawing leaves out, in words
// `label` is what the user sees or does, never a variable or function name; `when` is the condition, in
// the user's words, shown in brackets. `screen` names a screen route as graph_routes lists it (an Expo
// path, a React Navigation name); `feature` an id of a feature map (docs/features.json, scripts/
// features.mjs); `sources` the code, as an architecture component's. A state with `end` is one the
// user may stop in; any other state with no step out is a dead end.
//
// Checked (analyze), with no model call:
//   the shape   ids, references, at least one start; every state reached from a start; no dead end;
//               labels in the user's words; about 20 steps at most (more is hard to read: coarsen the
//               states, split the map, or list what is left out in `hidden`)
//   the code    every `screen` is a screen the graph found; with screens in the map, every screen the
//               graph found is in a state, and every navigation the code shows between two drawn
//               screens has a step (a step the code does not show is counted, never an error: it may
//               go through a component the screen renders, or a link the graph cannot read); every
//               source exists with its lines; every `feature` is in a feature map
//   the rules   each one holds, or is broken with the shortest path from a start that breaks it
// Pure apart from the loaders at the bottom and checkSources (arch.mjs: reads the files a source names).
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import path from 'node:path'
import { checkSources, parseSource, ID } from './arch.mjs'

export const SUFFIX = '.flows.json'
export const COLORS = ['cyan', 'emerald', 'violet', 'amber', 'rose', 'orange', 'slate']
export const MAX_STEPS = 20
const BY = ['user', 'app']

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
const str = (x) => typeof x === 'string' && x.trim() !== ''
const plural = (n, w, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`

// Words a user would not say: a camelCase or snake_case name, a call, an arrow, a file name. Text in
// backticks is what the user types (a command, a URL) and is left alone.
export function codeish(text) {
  const t = String(text || '').replace(/`[^`]*`/g, ' ')
  const m = /\b[a-z]+[A-Z][A-Za-z0-9]*\b|\b[a-z0-9]+_[a-z0-9_]+\b|\w\(\)|=>|\b[\w-]+\.(?:m?js|tsx?|jsx|py|go|rb|rs|java|kt|swift|php|cs)\b|[{};]/.exec(t)
  return m ? m[0] : null
}

export const stepKey = (s) => `${s.from}->${s.to}${s.label ? `#${s.label}` : ''}`
export const stepText = (s) => `${s.label}${s.when ? ` [${s.when}]` : ''}`

// ── the shape ────────────────────────────────────────────────────────────────────────────────
// → { errors, warnings }. Errors make the map unusable; warnings are what a reader should fix.
export function validate(doc) {
  const errors = [], warnings = []
  if (!isObj(doc)) return { errors: ['the map is not a JSON object'], warnings }
  if (doc.schema !== 1) errors.push('schema: must be 1')
  if (!str(doc.title)) errors.push('title: required')
  const groups = new Set()
  if (doc.groups !== undefined && !Array.isArray(doc.groups)) errors.push('groups: must be a list')
  for (const [k, g] of (Array.isArray(doc.groups) ? doc.groups : []).entries()) {
    const at = `groups[${k}]${isObj(g) && g.id ? ` (${g.id})` : ''}`
    if (!isObj(g) || !str(g.id) || !ID.test(g.id)) { errors.push(`${at}: id must match ${ID}`); continue }
    if (groups.has(g.id)) errors.push(`${at}: duplicate id`)
    groups.add(g.id)
    if (!str(g.label)) errors.push(`${at}: label required`)
    if (g.color !== undefined && !COLORS.includes(g.color)) errors.push(`${at}: color must be one of ${COLORS.join(', ')}`)
  }
  if (!Array.isArray(doc.states) || !doc.states.length) { errors.push('states: at least one'); return { errors, warnings } }
  const ids = new Set()
  for (const [k, s] of doc.states.entries()) {
    const at = `states[${k}]${isObj(s) && s.id ? ` (${s.id})` : ''}`
    if (!isObj(s)) { errors.push(`${at}: not an object`); continue }
    if (!str(s.id) || !ID.test(s.id)) errors.push(`${at}: id must match ${ID}`)
    else if (ids.has(s.id)) errors.push(`${at}: duplicate id`)
    else ids.add(s.id)
    if (!str(s.label)) errors.push(`${at}: label required: what the user sees, in their words`)
    else { const c = codeish(s.label); if (c) warnings.push(`${at}: the label says "${c}": name what the user sees, not the code`) }
    if (s.group !== undefined && !groups.has(s.group)) errors.push(`${at}: group "${s.group}" is not in groups`)
    for (const f of ['start', 'end']) if (s[f] !== undefined && typeof s[f] !== 'boolean') errors.push(`${at}: ${f} must be true or false`)
    for (const f of ['screen', 'feature', 'note']) if (s[f] !== undefined && !str(s[f])) errors.push(`${at}: ${f} must be a non-empty string`)
    if (s.sources !== undefined && (!Array.isArray(s.sources) || s.sources.some((x) => !str(x)))) errors.push(`${at}: sources must be a list of repo:path:line`)
  }
  if (!doc.states.some((s) => isObj(s) && s.start === true)) errors.push('states: none is a start (start: true): say where the user comes in')
  if (doc.steps !== undefined && !Array.isArray(doc.steps)) errors.push('steps: must be a list')
  const steps = Array.isArray(doc.steps) ? doc.steps : []
  const seen = new Set()
  for (const [k, s] of steps.entries()) {
    const at = `steps[${k}]${isObj(s) && s.from && s.to ? ` (${s.from} → ${s.to})` : ''}`
    if (!isObj(s)) { errors.push(`${at}: not an object`); continue }
    for (const f of ['from', 'to']) if (!ids.has(s[f])) errors.push(`${at}: ${f} "${s[f]}" is no state`)
    if (!str(s.label)) errors.push(`${at}: label required: what the user does, or what happens to them`)
    else { const c = codeish(s.label) || (s.when && codeish(s.when)); if (c) warnings.push(`${at}: the label says "${c}": say what the user does or sees, not the code`) }
    if (s.when !== undefined && !str(s.when)) errors.push(`${at}: when must be a non-empty string`)
    if (s.by !== undefined && !BY.includes(s.by)) errors.push(`${at}: by must be ${BY.join(' or ')}`)
    for (const f of ['feature', 'note']) if (s[f] !== undefined && !str(s[f])) errors.push(`${at}: ${f} must be a non-empty string`)
    if (s.sources !== undefined && (!Array.isArray(s.sources) || s.sources.some((x) => !str(x)))) errors.push(`${at}: sources must be a list of repo:path:line`)
    const key = `${s.from}>${s.to}>${s.label}>${s.when || ''}`
    if (seen.has(key)) warnings.push(`${at}: drawn twice`)
    seen.add(key)
  }
  if (doc.rules !== undefined && !Array.isArray(doc.rules)) errors.push('rules: must be a list')
  const rids = new Set()
  for (const [k, r] of (Array.isArray(doc.rules) ? doc.rules : []).entries()) {
    const at = `rules[${k}]${isObj(r) && r.id ? ` (${r.id})` : ''}`
    if (!isObj(r)) { errors.push(`${at}: not an object`); continue }
    if (!str(r.id) || !ID.test(r.id)) errors.push(`${at}: id must match ${ID}`)
    else if (rids.has(r.id)) errors.push(`${at}: duplicate id`)
    else rids.add(r.id)
    if (!str(r.says)) errors.push(`${at}: says required: the rule in the team's words`)
    const kinds = ['never', 'always', 'after'].filter((x) => r[x] !== undefined)
    if (kinds.length !== 1) { errors.push(`${at}: give exactly one of never, always, after`); continue }
    const refs = r.never !== undefined ? (Array.isArray(r.never) && r.never.length ? r.never : null)
      : r.always !== undefined ? [r.always]
        : isObj(r.after) && str(r.after.state) && Array.isArray(r.after.requires) && r.after.requires.length ? [r.after.state, ...r.after.requires] : null
    if (!refs) { errors.push(`${at}: ${kinds[0]} must be ${kinds[0] === 'never' ? 'a list of states' : kinds[0] === 'always' ? 'a state' : '{ state, requires: [states] }'}`); continue }
    for (const x of refs) if (!ids.has(x)) errors.push(`${at}: "${x}" is no state`)
  }
  if (doc.hidden !== undefined && (!Array.isArray(doc.hidden) || doc.hidden.some((x) => !str(x)))) errors.push('hidden: must be a list of the steps left out, in words')
  if (!errors.length) {
    const g = graphOf(doc)
    const reach = reachable(g, g.starts)
    // a state only a never rule names is drawn to name the forbidden outcome: out of reach is the rule holding
    const forbidden = new Set((doc.rules || []).flatMap((r) => r.never || []))
    for (const s of doc.states) if (!reach.has(s.id) && !forbidden.has(s.id)) warnings.push(`${s.id}: no step reaches it from a start`)
    for (const s of doc.states) if (!s.end && !g.out.get(s.id).length) warnings.push(`${s.id}: a dead end: no step leaves it, and it is not an end (end: true)`)
    if (steps.length > MAX_STEPS) warnings.push(`${steps.length} steps: aim for ${MAX_STEPS} or fewer per map: merge states that behave alike, split the map, or list what you leave out in "hidden"`)
  }
  return { errors, warnings }
}

// ── the map as a graph, and its rules ─────────────────────────────────────────────────────────
export function graphOf(doc) {
  const out = new Map(doc.states.map((s) => [s.id, []])), into = new Map(doc.states.map((s) => [s.id, []]))
  ;(doc.steps || []).forEach((s, k) => { if (out.has(s.from) && into.has(s.to)) { out.get(s.from).push(k); into.get(s.to).push(k) } })
  return { out, into, steps: doc.steps || [], starts: doc.states.filter((s) => s.start).map((s) => s.id) }
}
function reachable(g, from, avoid = new Set()) {
  const seen = new Set(from.filter((x) => !avoid.has(x)))
  const q = [...seen]
  while (q.length) { const s = q.shift(); for (const k of g.out.get(s)) { const t = g.steps[k].to; if (!seen.has(t) && !avoid.has(t)) { seen.add(t); q.push(t) } } }
  return seen
}
// The shortest path of steps from a start to one of `targets`, never through `avoid`: [step index] or
// null (a start that is a target is a path of no step).
export function shortestPath(g, targets, avoid = new Set()) {
  const want = new Set(targets)
  const prev = new Map()
  const q = []
  for (const s of g.starts) if (!avoid.has(s) && !prev.has(s)) { prev.set(s, null); q.push(s) }
  while (q.length) {
    const s = q.shift()
    if (want.has(s)) { const p = []; for (let x = s; prev.get(x) !== null; x = g.steps[prev.get(x)].from) p.unshift(prev.get(x)); return p }
    for (const k of g.out.get(s)) { const t = g.steps[k].to; if (!prev.has(t) && !avoid.has(t)) { prev.set(t, k); q.push(t) } }
  }
  return null
}
// A path in the user's words: "Start → you do x → State → …"
export function pathText(doc, steps, from = null) {
  const name = new Map(doc.states.map((s) => [s.id, s.label]))
  const first = steps.length ? doc.steps[steps[0]].from : from
  return [name.get(first) || first, ...steps.flatMap((k) => [stepText(doc.steps[k]), name.get(doc.steps[k].to)])].join(' → ')
}
// → [{ id, says, kind, holds, path: [step index] | null, at: state id | null, text }]
export function checkRules(doc) {
  const g = graphOf(doc)
  const out = []
  for (const r of doc.rules || []) {
    const kind = r.never !== undefined ? 'never' : r.always !== undefined ? 'always' : 'after'
    let p = null, at = null, why = ''
    if (kind === 'never') {
      p = shortestPath(g, r.never)
      if (p) { at = p.length ? g.steps[p[p.length - 1]].to : g.starts.find((s) => r.never.includes(s)); why = `the user reaches ${at}` }
    } else if (kind === 'always') {
      // the states from which `always` can be reached: back from it along the steps
      const can = new Set([r.always]), q = [r.always]
      while (q.length) { const s = q.shift(); for (const k of g.into.get(s)) { const f = g.steps[k].from; if (!can.has(f)) { can.add(f); q.push(f) } } }
      const stuck = [...reachable(g, g.starts)].filter((s) => !can.has(s))
      if (stuck.length) { p = shortestPath(g, stuck); at = p.length ? g.steps[p[p.length - 1]].to : g.starts.find((s) => stuck.includes(s)); why = `from ${at}, the user can never get to ${r.always}` }
    } else {
      p = shortestPath(g, [r.after.state], new Set(r.after.requires))
      if (p) { at = r.after.state; why = `the user reaches ${at} without ${r.after.requires.join(' or ')}` }
    }
    const first = p && !p.length ? at : null
    out.push({ id: r.id, says: r.says, kind, holds: !p, path: p, at, text: p ? `${why}: ${pathText(doc, p, first)}` : 'holds' })
  }
  return out
}

// ── against the code ─────────────────────────────────────────────────────────────────────────
// idx: { screens: [{ id, repo, file, fileId, line, test, paths: [string] }], nav: [{ fileId, line, route }] }
// (loadFlowIndex). → { screenOf: Map(state id → [screen]), unknown: [state], uncovered: [screen],
//   undrawn: [{ from, to, a, b, at }], seen, between }
export function bindScreens(doc, idx) {
  const screens = (idx.screens || []).filter((s) => !s.test)
  const byPath = new Map()
  for (const s of screens) for (const p of s.paths) { if (!byPath.has(p)) byPath.set(p, []); byPath.get(p).push(s) }
  const screenOf = new Map(), unknown = []
  for (const st of doc.states) if (st.screen) { const m = byPath.get(st.screen) || []; if (m.length) screenOf.set(st.id, m); else unknown.push(st) }
  const drawn = new Set([...screenOf.values()].flat().map((s) => s.id))
  const uncovered = screenOf.size ? screens.filter((s) => !drawn.has(s.id)) : []
  // the navigation the code shows from one drawn screen's file to another drawn screen
  const statesOn = new Map() // screen id → [state ids]
  for (const [id, ms] of screenOf) for (const s of ms) { if (!statesOn.has(s.id)) statesOn.set(s.id, []); statesOn.get(s.id).push(id) }
  const byFile = new Map()
  for (const s of screens) if (statesOn.has(s.id)) { if (!byFile.has(s.fileId)) byFile.set(s.fileId, []); byFile.get(s.fileId).push(s) }
  const shown = new Set((doc.steps || []).map((s) => `${s.from}>${s.to}`))
  const pairs = new Map()
  for (const n of idx.nav || []) {
    const to = screens.find((s) => s.id === n.route)
    if (!to || !statesOn.has(to.id)) continue
    for (const from of byFile.get(n.fileId) || []) {
      if (from.id === to.id) continue
      const key = `${from.id}>${to.id}`
      if (!pairs.has(key)) pairs.set(key, { a: from, b: to, at: `${from.repo}:${from.file}:${n.line}` })
    }
  }
  const undrawn = []
  for (const { a, b, at } of pairs.values()) {
    const drawnStep = statesOn.get(a.id).some((x) => statesOn.get(b.id).some((y) => shown.has(`${x}>${y}`)))
    if (!drawnStep) undrawn.push({ from: statesOn.get(a.id)[0], to: statesOn.get(b.id)[0], a: a.paths[0], b: b.paths[0], at })
  }
  // the steps between two drawn screens the code shows a navigation for
  let between = 0, seen = 0
  for (const s of doc.steps || []) {
    const A = screenOf.get(s.from), B = screenOf.get(s.to)
    if (!A || !B || s.from === s.to || A.some((x) => B.some((y) => x.id === y.id))) continue
    between++
    if (A.some((x) => B.some((y) => pairs.has(`${x.id}>${y.id}`)))) seen++
  }
  return { screenOf, unknown, uncovered, undrawn, seen, between }
}

// The feature ids of every feature map the project's repositories hold: Set | null when there is none.
export function featureIds(roots) {
  let any = false
  const ids = new Set()
  for (const r of roots || []) {
    const f = path.join(r.abs, 'docs', 'features.json')
    if (!existsSync(f)) continue
    try { const d = JSON.parse(readFileSync(f, 'utf8')); any = true; for (const x of d.features || []) if (x && x.id) ids.add(x.id) } catch {}
  }
  return any ? ids : null
}

// The whole check. roots (docRoots) lets it read sources and feature maps; null skips both.
// → { errors, warnings, info, rules, layout, code }
export function analyze(doc, idx, roots = null) {
  const { errors, warnings } = validate(doc)
  const info = []
  if (errors.length) return { errors, warnings, info, rules: [] }
  const code = bindScreens(doc, idx || {})
  for (const s of code.unknown) {
    const last = s.screen.split('/').filter(Boolean).pop() || s.screen
    const near = (idx.screens || []).filter((x) => !x.test).flatMap((x) => x.paths).filter((p) => p.includes(last)).slice(0, 3)
    errors.push(`${s.id}: screen "${s.screen}" is no screen the graph found${near.length ? ` (did you mean ${near.map((p) => `"${p}"`).join(', ')}?)` : ''}`)
  }
  for (const s of code.uncovered.slice(0, 10)) warnings.push(`screen "${s.paths[0]}" (${s.repo}:${s.file}) is in no state`)
  if (code.uncovered.length > 10) warnings.push(`…and ${code.uncovered.length - 10} more screens in no state`)
  for (const u of code.undrawn.slice(0, 10)) warnings.push(`the code goes from "${u.a}" to "${u.b}" (${u.at}), and no step draws it (${u.from} → ${u.to})`)
  if (code.undrawn.length > 10) warnings.push(`…and ${code.undrawn.length - 10} more navigations no step draws`)
  if (code.between) info.push(`${code.seen} of ${code.between} steps between two screens seen in the code`)
  if (roots) {
    const pseudo = { components: [...doc.states.map((s) => ({ id: s.id, sources: s.sources })), ...(doc.steps || []).map((s) => ({ id: `${s.from} → ${s.to}`, sources: s.sources }))] }
    errors.push(...checkSources(pseudo, roots))
    const named = [...doc.states, ...(doc.steps || [])].filter((x) => x.feature)
    if (named.length) {
      const ids = featureIds(roots)
      if (!ids) errors.push(`${plural(named.length, 'state or step names', 'states or steps name')} a feature, and no repository has a feature map (docs/features.json)`)
      else for (const x of named) if (!ids.has(x.feature)) errors.push(`${x.id || `${x.from} → ${x.to}`}: feature "${x.feature}" is in no feature map`)
    }
  }
  const tied = doc.states.filter((s) => s.screen || s.feature || (s.sources && s.sources.length)).length
  if (tied < doc.states.length) info.push(`${tied} of ${doc.states.length} states tied to the code (a screen, a feature or a source)`)
  const rules = checkRules(doc)
  for (const r of rules) if (!r.holds) errors.push(`rule ${r.id} breaks: "${r.says}": ${r.text}`)
  for (const r of rules) if (r.holds) info.push(`rule ${r.id} holds: "${r.says}"`)
  if (doc.hidden && doc.hidden.length) info.push(`${plural(doc.hidden.length, 'step')} left out of the drawing: ${doc.hidden.join('; ')}`)
  return { errors, warnings, info, rules, layout: layoutFlows(doc), code }
}

// ── layout ───────────────────────────────────────────────────────────────────────────────────
export const BOX = { w: 176, h: 58, cellW: 456, cellH: 92, margin: 40 } // the gap between columns holds a step's label
// A column per step from the starts (breadth first), rows ordered by where their steps come from;
// a step forward is a curve right, a step back or within a column an arc below the boxes.
// → { boxes: { [id]: { x, y, w, h, col, row } }, routes: [{ d, lx, ly, back }], W, H }
export function layoutFlows(doc) {
  const g = graphOf(doc)
  const depth = new Map()
  const q = []
  for (const s of g.starts) { depth.set(s, 0); q.push(s) }
  while (q.length) { const s = q.shift(); for (const k of g.out.get(s)) { const t = g.steps[k].to; if (!depth.has(t)) { depth.set(t, depth.get(s) + 1); q.push(t) } } }
  const maxD = Math.max(0, ...depth.values())
  for (const s of doc.states) if (!depth.has(s.id)) depth.set(s.id, maxD + 1) // unreached: a column of their own, last
  const cols = []
  for (const s of doc.states) { const d = depth.get(s.id); (cols[d] = cols[d] || []).push(s.id) }
  const row = new Map()
  cols.forEach((ids, c) => {
    const bary = (id) => { const ps = g.into.get(id).map((k) => g.steps[k].from).filter((f) => depth.get(f) < c && row.has(f)); return ps.length ? ps.reduce((a, f) => a + row.get(f), 0) / ps.length : Infinity }
    const order = ids.map((id, i) => ({ id, i, b: c ? bary(id) : i })).sort((a, b) => (a.b === b.b ? a.i - b.i : a.b - b.b))
    order.forEach((o, r) => row.set(o.id, r))
  })
  const { w, h, cellW, cellH, margin } = BOX
  const boxes = {}
  for (const s of doc.states) boxes[s.id] = { x: margin + depth.get(s.id) * cellW, y: margin + row.get(s.id) * cellH, w, h, col: depth.get(s.id), row: row.get(s.id) }
  const rows = Math.max(1, ...cols.map((c) => (c ? c.length : 0)))
  const baseH = margin * 2 + (rows - 1) * cellH + h
  const pairN = new Map()
  let back = 0, maxDrop = 0
  const routes = (doc.steps || []).map((s) => {
    const a = boxes[s.from], b = boxes[s.to]
    const pk = `${s.from}>${s.to}`, n = pairN.get(pk) || 0
    pairN.set(pk, n + 1)
    if (s.from === s.to) { // a loop over the box's top right corner
      const x = a.x + a.w - 34, y = a.y, r = 22 + n * 10
      return { d: `M ${x} ${y} C ${x - 6} ${y - r * 1.6}, ${x + r * 1.8} ${y - r * 1.2}, ${a.x + a.w} ${a.y + 16}`, lx: x + r * 0.6, ly: y - r * 1.2, back: false }
    }
    if (b.col > a.col) {
      const x1 = a.x + a.w, y1 = a.y + a.h / 2 + n * 8, x2 = b.x, y2 = b.y + b.h / 2 + n * 8, mx = (x1 + x2) / 2
      const bend = n * 26
      return { d: `M ${x1} ${y1} C ${mx} ${y1 + bend}, ${mx} ${y2 + bend}, ${x2} ${y2}`, lx: mx, ly: (y1 + y2) / 2 + bend * 0.75, back: false }
    }
    if (b.col === a.col) { // within a column: an arc out to the right of the boxes
      const x = a.x + a.w, y1 = a.y + a.h / 2, y2 = b.y + b.h / 2, out = 46 + (back++ % 4) * 14
      return { d: `M ${x} ${y1} C ${x + out} ${y1}, ${x + out} ${y2}, ${x} ${y2}`, lx: x + out * 0.75, ly: (y1 + y2) / 2, back: true }
    }
    // back to an earlier column: from the box's left side to the target's right side, below the line
    // the forward steps take, so the two directions between the same boxes stay apart
    const x1 = a.x, y1 = a.y + a.h * 0.72, x2 = b.x + b.w, y2 = b.y + b.h * 0.72, mx = (x1 + x2) / 2, sag = 24 + (back++ % 4) * 12
    maxDrop = Math.max(maxDrop, Math.max(y1, y2) + sag)
    return { d: `M ${x1} ${y1} C ${mx} ${y1 + sag}, ${mx} ${y2 + sag}, ${x2} ${y2}`, lx: mx, ly: (y1 + y2) / 2 + sag * 0.75, back: true }
  })
  // labels never on a box nor on each other: each moves up or down, nearest first, until it is clear
  const placed = Object.values(boxes).map((b) => ({ x: b.x - 4, y: b.y - 16, w: b.w + 8, h: b.h + 20 }))
  const hit = (r) => placed.some((p) => r.x < p.x + p.w + 2 && p.x < r.x + r.w + 2 && r.y < p.y + p.h + 2 && p.y < r.y + r.h + 2)
  routes.forEach((r, k) => {
    const s = doc.steps[k]
    const text = stepText(s)
    r.lw = Math.min(LABEL_W, 12 + Math.min(text.length, LABEL_CHARS) * 6.1)
    const base = r.ly
    for (const dy of [0, 18, -18, 36, -36, 54, -54, 72, -72, 90, -90]) {
      const box = { x: r.lx - r.lw / 2, y: base + dy - 9, w: r.lw, h: 16 }
      if (!hit(box) || dy === -90) { r.ly = base + dy; placed.push(box); break }
    }
  })
  const lowest = Math.max(0, ...routes.map((r) => r.ly + 12)), top = Math.min(0, ...routes.map((r) => r.ly - 12))
  if (top < 0) { // a label nudged above the drawing: move everything down
    const dy = -top + 4
    for (const b of Object.values(boxes)) b.y += dy
    for (const r of routes) { r.ly += dy; r.d = r.d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (m, x, y) => `${x} ${Number(y) + dy}`) }
  }
  return { boxes, routes, W: margin * 2 + maxD * cellW + w + (doc.states.some((s) => depth.get(s.id) > maxD) ? cellW : 0), H: Math.max(baseH, maxDrop + margin, lowest + margin) + (top < 0 ? -top + 4 : 0) }
}
export const LABEL_W = 260, LABEL_CHARS = 40 // a step's label on the drawing: its width at most, and its text cut there

// ── a draft from the graph ───────────────────────────────────────────────────────────────────
// One state per screen the graph found, one step per navigation between two of them. Every label is
// a guess, named from the screen's path: an agent renames them for what the user sees.
export function draftFlows(idx, { title = 'User flows', max = 30 } = {}) {
  const screens = (idx.screens || []).filter((s) => !s.test && s.paths.length).sort((a, b) => a.paths[0].length - b.paths[0].length || (a.paths[0] < b.paths[0] ? -1 : 1)).slice(0, max)
  const idOf = new Map()
  const used = new Set()
  const human = (p) => {
    const parts = p.split('/').filter(Boolean).map((x) => x.replace(/^[[{:(]+|[\]})]+$/g, '').replace(/^\.\.\./, '').replace(/[-_]+/g, ' ')).filter(Boolean)
    if (!parts.length) return 'Home'
    const t = parts.join(' › ')
    return t.charAt(0).toUpperCase() + t.slice(1)
  }
  for (const s of screens) {
    let id = (s.paths[0].split('/').filter(Boolean).join('-').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[^a-z0-9]+|-+$/g, '') || 'home').slice(0, 56)
    for (let k = 2; used.has(id); k++) id = `${id.replace(/-\d+$/, '')}-${k}`
    used.add(id)
    idOf.set(s.id, id)
  }
  const start = screens.find((s) => ['/', 'index', '/index'].includes(s.paths[0])) || screens[0]
  const states = screens.map((s) => ({ id: idOf.get(s.id), label: human(s.paths[0]), screen: s.paths[0], sources: [`${s.repo}:${s.file}:${s.line}`], ...(s === start ? { start: true } : {}) }))
  const steps = []
  const seen = new Set()
  for (const n of idx.nav || []) {
    const to = screens.find((s) => s.id === n.route)
    if (!to) continue
    for (const from of screens.filter((s) => s.fileId === n.fileId && s.id !== to.id)) {
      const k = `${from.id}>${to.id}`
      if (seen.has(k)) continue
      seen.add(k)
      steps.push({ from: idOf.get(from.id), to: idOf.get(to.id), label: `you go to ${human(to.paths[0]).toLowerCase()}`, sources: [`${from.repo}:${from.file}:${n.line}`] })
    }
  }
  // in the order of the states, so a draft reads the same on every index
  const order = new Map(states.map((s, i) => [s.id, i]))
  steps.sort((a, b) => order.get(a.from) - order.get(b.from) || order.get(a.to) - order.get(b.to))
  // a screen with no way out is an end until someone says otherwise
  for (const s of states) if (!steps.some((x) => x.from === s.id)) s.end = true
  return {
    schema: 1, title,
    summary: 'Drafted from the code graph: one state per screen, one step per navigation the code shows. Every label is a guess: rename each state for what the user sees and each step for what they do, merge screens that behave alike, add the outcomes no screen shows (an error, a message), and write the rules the team agrees to.',
    states, steps, rules: [],
  }
}

// ── what a change touches ────────────────────────────────────────────────────────────────────
// The states and steps whose code a change touches (their sources' files, their screen's file, their
// feature's paths), each with the shortest path from a start that reaches it: what a runtime verifier
// walks. changed: [{ repo, path }]; features: Map(feature id → [glob RegExp]).
export function touchedFlows(doc, changed, { screenOf = new Map(), features = new Map(), repos = [] } = {}) {
  const g = graphOf(doc)
  const hits = (x, screens = []) => {
    const files = new Set()
    for (const s of x.sources || []) {
      const p = parseSource(s, repos)
      if (p) for (const c of changed) if (c.path === p.path && (!p.repo || c.repo === p.repo)) files.add(`${c.repo}:${c.path}`)
    }
    for (const sc of screens) for (const c of changed) if (c.repo === sc.repo && c.path === sc.file) files.add(`${c.repo}:${c.path}`)
    if (x.feature && features.has(x.feature)) for (const c of changed) if (features.get(x.feature).some((re) => re.test(c.path))) files.add(`${c.repo}:${c.path}`)
    return [...files]
  }
  const out = []
  for (const s of doc.states) {
    const files = hits(s, screenOf.get(s.id) || [])
    if (!files.length) continue
    const p = shortestPath(g, [s.id])
    out.push({ kind: 'state', id: s.id, label: s.label, files, path: p, text: p ? pathText(doc, p, p.length ? null : s.id) : 'no step reaches it from a start' })
  }
  ;(doc.steps || []).forEach((st, k) => {
    const files = hits(st)
    if (!files.length) return
    const p = shortestPath(g, [st.from])
    out.push({ kind: 'step', id: stepKey(st), label: stepText(st), files, path: p ? [...p, k] : null, text: p ? pathText(doc, [...p, k]) : 'no step reaches it from a start' })
  })
  return out
}

// ── loading ──────────────────────────────────────────────────────────────────────────────────
// The screens the graph found and the navigation sites naming them. An index without route tables
// (built before they existed) has none.
export function loadFlowIndex(db) {
  try {
    const screens = db.prepare("SELECT r.id, r.path, r.full, r.line, f.id AS file_id, f.repo, f.path AS file, f.is_test FROM routes r JOIN files f ON f.id = r.file_id WHERE r.kind = 'screen'").all()
      .map((r) => {
        let paths = [r.path]
        try { if (r.full) paths = JSON.parse(r.full).filter((x) => !x.test).map((x) => x.p) } catch {}
        return { id: r.id, repo: r.repo, file: r.file, fileId: r.file_id, line: r.line, test: !!r.is_test, paths: paths.length ? paths : [r.path] }
      })
    const nav = db.prepare("SELECT rr.file_id, rr.line, rl.route_id FROM route_links rl JOIN route_refs rr ON rr.id = rl.ref_id JOIN routes r ON r.id = rl.route_id WHERE r.kind = 'screen'").all()
      .map((n) => ({ fileId: n.file_id, line: n.line, route: n.route_id }))
    return { screens, nav }
  } catch { return { screens: [], nav: [] } }
}

// every *.flows.json under the directory: [{ file, doc } | { file, error }]
export function readFlows(dir) {
  if (!dir || !existsSync(dir)) return []
  const out = []
  const walk = (d, rel) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory() && !e.name.startsWith('.')) walk(path.join(d, e.name), r)
      else if (e.isFile() && e.name.endsWith(SUFFIX)) {
        try { out.push({ file: r, doc: JSON.parse(readFileSync(path.join(d, e.name), 'utf8')) }) } catch (err) { out.push({ file: r, error: `does not parse: ${err.message}` }) }
      }
    }
  }
  walk(dir, '')
  return out
}
