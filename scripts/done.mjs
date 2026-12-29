#!/usr/bin/env node
// grimoire · done: is the feature a run was built for really done? (docs/specs/2026-12-16-factory-done-design.md)
// "The run ended" says that the tickets of one launch landed. This says whether everything is: each issue
// of the project, each line of the spec, each designed screen, and whatever the run left open. Only a
// person's test may stay open, in an issue of its own that blocks nothing.
//
//   node scripts/done.mjs items --run <run dir> [--root <dir>] [--also <spec>]… [--no-also]
//       what a judge must settle, as JSON: the spec's lines and its delta's changes, and what the run's
//       batches left open, with the sections of the spec it read as nothing to build, and the run's
//       ready pull requests. --also: an earlier
//       spec this one builds on, judged too, from then on; --no-also forgets those given before
//   node scripts/done.mjs filed --run <run dir> [--root <dir>] <key> <issue id>
//       records the issue filed for an open point: the point closes when that issue is built
//   node scripts/done.mjs check --run <run dir> [--root <dir>] [--code <checkout>]… [--design <folder>] [--json]
//       the verdict, printed and written to <run dir>/done/done.json. Exit 0: done. 1: not yet, each open
//       point listed under what it needs next. 3: only the owner can settle what is left: points that
//       survived two batches, an issue someone else has started, a pull request someone closed. 2: it
//       cannot say (a wrong call, a file missing, read before the last batch, or that leaves something
//       out). --root: the folder the run's paths start from, this one by default
//
// It reads, in the run folder:
//   result.json, landed.jsonl     what the last batch returned, and what landed
//   done/issues.json              the project's issues as the tracker lists them now:
//                                 [{ id, title, state: open | done | canceled, labels: [], blocks: [ids] }]
//   done/prs.json                 each ready pull request of the run as it stands now:
//                                 [{ repo, pr, state: open | merged | closed, checks: passed | failed | pending | none, why? }]
//   done/judged.json              the judge's answers (skills/factory/judge.md):
//                                 { of: <the `of` that items printed>,
//                                   spec: [{ id, verdict: done | human | dropped | nothing | open, evidence: ["path:line"], issue?, why? }],
//                                   leftovers: [{ key, verdict: done | dropped | open, evidence?, why? }],
//                                   found: [{ title, where, why }] }
//   done/screens/match.json       the built screens beside the designed ones (design.mjs match)
// and keeps done/ledger.json: each batch's open points, what every batch left, the issues filed, what
// each ready pull request held when its gate passed, and the points the last check listed.
// Plain Node, no dependency.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { designHash } from './design.mjs'

export const HUMAN_LABEL = 'grimoire:human-test'
/** A minor note, a builder's concern or a found edge case first seen after this batch is reported, and holds nothing. */
export const NOTE_BATCHES = 3
/** An open point seen after this many batches in a row is stuck. */
const STUCK_AFTER = 3
const VERDICTS = ['done', 'human', 'dropped', 'nothing', 'open']
const WHY_MIN = 15 // a reason, not "n/a"

