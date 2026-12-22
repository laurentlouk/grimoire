#!/usr/bin/env node
// grimoire · change review: what a plan is about to change before it runs, and what drifted from it
// once it ran, for a person to read and acknowledge. Each execution writes them (orchestrate's preview
// and its result, implement before and after); grimoire-live pops them up in a pane.
//
//   node scripts/change-review.mjs before --root <project> [--delta <docs/specs/x.delta.json>] [--base <ref>]
//                                         [--tasks <file.json>] [--id <id>] [--title <t>] [--checkout <repo>=<dir>]…
//   node scripts/change-review.mjs recap  --root <project> [--delta …] [--base <ref>] [--result <file.json>]
//                                         [--tasks <file.json>] [--id <id>] [--title <t>] [--checkout <repo>=<dir>]…
//                                         [--design <folder>] [--sigma <hub>]   (before takes these two too)
//   node scripts/change-review.mjs ack    --root <project> --id <id> [--change <delta id>]… [--all] [--by <name>]
//   node scripts/change-review.mjs open   --root <project> --id <id> [--kind before|recap] [--tab data|architecture|flows]
//   node scripts/change-review.mjs list   --root <project> [--json]
//
// before   per slice of the plan (each batch that runs together): its tasks, and the changes the
//          design's delta plans for the data model, the architecture and the user flows, and the code
//          roast's closing sweep recorded it reaches (its `reach`), each with
//          what is there now and what is planned (graph_changes with the delta, read per change), and
//          the rules of the user flows maps as they stand
// recap    the same delta against the branch, now: what was built as planned, what is still pending,
//          what was built another way, what the branch changed that no change planned; the tasks
//          planned against those done (the loop's result: done, needs attention, blocked, replans);
//          the changes to stored data the implementers kept outside the plan; a user flows rule the
//          maps now break; the reach entries the branch did not change as planned, or changed though
//          the design left them alone, and what it changed or reached that no entry names. Each of
//          those is drift, listed first.
// ack      writes who acknowledged it and when: into the delta for its changes (the same
//          acknowledgement the graph page writes: who, when, the change's hash), and the report's own
//          ack.json for the report as a whole
// open     opens the report's page in the browser, on one of its tabs when asked (grimoire-live's Open
//          button under each drawing): through <kind>.<tab>.html beside it, since macOS's opener drops
//          the anchor from a file: URL
// Each report also gets its own page, before.html or recap.html (render.mjs VIEWS), opening on the change
// drawn (screens, flow, data, architecture; the recap: the drift first), then the Data, Architecture
// and User flows tabs with the delta drawn over them; and its drawings as standalone SVG files
// (review-svg.mjs: <kind>.flows-<map>.svg, <kind>.tables.svg, <kind>.arch.svg) that grimoire-live's
// pane draws where no page runs. Each drawing's today form is written beside it (<file>.today.svg, the
// report's `diagrams[].today`): what is there before the change, with no mark, which the videos show
// first. Its `today` is null when nothing of the drawing is there today (the change adds all of it).
// The designed screens (spec 2026-12-09 D5, D9) come from the design folder beside the delta
// (<date>-<topic>.design/ for <date>-<topic>.delta.json), or from --design. Its artboards are drawn
// offline (scripts/design.mjs render) into <report>/design/. Each is then paired (design.mjs pair):
// before, with today's artboard of its state; in the recap, with the picture of its state in the
// last capture of --sigma's hub (designed beside built). A designed state the capture lacks is drift
// (design-missing). An artboard that cannot be drawn offline shows its cause, never a guess.
// --checkout <repo>=<dir> (repeatable) reads that repository from the checkout its branch lives in (a
// worktree beside the hub's configured checkout), with an index of its own (graph project.mjs), so
// the hub's index and its configured checkouts are left alone. Every report names each checkout it
// read, its branch and head (`checkouts`), so a recap of the wrong branch shows. A malformed value, a
// repository given twice, one the config does not have, or a directory that is not there exits 2.
// Reports live in <root>/.grimoire/changes/<id>/{before,recap}.{json,md,html} (and ack.json); `list`
// prints them newest first, with what is still to acknowledge (what grimoire-live reads).
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, renameSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { userInfo } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const GRAPH = path.join(HERE, '..', 'tools', 'graph', 'lib')
export const SCHEMA = 1
export const KINDS = ['before', 'recap']
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/
const STATE_OF = { 'planned and built': 'planned-built', pending: 'pending', 'built differently': 'built-differently' }

// ── the graph's answer, read per change ────────────────────────────────────────────────────────
// graph_changes with a delta prints, per list, one block per change: `  <state>  <id>  <what>` and its
// indented lines; then the branch's unplanned changes, `  + | - | ~ <target>  <what>`, under a line
// starting "Unplanned (". → { blocks: Map(id → { state, lines }), unplanned: [{ part, line }] }
export function readAnswer(text) {
  const blocks = new Map(), unplanned = []
  let cur = null, part = 'data', inUnplanned = false
  for (const line of String(text || '').split('\n')) {
    if (/^Architecture: /.test(line)) { part = 'architecture'; inUnplanned = false; cur = null; continue }
    if (/^User flows/.test(line)) { part = 'flows'; inUnplanned = false; cur = null; continue }
    if (/^Reach: /.test(line)) { part = 'reach'; inUnplanned = false; cur = null; continue }
    if (/^Unplanned \(\d+\)/.test(line)) { inUnplanned = true; cur = null; continue }
    if (/^(Unplanned:|Summary:|Not compared:|Delta )/.test(line)) { inUnplanned = false; cur = null; continue }
    const m = /^ {2}(planned and built|pending|built differently) {2}(\S+) {2}(.*)$/.exec(line)
    if (m && !inUnplanned) { cur = { part, state: STATE_OF[m[1]], head: m[3], lines: [] }; blocks.set(m[2], cur); continue }
    if (inUnplanned && /^ {2}[+~-] /.test(line)) { unplanned.push({ part, line: line.trim() }); continue }
    if (cur && /^ {4}/.test(line)) cur.lines.push(line.trim())
  }
  return { blocks, unplanned }
}

// ── the delta's changes, by slice ──────────────────────────────────────────────────────────────
export function deltaItems(delta, answer, hashOf) {
  const out = []
  for (const list of ['data', 'architecture', 'flows', 'reach']) {
    for (const c of Array.isArray(delta[list]) ? delta[list] : []) {
      const b = answer.blocks.get(c.id)
      const ack = c.ack ? (c.ack.hash === hashOf(c) ? 'acked' : 'stale') : null
      out.push({
        id: c.id, part: list, op: list === 'reach' ? c.disposition : c.op, target: c.target, why: c.why, ...(list === 'reach' && typeof c.guarantee === 'string' ? { guarantee: c.guarantee } : {}), slice: c.slice ?? null, origin: c.origin,
        state: b ? b.state : 'unknown', detail: b ? b.lines.filter((l) => !/^(why|guarantee): /.test(l)) : [],
        after: c.after ?? null, ack, by: c.ack && ack === 'acked' ? c.ack.by : null,
      })
    }
  }
  return out
}
const sliceKey = (s) => (s === null || s === undefined ? 'no slice' : `slice ${s}`)

