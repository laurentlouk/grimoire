#!/usr/bin/env node
// grimoire · done: is the feature a run was built for really done? (docs/specs/2026-12-16-factory-done-design.md)
// "The run ended" says that the tickets of one launch landed. This says whether everything is: each issue
// of the project, each line of the spec, each designed screen, and whatever the run left open. Only a
// person's test may stay open, in an issue of its own that blocks nothing.
//
//   node scripts/done.mjs items --run <run dir> [--root <dir>] [--also <spec>]…
//       what a judge must settle, as JSON: the spec's lines and its delta's changes, and what the run's
//       batches left open. --also: an earlier spec this one builds on, judged too, from then on
//   node scripts/done.mjs filed --run <run dir> <key> <issue id>
//       records the issue filed for an open point: the point closes when that issue does
//   node scripts/done.mjs check --run <run dir> [--root <dir>] [--code <checkout>]… [--design <folder>] [--json]
//       the verdict, printed and written to <run dir>/done/done.json. Exit 0: done. 1: not yet, each open
//       point listed. 3: only points that survived two batches are left: ask the owner. 2: it cannot say
//       (a wrong call, a file missing, or one read before the last batch).
//
// It reads, in the run folder:
//   result.json, landed.jsonl     what the last batch returned, and what landed
//   done/issues.json              the project's issues as the tracker lists them now:
//                                 [{ id, title, state: open | done | canceled, labels: [], blocks: [ids] }]
//   done/judged.json              the judge's answers (skills/factory/judge.md):
//                                 { spec: [{ id, verdict: done | human | dropped | open, evidence: ["path:line"], issue?, why? }],
//                                   leftovers: [{ key, verdict: done | dropped | open, evidence?, why? }],
//                                   found: [{ title, where, why }] }
//   done/screens/match.json       the built screens beside the designed ones (design.mjs match)
// and keeps done/ledger.json: each batch's open points, what every batch left, and the issues filed.
// Plain Node, no dependency.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { designHash } from './design.mjs'

export const HUMAN_LABEL = 'grimoire:human-test'
/** A minor note or a found edge case first seen after this batch is reported, and holds nothing. */
export const NOTE_BATCHES = 3
/** An open point seen after this many batches in a row is stuck. */
const STUCK_AFTER = 3
const VERDICTS = ['done', 'human', 'dropped', 'open']
const WHY_MIN = 15 // a reason, not "n/a"

/** It cannot say: exit 2. */
class Refuse extends Error {}
const refuse = (why) => { throw new Refuse(why) }

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v) => (typeof v === 'string' ? v.trim() : '')
const list = (v) => (Array.isArray(v) ? v : [])
const line = (v, max = 300) => { const s = text(v).replace(/\s+/g, ' '); return s.length > max ? `${s.slice(0, max - 1)}…` : s }
const sha = (s) => createHash('sha256').update(s).digest('hex')
const idOf = (v) => String(v ?? '').trim().replace(/^#/, '').toLowerCase()
const mtime = (file) => statSync(file).mtimeMs

function readJson(file, what) {
  if (!existsSync(file)) refuse(`${what} is missing: ${file}`)
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return refuse(`${what} is not JSON: ${file}`) }
}
function writeJson(file, value) {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(`${file}.part`, `${JSON.stringify(value, null, 2)}\n`)
  renameSync(`${file}.part`, file)
}

// ── the spec's lines ──