/** It cannot say: exit 2. */
class Refuse extends Error {}
const refuse = (why) => { throw new Refuse(why) }

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v) => (typeof v === 'string' ? v.trim() : '')
const list = (v) => (Array.isArray(v) ? v : [])
const line = (v, max = 300) => { const s = text(v).replace(/\s+/g, ' '); return s.length > max ? `${s.slice(0, max - 1)}…` : s }
const sha = (s) => createHash('sha256').update(s).digest('hex')
const ALL = Infinity // nothing a judge reads, or an answer rests on, is cut
const idOf = (v) => String(v ?? '').trim().replace(/^#/, '').toLowerCase()
/** An id a tracker gave: `#12`, `acme/shop#12`, `SHOP-12`. A task the run invented (`1.2`), or one of its own steps (`shop:gate`), has none. */
const isIssueId = (v) => /^([\w.-]+\/[\w.-]+#)?\d+$|^[a-z][a-z0-9_]*-\d+$/.test(idOf(v))
const mtime = (file) => statSync(file).mtimeMs
/** One text for one value, whatever its spacing and the order of its keys. */
const canonical = (v) => (Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : isObj(v) ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v) ?? 'null')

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

// A section is left out by its WHOLE title, never by a word in it ("Preferences screen" is no reference),
// and what was left out is said. Every other section is read: a spec written another way is judged whole.
const SILENT = [
  /^(the |our )?(problem|context|background|motivation|history|summary|status|glossary|references?|sources?|reach|delta|measurements?|spikes?|appendix)$/,
  /^(problem statement|non-?goals?|not goals?|out of scope|sources? consulted|self-answered( questions?)?|docs? drift( fixed)?|references? projects?|reach checked|measured|left to the owner|(not|what is not|what was not) adopted|data model and architecture delta)$/,
  /^appendix [a-z0-9]{1,2}\b/,
  /^(open |unsettled )?questions?( (still |left |open |owned |the |for |to ).*)?$/,
]
const PROMISES = [
  ['decision', /decision/], ['slice', /slice/], ['edge', /edge case|failure mode/], ['done', /done when|acceptance|success criteri|criteria/],
  ['screen', /\bscreens?\b|\bstates\b/], ['goal', /\bgoals?\b/],
]
/** A title without its number, its marks and what it adds in brackets. */
const plainTitle = (title) => title.toLowerCase().replace(/[*_`]/g, '').replace(/^\d+(\.\d+)*\s*[.)·:–—-]?\s+/, '').replace(/\s*\(.*$/, '').replace(/[\s:.]+$/, '').trim()
const isSilent = (title) => {
  const t = plainTitle(title)
  return SILENT.some((re) => re.test(t)) || (/ and | & |, /.test(t) && t.split(/ and | & |, /).every((part) => SILENT.some((re) => re.test(part.trim()))))
}
const kindOfHeading = (title) => (PROMISES.find(([, re]) => re.test(plainTitle(title))) || [''])[0]
const OWN_ID = /^[*_`]*([A-Za-z]{1,3}\d{1,3}(?:\.\d+)?)[*_`]*(?=[\s.,:)—–-]|$)/
const NOT_GOAL = /^[*_]*(non-?goals?|not goals?|out of scope)\b/i
const NAMED = ['decision', 'slice']

/**
 * What a spec promises, line by line: { items: [{ id, kind, text, loose? }], skipped: [titles] }. `loose`:
 * prose beside a list, or a section of a kind nobody named, which may promise nothing.
 */
export function readSpec(markdown) {
  const lines = []
  let fence = null // the marker that opened the block of code: only the same one, as long, closes it
  for (const raw of String(markdown).replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, '')).split('\n')) {
    const mark = /^\s*(`{3,}|~{3,})(.*)$/.exec(raw)
    if (mark && !fence) fence = mark[1]
    else if (!fence) lines.push(raw)
    else if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null
  }
  const sections = [] // { title, kind, lines }, kind null for a silent one, '' for one of no known kind
  const headings = lines.filter((l) => /^#\s+\S/.test(l)).length // several `#`: they are its sections, not its name
  let open = []
  for (const raw of lines) {
    const h = /^(#{1,6})\s+(.*?)\s*#*$/.exec(raw)
    if (!h) {
      if (!sections.length && raw.trim()) sections.push({ level: 0, top: true, title: 'what stands before its first title', under: undefined, named: false, kind: '', lines: [] })
      if (sections.length) sections[sections.length - 1].lines.push(raw)
      continue
    }
    const level = h[1].length
    open = open.filter((s) => s.level < level)
    const under = level === 1 ? undefined : open[open.length - 1]
    const within = under && under.kind ? under.kind : ''
    const named = OWN_ID.test(plainTitle(h[2])) // "D2: one source of truth" is a decision wherever it stands
    const known = isSilent(h[2]) || kindOfHeading(h[2]) !== ''
    const top = level === 1 && (headings === 1 || (!known && !named && !sections.some((s) => s.level === 1)))
    const silent = !top && !NAMED.includes(within) && ((!named && isSilent(h[2])) || (under && under.kind === null))
    const section = { level, top, title: h[2], under, named, kind: silent ? null : top ? '' : kindOfHeading(h[2]) || within, lines: [] }
    sections.push(section)
    open.push(section)
  }
  const items = []
  const counts = new Map()
  const add = (kind, value, loose = false) => {
    const said = line(value.replace(/\|/g, ' · '), ALL)
    if (!said || NOT_GOAL.test(said)) return
    const k = `${kind || 'item'}${loose && kind ? '-p' : ''}`
    const own = OWN_ID.exec(said)
    const n = (counts.get(k) || 0) + 1
    if (!own) counts.set(k, n)
    let id = own ? own[1] : `${k}-${n}`
    for (let i = 2; items.some((x) => x.id === id); i++) id = `${own ? own[1] : `${k}-${n}`}-${i}`
    items.push({ id, kind: kind || 'item', text: said, ...(loose && !own ? { loose: true } : {}) })
  }
  const read = (s) => {
    const { points, prose } = pointsOf(s.lines, NAMED.includes(s.kind))
    // a decision or a slice written as a heading is one item, its points and its prose part of it
    if (s.named || (NAMED.includes(s.kind) && s.under && s.under.kind === s.kind)) return add(s.kind, [s.title, ...points, ...prose].join(' · '))
    for (const row of points) add(s.kind, row, !s.kind)
    for (const said of prose) add(s.kind, said, !s.kind || points.length > 0)
  }
  for (const s of sections) if (s.kind !== null && !s.top) read(s)
  const says = (s) => s.lines.some((l) => l.trim())
  const skipped = sections.filter((s) => s.kind === null && says(s)).map((s) => s.title)
  // what stands before the first section is its date and its links, unless nothing else says anything
  const others = items.length > 0
  for (const s of sections.filter((x) => x.top)) { if (!others) read(s); else if (says(s)) skipped.unshift(s.level === 0 ? s.title : `${s.title} (before its first section)`) }
  return { items, skipped }
}
export const specItems = (markdown) => readSpec(markdown).items
/** The delta's planned changes, as items: a planned table or step that was never built is a line of the design too. */
export function deltaItems(delta) {
  if (!isObj(delta) || isObj(delta.measured)) return [] // measured from a branch, as a prototype's is: what that code did, not what this one must do
  return ['data', 'architecture', 'flows'].flatMap((part) => list(delta[part])
    .filter((c) => isObj(c) && c.id && !['unplanned', 'measured'].includes(c.origin))
    .map((c) => ({ id: `delta-${c.id}`, kind: 'delta', text: line(`${c.op || 'change'} ${c.target}${c.after === undefined ? '' : ` ${canonical(c.after)}`}${c.why ? `: ${c.why}` : ''}`, ALL) })))
}
/**
 * A section's points (its list items, each with what is nested in it, and its table rows) and its prose,
 * paragraph by paragraph, but for a line that only opens a list. `named`: where paragraphs that open on
 * an id in bold (`**D1. …**`) are the points, the lists under each are part of it.
 */
function pointsOf(lines, named = false) {
  const lead = (l) => /^\*\*/.test(l) && OWN_ID.test(l)
  const paragraphs = (of) => of.join('\n').split(/\n{2,}/).map((p) => p.trim().replace(/\n/g, ' ')).filter((p) => p && !/:$/.test(p) && !/^([-*_]\s*){3,}$/.test(p))
  if (named && lines.some(lead)) {
    const said = []
    const before = []
    for (const l of lines) {
      if (lead(l)) said.push(l.trim())
      else if (!said.length) before.push(l.trim())
      else if (l.trim()) said[said.length - 1] += ` ${l.trim()}`
    }
    return { points: said, prose: paragraphs(before) }
  }
  const points = []
  const prose = []
  let table = 0
  let inItem = false // a line right under an item, or indented after a blank one, is still that item's
  for (const raw of lines) {
    const row = /^\s*\|(.*)\|\s*$/.exec(raw)
    if (row) {
      table++
      inItem = false
      if (table > 2) points.push(row[1].split(/(?<!\\)\|/).map((c) => c.trim()).filter(Boolean).join(' · '))
      continue
    }
    table = 0
    const item = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/.exec(raw)
    if (item && item[1].length < 2) { points.push(item[2]); inItem = true } else if (!raw.trim()) { prose.push(''); inItem = inItem && 'after a blank line' } else if (inItem === true || (inItem && /^\s/.test(raw))) points[points.length - 1] += ` ${item ? item[2] : raw.trim()}`
    else { prose.push(raw.trim()); inItem = false }
  }
  return { points, prose: paragraphs(prose) }
}

// ── what the batches left ──

const keyOf = (kind, ...parts) => `${kind}-${sha(parts.map((p) => line(p, ALL).toLowerCase()).join('\0')).slice(0, 10)}`
/** What a batch's result says is left beside its issues: notes, follow-ups, concerns, a person's checks. */
export function leftoversOf(result) {
  const out = []
  const note = (kind, n) => {
    if (!isObj(n) || n.harness || !text(n.issue)) return // a finding on the harness's own files belongs to its tracker
    out.push({ key: keyOf(kind, n.repo, n.where, n.issue), kind, repo: text(n.repo) || null, task: text(n.task) || null, severity: text(n.severity) || null, where: text(n.where) || null, text: line(n.issue, ALL) })
  }
  for (const n of list(result.advisoryNotes)) note('note', n)
  for (const n of list(result.followUps)) note('followup', n)
  for (const d of list(result.done)) {
    const said = text(d && d.impl && d.impl.concerns)
    if (said) out.push({ key: keyOf('concern', d.id, said), kind: 'concern', repo: text(d.repo) || null, task: text(d.id) || null, severity: null, where: null, text: line(said, ALL) })
  }
  for (const h of list(result.humanChecks)) if (isObj(h) && text(h.check)) out.push({ key: keyOf('human', h.task, h.check), kind: 'human', repo: text(h.repo) || null, task: text(h.task) || null, severity: null, where: null, text: line(h.check, ALL) })
  return out
}

const landedOf = (runDir) => {
  const file = join(runDir, 'landed.jsonl')
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { const r = JSON.parse(l); return r && r.id ? [{ id: r.id, repo: text(r.repo), headSha: text(r.headSha), ...(r.replan === true ? { replan: true } : {}) }] : [] } catch { return [] } })
}