// The tasks of a plan, from a file: an array of { id, title?, slice?, repo? }, { tasks: [...] }, or the
// loop's preview result as it returns it ({ plan: [{ slice, issues: [{ id, repo, title }] }] }).
export function readTasks(file) {
  if (!file) return []
  const j = JSON.parse(readFileSync(file, 'utf8'))
  const slices = Array.isArray(j.plan) ? j.plan : Array.isArray(j) && j.length && Array.isArray(j[0].issues) ? j : null
  const list = slices ? slices.flatMap((s) => (Array.isArray(s.issues) ? s.issues.map((i) => ({ ...i, slice: s.slice })) : []))
    : Array.isArray(j) ? j : Array.isArray(j.tasks) ? j.tasks : []
  return list.filter((t) => t && (typeof t.id === 'string' || typeof t.id === 'number')).map((t) => ({ id: String(t.id), title: t.title ? String(t.title) : null, slice: t.slice ?? null, repo: t.repo ? String(t.repo) : null }))
}

// ── drift: what differs from the plan ──────────────────────────────────────────────────────────
// What each kind of drift means, and what to do about it: the after page and recap.md say it once per kind.
export const EXPLAIN = {
  'built-differently': 'The design planned one shape and the branch built another. Either the code or the plan is wrong: acknowledge it to keep what was built (it becomes the plan), or send it back to be built as planned.',
  'not-built': 'Planned for this run, and the branch does not have it: its task did not land, or was built around it. Check the task; acknowledge it only if it is no longer wanted.',
  'kept-unplanned': 'An implementer changed this outside the plan and kept it, with the reason shown. It never blocks: acknowledge it so the delta records it as wanted, or revert it.',
  unplanned: 'The branch changed this and no change of the plan names it: a side effect, or work the plan missed. Keep it and acknowledge it, or revert it.',
  unrecorded: 'Kept by an implementer, and no ship or seal added it to the delta: add it by hand, or let the next run record it.',
  'rule-broken': 'A user flows rule fails on the maps as they stand now; the path is how a user gets there. Replay it on the app: if it happens it is a bug, if it does not the map is wrong.',
  'task-not-done': 'Planned in this run and not landed: it stays open in the tracker, and the next run of the same project picks it up.',
  'needs-attention': 'Its last attempt did not land; the run\'s report says why (a failed gate, a finding it could not fix, a halt).',
  blocked: 'Waiting behind a task that did not land: it never started.',
  replanned: 'The plan changed while it ran: the replanner revised the remaining tasks, and what it learned is listed.',
  halted: 'The run stopped before the end. Resume it by state (/orchestrate on the same project) once the cause is fixed.',
  'reach-not-changed': 'roast\'s closing sweep found the design changes this, and the branch has not changed it: its slice did not land, or the change went elsewhere. Read the code there; acknowledge it only if it no longer needs to change.',
  'reach-changed-anyway': 'The design read this and judged it unaffected or out of scope, and the branch changed it. Either the design\'s reasoning or the build is wrong: read the change, then acknowledge it (the design was wrong) or revert it.',
  'design-missing': 'A screen the design names is not in the capture taken after the build: the state was not built, was renamed, or was not captured again. Capture it (sigma recapture --preview --states <its id>), or correct the state the design names.',
  'reach-outside': 'The branch changed this, or it still names a contract the branch changed, and roast\'s sweep never recorded it: code the design did not look at. Read it: a caller left behind is a bug to fix; a change that belongs is a gap the design missed, to record in the delta.',
}
// → [{ kind, text, ack?: delta id }] in the order a reader should see them
export function driftOf({ items = [], unplanned = [], tasks = [], result = null, rules = [] }) {
  const out = []
  for (const i of items) {
    if (i.part === 'reach') {
      if (i.state === 'pending') out.push({ kind: 'reach-not-changed', text: `reach ${i.id}: planned to change, not changed (${i.target})`, ack: i.id })
      else if (i.state === 'built-differently') { const hit = i.detail.map((l) => /^changed in the branch, though the design says [^:]+: (.*)$/.exec(l)).find(Boolean); out.push({ kind: 'reach-changed-anyway', text: `reach ${i.id}: changed, though the design says ${i.op} (${i.target})${hit ? `: ${hit[1]}` : ''}`, ack: i.id }) }
      if (i.origin === 'unplanned' && i.ack !== 'acked') out.push({ kind: 'kept-unplanned', text: `reach ${i.id}: kept outside the plan by the implementer: ${i.why}${i.guarantee ? ` (guarantee: ${i.guarantee})` : ''}`, ack: i.id })
      continue
    }
    if (i.state === 'pending') out.push({ kind: 'not-built', text: `${i.part} ${i.id}: planned and not built (${i.op} ${i.target})`, ack: i.id })
    else if (i.state === 'built-differently') out.push({ kind: 'built-differently', text: `${i.part} ${i.id}: built differently: ${i.detail.find((l) => /planned → built/.test(l)) || `${i.op} ${i.target}`}`, ack: i.id })
    if (i.origin === 'unplanned' && i.ack !== 'acked') out.push({ kind: 'kept-unplanned', text: `${i.part} ${i.id}: kept outside the plan by the implementer: ${i.why}`, ack: i.id })
  }
  for (const u of unplanned) out.push(u.part === 'reach' ? { kind: 'reach-outside', text: `reach: ${u.line}` } : { kind: 'unplanned', text: `${u.part}: ${u.line}` })
  for (const r of rules) if (!r.holds) out.push({ kind: 'rule-broken', text: `user flows rule ${r.id} breaks on the map: "${r.says}": ${r.text}` })
  if (result) {
    const ids = (xs) => (Array.isArray(xs) ? xs.map((x) => (x && typeof x === 'object' ? String(x.id ?? '') : String(x))).filter(Boolean) : [])
    // landed: in this attempt (done), in an earlier one of the same run (resumedLanded), or settled
    // before it (alreadyDone); a task that failed or waited is said once, under its own kind
    const done = new Set([...ids(result.done), ...ids(result.resumedLanded), ...ids(result.alreadyDone)])
    const said = new Set([...ids(result.needsAttention), ...ids(result.blocked)])
    for (const t of tasks) if (!done.has(t.id) && !said.has(t.id)) out.push({ kind: 'task-not-done', text: `task ${t.id}: planned, not landed` }) // its title stays in the batch list: the live snapshot carries no ticket text
    for (const x of ids(result.needsAttention)) out.push({ kind: 'needs-attention', text: `task ${x}: needs attention` })
    for (const x of ids(result.blocked)) out.push({ kind: 'blocked', text: `task ${x}: blocked, never reached` })
    if (Number(result.replans) > 0) out.push({ kind: 'replanned', text: `the plan was revised ${result.replans} time(s) while it ran${Array.isArray(result.learnings) && result.learnings.length ? `: ${result.learnings.slice(0, 3).join(' · ')}` : ''}` })
    const changes = result.dataModel && Array.isArray(result.dataModel.changes) ? result.dataModel.changes : []
    for (const m of changes) if (m && m.kept && !items.some((i) => i.target === m.target)) out.push({ kind: 'kept-unplanned', text: `${m.task || 'a task'} kept ${m.op || 'a change'} ${m.target}${m.reason ? `: ${m.reason}` : ''}${m.delta ? ` (delta: ${m.delta})` : ''}` })
    for (const u of result.dataModel && Array.isArray(result.dataModel.unrecorded) ? result.dataModel.unrecorded : []) out.push({ kind: 'unrecorded', text: `${u.target} kept and not added to the delta` })
    if (result.halt) out.push({ kind: 'halted', text: `the run halted: ${typeof result.halt === 'string' ? result.halt : result.halt.reason || result.halt.kind || 'see the run'}` })
  }
  return out
}