// Sections that promise nothing to build, and those that do. With none of the second kind, every section
// but the first kind is read: a spec written another way is judged whole, never skipped.
const SILENT = /^[\d. ]*(non-?goal|not goal)|out of scope|problem|context|background|source|consulted|self-answered|drift|reference|reach|measured|delta|question|left to the owner|glossary|appendix|not adopt/i
const PROMISES = [
  ['decision', /decision/i], ['slice', /slice/i], ['edge', /edge case|failure mode/i], ['done', /done when|acceptance|success criteri|criteria/i],
  ['screen', /screen|states\b/i], ['goal', /goal/i], ['item', /requirement|behaviou?r|scope|rules?\b|migration|limits/i],
]
const kindOfHeading = (title) => (SILENT.test(title) ? null : (PROMISES.find(([, re]) => re.test(title)) || [''])[0])
const OWN_ID = /^[*_`]*([A-Za-z]{1,3}\d{1,3}(?:\.\d+)?)[*_`]*(?=[\s.,:)—–-]|$)/
const NOT_GOAL = /^[*_]*(non-?goals?|not goals?|out of scope)\b/i

/** Each line of the spec that promises something: [{ id, kind, text }]. */
export function specItems(markdown) {
  const lines = String(markdown).replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, '')).split('\n')
  const sections = [] // { level, title, kind, lines }, kind null for a silent one
  let fence = false
  let open = []
  for (const raw of lines) {
    if (/^\s*(```|~~~)/.test(raw)) { fence = !fence; continue }
    const h = fence ? null : /^(#{1,6})\s+(.*?)\s*#*$/.exec(raw)
    if (h) {
      const level = h[1].length
      open = open.filter((s) => s.level < level)
      const own = level === 1 ? '' : kindOfHeading(h[2])
      const above = open[open.length - 1]
      const section = { level, title: h[2], kind: above && above.kind === null ? null : own === '' ? (above ? above.kind : '') : own, under: above, lines: [] }
      sections.push(section)
      open.push(section)
    } else if (!fence && sections.length) sections[sections.length - 1].lines.push(raw)
  }
  const known = sections.some((s) => s.kind)
  const items = []
  const counts = new Map()
  const add = (kind, value) => {
    const said = line(value.replace(/\|/g, ' · '), 400)
    if (!said || NOT_GOAL.test(said)) return
    const k = kind || 'item'
    const own = OWN_ID.exec(said)
    const n = (counts.get(k) || 0) + 1
    if (!own) counts.set(k, n)
    let id = own ? own[1] : `${k}-${n}`
    for (let i = 2; items.some((x) => x.id === id); i++) id = `${own ? own[1] : `${k}-${n}`}-${i}`
    items.push({ id, kind: k, text: said })
  }
  for (const s of sections) {
    if (s.kind === null || (known && !s.kind)) continue
    const rows = pointsOf(s.lines, s.kind === 'decision' || s.kind === 'slice')
    // a decision or a slice written as a heading is one item, its points part of it
    if ((s.kind === 'decision' || s.kind === 'slice') && s.under && s.under.kind === s.kind) add(s.kind, [s.title, ...rows].join(' · '))
    else for (const row of rows) add(s.kind, row)
  }
  return items
}
/** The delta's planned changes, as items: a planned table or step that was never built is a line of the design too. */
export function deltaItems(delta) {
  if (!isObj(delta)) return []
  return ['data', 'architecture', 'flows'].flatMap((part) => list(delta[part])
    .filter((c) => isObj(c) && c.id && c.origin !== 'unplanned')
    .map((c) => ({ id: `delta-${c.id}`, kind: 'delta', text: line(`${c.op || 'change'} ${c.target}${c.why ? `: ${c.why}` : ''}`, 400) })))
}
/**
 * A section's list items (with what is nested in each), table rows, else its paragraphs. `named`: where
 * paragraphs that open on an id in bold (`**D1. …**`) are the items, the lists under each are part of it.
 */
function pointsOf(lines, named = false) {
  const lead = (l) => /^\*\*/.test(l) && OWN_ID.test(l)
  if (named && lines.some(lead)) {
    const said = []
    for (const l of lines) {
      if (lead(l)) said.push(l.trim())
      else if (said.length && l.trim()) said[said.length - 1] += ` ${l.trim()}`
    }
    return said
  }
  const points = []
  const prose = []
  let table = 0
  for (const raw of lines) {
    const row = /^\s*\|(.*)\|\s*$/.exec(raw)
    if (row) {
      table++
      if (table > 2) points.push(row[1].split(/(?<!\\)\|/).map((c) => c.trim()).filter(Boolean).join(' · '))
      continue
    }
    table = 0
    const item = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/.exec(raw)
    if (item && item[1].length < 2) points.push(item[2])
    else if (!raw.trim()) prose.push('')
    else if (points.length && (item || /^\s/.test(raw))) points[points.length - 1] += ` ${item ? item[2] : raw.trim()}`
    else prose.push(raw.trim())
  }
  return points.length ? points : prose.join('\n').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
}

// ── what the batches left ──

const keyOf = (kind, ...parts) => `${kind}-${sha(parts.map((p) => line(p, 2000).toLowerCase()).join('\0')).slice(0, 10)}`
/** What a batch's result says is left beside its issues: notes, follow-ups, concerns, a person's checks. */
export function leftoversOf(result) {
  const out = []
  const note = (kind, n) => {
    if (!isObj(n) || n.harness || !text(n.issue)) return // a finding on the harness's own files belongs to its tracker
    out.push({ key: keyOf(kind, n.repo, n.where, n.issue), kind, repo: text(n.repo) || null, task: text(n.task) || null, severity: text(n.severity) || null, where: text(n.where) || null, text: line(n.issue, 600) })
  }
  for (const n of list(result.advisoryNotes)) note('note', n)
  for (const n of list(result.followUps)) note('followup', n)
  for (const d of list(result.done)) {
    const said = text(d && d.impl && d.impl.concerns)
    if (said) out.push({ key: keyOf('concern', d.id, said), kind: 'concern', repo: text(d.repo) || null, task: text(d.id) || null, severity: null, where: null, text: line(said, 1200) })
  }
  for (const h of list(result.humanChecks)) if (isObj(h) && text(h.check)) out.push({ key: keyOf('human', h.task, h.check), kind: 'human', repo: text(h.repo) || null, task: text(h.task) || null, severity: null, where: null, text: line(h.check, 600) })
  return out
}

/** The batch the run folder holds now: one hash of what it returned and what landed. */
export function batchOf(runDir) {
  const result = join(runDir, 'result.json')
  if (!existsSync(result)) refuse(`the run folder has no result.json: save the run's result first (${result})`)
  const landed = join(runDir, 'landed.jsonl')
  return sha(`${sha(readFileSync(result))}${existsSync(landed) ? sha(readFileSync(landed)) : ''}`)
}

/** The run's files, and the ledger with this batch's leftovers in it. */
function readRun(runDir, root) {
  if (!existsSync(runDir)) refuse(`no such run folder: ${runDir}`)
  const of = batchOf(runDir)
  const result = readJson(join(runDir, 'result.json'), 'the run\'s result')
  if (!isObj(result) || result.preview || result.error || !isObj(result.inputs)) refuse('result.json is not a finished run\'s result (a preview, or a run that refused to start)')
  const specPath = text(result.inputs.specPath)
  if (!specPath) refuse('result.json names no spec')
  const spec = resolve(root, specPath)
  if (!existsSync(spec)) refuse(`the spec is missing: ${spec}`)
  const file = join(runDir, 'done', 'ledger.json')
  const ledger = existsSync(file) ? readJson(file, 'the ledger') : { schema: 1, batches: [], leftovers: {}, filed: {}, ready: {} }
  if (!ledger.batches.some((b) => b.of === of)) ledger.batches.push({ of, at: new Date().toISOString(), open: null })
  const batch = ledger.batches.findIndex((b) => b.of === of) + 1
  for (const l of leftoversOf(result)) if (!ledger.leftovers[l.key]) ledger.leftovers[l.key] = { ...l, batch }
  for (const p of list(result.prs)) if (isObj(p) && text(p.repo)) ledger.ready[p.repo] = text(p.pr) || true
  return { of, result, spec, ledger, batch, save: () => writeJson(file, ledger) }
}

/** Every line to judge: the spec's, its delta's, and those of the specs it builds on, each id after that spec's name. */
function linesOf({ spec, result, root, ledger }) {
  const given = text(isObj(result.dataModel) ? result.dataModel.delta : '')
  const file = given ? resolve(root, given) : spec.replace(/(-design)?\.md$/i, '.delta.json')
  const own = specItems(readFileSync(spec, 'utf8'))
  if (!own.length) refuse(`no line of ${spec} could be read as something to build: give it its goals, decisions, slices or edge cases as lists or tables`)
  const also = list(ledger.also).flatMap((path) => {
    const at = resolve(root, path)
    if (!existsSync(at)) refuse(`the spec is missing: ${at}`)
    return specItems(readFileSync(at, 'utf8')).map((i) => ({ ...i, id: `${basename(at).replace(/(-design)?\.md$/i, '')}/${i.id}` }))
  })
  return [...own, ...(file !== spec && existsSync(file) ? deltaItems(readJson(file, 'the design\'s delta')) : []), ...also]
}

/** The design folder beside the spec, or the one given or the run was launched with; null when there is none. */
function designOf({ given, result, spec, root }) {
  const named = given || text(result.inputs.designPath)
  if (named) {
    const folder = resolve(root, named)
    if (!existsSync(join(folder, 'design.json'))) refuse(`no design folder at ${folder}`)
    return folder
  }
  const beside = spec.replace(/(-design)?\.md$/i, '.design')
  return beside !== spec && existsSync(join(beside, 'design.json')) ? beside : null
}

// ── evidence ──

/** Why `evidence` proves nothing, or null: at least one `path:line`, and each one is a line of a file of a checkout. */
export function evidenceFault(evidence, checkouts) {
  const given = (Array.isArray(evidence) ? evidence : [evidence]).map(text).filter(Boolean)
  if (!given.length) return 'it gives no path:line'
  for (const e of given) {
    const m = /^(.+?):(\d+)(?:-\d+)?(?::\d+)?$/.exec(e)
    if (!m) return `"${line(e, 80)}" is not a path:line`
    const at = checkouts.map((c) => (isAbsolute(m[1]) ? m[1] : join(c, m[1]))).find((f) => existsSync(f) && statSync(f).isFile())
    if (!at) return `${m[1]} does not exist`
    const count = readFileSync(at, 'utf8').split('\n').length
    if (Number(m[2]) < 1 || Number(m[2]) > count) return `${m[1]} has ${count} lines, not ${m[2]}`
  }
  return null
}

// ── the verdict ──

/** Everything open, from what was read. Pure but for the evidence, which opens files. */
export function judge({ result, landed, issues, judged, items, ledger, batch, screens, checkouts }) {
  const open = []
  const add = (key, kind, what, more = {}) => { if (!open.some((o) => o.key === key)) open.push({ key, kind, text: what, ...more }) }
  const byId = new Map(issues.map((i) => [idOf(i.id), i]))
  const isHuman = (i) => !!i && i.labels.includes(HUMAN_LABEL)
  const closed = (i) => !!i && i.state !== 'open'

  // the issues: done in the tracker, or landed in a ready pull request that only waits for its merge
  const reasons = new Map()
  for (const x of list(result.needsAttention)) reasons.set(idOf(x.id), `its last attempt did not land (${line(x.status, 60) || 'failed'})`)
  for (const x of list(result.blocked)) reasons.set(idOf(x.id), `it never ran: it waits for ${list(x.dependsOn).join(', ') || 'another issue'}`)
  for (const x of list(result.deferred)) reasons.set(idOf(x.id), `the run put it off: ${line(x.reason, 200) || 'no reason given'}`)
  for (const x of list(result.claimedElsewhere)) reasons.set(idOf(x.id), `someone else has started it (${line(x.by, 60)})`)
  const ungated = new Set(list(result.ungatedRepos))
  const built = new Map(landed.map((l) => [idOf(l.id), l.repo]))
  const waiting = []
  const human = []
  const settled = (i) => {
    if (closed(i)) return true
    const repo = built.get(idOf(i.id))
    return repo !== undefined && !reasons.has(idOf(i.id)) && !!ledger.ready[repo] && !ungated.has(repo)
  }
  for (const i of issues) {
    if (closed(i)) continue
    if (isHuman(i)) {
      human.push({ id: i.id, title: i.title })
      const held = i.blocks.filter((b) => !closed(byId.get(idOf(b))) && !(byId.has(idOf(b)) && isHuman(byId.get(idOf(b)))))
      if (held.length) add(`blocks-${idOf(i.id)}`, 'human', `${i.id} is a person's test and blocks ${held.join(', ')}: remove the link`)
    } else if (settled(i)) waiting.push(i.id)
    else add(`issue-${idOf(i.id)}`, 'issue', `${i.id} ${line(i.title, 120)}: ${reasons.get(idOf(i.id)) || (built.has(idOf(i.id)) ? `it landed, and no ready pull request of ${built.get(idOf(i.id))} carries it` : 'not built')}`, { issue: i.id })
  }
  // the run itself
  if (result.halt) add('halt', 'run', `the run halted: ${line(isObj(result.halt) ? result.halt.reason : result.halt)}`)
  for (const repo of ungated) add(`ungated-${repo}`, 'run', `${repo}: its work never passed the final review and gate (${line(isObj(result.ungatedReasons) ? result.ungatedReasons[repo] : '', 160) || 'the run ended before'})`)
  for (const x of list(result.needsAttention)) if (!byId.has(idOf(x.id)) && !ungated.has(String(x.id).replace(/:.*$/, ''))) add(`task-${idOf(x.id)}`, 'run', `${x.id} did not land (${line(x.status, 60) || 'failed'})`)
  if (isObj(result.contract) && result.contract.verdict !== 'PASS') add('contract', 'run', `the two sides of a contract disagree: ${line(result.contract.summary)}`)

  // the spec, line by line
  const filedFor = (key) => (ledger.filed[key] === undefined ? undefined : byId.get(idOf(ledger.filed[key])))
  const answers = new Map(list(judged.spec).filter(isObj).map((a) => [text(a.id), a]))
  for (const item of items) {
    const key = `spec-${item.id}`
    const say = (why) => add(key, 'spec', `${item.id} ${line(item.text, 160)}: ${why}`, filedFor(key) ? { issue: filedFor(key).id } : {})
    const a = answers.get(item.id)
    if (!a) { say('the judge did not answer it'); continue }
    if (!VERDICTS.includes(a.verdict)) { say(`"${line(a.verdict, 30)}" is not a verdict`); continue }
    if (a.verdict === 'open') { say(line(a.why) || 'not built'); continue }
    if (a.verdict === 'human') {
      const issue = byId.get(idOf(a.issue)) || filedFor(key)
      if (!isHuman(issue)) say(`only a person can check it, and no ${HUMAN_LABEL} issue holds it`)
      continue
    }
    const fault = evidenceFault(a.evidence, checkouts)
    if (fault) say(`said ${a.verdict}, and ${fault}`)
    else if (a.verdict === 'dropped' && text(a.why).length < WHY_MIN) say('said dropped, with no reason')
  }

  // what the batches left, and the edge cases the judge found
  const closing = new Map(list(judged.leftovers).filter(isObj).map((a) => [text(a.key), a]))
  const later = []
  for (const l of Object.values(ledger.leftovers)) {
    const issue = filedFor(l.key)
    if (issue && (settled(issue) || (l.kind === 'human' && isHuman(issue)))) continue
    const a = closing.get(l.key)
    const fault = !a || !['done', 'dropped'].includes(a.verdict) ? null : a.verdict === 'done' ? evidenceFault(a.evidence, checkouts) : text(a.why).length < WHY_MIN ? 'with no reason' : null
    if (a && ['done', 'dropped'].includes(a.verdict) && !fault) continue
    const said = `${l.where ? `${l.where}: ` : ''}${line(l.text, 240)}${l.task ? ` (${l.task})` : ''}`
    if (!issue && l.batch > NOTE_BATCHES && (l.kind === 'found' || ['minor', 'nit'].includes(l.severity))) { later.push({ key: l.key, text: said }); continue }
    add(l.key, l.kind, l.kind === 'human' ? `${said}: only a person can check it, and no ${HUMAN_LABEL} issue holds it` : fault ? `${said}: said ${a.verdict}, ${fault}` : said, issue ? { issue: issue.id } : {})
  }

  // the designed screens
  for (const s of screens) add(`screen-${s.file}`, 'screen', `${s.file}: ${s.why}`, filedFor(`screen-${s.file}`) ? { issue: filedFor(`screen-${s.file}`).id } : {})

  // what survived the batches before this one
  const before = ledger.batches.slice(0, batch - 1).slice(-(STUCK_AFTER - 1))
  for (const o of open) if (before.length === STUCK_AFTER - 1 && before.every((b) => list(b.open).includes(o.key))) o.stuck = true
  const verdict = !open.length ? 'done' : open.every((o) => o.stuck) ? 'stuck' : 'open'
  return { verdict, open, human, waiting, later }
}

/** The designed screens that are not the built ones: [{ file, why }]; refuses a comparison older than the batch or the design. */
function screensOf(design, runDir, landedAt) {
  if (!design) return { open: [], compared: 0, ignored: [] }
  const boards = readJson(join(design, 'design.json'), 'the design').boards || {}
  const wanted = Object.keys(boards).filter((f) => boards[f].role !== 'today').sort()
  if (!wanted.length) return { open: [], compared: 0, ignored: [] }
  const file = join(runDir, 'done', 'screens', 'match.json')
  if (!existsSync(file)) refuse(`the built screens were not compared with the design: run design.mjs match ${design} ${join(runDir, 'done', 'screens')} (--hub <hub> | --shots <dir>)`)
  const match = readJson(file, 'the comparison of the screens')
  if (match.design !== designHash(design)) refuse('the design changed since its screens were compared: run design.mjs match again')
  const open = []
  const ignored = []
  for (const f of wanted) {
    const b = list(match.boards).find((x) => x.file === f)
    for (const box of list(b && b.ignored)) ignored.push({ file: f, ...box })
    if (!b) open.push({ file: f, why: 'it was not compared' })
    else if (b.verdict !== 'match') open.push({ file: f, why: `${b.verdict}: ${line(b.why, 200)}${list(b.regions).length ? ` (${b.regions.slice(0, 4).map((r) => `${r.w}×${r.h} at ${r.x},${r.y}`).join('; ')})` : ''}${b.picture ? `, see ${b.picture}` : ''}` })
    else if (!(Date.parse(b.built && b.built.at) >= Math.floor(landedAt))) open.push({ file: f, why: 'its picture was taken before the last landing: capture it again' })
  }
  return { open, compared: wanted.length, ignored }
}

/** A factory's run: the spec it was built from carries a prototype's marker, or it was checked here before. */
export function factoryRun(runDir, root) {
  if (existsSync(join(runDir, 'done', 'ledger.json'))) return true
  for (const name of ['result.json', 'preview.json']) {
    try {
      const specPath = text(JSON.parse(readFileSync(join(runDir, name), 'utf8')).inputs.specPath)
      if (specPath) return /<!--\s*grimoire:prototype\s+\S+\s+[ab]\s*-->/.test(readFileSync(resolve(root, specPath), 'utf8'))
    } catch { /* not there, or it names no spec */ }
  }
  return false
}

/** Is the run done, as its last check said, with nothing landed since? What video out asks: { ok, why }. */
export function doneVerdict(runDir) {
  const file = join(runDir, 'done', 'done.json')
  if (!existsSync(file)) return { ok: false, why: 'nothing has checked that the feature is done' }
  try {
    const d = JSON.parse(readFileSync(file, 'utf8'))
    if (d.of !== batchOf(runDir)) return { ok: false, why: 'the run went on since the last check' }
    if (d.verdict === 'done') return { ok: true, why: null }
    return { ok: false, why: `${list(d.open).length} point${list(d.open).length === 1 ? ' is' : 's are'} open: ${list(d.open).slice(0, 3).map((o) => line(o.text, 120)).join(' · ')}` }
  } catch (e) {
    return { ok: false, why: `${file} does not read: ${e.message}` }
  }
}

function readIssues(runDir, since) {
  const file = join(runDir, 'done', 'issues.json')
  const raw = readJson(file, 'the project\'s issues')
  if (mtime(file) < since) refuse('done/issues.json was read before the last batch ended: list the project\'s issues again')
  if (!Array.isArray(raw) || !raw.length) refuse('done/issues.json lists no issue')
  return raw.map((i, n) => {
    if (!isObj(i) || !text(String(i.id ?? '')) || !['open', 'done', 'canceled'].includes(i.state)) refuse(`done/issues.json, entry ${n}: it needs an id and a state (open, done or canceled)`)
    if (!Array.isArray(i.labels)) refuse(`done/issues.json, ${i.id}: labels must be a list, empty when it has none`)
    return { id: String(i.id), title: text(i.title), state: i.state, labels: i.labels.map(String), blocks: list(i.blocks).map(String) }
  })
}
function readJudged(runDir, since) {
  const file = join(runDir, 'done', 'judged.json')
  const raw = readJson(file, 'the judge\'s answers')
  if (mtime(file) < since) refuse('done/judged.json was written before the last batch ended: send the judge again')
  if (!isObj(raw)) refuse('done/judged.json must be an object { spec, leftovers, found }')
  return raw
}
const landedOf = (runDir) => {
  const file = join(runDir, 'landed.jsonl')
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { const r = JSON.parse(l); return r && r.id ? [{ id: r.id, repo: text(r.repo) }] : [] } catch { return [] } })
}