const PICKED = /(?:^|[\\/])docs[\\/]+prototypes[\\/]+([^\\/]+)[\\/]+([ab])-design\.md$/
/** The prototype and the variant a spec is, `<id>/<a|b>`, by its path or its marker: the same one, whatever checkout or link it is read through. Null for any other spec. */
export function pickOf(specPath) {
  let m = PICKED.exec(text(specPath))
  if (!m && text(specPath)) try { m = /<!--\s*grimoire:prototype\s+(\S+)\s+([ab])\s*-->/.exec(readFileSync(specPath, 'utf8')) } catch { /* gone: its path said nothing */ }
  return m ? `${m[1]}/${m[2]}` : null
}

/** Built by conversations (scripts/conduct.mjs): its work lands in the project's branch, and is checked there. */
const conducted = (result) => isObj(result) && result.engine === 'conduct'
const CONDUCTED_WORK = ['inputs', 'before', 'done', 'blocked', 'deferred', 'claimedElsewhere', 'advisoryNotes', 'followUps', 'humanChecks']
/** The batch the run folder holds now: one hash of what it returned and what landed, not of how the files are written. */
export function batchOf(runDir) {
  const file = join(runDir, 'result.json')
  if (!existsSync(file)) refuse(`the run folder has no result.json: save the run's result first (${file})`)
  const result = readJson(file, 'the run\'s result')
  // a conducted run is checked before its final pull requests: what they add to the result is no new work
  const work = conducted(result) ? Object.fromEntries(CONDUCTED_WORK.map((k) => [k, result[k]])) : result
  return sha(`${canonical(work)}\n${landedOf(runDir).map(canonical).join('\n')}`)
}

// A launch that stopped on one of these with nothing landed, and no task that failed on its own, tried
// nothing: it is no batch. The second list is the engine's (HARNESS_SETTLE).
const STOPPED = ['environment', 'wedged', 'harness', 'budget', 'input']
const NOT_THE_TASK = ['DIED', 'ERROR', 'FENCED', 'REVIEWERS_UNAVAILABLE', 'STILL_RUNNING', 'SHIP_FAILED', 'HYDRATION_MISSING']
const isIdle = (result) => isObj(result.halt) && STOPPED.includes(result.halt.kind) && !list(result.done).length && list(result.needsAttention).every((x) => NOT_THE_TASK.includes(x.status))

/** The run's files, and the ledger with this batch in it: what it left, and what its ready pull requests hold. */
function readRun(runDir, root) {
  if (!existsSync(runDir)) refuse(`no such run folder: ${runDir}`)
  const of = batchOf(runDir)
  const result = readJson(join(runDir, 'result.json'), 'the run\'s result')
  if (!isObj(result) || result.preview || result.error || !isObj(result.inputs)) refuse('result.json is not a finished run\'s result (a preview, or a run that refused to start)')
  const specPath = text(result.inputs.specPath)
  if (!specPath) refuse('result.json names no spec')
  const spec = resolve(root, specPath)
  if (!existsSync(spec)) refuse(`the spec is missing: ${spec} (--root names the folder the run's paths start from)`)
  const file = join(runDir, 'done', 'ledger.json')
  const kept = existsSync(file) ? readJson(file, 'the ledger') : {}
  if (!isObj(kept)) refuse(`the ledger is not an object: ${file}`)
  const part = (v) => (isObj(v) ? v : {})
  const ledger = { schema: 1, batches: list(kept.batches).filter(isObj), leftovers: part(kept.leftovers), filed: part(kept.filed), ready: part(kept.ready), contract: isObj(kept.contract) ? kept.contract : null, also: list(kept.also), points: list(kept.points).filter(isObj) }
  // a launch that returned what the one before it did is another one all the same: its result was saved after that one's check
  const last = ledger.batches[ledger.batches.length - 1]
  const entry = { of, at: new Date().toISOString(), ...(isIdle(result) ? { idle: true } : {}), open: null }
  if (!last || (last.open !== null && (last.of !== of || (!conducted(result) && mtime(join(runDir, 'result.json')) > last.saved)))) ledger.batches.push(entry)
  else if (last.of !== of) ledger.batches[ledger.batches.length - 1] = entry // never checked: it was saved again
  const at = ledger.batches.length - 1
  const batch = Math.max(1, ledger.batches.filter((b) => !b.idle).length)
  for (const l of leftoversOf(result)) ledger.leftovers[l.key] = { batch, ...l, ...part(ledger.leftovers[l.key]), raised: at }
  // a ready pull request holds what had landed in its repository when its gate passed, and nothing later
  const landed = landedOf(runDir)
  const ungated = new Set(list(result.ungatedRepos))
  for (const p of [...list(result.prs), ...list(result.shippedBefore)]) {
    const repo = isObj(p) ? text(p.repo) : ''
    if (!repo || ungated.has(repo)) continue
    const held = (Array.isArray(p.ids) ? p.ids : [...landed, ...list(result.done), ...list(result.resumedLanded)].filter((x) => isObj(x) && text(x.repo) === repo).map((x) => x.id)).map(idOf)
    const ready = list(ledger.ready[repo]).filter(isObj)
    const same = ready.find((x) => x.pr === text(p.pr))
    if (same) same.ids = [...new Set([...list(same.ids), ...held])]
    else ready.push({ pr: text(p.pr), ids: [...new Set(held)] })
    ledger.ready[repo] = ready
  }
  if (isObj(result.contract)) ledger.contract = result.contract.verdict === 'PASS' ? null : { text: line(result.contract.summary), batch }
  return { of, result, spec, ledger, at, batch, landed, save: () => writeJson(file, ledger) }
}

const beside = (spec, suffix) => spec.replace(/(-design)?\.md$/i, suffix)
const isSpec = (path) => /\.md$/i.test(path)

/**
 * Every line to judge: the spec's, its delta's, and those of the specs it builds on, each id after that
 * spec's name; the sections left out; and the files they came from.
 */
function linesOf({ spec, result, root, ledger }) {
  const files = []
  const skipped = []
  const of = (at, delta) => {
    files.push(at)
    const own = readSpec(readFileSync(at, 'utf8'))
    if (!own.items.length) refuse(`no line of ${at} could be read as something to build: give it its goals, decisions, slices or edge cases as lists or tables`)
    skipped.push(...own.skipped)
    if (!delta || !existsSync(delta)) return own.items
    files.push(delta)
    return [...own.items, ...deltaItems(readJson(delta, 'the design\'s delta'))]
  }
  const deltaOf = (at) => (isSpec(at) ? beside(at, '.delta.json') : null)
  const given = text(isObj(result.dataModel) ? result.dataModel.delta : '')
  const items = of(spec, given ? resolve(root, given) : deltaOf(spec))
  for (const path of ledger.also) {
    const at = resolve(root, path)
    if (!existsSync(at)) refuse(`the spec is missing: ${at} (items --no-also forgets it)`)
    const name = basename(at).replace(/(-design)?\.md$/i, '')
    items.push(...of(at, deltaOf(at)).map((i) => ({ ...i, id: `${name}/${i.id}` })))
  }
  return { items, skipped, files, of: sha(canonical(items.map((i) => [i.id, i.text, !!i.loose]))) }
}