// ── the report ─────────────────────────────────────────────────────────────────────────────────
export function counts(items, drift) {
  const k = { changes: items.length, 'planned-built': 0, pending: 0, 'built-differently': 0, unknown: 0, unacked: 0, drift: drift.length }
  for (const i of items) { k[i.state] = (k[i.state] || 0) + 1; if (i.ack !== 'acked') k.unacked++ }
  return k
}
export function markdown(r) {
  const out = [`# ${r.kind === 'before' ? 'Before it runs' : 'What drifted'}: ${r.title}`, '', `${r.at} · against ${r.base || 'no base'}${r.delta ? ` · delta \`${r.delta.shown}\` (design \`${r.delta.spec}\`)` : ' · no delta'}`, '']
  if ((r.checkouts || []).length) out.push(`Checkouts read: ${r.checkouts.map((c) => `\`${c.repo}\` at \`${c.path}\` (${checkoutText(c)})`).join(' · ')}`, '')
  if (r.kind === 'recap') {
    out.push(`## Drift from the plan (${r.drift.length})`, '')
    if (!r.drift.length) out.push('None: everything planned was built as planned, and nothing else changed.', '')
    for (const kind of [...new Set(r.drift.map((d) => d.kind))]) {
      out.push(`**${kind}** — ${EXPLAIN[kind] || ''}`, '', ...r.drift.filter((d) => d.kind === kind).map((d) => `- ${d.text}`), '')
    }
  }
  const bySlice = new Map()
  for (const t of r.tasks) { const k = sliceKey(t.slice); if (!bySlice.has(k)) bySlice.set(k, { tasks: [], items: [] }); bySlice.get(k).tasks.push(t) }
  for (const i of r.items) { const k = sliceKey(i.slice); if (!bySlice.has(k)) bySlice.set(k, { tasks: [], items: [] }); bySlice.get(k).items.push(i) }
  const order = [...bySlice.keys()].sort((a, b) => (a === 'no slice') - (b === 'no slice') || a.localeCompare(b, undefined, { numeric: true }))
  out.push(r.kind === 'before' ? '## Each batch: its tasks and what it changes' : '## Each batch, against the plan', '')
  if (!order.length) out.push('No task and no planned change.', '')
  for (const k of order) {
    const s = bySlice.get(k)
    out.push(`### ${k}`, '')
    if (s.tasks.length) out.push(...s.tasks.map((t) => `- task ${t.id}${t.repo ? ` (${t.repo})` : ''}${t.title ? `: ${t.title}` : ''}`), '')
    for (const part of ['data', 'architecture', 'flows', 'reach']) {
      const xs = s.items.filter((i) => i.part === part)
      if (!xs.length) continue
      out.push(`**${part === 'data' ? 'Data model' : part === 'architecture' ? 'Architecture' : part === 'flows' ? 'User flows' : 'Reach'}**`, '')
      for (const i of xs) {
        out.push(`- \`${i.id}\` ${i.op} \`${i.target}\` · **${i.state.replace('-', ' ')}** · ${i.ack === 'acked' ? `acknowledged by ${i.by}` : i.ack === 'stale' ? 'acknowledgement stale' : 'not acknowledged'}`)
        for (const d of i.detail) out.push(`  - ${d}`)
        if (i.after && !i.detail.length) out.push(`  - planned: ${JSON.stringify(i.after)}`)
        if (i.guarantee) out.push(`  - guarantee: ${i.guarantee}`)
        out.push(`  - why: ${i.why}`)
      }
      out.push('')
    }
  }
  if (r.rules.length) {
    out.push('## User flows rules', '')
    out.push(...r.rules.map((x) => `- ${x.holds ? '✓' : '✗'} ${x.map}: ${x.id}: ${x.says}${x.holds ? '' : ` — ${x.text}`}`), '')
  }
  if (r.design) out.push(...designMarkdown(r), '')
  if (r.answer) out.push('## The graph\'s answer (graph_changes)', '', '```', r.answer, '```', '')
  return out.join('\n')
}

// ── the project's side: the graph, the delta, the maps ─────────────────────────────────────────
async function gather(root, { delta: deltaArg, base, checkouts = null }) {
  const { loadProject, checkoutState } = await import(path.join(GRAPH, 'project.mjs'))
  const { scanDeltas, confinedDelta } = await import(path.join(GRAPH, 'docs.mjs'))
  const { parseDelta, changeHash } = await import(path.join(GRAPH, 'data', 'delta.mjs'))
  const { call } = await import(path.join(GRAPH, 'commands.mjs'))
  const { readFlows, analyze, loadFlowIndex } = await import(path.join(GRAPH, 'flows.mjs'))
  const { docRoots } = await import(path.join(GRAPH, 'docs.mjs'))
  const project = loadProject(root, { checkouts })
  let file = null
  if (deltaArg) file = confinedDelta(project, deltaArg)
  else { const all = project.root ? scanDeltas(project) : []; file = all[0] || null }
  const parsed = file ? parseDelta(file.text) : { delta: null, errors: [] }
  if (file && !parsed.delta) throw new Error(`the delta ${file.shown} does not validate: ${parsed.errors.slice(0, 3).join('; ')}`)
  const answer = await call('graph_changes', { ...(file ? { delta: file.shown } : {}), ...(base ? { base } : {}) }, { root: project.root, checkouts }).catch((e) => `graph_changes failed: ${e.message}`)
  const read = readAnswer(answer)
  const items = parsed.delta ? deltaItems(parsed.delta, read, changeHash) : []
  // the rules of every map, on the working tree
  let rules = []
  // a set's index gone since graph_changes is built again by openIndex; a hub with no index has no rules
  if (project.root && (existsSync(project.dbPath) || (project.checkouts.length && existsSync(project.hubDbPath)))) {
    const { openIndex } = await import(path.join(GRAPH, 'commands.mjs'))
    const db = await openIndex(project)
    const idx = loadFlowIndex(db)
    db.close()
    rules = readFlows(project.architectureDir).filter((d) => d.doc).flatMap((d) => (analyze(d.doc, idx, docRoots(project)).rules || []).map((x) => ({ map: d.file, ...x })))
  }
  const baseLine = /against the model and the branch against ([^:]+):/.exec(answer) || /against (\S+ @ \S+)/.exec(answer)
  return { project, file, delta: parsed.delta, answer, read, items, rules, base: base || (baseLine ? baseLine[1] : null), checkouts: checkoutsRead(project, checkoutState) }
}

// Each repository's checkout as this report read it: [{ repo, path, branch, head, given }], `given`
// when --checkout named it in place of the configured one; branch null when detached.
function checkoutsRead(project, checkoutState) {
  const given = new Set((project.checkouts || []).map((c) => c.name))
  return project.repos.map((r) => ({ repo: r.name, path: r.abs, ...checkoutState(r.abs), given: given.has(r.name) }))
}
// One checkout in words: `<branch> @ <head>`, and whether --checkout gave it.
export const checkoutText = (c) => `${c.branch || 'detached'} @ ${c.head || 'no commit'}${c.given ? ', given with --checkout' : ''}`