// ── the commands ──

const USAGE = `usage: node scripts/done.mjs items --run <run dir> [--root <dir>] [--also <spec>]…
       node scripts/done.mjs filed --run <run dir> <key> <issue id>
       node scripts/done.mjs check --run <run dir> [--root <dir>] [--code <checkout>]… [--design <folder>] [--json]`

function parse(argv) {
  const o = { _: [], code: [], also: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') o.json = true
    else if (['--run', '--root', '--code', '--design', '--also'].includes(a)) {
      const v = argv[++i]
      if (v === undefined || v.startsWith('--')) refuse(`${a} needs a value\n${USAGE}`)
      if (a === '--code' || a === '--also') o[a.slice(2)].push(v)
      else o[a.slice(2)] = v
    } else if (a.startsWith('-')) refuse(`unknown option ${a}\n${USAGE}`)
    else o._.push(a)
  }
  if (!o.run) refuse(`--run is required\n${USAGE}`)
  return { ...o, runDir: resolve(o.run), root: resolve(o.root || '.') }
}

/** The points a judge must settle: those no issue holds yet. */
function items(o) {
  const run = readRun(o.runDir, o.root)
  for (const path of o.also) if (!list(run.ledger.also).includes(path)) run.ledger.also = [...list(run.ledger.also), path]
  const lines = linesOf({ ...run, root: o.root })
  run.save()
  const left = Object.values(run.ledger.leftovers).filter((l) => l.kind !== 'human' && run.ledger.filed[l.key] === undefined)
  console.log(JSON.stringify({ spec: run.spec, batch: run.batch, items: lines, leftovers: left.map(({ key, kind, repo, task, severity, where, text: t }) => ({ key, kind, repo, task, severity, where, text: t })) }, null, 2))
  return 0
}