/** The design folder beside the spec, or the one given or the run was launched with; null when there is none. */
function designOf({ given, result, spec, root }) {
  const named = given || text(result.inputs.designPath)
  if (named) {
    const folder = resolve(root, named)
    if (!existsSync(join(folder, 'design.json'))) refuse(`no design folder at ${folder}`)
    return folder
  }
  const folder = isSpec(spec) ? beside(spec, '.design') : null
  return folder && existsSync(join(folder, 'design.json')) ? folder : null
}

// ── evidence ──

/** `path` in `checkout`, when it is a file there and the link, if it is one, does not lead out of it. */
function fileIn(checkout, path) {
  try {
    const root = realpathSync(checkout)
    const at = realpathSync(isAbsolute(path) ? path : join(root, path))
    return (at === root || at.startsWith(root + sep)) && statSync(at).isFile() ? at : null
  } catch { return null }
}
const countLines = (file) => { const s = readFileSync(file, 'utf8'); return s.split('\n').length - (s === '' || s.endsWith('\n') ? 1 : 0) }
/** The folder of `file`'s repository, and whether git linked it to another one (a worktree); null when it is in none. */
function repoOf(file) {
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    const git = join(dir, '.git')
    if (existsSync(git)) return { dir, linked: !statSync(git).isDirectory() && /[\\/]worktrees[\\/][^\\/]+\s*$/.test(readFileSync(git, 'utf8')) }
    if (dirname(dir) === dir) return null
  }
}
/** `file`'s path from the checkout it is in, the deepest of those given, and from its repository. */
function placeOf(file, checkouts) {
  const home = checkouts.flatMap((c) => { try { return [realpathSync(c)] } catch { return [] } }).filter((c) => file.startsWith(c + sep)).sort((a, b) => b.length - a.length)[0]
  const repo = repoOf(file)
  const path = (from) => relative(from, file).split(sep).join('/')
  return {
    paths: [...(home ? [path(home)] : []), ...(repo ? [path(repo.dir)] : [])],
    // a package, git's own files, or another checkout inside this one, that nobody gave: a prototype's, an old lane
    foreign: !home || /(^|\/)(node_modules|\.git|\.worktrees)\//.test(path(home)) || !!(repo && repo.linked && repo.dir.startsWith(home + sep)),
  }
}
/**
 * Why `evidence` proves nothing, or null: at least one `path:line`, and each one is a line of a file of a
 * checkout, whichever holds it. `never(file, paths)`: what proves nothing is built, by its path in any
 * checkout (the spec and its copies, the design, the plan, the run's own files).
 */
export function evidenceFault(evidence, checkouts, never = () => false) {
  const given = (Array.isArray(evidence) ? evidence : [evidence]).map(text).filter(Boolean)
  if (!given.length) return 'it gives no path:line'
  for (const e of given) {
    const m = /^(.+?):(\d+)(?:-\d+)?(?::\d+)?$/.exec(e)
    if (!m) return `"${line(e, 80)}" is not a path:line`
    const found = [...new Set(checkouts.map((c) => fileIn(c, m[1])).filter(Boolean))].map((file) => ({ file, ...placeOf(file, checkouts) }))
    if (!found.length) return `${m[1]} does not exist in a checkout given`
    const code = found.filter((f) => !f.foreign)
    if (!code.length) return `${m[1]} is not the code of a checkout given`
    const files = code.filter((f) => !never(f.file, f.paths)).map((f) => f.file)
    if (!files.length) return `${m[1]} says what to build, not that it is built`
    const most = Math.max(...files.map(countLines))
    if (Number(m[2]) < 1 || Number(m[2]) > most) return `${m[1]} has ${most} lines, not ${m[2]}`
  }
  return null
}

// ── the verdict ──

// What an open point needs next, and what the report says above the points that need it.
const NEXT = {
  halt: 'the halt: settle what it names, then launch again',
  judge: 'the judge slipped: send it again, once, for these',
  capture: 'no fresh picture: capture these screens again, then compare. File one when the app has no story or route that shows it, or when its capture gives none twice',
  design: 'the drawing is at fault: correct it, then compare',
  human: `a step for the one ${HUMAN_LABEL} issue: write it there, then record it (filed)`,
  close: `only a person's steps are left in these: once they are in the ${HUMAN_LABEL} issue, close each one`,
  unlink: 'a person\'s test holds work up: remove the link',
  wait: 'checks still running: wait for them, list the pull requests again, then check',
  file: 'file an issue for each, then record it (filed)',
  build: 'the next batch builds these. One that no launch has named needs its slice number first',
  owner: 'ask the owner: no batch settles these',
}
const NEEDS_BATCH = ['halt', 'file', 'build']

/** A point's name from batch to batch. A line of the spec is known by its text: its id is its place, which moves. */
const trackOf = (item) => `spec-${sha(item.text).slice(0, 12)}`