// ── the review's diagrams (review-svg.mjs): standalone SVG files beside the report ─────────────
// The change as pictures, in D1's order (spec 2026-12-09): the user flows maps with the plan (before)
// or the result (recap) over them, focused on the change; the tables the review touches with each
// change marked and their foreign key neighbours in gray; the architecture, when the delta changes it.
// What grimoire-live's pane draws where no page runs, and what the page opens on. Each one's today form
// too (review-svg.mjs `form: 'today'`): the videos show it, then the change.
// → [{ kind: 'flows' | 'tables' | 'arch', title, file (beside the report), alt, svg,
//      today: { title, file, alt, svg } | null }]
const ROW_MARK = {
  before: (i) => (i.state === 'planned-built' ? 'built' : i.state === 'built-differently' ? 'diff' : i.op === 'add' ? 'add' : i.op === 'remove' ? 'rm' : 'chg'),
  recap: (i) => (i.state === 'planned-built' ? 'built' : i.state === 'built-differently' ? 'diff' : i.op === 'add' ? 'pend' : i.op === 'remove' ? 'rm' : 'chg'),
}
// Each card also carries its foreign keys (rels), and, unless `neighbours` is false, the tables one
// foreign key away from a touched one follow as gray neighbours: their key columns and a count of the
// rest (the Data tab's neighbour rule, data-view.mjs neighbours).
export function tableCards(kind, items, unplanned, { model, baseModel = null, parseTarget, neighbours = true }) {
  const cards = new Map()
  const lower = (s) => String(s).toLowerCase()
  const storeOf = (m, id) => (m && m.stores || []).find((x) => lower(x.id) === lower(id)) || null
  const find = (m, t) => { const st = storeOf(m, t.storeId); return st ? st.entities.find((e) => lower(e.name) === lower(t.entity)) || null : null }
  const typeOf = (f) => (f.type && typeof f.type === 'object' ? f.type.raw || f.type.norm || '' : f.type || '')
  const pkOf = (e) => new Set(((e.keys || []).find((k) => k.role === 'primary') || { parts: [] }).parts)
  const rowsOf = (e) => { const pk = pkOf(e); return (e.fields || []).map((f) => ({ name: f.name, type: typeOf(f), nullable: f.nullable, pk: pk.has(f.name) })) }
  // a relation as the drawing reads it, its target named as its store declares it
  const relsOf = (list, st) => (Array.isArray(list) ? list : []).filter((r) => r && Array.isArray(r.columns) && r.columns.length && r.to).map((r) => {
    const to = st ? st.entities.find((e) => lower(e.name) === lower(r.to)) : null
    return { columns: r.columns, to: to ? to.name : String(r.to), toColumns: Array.isArray(r.toColumns) ? r.toColumns : [] }
  })
  const card = (t) => {
    const k = `${t.storeId}\0${lower(t.entity)}`
    if (!cards.has(k)) { const e = find(model, t); cards.set(k, { store: t.storeId, name: e ? e.name : t.entity, isNew: !e, rows: e ? rowsOf(e) : [], rels: e ? relsOf(e.relations, storeOf(model, t.storeId)) : [] }) }
    return cards.get(k)
  }
  const label = (t) => (t.kind === 'field' ? t.el.name : t.kind === 'index' ? `index ${t.el.name}` : t.kind === 'key' ? `${t.el.role} key (${t.el.parts.join(', ')})` : t.kind === 'relation' ? `(${t.el.columns.join(', ')}) → ${t.el.to}` : t.entity)
  for (const i of items.filter((x) => x.part === 'data')) {
    const t = parseTarget(i.target)
    if (t.error) continue
    const c = card(t), mark = ROW_MARK[kind](i)
    const note = `${i.id}: ${i.op} · ${(i.detail || []).filter((d) => !/^why:/.test(d)).join(' · ') || (i.after ? JSON.stringify(i.after) : '')} · why: ${i.why}`
    if (t.kind === 'entity') {
      if (c.isNew && i.after && Array.isArray(i.after.fields)) {
        for (const f of i.after.fields) c.rows.push({ name: f.name, type: typeOf(f), nullable: f.nullable, mark, note })
        c.rels.push(...relsOf(i.after.relations, storeOf(model, t.storeId)))
      } else c.rows.forEach((r) => { r.mark = r.mark || mark; r.note = r.note || note })
      continue
    }
    if (t.kind === 'relation' && t.el && Array.isArray(t.el.columns) && t.el.columns.length) { // the line it adds, removes or changes
      const [rel] = relsOf([t.el], storeOf(model, t.storeId))
      const same = c.rels.find((r) => r.columns.join() === rel.columns.join() && lower(r.to) === lower(rel.to))
      if (same) same.mark = mark
      else c.rels.push({ ...rel, mark })
    }
    const name = label(t)
    const row = c.rows.find((r) => r.name.toLowerCase() === name.toLowerCase())
    if (row) Object.assign(row, { mark, note })
    else c.rows.push({ name, type: t.kind === 'field' && i.after ? i.after.type || '' : '', nullable: i.after ? i.after.nullable : undefined, mark, note })
  }
  // recap: what the branch changed that no change planned, on its table (a table nobody planned gets a card)
  for (const u of kind === 'recap' ? unplanned.filter((x) => x.part === 'data') : []) {
    const m = /^([+~-]) (\S+)/.exec(u.line)
    if (!m) continue
    const t = parseTarget(m[2])
    if (t.error) continue
    const c = card(t), name = label(t)
    if (t.kind === 'entity') { c.rows.forEach((r) => { r.mark = r.mark || (m[1] === '-' ? 'gone' : 'unpl') }); if (m[1] === '-' && !c.rows.length) { const e = find(baseModel, t); if (e) c.rows.push(...rowsOf(e).map((r) => ({ ...r, mark: 'gone' }))) } continue }
    const row = c.rows.find((r) => r.name.toLowerCase() === name.toLowerCase())
    const mark = m[1] === '-' ? 'gone' : 'unpl', note = `not in the plan: ${u.line}`
    if (row) Object.assign(row, { mark, note })
    else { const was = m[1] === '-' && find(baseModel, t); const f = was && t.kind === 'field' ? (was.fields || []).find((x) => x.name.toLowerCase() === t.el.name.toLowerCase()) : null; c.rows.push({ name, type: f ? typeOf(f) : '', nullable: f ? f.nullable : undefined, mark, note }) }
  }
  const touched = [...cards.values()]
  if (!neighbours) return touched
  // one hop of foreign keys, either way, in the touched tables' own store
  const near = new Map()
  for (const c of touched) {
    const st = storeOf(model, c.store)
    if (!st) continue
    for (const e of st.entities) {
      const k = `${c.store}\0${lower(e.name)}`
      if (cards.has(k) || near.has(k)) continue
      const into = (e.relations || []).filter((r) => r && lower(r.to) === lower(c.name))
      const from = c.rels.filter((r) => lower(r.to) === lower(e.name))
      if (!into.length && !from.length) continue
      const keys = new Set([...pkOf(e), ...into.flatMap((r) => r.columns || []), ...from.flatMap((r) => r.toColumns)])
      const rows = rowsOf(e).filter((r) => keys.has(r.name))
      near.set(k, { store: c.store, name: e.name, neighbour: true, rows, more: (e.fields || []).length - rows.length, rels: relsOf(e.relations, st) })
    }
  }
  return [...touched, ...near.values()]
}