function filed(o) {
  const [key, issue] = o._
  if (o._.length !== 2) refuse(`filed takes a key and an issue id\n${USAGE}`)
  const run = readRun(o.runDir, o.root)
  if (!/^(spec|screen)-/.test(key) && !run.ledger.leftovers[key]) refuse(`no open point has the key ${key}: take it from the check's list`)
  run.ledger.filed[key] = issue
  run.save()
  console.log(`done: ${key} is ${issue}`)
  return 0
}

function check(o) {
  const run = readRun(o.runDir, o.root)
  const { result, ledger, batch, of } = run
  const since = mtime(join(o.runDir, 'result.json'))
  const landedFile = join(o.runDir, 'landed.jsonl')
  const issues = readIssues(o.runDir, since)
  const judged = readJudged(o.runDir, since)
  const design = designOf({ given: o.design, result, spec: run.spec, root: o.root })
  const screens = screensOf(design, o.runDir, existsSync(landedFile) ? mtime(landedFile) : since)
  for (const f of list(judged.found)) {
    if (!isObj(f) || !text(f.title)) continue
    const key = keyOf('found', f.where, f.title)
    if (!ledger.leftovers[key]) ledger.leftovers[key] = { key, kind: 'found', repo: null, task: null, severity: null, where: text(f.where) || null, text: line([f.title, f.why].map(text).filter(Boolean).join(': '), 600), batch }
  }
  const spec = linesOf({ ...run, root: o.root })
  const checkouts = [...o.code.map((c) => resolve(o.root, c)), o.root]
  const answer = judge({ result, landed: landedOf(o.runDir), issues, judged, items: spec, ledger, batch, screens: screens.open, checkouts })
  ledger.batches[batch - 1].open = answer.open.map((x) => x.key)
  run.save()
  const done = { schema: 1, verdict: answer.verdict, of, at: new Date().toISOString(), batch, spec: relative(o.root, run.spec), counts: { issues: issues.length, spec: spec.length, screens: screens.compared }, open: answer.open, human: answer.human, waiting: answer.waiting, later: answer.later, ignored: screens.ignored }
  writeJson(join(o.runDir, 'done', 'done.json'), done)
  if (o.json) console.log(JSON.stringify(done, null, 2))
  else console.log(report(done))
  return { done: 0, open: 1, stuck: 3 }[answer.verdict]
}