/** Everything open, from what was read. Pure but for the evidence, which opens files. */
export function judge({ result, landed, issues, prs, judged, items, ledger, at, batch, screens, checkouts, never }) {
  const open = []
  const add = (key, kind, next, what, issue, track = key) => { if (!open.some((o) => o.key === key) && !(kind !== 'issue' && tookOn(track, what))) open.push({ key, kind, next, text: what, ...(issue ? { issue: issue.id ?? issue } : {}), track }) }
  const byId = new Map(issues.map((i) => [idOf(i.id), i]))
  const isHuman = (i) => !!i && i.labels.includes(HUMAN_LABEL)
  /** An issue that holds a person's steps. A cancelled one holds nothing. */
  const holds = (i) => isHuman(i) && i.state !== 'canceled'
  const closed = (i) => !!i && i.state !== 'open'

  // the issue filed for a point; and "I will do it": a point only the owner could settle, recorded in a person's issue
  const entryOf = (track) => (isObj(ledger.filed[track]) ? ledger.filed[track] : null)
  const filedFor = (track) => (entryOf(track) ? byId.get(idOf(entryOf(track).issue)) : undefined)
  const taken = []
  const tookOn = (track, what) => {
    const issue = filedFor(track)
    if (!entryOf(track) || !entryOf(track).took || !holds(issue)) return false
    taken.push({ key: track, text: what, issue: issue.id })
    return true
  }

  // the issues: done in the tracker, or landed in a ready pull request that only waits for its merge
  const reasons = new Map() // id → [what it needs next, why]
  // a conducted run is checked once nothing in it can go on by itself: a piece that stopped is the owner's, and so is what waits for it
  const who = conducted(result) ? 'owner' : 'build'
  for (const x of list(result.needsAttention)) reasons.set(idOf(x.id), [who, conducted(result) ? `it failed for good (${line(x.concerns, 200) || 'no reason kept'})` : `its last attempt did not land (${line(x.status, 60) || 'failed'})`])
  for (const x of list(result.blocked)) reasons.set(idOf(x.id), [who, `it never ran: it waits for ${list(x.dependsOn).join(', ') || 'another issue'}`])
  for (const x of list(result.deferred)) reasons.set(idOf(x.id), x.person ? ['close', 'only a person\'s steps are left in it'] : ['build', `the run put it off: ${line(x.reason, 200) || 'no reason given'}`])
  for (const x of list(result.claimedElsewhere)) reasons.set(idOf(x.id), ['owner', `someone else has started it (${line(x.by, 60)})`])
  const ungated = new Set(conducted(result) ? [] : list(result.ungatedRepos)) // its final pull requests wait for this very check
  const inBranch = new Set(conducted(result) ? [...landed, ...list(result.before)].map((l) => idOf(l.id)) : []) // `before`: by an earlier run of the same prototype
  const built = new Map(landed.map((l) => [idOf(l.id), l.repo]))
  const ready = Object.entries(ledger.ready).flatMap(([repo, of]) => list(of).map((x) => ({ repo, ...x, now: prs.find((p) => (x.pr ? sameUrl(p.pr, x.pr) : p.repo === repo)) })))
  const held = (id) => ready.some((r) => list(r.ids).includes(id)) || inBranch.has(id)
  const carried = (id) => (inBranch.has(id) && !ready.some((r) => list(r.ids).includes(id))) || ready.some((r) => r.now.state !== 'closed' && list(r.ids).includes(id)) // held by one that nobody closed
  const waiting = []
  const human = []
  /** Built: done in the tracker, or in a ready pull request. Cancelled is closed, and builds nothing. */
  const settled = (i) => i.state === 'done' || (i.state === 'open' && !reasons.has(idOf(i.id)) && held(idOf(i.id)))
  for (const i of issues) {
    const id = idOf(i.id)
    if (closed(i)) { if (i.state === 'canceled') tookOn(`issue-${id}`, `${i.id} ${line(i.title, 120)}`); continue }
    if (isHuman(i)) {
      human.push({ id: i.id, title: i.title })
      const stops = i.blocks.filter((b) => { const x = byId.get(idOf(b)); return !closed(x) && !isHuman(x) && !(x && settled(x)) })
      if (stops.length) add(`blocks-${id}`, 'human', 'unlink', `${i.id} is a person's test and blocks ${stops.join(', ')}: remove the link`)
    } else if (settled(i)) { if (carried(id)) waiting.push(i.id) }
    else if (tookOn(`issue-${id}`, `${i.id} ${line(i.title, 120)}`)) add(`issue-${id}`, 'issue', 'close', `${i.id} ${line(i.title, 120)}: the owner does it, in ${filedFor(`issue-${id}`).id}: cancel this one, naming that one`, i)
    else {
      const [next, why] = reasons.get(id) || ['build', built.has(id) ? `it landed, and no ready pull request of ${built.get(id)} carries it` : 'not built: no batch has taken it yet (a new one, or one with no slice number)']
      add(`issue-${id}`, 'issue', next, `${i.id} ${line(i.title, 120)}: ${why}`, i)
    }
  }
  // the run itself
  if (result.halt) add('halt', 'run', 'halt', `the run halted: ${line(isObj(result.halt) ? result.halt.reason : result.halt)}`)
  for (const repo of ungated) add(`ungated-${repo}`, 'run', 'build', `${repo}: its work never passed the final review and gate (${line(isObj(result.ungatedReasons) ? result.ungatedReasons[repo] : '', 160) || 'the run ended before'})`)
  for (const x of list(result.needsAttention)) if (!byId.has(idOf(x.id)) && !ungated.has(String(x.id).replace(/:.*$/, '')) && !(conducted(result) && /:final$/.test(x.id))) add(`task-${idOf(x.id)}`, 'run', 'build', `${x.id} did not land (${line(x.status, 60) || 'failed'})`)

  // The launches before this one; a halt is counted over each of them, the rest over those that built.
  const past = ledger.batches.slice(0, at)
  const idle = !!(ledger.batches[at] || {}).idle
  const survived = (track) => {
    const need = track !== 'halt' && idle ? STUCK_AFTER : STUCK_AFTER - 1
    const last = (track === 'halt' ? past : past.filter((b) => !b.idle)).slice(-need)
    return last.length === need && last.every((b) => list(b.open).includes(track))
  }

  /** A gap's next step: its issue when one is still to build, else a new one; and what became of the last. */
  const gap = (track) => {
    const issue = filedFor(track)
    if (holds(issue) && entryOf(track).took) return { next: 'file', issue: undefined, after: '' } // the owner's, as add() says
    if (issue && issue.state === 'canceled') return { next: 'file', issue: undefined, after: ` (${issue.id}, filed for it, was cancelled)` }
    if (isHuman(issue)) return { next: 'file', issue: undefined, after: ` (${issue.id}, filed for it, is a person's test, and this is work)` }
    if (issue && issue.state === 'open' && !settled(issue)) return { next: (reasons.get(idOf(issue.id)) || [])[0] === 'owner' ? 'owner' : 'build', issue, after: '' }
    return { next: 'file', issue: undefined, after: issue ? ` (${issue.id}, filed for it, is built, and it is still open)` : '' }
  }
  // the ready pull requests: one that someone closed carries nothing, and one whose checks fail is not built
  for (const r of ready) {
    const name = `${r.repo}: its pull request${r.pr ? ` ${r.pr}` : ''}`
    if (r.now.state === 'closed') {
      // what it held that is still owed; one that held no listed issue is owed itself, until an issue holds its work
      const listed = list(r.ids).filter((id) => byId.has(id))
      const own = listed.filter((id) => !closed(byId.get(id)) && !carried(id))
      if (own.length) add(`closed-${r.repo}`, 'run', 'owner', `${name} was closed without a merge, with ${own.map((id) => byId.get(id).id).join(', ')} in it`)
      else if (!listed.length && !filedFor(`closed-${r.repo}`)) add(`closed-${r.repo}`, 'run', 'owner', `${name} was closed without a merge, and no issue holds its work`)
    }
    if (r.now.state !== 'open') continue
    if (r.now.checks === 'pending') add(`checks-${r.repo}`, 'run', 'wait', `${name} has checks still running${r.now.why ? ` (${r.now.why})` : ''}`)
    if (r.now.checks === 'failed') { const g = gap(`checks-${r.repo}`); add(`checks-${r.repo}`, 'run', g.next, `${name} fails its checks${r.now.why ? ` (${r.now.why})` : ''}${g.after}`, g.issue) }
  }
  // the two sides of a contract: open until a later batch's check passes, or its issue is built and no check says otherwise
  if (ledger.contract && (isObj(result.contract) || !(filedFor('contract') && settled(filedFor('contract'))))) {
    const g = gap('contract')
    add('contract', 'run', g.next, `the two sides of a contract disagree: ${ledger.contract.text}${g.after}`, g.issue)
  }

  // the spec, line by line
  const answers = new Map(list(judged.spec).filter(isObj).map((a) => [text(a.id), a]))
  const nothing = []
  for (const item of items) {
    const key = `spec-${item.id}`
    const track = trackOf(item)
    const say = (next, why, issue) => add(key, 'spec', next, `${item.id} ${line(item.text, 160)}: ${why}`, issue, track)
    const a = answers.get(item.id)
    if (!a) { say('judge', 'the judge did not answer it'); continue }
    if (!VERDICTS.includes(a.verdict)) { say('judge', `"${line(a.verdict, 30)}" is not a verdict`); continue }
    if (a.verdict === 'open') { const g = gap(track); say(g.next, `${line(a.why) || 'not built'}${g.after}`, g.issue); continue }
    if (a.verdict === 'human') {
      if (!holds(byId.get(idOf(a.issue))) && !holds(filedFor(track))) say('human', `only a person can check it, and no ${HUMAN_LABEL} issue holds it`)
      continue
    }
    const unexplained = text(a.why).length < WHY_MIN
    if (a.verdict === 'nothing') {
      if (!item.loose) say('judge', 'said to promise nothing, and it is one of the spec\'s own points')
      else if (unexplained) say('judge', 'said to promise nothing, with no reason')
      else nothing.push({ id: item.id, text: line(item.text, 160), why: line(a.why) })
      continue
    }
    const fault = evidenceFault(a.evidence, checkouts, a.verdict === 'done' ? never : undefined)
    if (fault) say('judge', `said ${a.verdict}, and ${fault}`)
    else if (a.verdict === 'dropped' && unexplained) say('judge', 'said dropped, with no reason')
  }

  // what the batches left, and the edge cases the judge found
  const closing = new Map(list(judged.leftovers).filter(isObj).map((a) => [text(a.key), a]))
  const later = []
  for (const l of Object.values(ledger.leftovers)) {
    const issue = filedFor(l.key)
    // raised again after its issue was filed: that issue may not have settled it, so the judge says
    const again = entryOf(l.key) !== null && l.raised > entryOf(l.key).at
    if (issue && (l.kind === 'human' ? holds(issue) : settled(issue) && !again)) continue
    const said = `${l.where ? `${l.where}: ` : ''}${line(l.text, 240)}${l.task ? ` (${l.task})` : ''}`
    if (l.kind === 'human') { add(l.key, l.kind, 'human', `${said}: only a person can check it, and no ${HUMAN_LABEL} issue holds it`); continue }
    const a = closing.get(l.key)
    const says = a && ['done', 'dropped'].includes(a.verdict) ? a.verdict : null
    const fault = says === 'done' ? evidenceFault(a.evidence, checkouts, never) : says === 'dropped' && text(a.why).length < WHY_MIN ? 'with no reason' : null
    if (says && !fault) continue
    if (!issue && l.batch > NOTE_BATCHES && (['found', 'concern'].includes(l.kind) || ['minor', 'nit'].includes(l.severity))) { later.push({ key: l.key, text: said }); continue }
    const g = gap(l.key)
    const slip = g.next === 'file' && (fault || (!a && l.kind !== 'found'))
    add(l.key, l.kind, slip ? 'judge' : g.next, `${said}${fault ? `: said ${says}, ${fault}` : slip ? ': the judge did not answer it' : g.after}`, g.issue)
  }

  // the designed screens
  for (const s of screens) {
    const g = gap(`screen-${s.file}`)
    add(`screen-${s.file}`, 'screen', g.issue || s.next === 'file' ? g.next : s.next, `${s.file}: ${s.why}${g.after}`, g.issue)
  }

  // a step of the tracker's, or a check that still runs, asks for no decision
  for (const o of open) if (!['wait', 'close', 'unlink'].includes(o.next) && survived(o.track)) o.stuck = true
  const verdict = !open.length ? 'done' : open.every((o) => o.stuck || o.next === 'owner') || open.some((o) => o.key === 'halt' && o.stuck) ? 'stuck' : 'open'
  return { verdict, open, human, waiting, taken, later, nothing, canceled: issues.filter((i) => i.state === 'canceled').map((i) => i.id) }
}