// A drawing that draws nothing: no state, component or table in it (each carries its data-id or data-tbl).
export const drawsNothing = (svg) => !/ data-(?:id|tbl)="/.test(String(svg || ''))

async function diagramsOf(kind, g, { base, dir }) {
  const out = []
  const { flowsSvg, tablesSvg, archSvg, overlayArch, MARK_WORD } = await import(path.join(GRAPH, 'review-svg.mjs'))
  const counts = (marks) => { const k = {}; for (const m of marks) if (m) k[m] = (k[m] || 0) + 1; return Object.entries(k).map(([m, n]) => `${n} ${MARK_WORD[m]}`).join('; ') }
  const word = kind === 'before' ? 'the plan over it' : 'what was built against the plan'
  // the today form's name: before the plan runs it is today; in the recap, what was there before the run
  const now = kind === 'before' ? 'today' : 'before the run'
  const todayOf = (svg, meta) => (svg && !drawsNothing(svg) ? { ...meta, svg } : null)
  const resolved = base && g.project.root ? (await import(path.join(GRAPH, 'data', 'base.mjs'))).resolveBase(g.project, { explicit: base }) : null
  const baseOk = resolved && !resolved.error ? resolved : null
  const save = (d) => { writeAtomic(d.file, d.svg); if (d.today) writeAtomic(d.today.file, d.today.svg); out.push(d) }
  // the user flows maps, focused on the change: each changed state and step, one step either side
  try {
    const { currentFlows, flowsAt, flowsDeltaStates, overlayFlows } = await import(path.join(GRAPH, 'flows-change.mjs'))
    const current = currentFlows(g.project)
    const at = kind === 'recap' && baseOk ? flowsAt(g.project, baseOk) : null
    const before = at && at.list ? at.list : null
    if (current.length && ((g.delta && (g.delta.flows || []).length) || before)) {
      const st = flowsDeltaStates((g.delta && g.delta.flows) || [], current, { before })
      for (const o of overlayFlows(current, st, { before })) {
        const marks = [...Object.values(o.marks.states), ...o.marks.steps]
        if (!marks.some(Boolean)) continue
        const title = `${o.doc.title}: ${word}`
        const svg = flowsSvg({ doc: o.doc, marks: o.marks, notes: o.notes, title, focus: true })
        if (!svg) continue
        const stem = path.join(dir, `${kind}.flows-${o.map.replace(/[^A-Za-z0-9._-]+/g, '-')}`), was = `${o.doc.title}: ${now}`
        const today = todayOf(flowsSvg({ doc: o.doc, marks: o.marks, notes: o.notes, title: was, focus: true, form: 'today' }), { title: was, file: `${stem}.today.svg`, alt: `${o.doc.title}, user flows, with no change marked` })
        save({ kind: 'flows', title, file: `${stem}.svg`, alt: `${o.doc.title}, user flows: ${counts(marks)}`, svg, today })
      }
    }
  } catch {}
  // the tables the review touches, and one hop of foreign key neighbours in gray
  try {
    if (g.items.some((i) => i.part === 'data') || (kind === 'recap' && g.read.unplanned.some((u) => u.part === 'data'))) {
      const { openIndex } = await import(path.join(GRAPH, 'commands.mjs'))
      const { Graph } = await import(path.join(GRAPH, 'query.mjs'))
      const { parseTarget } = await import(path.join(GRAPH, 'data', 'delta.mjs'))
      const db = await openIndex(g.project)
      let model
      try { model = new Graph(db).currentModel(db.prepare('SELECT name FROM repos').all().map((r) => r.name)) } finally { db.close() }
      let baseModel = null
      if (kind === 'recap' && baseOk) { try { baseModel = (await (await import(path.join(GRAPH, 'data', 'base.mjs'))).modelAt(g.project, baseOk)).model } catch {} }
      const cards = tableCards(kind, g.items, g.read.unplanned, { model, baseModel, parseTarget })
      const touched = cards.filter((c) => !c.neighbour), near = cards.length - touched.length
      if (touched.length) {
        const which = `${touched.length === 1 ? 'The table' : `${touched.length} tables`} this ${kind === 'before' ? 'plan changes' : 'run changed'}`
        const title = `${which}: ${kind === 'before' ? 'now, and what is planned' : 'as built, against the plan'}`
        const grays = near ? `; ${near} neighbour${near === 1 ? '' : 's'} in gray` : ''
        const svg = tablesSvg(cards, { title })
        const today = todayOf(tablesSvg(cards, { title: `${which}: ${now}`, form: 'today' }), { title: `${which}: ${now}`, file: path.join(dir, `${kind}.tables.today.svg`), alt: `${touched.filter((c) => !c.isNew).map((c) => c.name).join(', ')}, with no change marked${grays}` })
        if (svg) save({ kind: 'tables', title, file: path.join(dir, `${kind}.tables.svg`), alt: `${touched.map((c) => c.name).join(', ')}: ${counts(touched.flatMap((c) => c.rows.map((r) => r.mark)))}${grays}`, svg, today })
      }
    }
  } catch {}
  // the architecture, drawn only when the delta changes it: its changes and one hop around them
  try {
    const items = g.items.filter((i) => i.part === 'architecture')
    if (items.length) {
      const { currentDiagrams } = await import(path.join(GRAPH, 'arch-change.mjs'))
      const ovs = overlayArch(currentDiagrams(g.project), items)
      for (const o of ovs) {
        const name = o.doc.title || 'Architecture', title = `${name}: ${word}`
        const svg = archSvg({ doc: o.doc, marks: o.marks, notes: o.notes, title })
        if (!svg) continue
        const stem = ovs.length === 1 || !o.file ? '' : `-${path.basename(o.file).replace(/\.architecture\.json$/, '').replace(/[^A-Za-z0-9._-]+/g, '-')}`
        const today = todayOf(archSvg({ doc: o.doc, marks: o.marks, notes: o.notes, title: `${name}: ${now}`, form: 'today' }), { title: `${name}: ${now}`, file: path.join(dir, `${kind}.arch${stem}.today.svg`), alt: `${name}, architecture, with no change marked` })
        save({ kind: 'arch', title, file: path.join(dir, `${kind}.arch${stem}.svg`), alt: `${name}, architecture: ${counts([...Object.values(o.marks.components), ...o.marks.connections])}`, svg, today })
      }
    }
  } catch {}
  return out
}

const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z').replace('T', '-')
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
function writeAtomic(file, text) { const tmp = `${file}.tmp-${process.pid}`; writeFileSync(tmp, text); renameSync(tmp, file) }
export function reportsDir(root) { return path.join(root, '.grimoire', 'changes') }