function report(d) {
  const n = d.open.length
  const out = [d.verdict === 'done'
    ? `done: yes. ${d.counts.issues} issues, ${d.counts.spec} lines of the spec${d.counts.screens ? `, ${d.counts.screens} designed screens` : ''}, after batch ${d.batch}`
    : `done: not yet, ${n} point${n === 1 ? '' : 's'} open after batch ${d.batch}${d.verdict === 'stuck' ? ': each survived two batches, ask the owner' : ''}`]
  for (const o of d.open) out.push(`  ✗ [${o.key}]${o.stuck ? ' STUCK' : ''}${o.issue && o.kind !== 'issue' ? ` (${o.issue})` : ''} ${o.text}`)
  for (const h of d.human) out.push(`  ⧖ a person tests: ${h.id} ${h.title}`)
  if (d.waiting.length) out.push(`  · built, waiting for the merge: ${d.waiting.join(', ')}`)
  for (const l of d.later) out.push(`  · for later: ${l.text}`)
  for (const i of d.ignored) out.push(`  · not compared: ${i.file}, ${i.w}×${i.h} at ${i.x},${i.y}: ${i.why}`)
  return out.join('\n')
}

export function main(argv) {
  const [command, ...rest] = argv
  try {
    if (command === 'items') return items(parse(rest))
    if (command === 'filed') return filed(parse(rest))
    if (command === 'check') return check(parse(rest))
    return refuse(USAGE)
  } catch (e) {
    console.error(`done: ${e.message}`)
    return 2
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2))