/** The designed screens that are not the built ones: [{ file, next, why }], a picture taken before `since` proving nothing; refuses a comparison of another design. */
function screensOf(design, runDir, since) {
  const none = { open: [], compared: 0, ignored: [] }
  if (!design) return none
  const boards = readJson(join(design, 'design.json'), 'the design').boards || {}
  const wanted = Object.keys(boards).filter((f) => boards[f].role !== 'today').sort()
  if (!wanted.length) return none
  const file = join(runDir, 'done', 'screens', 'match.json')
  if (!existsSync(file)) refuse(`the built screens were not compared with the design: run design.mjs match ${design} ${join(runDir, 'done', 'screens')} (--hub <hub> | --shots <dir>)`)
  const match = readJson(file, 'the comparison of the screens')
  if (match.design !== designHash(design)) refuse('the design changed since its screens were compared: run design.mjs match again')
  const open = []
  const ignored = []
  for (const f of wanted) {
    const b = list(match.boards).find((x) => x.file === f)
    for (const box of list(b && b.ignored)) ignored.push({ file: f, ...box })
    if (!b) open.push({ file: f, next: 'capture', why: 'it was not compared' })
    else if (b.verdict !== 'match') {
      const next = { size: 'design', 'not-drawn': 'design', 'not-captured': 'capture' }[b.verdict] || 'file'
      open.push({ file: f, next, why: `${b.verdict}: ${line(b.why, 200)}${list(b.regions).length ? ` (${b.regions.slice(0, 4).map((r) => `${r.w}×${r.h} at ${r.x},${r.y}`).join('; ')})` : ''}${b.picture ? `, see ${b.picture}` : ''}` })
    } else if (!(Date.parse(b.built && b.built.at) >= Math.floor(since))) open.push({ file: f, next: 'capture', why: 'its picture was taken before the last batch ended' })
  }
  return { open, compared: wanted.length, ignored }
}

/**
 * A factory's run: it was checked here before, or it was built from a prototype, as its spec's path or the
 * marker in it says. A spec that is gone says nothing: its path does.
 */
export function factoryRun(runDir, root) {
  if (existsSync(join(runDir, 'done', 'ledger.json'))) return true
  for (const name of ['result.json', 'preview.json']) {
    let specPath = ''
    try { specPath = text(JSON.parse(readFileSync(join(runDir, name), 'utf8')).inputs.specPath) } catch { continue } // not there, or it names no spec
    if (!specPath) continue
    if (/(^|\/)docs\/prototypes\/[^/]+\/[ab]-design\.md$/.test(specPath)) return true
    try { return /<!--\s*grimoire:prototype\s+\S+\s+[ab]\s*-->/.test(readFileSync(resolve(root, specPath), 'utf8')) } catch { return false }
  }
  return false
}

/** Is the run done, as its last check said, with nothing changed since? What video out asks: { ok, why }. */
export function doneVerdict(runDir, root = '.') {
  const file = join(runDir, 'done', 'done.json')
  if (!existsSync(file)) return { ok: false, why: 'nothing has checked that the feature is done' }
  try {
    const d = JSON.parse(readFileSync(file, 'utf8'))
    if (d.of !== batchOf(runDir)) return { ok: false, why: 'the run went on since the last check' }
    if (d.verdict !== 'done') return { ok: false, why: `${list(d.open).length} point${list(d.open).length === 1 ? ' is' : 's are'} open: ${list(d.open).slice(0, 3).map((o) => line(o.text, 120)).join(' · ')}` }
    for (const f of list(d.read.files)) if (!existsSync(resolve(root, f.path)) || sha(readFileSync(resolve(root, f.path))) !== f.sha) return { ok: false, why: `${f.path} changed since the last check` }
    if (d.read.design && designHash(resolve(root, d.read.design.path)) !== d.read.design.hash) return { ok: false, why: 'the design changed since the last check' }
    return { ok: true, why: null }
  } catch (e) {
    return { ok: false, why: `${file} does not read: ${e.message}` }
  }
}