export async function makeReport(kind, { root, delta = null, base = null, tasksFile = null, resultFile = null, id = null, title = null, checkouts = null, design = null, sigma = null, now = new Date() }) {
  const g = await gather(root, { delta, base, checkouts })
  const tasks = readTasks(tasksFile)
  const result = resultFile ? JSON.parse(readFileSync(resultFile, 'utf8')) : null
  const unplanned = kind === 'recap' ? g.read.unplanned : []
  const t = title || (g.delta ? path.basename(g.delta.spec || g.file.shown).replace(/\.(md|json)$/, '') : path.basename(g.project.root))
  const rid = id || `${stamp(now)}-${slug(t) || 'run'}`
  if (!ID.test(rid)) throw new Error(`id ${JSON.stringify(rid)}: letters, digits, . _ - only`)
  // a bad --design is refused before the report's folder is made: it leaves nothing behind
  const folder = designFolderOf(g.project.root, g.file ? g.file.abs : null, design)
  if (design && !folder) throw new Error(`--design ${design}: no canvas.json there: not a design folder`)
  const dir = path.join(reportsDir(g.project.root), rid)
  mkdirSync(dir, { recursive: true })
  // the designed screens, drawn and paired (D5, D9): in the recap, a designed state the capture lacks is drift
  const designed = folder ? designOf(kind, folder, { root: g.project.root, dir, hub: sigma ? path.resolve(root, sigma) : null }) : null
  const drift = kind === 'recap' ? [...driftOf({ items: g.items, unplanned, tasks, result, rules: g.rules }), ...designDrift(designed)] : []
  const r = {
    schema: SCHEMA, kind, id: rid, title: t, at: now.toISOString(), base: g.base, checkouts: g.checkouts,
    delta: g.file ? { shown: g.file.shown, spec: g.delta.spec } : null,
    tasks, items: g.items, unplanned, rules: g.rules, drift,
    counts: counts(g.items, drift), answer: g.answer,
    ...(designed ? { design: designed } : {}),
    ...(kind === 'recap' ? { explain: EXPLAIN } : {}),
  }
  // its diagrams, beside it: what the pane draws (their paths kept in the report) and what its page opens on
  const drawn = await diagramsOf(kind, g, { base, dir })
  r.diagrams = drawn.map(({ svg, today, ...d }) => ({ ...d, file: path.basename(d.file), today: today ? { title: today.title, file: path.basename(today.file), alt: today.alt } : null }))
  writeAtomic(path.join(dir, `${kind}.json`), JSON.stringify(r, null, 2) + '\n')
  writeAtomic(path.join(dir, `${kind}.md`), markdown(r))
  // the page of its own: the before page (the plan, batch by batch, drawn over the models) or the after
  // page (what was built, what drifted and why), from the graph page's renderer (render.mjs VIEWS). A page
  // may be shared: it carries each checkout's repository, branch and head, never its local path.
  let page = null, pageWhy = null
  try {
    const { renderGraph } = await import(path.join(GRAPH, 'render.mjs'))
    const html = await renderGraph(g.project, { view: kind === 'before' ? 'before' : 'after', review: { ...r, checkouts: r.checkouts.map(({ path: _local, ...c }) => c), drawings: drawn.map((d) => ({ kind: d.kind, title: d.title, alt: d.alt, svg: d.svg })), screens: screensOf(kind, r.design, dir) }, delta: g.file ? g.file.shown : null, base: base || null })
    page = path.join(dir, `${kind}.html`)
    writeAtomic(page, html)
  } catch (e) { pageWhy = e.message }
  return { report: r, dir, page, pageWhy }
}

// ── the designed screens: drawn offline, then beside today (before) or beside what was built (recap) ──
const DESIGN_CLI = path.join(HERE, 'design.mjs')
// The design folder of a report: --design, else the one beside the delta (<x>.design/ for <x>.delta.json).
// Null when there is none: a design folder holds canvas.json.
export function designFolderOf(root, deltaFile, given) {
  const folder = given ? path.resolve(root, given) : deltaFile && /\.delta\.json$/.test(deltaFile) ? deltaFile.replace(/\.delta\.json$/, '.design') : null
  return folder && existsSync(path.join(folder, 'canvas.json')) ? folder : null
}
// Why a child process failed, for a reason: it could not run or was stopped (its error), else the last
// line it wrote to stderr (design.mjs says a crash in one line there), else its exit code.
const lastLine = (r) => (r.error ? r.error.message : (r.stderr || '').trim().split('\n').at(-1) || `exit ${r.status}`)
// Draws the design's artboards into <dir>/design/ and pairs each one: what the report keeps, each path
// relative to the report's folder. A built picture is copied beside them (design/built/), so the report
// reads alone once the capture moves on.
export function designOf(kind, folder, { root, dir, hub = null }) {
  const out = path.join(dir, 'design')
  const head = { folder: path.relative(root, folder).split(path.sep).join('/') || '.', canvas: null }
  const drawn = spawnSync(process.execPath, [DESIGN_CLI, 'render', folder, out], { encoding: 'utf8', timeout: 600000 })
  // render exits 1 only when an artboard is not drawn (each says why); anything else is a render that
  // could not run (2: not a design folder, a crash), its reason on stderr
  if (drawn.status !== 0 && drawn.status !== 1) return { ...head, why: `design.mjs render failed: ${lastLine(drawn)}`, boards: [] }
  const paired = spawnSync(process.execPath, [DESIGN_CLI, 'pair', folder, '--render', out, ...(kind === 'recap' && hub ? ['--hub', hub] : [])], { encoding: 'utf8', timeout: 120000 })
  let pairs
  try { pairs = JSON.parse(paired.stdout) } catch { return { ...head, why: `design.mjs pair failed: ${lastLine(paired)}`, boards: [] } }
  const rel = (file) => (file ? path.relative(dir, file).split(path.sep).join('/') : null)
  const copyBuilt = (b) => {
    if (!b.image) return null
    const to = path.join(out, 'built', `${b.app}-${b.platform}-${b.state}.png`)
    mkdirSync(path.dirname(to), { recursive: true })
    writeFileSync(to, readFileSync(b.image))
    return rel(to)
  }
  const pngOf = (file) => { const b = pairs.boards.find((x) => x.file === file); return b ? rel(b.designed.png) : null }
  const boards = pairs.boards.map((b) => ({
    file: b.file, title: b.title, role: b.role, state: b.state, route: b.route,
    designed: { png: rel(b.designed.png), size: b.designed.size, cause: b.designed.cause },
    today: b.today ? { file: b.today, png: pngOf(b.today) } : null,
    ...(kind === 'recap' ? { built: b.built ? { ...b.built, image: copyBuilt(b.built) } : null } : {}),
  }))
  return { ...head, canvas: pairs.canvas, why: null, ...(kind === 'recap' ? { states: pairs.states } : {}), boards }
}
// Each designed state the capture does not hold, as drift: a recap only.
export function designDrift(design) {
  return (design ? design.boards : []).filter((b) => b.built && b.built.missing).map((b) => ({ kind: 'design-missing', text: `screen ${b.file} (${b.state || b.route || 'no state'}): ${b.built.missing}` }))
}
// The designed screens in words, for <kind>.md.
export function designMarkdown(r) {
  const d = r.design
  const out = [r.kind === 'recap' ? '## Designed beside built' : '## The designed screens', '', `The design \`${d.folder}\`${d.canvas ? ` (canvas \`${d.canvas}\`)` : ''}.`, '']
  if (d.why) return [...out, d.why]
  const drawnText = (b) => (b.designed.png ? `drawn (\`${b.designed.png}\`)` : `not drawn: ${b.designed.cause ? b.designed.cause.text : 'not rendered'}`)
  for (const b of d.boards.filter((x) => x.role !== 'today')) {
    const of = b.state || b.route || 'no state'
    const beside = r.kind === 'recap'
      ? ` · built: ${b.built ? (b.built.image ? `\`${b.built.image}\`` : `missing: ${b.built.missing}`) : 'not read'}`
      : b.today ? ` · today: \`${b.today.file}\`` : ''
    out.push(`- \`${b.file}\` (${b.role}, ${of}): ${drawnText(b)}${beside}`)
  }
  return out
}
// The most bytes of pictures one page inlines: past it, a picture is a card that says so.
export const MAX_INLINE_BYTES = 8 * 1048576
const bytesText = (n) => (n >= 1048576 ? `${Math.round((n / 1048576) * 10) / 10} MB` : `${n} bytes`)
// The screens as the page shows them: each new or changed artboard, its picture beside today's (before)
// or beside the build's (recap), each picture inline, in page order, until the page holds `maxInline`
// bytes of them; a side with no picture says why (not drawn, missing, too large to inline, unreadable).
export function screensOf(kind, design, dir, { maxInline = MAX_INLINE_BYTES } = {}) {
  if (!design) return []
  let inlined = 0
  // the side with its picture inline, or the reason it has none
  const inline = (label, rel) => {
    let bytes
    try { bytes = readFileSync(path.join(dir, rel)) } catch { return { label, src: null, why: `its picture ${rel} could not be read` } }
    if (inlined + bytes.length > maxInline) return { label, src: null, why: `too large to inline: ${rel} (the page inlines at most ${bytesText(maxInline)} of pictures)` }
    inlined += bytes.length
    return { label, src: `data:image/png;base64,${bytes.toString('base64')}`, why: null }
  }
  const why = (b) => (b.designed.cause ? b.designed.cause.text : 'not rendered')
  const today = (b) => (b.today
    ? (b.today.png ? inline('Today', b.today.png) : { label: 'Today', src: null, why: `today's artboard ${b.today.file} is not drawn` })
    : { label: 'Today', src: null, why: b.role === 'new' ? 'a new screen: nothing today' : 'the design has no today artboard of this state' })
  const built = (b) => (b.built
    ? (b.built.image ? inline('Built', b.built.image) : { label: 'Built', src: null, why: b.built.missing })
    : { label: 'Built', src: null, why: 'not read' })
  return design.boards.filter((b) => b.role !== 'today').map((b) => {
    const designed = b.designed.png ? inline('Designed', b.designed.png) : { label: 'Designed', src: null, why: why(b) }
    return {
      file: b.file, title: b.title || b.file, role: b.role, state: b.state || b.route || null, canvas: design.canvas, folder: design.folder,
      designed, beside: kind === 'recap' ? built(b) : today(b),
    }
  })
}