/** May video out be made? The run is done, and one built by conversations has ended, its final pull requests with it: { ok, why }. */
export function videoVerdict(runDir, root = '.') {
  const said = doneVerdict(runDir, root)
  if (!said.ok) return said
  try {
    const run = JSON.parse(readFileSync(join(runDir, 'run.json'), 'utf8'))
    if (run.engine === 'conduct' && run.status !== 'drained') return { ok: false, why: `the run is ${line(run.status, 20) || 'not ended'}: its final pull requests come first (conduct.mjs next)` }
  } catch { /* the loop's run folder may have none */ }
  return said
}

function readIssues(runDir, since) {
  const file = join(runDir, 'done', 'issues.json')
  const raw = readJson(file, 'the project\'s issues')
  if (mtime(file) < since) refuse('done/issues.json was read before the last batch ended: list the project\'s issues again')
  if (!Array.isArray(raw) || !raw.length) refuse('done/issues.json lists no issue')
  return raw.map((i, n) => {
    if (!isObj(i) || !text(String(i.id ?? '')) || !['open', 'done', 'canceled'].includes(i.state)) refuse(`done/issues.json, entry ${n}: it needs an id and a state (open, done or canceled)`)
    if (!Array.isArray(i.labels)) refuse(`done/issues.json, ${i.id}: labels must be a list, empty when it has none`)
    if (i.labels.includes(HUMAN_LABEL) && !Array.isArray(i.blocks)) refuse(`done/issues.json, ${i.id}: a person's test must say what it blocks, an empty list when nothing`)
    return { id: String(i.id), title: text(i.title), state: i.state, labels: i.labels.map(String), blocks: list(i.blocks).map(String) }
  })
}
const sameUrl = (a, b) => text(a).replace(/\/+$/, '').toLowerCase() === text(b).replace(/\/+$/, '').toLowerCase()
/** Each ready pull request of the run as it stands now: the ones the ledger holds, every one of them. */
function readPrs(runDir, since, ledger) {
  const wanted = Object.entries(ledger.ready).flatMap(([repo, of]) => list(of).map((x) => ({ repo, pr: x.pr })))
  if (!wanted.length) return []
  const file = join(runDir, 'done', 'prs.json')
  const raw = readJson(file, 'the state of the run\'s pull requests')
  if (mtime(file) < since) refuse('done/prs.json was read before the last batch ended: list the run\'s pull requests again')
  if (!Array.isArray(raw)) refuse('done/prs.json must be a list')
  const prs = raw.map((p, n) => {
    if (!isObj(p) || !['open', 'merged', 'closed'].includes(p.state) || !['passed', 'failed', 'pending', 'none'].includes(p.checks)) refuse(`done/prs.json, entry ${n}: it needs a repo, a pr, a state (open, merged or closed) and its checks (passed, failed, pending or none)`)
    return { repo: text(p.repo), pr: text(p.pr), state: p.state, checks: p.checks, why: line(p.why, 160) }
  })
  const missing = wanted.filter((w) => !prs.some((p) => (w.pr ? sameUrl(p.pr, w.pr) : p.repo === w.repo)))
  if (missing.length) refuse(`done/prs.json leaves out ${missing.map((m) => m.pr || m.repo).join(', ')}: list every ready pull request of the run`)
  return prs
}
/** Refuses a list of issues that leaves out one the run knows: a list cut at its first page would hide it. */
function knowsAll(issues, { result, landed, ledger }) {
  const ids = (of) => list(of).map((x) => (isObj(x) ? x.id : x))
  const known = [...['done', 'before', 'alreadyDone', 'resumedLanded', 'blocked', 'deferred', 'claimedElsewhere', 'needsAttention', 'humanIssues'].flatMap((k) => ids(result[k])), ...ids(landed), ...Object.values(ledger.filed).map((f) => f.issue)]
  const listed = new Set(issues.map((i) => idOf(i.id)))
  const invented = new Set([...list(result.invented), ...landed.filter((l) => l.replan === true).map((l) => l.id)].map(idOf)) // a replan's own tasks, in no tracker
  const missing = [...new Map(known.filter((id) => isIssueId(id) && !listed.has(idOf(id)) && !invented.has(idOf(id))).map((id) => [idOf(id), id])).values()]
  if (missing.length) refuse(`done/issues.json leaves out ${missing.join(', ')}, which the run knows: list every issue of the project, to its last page (one that was deleted is canceled)`)
}
function readJudged(runDir, since, of) {
  const file = join(runDir, 'done', 'judged.json')
  const raw = readJson(file, 'the judge\'s answers')
  if (mtime(file) < since) refuse('done/judged.json was written before the last batch ended: send the judge again')
  if (!isObj(raw)) refuse('done/judged.json must be an object { of, spec, leftovers, found }')
  if (raw.of !== of) refuse(text(raw.of) ? 'the spec changed since the judge answered: run items again, then send the judge its new list' : 'done/judged.json does not say what it answers: its `of` is the one items printed')
  list(raw.found).forEach((f, n) => { if (!isObj(f) || !(text(f.title) || text(f.why))) refuse(`done/judged.json, found ${n}: it says nothing (a title, where, why)`) })
  return raw
}

// ── the commands ──

const USAGE = `usage: node scripts/done.mjs items --run <run dir> [--root <dir>] [--also <spec>]… [--no-also]
       node scripts/done.mjs filed --run <run dir> [--root <dir>] <key> <issue id>
       node scripts/done.mjs check --run <run dir> [--root <dir>] [--code <checkout>]… [--design <folder>] [--json]`

function parse(argv) {
  const o = { _: [], code: [], also: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') o.json = true
    else if (a === '--no-also') o.forget = true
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

/** Each issue's state, as last listed; undefined for one that is not in the list, or with no list yet. */
function statesNow(runDir) {
  try {
    const states = new Map(JSON.parse(readFileSync(join(runDir, 'done', 'issues.json'), 'utf8')).map((i) => [idOf(i.id), i.state]))
    return (id) => states.get(idOf(id))
  } catch { return () => undefined }
}

/** The points a judge must settle: those no issue holds, whose issue was cancelled, or raised again since it was filed. */
function items(o) {
  const run = readRun(o.runDir, o.root)
  if (o.forget) run.ledger.also = []
  for (const path of o.also) if (!run.ledger.also.includes(path)) run.ledger.also.push(path)
  const lines = linesOf({ ...run, root: o.root })
  run.save()
  const stateOf = statesNow(o.runDir)
  const left = Object.values(run.ledger.leftovers).filter((l) => {
    const filed = run.ledger.filed[l.key]
    return l.kind !== 'human' && (!filed || stateOf(filed.issue) === 'canceled' || l.raised > filed.at)
  })
  console.log(JSON.stringify({ of: lines.of, spec: run.spec, batch: run.batch, skipped: lines.skipped, items: lines.items, prs: Object.entries(run.ledger.ready).flatMap(([repo, of]) => list(of).map((x) => ({ repo, pr: x.pr }))), leftovers: left.map(({ key, kind, repo, task, severity, where, text: t }) => ({ key, kind, repo, task, severity, where, text: t })) }, null, 2))
  return 0
}

function filed(o) {
  const [key, issue] = o._
  if (o._.length !== 2) refuse(`filed takes a key and an issue id\n${USAGE}`)
  const run = readRun(o.runDir, o.root)
  const { ledger, at } = run
  const point = ledger.points.find((x) => x.key === key)
  if (!point && !ledger.leftovers[key]) refuse(`no open point has the key ${key}: take it from the last check's list`)
  if (point && ['halt', 'unlink', 'close', 'wait'].includes(point.next)) refuse(`no issue settles ${key}: do what the check says of it`)
  const state = statesNow(o.runDir)(issue)
  if (['done', 'canceled'].includes(state)) refuse(`${issue} is already ${state === 'done' ? 'done' : 'cancelled'}, so it cannot hold a point that is open now: file another one`)
  if ((conducted(run.result) && [...run.landed, ...list(run.result.before)].some((l) => idOf(l.id) === idOf(issue))) || Object.values(ledger.ready).some((of) => list(of).some((x) => list(x.ids).includes(idOf(issue))))) refuse(`${issue} is already built, so it cannot hold a point that is open now: file another one`)
  ledger.filed[point ? point.track : key] = { issue, at, ...(point && point.asked ? { took: true } : {}) }
  run.save()
  console.log(`done: ${key} is ${issue}`)
  return 0
}

function check(o) {
  const out = join(o.runDir, 'done', 'done.json')
  rmSync(out, { force: true }) // an earlier yes never outlives a check that could not answer
  const run = readRun(o.runDir, o.root)
  const { result, ledger, at, batch, of, landed } = run
  const since = mtime(join(o.runDir, 'result.json'))
  const landedFile = join(o.runDir, 'landed.jsonl')
  const ended = Math.max(since, existsSync(landedFile) ? mtime(landedFile) : 0)
  const lines = linesOf({ ...run, root: o.root })
  const issues = readIssues(o.runDir, since)
  knowsAll(issues, run)
  const prs = readPrs(o.runDir, since, ledger)
  const judged = readJudged(o.runDir, since, lines.of)
  const design = designOf({ given: o.design, result, spec: run.spec, root: o.root })
  const screens = screensOf(design, o.runDir, ended)
  for (const f of list(judged.found)) {
    const title = text(f.title) || text(f.why)
    const key = keyOf('found', f.where, title)
    ledger.leftovers[key] = { key, kind: 'found', repo: null, task: null, severity: null, where: text(f.where) || null, text: line([...new Set([title, text(f.why)])].filter(Boolean).join(': '), ALL), batch, ...ledger.leftovers[key], raised: at }
  }
  const checkouts = [...o.code.map((c) => resolve(o.root, c)), o.root]
  const real = (f) => { try { return realpathSync(f) } catch { return f } }
  // what says what to build, by its path from its checkout or its repository: a worktree holds a copy of it
  const pathsOf = (file) => placeOf(real(file), checkouts).paths
  const plan = text(result.inputs.planPath)
  const said = new Set([...lines.files, ...(plan ? [resolve(o.root, plan)] : [])].flatMap(pathsOf))
  const drawn = design ? pathsOf(join(design, 'design.json')).map((path) => path.replace(/design\.json$/, '')).filter(Boolean) : []
  const runs = real(o.runDir) + sep
  const never = (file, paths) => file.startsWith(runs) || paths.some((path) => said.has(path) || drawn.some((d) => path.startsWith(d)) || /(^|\/)docs\/(specs|plans|prototypes)\/(.*\.(md|json|html)$|.*\.design\/)/.test(path))
  const answer = judge({ result, landed, issues, prs, judged, items: lines.items, ledger, at, batch, screens: screens.open, checkouts, never })
  ledger.batches[at].open = answer.open.map((x) => x.track)
  ledger.batches[at].saved = since
  // `asked`: the report gave it to the owner, so an answer can be recorded
  ledger.points = answer.open.map(({ key, track, stuck, next }) => ({ key, track, next, ...(next === 'owner' || (stuck && answer.verdict === 'stuck') ? { asked: true } : {}) }))
  run.save()
  const here = (f) => relative(o.root, f)
  const read = { files: lines.files.map((f) => ({ path: here(f), sha: sha(readFileSync(f)) })), design: design ? { path: here(design), hash: designHash(design) } : null }
  const done = { schema: 1, verdict: answer.verdict, of, at: new Date().toISOString(), batch, spec: here(run.spec), read, counts: { issues: issues.length, spec: lines.items.length, screens: screens.compared }, open: answer.open.map(({ track, ...x }) => x), human: answer.human, waiting: answer.waiting, taken: answer.taken, canceled: answer.canceled, later: answer.later, nothing: answer.nothing, skipped: lines.skipped, ignored: screens.ignored }
  writeJson(out, done)
  if (o.json) console.log(JSON.stringify(done, null, 2))
  else console.log(report(done))
  return { done: 0, open: 1, stuck: 3 }[answer.verdict]
}

function report(d) {
  const n = d.open.length
  const out = [d.verdict === 'done'
    ? `done: yes. ${d.counts.issues} issues, ${d.counts.spec} lines of the spec${d.counts.screens ? `, ${d.counts.screens} designed screens` : ''}, after batch ${d.batch}`
    : `done: not yet, ${n} point${n === 1 ? '' : 's'} open after batch ${d.batch}${d.verdict === 'stuck' ? ': only the owner can settle what is left' : d.open.some((o) => NEEDS_BATCH.includes(o.next)) ? '' : '. No batch is needed: do what each one says, then check again'}`]
  for (const next of Object.keys(NEXT)) {
    const here = d.open.filter((o) => (d.verdict === 'stuck' && o.stuck ? 'owner' : o.next) === next)
    if (here.length) out.push(`  → ${NEXT[next]}`)
    for (const o of here) out.push(`  ✗ [${o.key}]${o.stuck ? ' STUCK' : ''}${o.issue && o.kind !== 'issue' ? ` (${o.issue})` : ''} ${o.text}`)
  }
  for (const h of d.human) out.push(`  ⧖ a person tests: ${h.id} ${h.title}`)
  for (const t of d.taken) out.push(`  ⧖ the owner does it, in ${t.issue}: ${t.text}`)
  if (d.waiting.length) out.push(`  · built, waiting for the merge: ${d.waiting.join(', ')}`)
  if (d.canceled.length) out.push(`  · cancelled, not built: ${d.canceled.join(', ')}`)
  for (const l of d.later) out.push(`  · for later: ${l.text}`)
  for (const i of d.nothing) out.push(`  · said to promise nothing: ${i.id} ${i.text}: ${i.why}`)
  if (d.skipped.length) out.push(`  · sections read as nothing to build: ${d.skipped.join(' · ')}`)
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