// Who acknowledges: the git user.name the root sees, else the system user (as the graph page's server)
function whoAmI(root) {
  const r = spawnSync('git', ['-C', root, 'config', 'user.name'], { encoding: 'utf8', timeout: 5000 })
  const name = r.status === 0 ? r.stdout.trim() : ''
  try { return name || userInfo().username } catch { return name || 'unknown' }
}

export async function acknowledge({ root, id, changes = [], all = false, by = null, now = new Date() }) {
  if (!ID.test(id || '')) throw new Error('--id names a report: letters, digits, . _ - only')
  const dir = path.join(reportsDir(root), id)
  const kinds = KINDS.filter((k) => existsSync(path.join(dir, `${k}.json`)))
  if (!kinds.length) throw new Error(`no report ${id} in ${reportsDir(root)}`)
  const reports = kinds.map((k) => JSON.parse(readFileSync(path.join(dir, `${k}.json`), 'utf8')))
  const who = by || whoAmI(root), at = now.toISOString()
  const wanted = all ? [...new Set(reports.flatMap((r) => r.items.filter((i) => i.ack !== 'acked').map((i) => i.id)))] : changes
  let written = []
  const shown = (reports.find((r) => r.delta) || {}).delta
  if (wanted.length) {
    if (!shown) throw new Error('the report has no delta: there is no change to acknowledge, only the report itself')
    const { loadProject } = await import(path.join(GRAPH, 'project.mjs'))
    const { confinedDelta } = await import(path.join(GRAPH, 'docs.mjs'))
    const { parseDelta, changeHash, setAcks } = await import(path.join(GRAPH, 'data', 'delta.mjs'))
    const project = loadProject(root)
    const file = confinedDelta(project, shown.shown)
    const { delta, errors } = parseDelta(file.text)
    if (!delta) throw new Error(`the delta does not validate: ${errors[0]}`)
    let text = file.text
    for (const list of ['data', 'architecture', 'flows', 'reach']) {
      const edits = []
      ;(delta[list] || []).forEach((c, i) => { if (wanted.includes(c.id)) edits.push([i, { by: who, at, hash: changeHash(c) }]) })
      if (edits.length) { text = setAcks(text, edits, list); written.push(...edits.map(([i]) => delta[list][i].id)) }
    }
    const unknown = wanted.filter((x) => !written.includes(x))
    if (unknown.length) throw new Error(`no change ${unknown.join(', ')} in ${shown.shown}`)
    writeAtomic(file.abs, text)
  }
  const ackFile = path.join(dir, 'ack.json')
  const prev = existsSync(ackFile) ? JSON.parse(readFileSync(ackFile, 'utf8')) : { reports: {}, changes: {} }
  for (const k of kinds) if (all || !changes.length) prev.reports[k] = { by: who, at }
  for (const c of written) prev.changes[c] = { by: who, at }
  writeAtomic(ackFile, JSON.stringify(prev, null, 2) + '\n')
  return { by: who, at, kinds, changes: written }
}

// The page's tabs (render.mjs VIEWS before and after), and the one each drawing's model is on
export const PAGE_TABS = ['review', 'data', 'architecture', 'flows']
export const TAB_OF = { tables: 'data', arch: 'architecture', flows: 'flows' }

// The system's opener for a file: open on macOS, start on Windows, xdg-open elsewhere
export function openerFor(platform = process.platform) {
  if (platform === 'darwin') return (file) => ['open', file]
  if (platform === 'win32') return (file) => ['cmd', '/c', 'start', '', file]
  return (file) => ['xdg-open', file]
}

// Opens a report's page in the browser, on one of its tabs when asked. A tab is the page's own anchor
// (before.html#data), and macOS's opener drops an anchor from a file: URL: so the tab goes through a
// page of one line beside the report, <kind>.<tab>.html, that moves the browser to the anchor.
// → { opened: the file handed to the opener, page }
export function openReview({ root, id, kind = null, tab = null, run = (argv) => spawnSync(argv[0], argv.slice(1), { stdio: 'ignore', timeout: 10000 }), opener = openerFor() }) {
  if (!ID.test(id || '')) throw new Error('--id names a report: letters, digits, . _ - only')
  if (kind !== null && !KINDS.includes(kind)) throw new Error(`--kind is one of ${KINDS.join(', ')}`)
  if (tab !== null && !PAGE_TABS.includes(tab)) throw new Error(`--tab is one of ${PAGE_TABS.join(', ')}`)
  const dir = path.join(reportsDir(root), id)
  // the kind asked for, else the newest page: the recap once the run ended
  const k = kind || [...KINDS].reverse().find((x) => existsSync(path.join(dir, `${x}.html`)))
  const page = k ? path.join(dir, `${k}.html`) : null
  if (!page || !existsSync(page)) throw new Error(`no page for report ${id}${kind ? ` (${kind})` : ''} in ${reportsDir(root)}`)
  let opened = page
  if (tab && tab !== 'review') {
    opened = path.join(dir, `${k}.${tab}.html`)
    const to = `${k}.html#${tab}`
    writeAtomic(opened, `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=${to}"><title>${k} · ${tab}</title><a href="${to}">${to}</a>\n`)
  }
  const r = run(opener(opened))
  if (r && (r.error || r.status !== 0)) throw new Error(`the opener did not open ${opened}${r.error ? `: ${r.error.message}` : ` (exit ${r.status})`}`)
  return { opened, page }
}

// Every report, newest first: [{ id, kinds, title, at, counts, drift, acked: { before?, recap? }, toAck }]
export function listReports(root) {
  const dir = reportsDir(root)
  if (!existsSync(dir)) return []
  const out = []
  for (const id of readdirSync(dir)) {
    if (!ID.test(id)) continue
    const d = path.join(dir, id)
    try { if (!statSync(d).isDirectory()) continue } catch { continue }
    const ack = existsSync(path.join(d, 'ack.json')) ? JSON.parse(readFileSync(path.join(d, 'ack.json'), 'utf8')) : { reports: {}, changes: {} }
    for (const kind of KINDS) {
      const f = path.join(d, `${kind}.json`)
      if (!existsSync(f)) continue
      let r
      try { r = JSON.parse(readFileSync(f, 'utf8')) } catch { continue }
      const open = (r.items || []).filter((i) => i.ack !== 'acked' && !ack.changes[i.id])
      out.push({
        id, kind, root, title: r.title, at: r.at, base: r.base, delta: r.delta ? r.delta.shown : null,
        counts: r.counts, drift: (r.drift || []).slice(0, 30), acked: ack.reports[kind] || null,
        toAck: open.map((i) => ({ id: i.id, part: i.part, op: i.op, target: i.target, state: i.state, why: i.why, ...(i.guarantee ? { guarantee: i.guarantee } : {}), detail: (i.detail || []).slice(0, 3) })),
        tasks: (r.tasks || []).length, rules: (r.rules || []).map((x) => ({ id: x.id, holds: x.holds, says: x.says })),
        md: path.join(d, `${kind}.md`),
        page: existsSync(path.join(d, `${kind}.html`)) ? path.join(d, `${kind}.html`) : null,
        diagrams: (r.diagrams || []).filter((x) => x && typeof x.file === 'string' && /^[A-Za-z0-9._-]+\.svg$/.test(x.file) && existsSync(path.join(d, x.file))).map((x) => ({ kind: x.kind, title: x.title, alt: x.alt, file: path.join(d, x.file) })),
        explain: Object.fromEntries([...new Set((r.drift || []).map((x) => x.kind))].map((k) => [k, EXPLAIN[k] || ''])),
      })
    }
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.kind === 'recap' ? -1 : 1))
}

async function main() {
  const a = process.argv.slice(2)
  const cmd = a[0]
  const opt = (k) => { const i = a.indexOf(`--${k}`); return i >= 0 && a[i + 1] !== undefined && !a[i + 1].startsWith('--') ? a[i + 1] : null }
  // --change <id> or --change=<id> (the pane's form: an id can never read as a flag)
  const many = (k) => a.flatMap((x, i) => (x.startsWith(`--${k}=`) ? [x.slice(k.length + 3)] : x === `--${k}` && a[i + 1] && !a[i + 1].startsWith('--') ? [a[i + 1]] : []))
  const root = path.resolve(opt('root') || '.')
  for (const k of ['base', 'delta', 'design', 'sigma']) if (opt(k) && opt(k).startsWith('-')) { console.error(`change-review: --${k} never starts with -`); process.exit(2) }
  if (cmd === 'before' || cmd === 'recap') {
    // --checkout <repo>=<dir>, repeatable, one per repository. Every way it can be wrong is a usage
    // error (exit 2), checked here before any work: no <repo>=, a repository named twice, one the
    // config does not have, a directory that is not there (project.mjs parseCheckouts, loadProject).
    let checkouts = null
    try {
      const { parseCheckouts, loadProject } = await import(path.join(GRAPH, 'project.mjs'))
      const given = many('checkout')
      if (a.some((x, i) => x === '--checkout' && (!a[i + 1] || a[i + 1].startsWith('--')))) given.push('')
      checkouts = parseCheckouts(given)
      if (checkouts) loadProject(root, { checkouts })
    } catch (e) {
      if (e.code !== 'EBADCHECKOUT') throw e
      console.error(`change-review: ${e.message}`)
      process.exit(2)
    }
    const { report, dir, page, pageWhy } = await makeReport(cmd, { root, delta: opt('delta'), base: opt('base'), tasksFile: opt('tasks'), resultFile: opt('result'), id: opt('id'), title: opt('title'), checkouts, design: opt('design'), sigma: opt('sigma') })
    const k = report.counts
    console.log(`${cmd} ${report.id}: ${k.changes} planned change(s)${cmd === 'recap' ? ` · ${k['planned-built']} built as planned · ${k.pending} pending · ${k['built-differently']} built differently · ${report.drift.length} drift item(s)` : ''} · ${k.unacked} to acknowledge`)
    for (const c of report.checkouts || []) console.log(`  checkout: ${c.repo} ${c.path} (${checkoutText(c)})`)
    for (const d of report.drift.slice(0, 12)) console.log(`  drift: ${d.kind}: ${d.text}`)
    console.log(path.join(dir, `${cmd}.md`))
    console.log(page || `no page: ${pageWhy}`)
    return
  }
  if (cmd === 'ack') {
    const changes = many('change')
    if (a.includes('--all') && changes.length) { console.error('change-review ack: --all or --change, not both'); process.exit(2) }
    const r = await acknowledge({ root, id: opt('id'), changes, all: a.includes('--all'), by: opt('by') })
    console.log(`acknowledged by ${r.by} at ${r.at}: ${r.changes.length ? `change(s) ${r.changes.join(', ')}` : `the ${r.kinds.join(' and ')} report`}`)
    return
  }
  if (cmd === 'open') {
    const r = openReview({ root, id: opt('id'), kind: opt('kind'), tab: opt('tab') })
    console.log(`opened ${r.opened}`)
    return
  }
  if (cmd === 'list') {
    const list = listReports(root)
    if (a.includes('--json')) { console.log(JSON.stringify({ schema: SCHEMA, reports: list })); return }
    if (!list.length) { console.log('no change review yet'); return }
    for (const r of list) console.log(`${r.id} · ${r.kind} · ${r.title} · ${r.counts.changes} change(s), ${r.drift.length} drift, ${r.toAck.length} to acknowledge${r.acked ? ` · acknowledged by ${r.acked.by}` : ''}`)
    return
  }
  console.error('usage: change-review.mjs before|recap|ack|open|list --root <project> …')
  process.exit(2)
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(`change-review: ${e.message}`); process.exit(1) })
