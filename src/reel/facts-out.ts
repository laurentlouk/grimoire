// reel · video out's facts: a finished run's folder made into facts.json (every item, classified by a
// script, never a model), skeleton.json (the storyboard with every data field filled and the words
// empty, for the narrator) and cards.json (every item under its chapter, for the review page).
//
//   reel facts out --run <run dir> [--recap <recap.json>] [--root <dir>] [--sigma <hub> --design <folder> [--drawn]] [--unfinished]
//      → <root>/.grimoire/reels/<runId>-out/{facts,skeleton,cards}.json (root: the cwd by default; the
//        recap: <root>/.grimoire/changes/<runId>/recap.json when it exists). Each item keeps its cause
//        and the file it came from. What the run folder lacks (result.json, preview.json, the recap,
//        the transcripts, the journal's causes) is said where it is missing. With --sigma, "What
//        changed on screen" comes from Sigma's recapture on the run branch (sigma-screens.ts): the
//        changes canvas, written into the feature's design folder (--design, inside the root) under
//        changes/, its clips copied under screens/. A changed screen whose frame is still to draw is
//        printed (`reel: to draw:`): once the model pass drew it, --drawn writes the canvas and the
//        facts again from the frames as drawn, and captures nothing. When the recap holds the run's
//        design, the chapter opens on each designed screen beside what was built (designed.ts, spec
//        2026-12-09 D9), a state the capture lacks shown missing. A factory's run is told once its
//        feature is done (scripts/done.mjs check, spec 2026-12-16-factory-done D15): before that it is
//        refused, unless --unfinished, which says in the video that it is not. Exit 0 when written, 1
//        when the feature is not done, 2 on a bad call or a folder that is no run.
//
// The classification (spec D10) is outFacts, one pure function of the folder as read. Each task's
// start and end are its implementer's first and last message (its impl and fix dispatches, from the
// transcripts: D11). The chapters follow D10; a scene shows at most four rows and a chapter's group
// at most eight items, the ask scene at most six calls, the rest on the review page with how many;
// the cards hold them all. "See it run" shows the user flows the run reaches (flows.ts): each filmed
// flow's clip, and a row for the rest. "How it's built" opens on the recap's drawings (spec 2026-12-09
// D8): the user flows, the tables and the architecture, each before the run, then as built against the
// plan, as html scenes with the drawing inline; a run with no delta has none.
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { flowClipScenes, flowOutside, flowRead, flowSeeItRun, flowShell } from './flows.ts'
import type { FlowFacts } from './flows.ts'
import { RUN_FILES, notDone, readJsonObject, readRunFolder, shownPath } from './run-folder.ts'
import type { Json, LandedRecord, RunFolder } from './run-folder.ts'
import { designedScenes, readDesigned } from './designed.ts'
import type { DesignedItem, DesignedPair } from './designed.ts'
import { sigmaNotGiven, sigmaScenes, sigmaScreens } from './sigma-screens.ts'
import type { SigmaItem, SigmaShot } from './sigma-screens.ts'
import type { Mark, Reel, Scene, StatsScene, StatusScene, Tone } from './types.ts'

/** Where an item shows: a chapter's group. */
export type OutGroup = 'got' | 'run' | 'screens' | 'built' | 'plan' | 'well' | 'wrong' | 'added' | 'hard' | 'quality' | 'bill' | 'call'

/**
 * One fact of the run, as the video and the review page show it. `cause`: why it happened, from the
 * journal or the recap; `detail`: what else is known; `missing`: what the run folder lacks to say more.
 * `from`: the file it came from (relative to the run folder, or the recap's path), with the event's
 * `seq` when it is a journal event.
 */
export type OutItem = { id: string; group: OutGroup; kind: string; task: string | null; text: string; cause: string | null; detail: string | null; missing: string | null; from: string | null; seq: number | null; screen?: SigmaShot; designed?: DesignedPair; drawing?: Drawing }

// ── the drawings: a change review's (scripts/change-review.mjs), today then the change (spec 2026-12-09 D8) ──

/** A drawing's picture as the reel keeps it: its title, its words, and its file in the reel's folder (drawings/<file>). */
export type DrawnPicture = { title: string; alt: string; image: string }
/**
 * One drawing of a change review, in its two forms: `today` first, then `change`. `today` null with
 * `empty`: nothing of it is there today (the change adds all of it); null without it: the review
 * lacks it, and the item's `missing` says why.
 */
export type Drawing = { kind: string; today: DrawnPicture | null; change: DrawnPicture; empty: boolean }
/** A drawing as read from its review: what the facts keep, and the SVGs the scenes carry. Without `drawing`, its change could not be read, and `missing` says why. */
export type DrawingRead = { text: string; detail: string | null; missing: string | null; from: string; drawing: Drawing | null; svgs: { today: string | null; change: string | null } }

/** The most an SVG of a review holds (review-svg.mjs MAX_SVG: Claude Code's limit for one Svg). */
const DRAWING_MAX = 131072
/** A drawing's file beside its review: a plain file name, as change-review.mjs writes it. */
const DRAWING_FILE = /^[A-Za-z0-9_-][A-Za-z0-9._-]*\.svg$/
const DRAWINGS_DIR = 'drawings'

/** Each drawing's place in the facts, by its kind: what a caption calls it. */
const DRAWING_WORD: Record<string, string> = { flows: 'The user flow', tables: 'The tables', arch: 'The architecture' }

/**
 * An SVG in its light colours: each `@media (prefers-color-scheme: dark){…}` block of its style is
 * dropped. A video and the review page show a drawing on its own white card, whatever their look.
 */
export function lightForm(svg: string): string {
  let out = ''
  let i = 0
  for (;;) {
    const at = svg.indexOf('@media (prefers-color-scheme: dark)', i)
    const open = at < 0 ? -1 : svg.indexOf('{', at)
    let end = -1
    for (let j = open, depth = 0; open >= 0 && j < svg.length; j++) {
      if (svg[j] === '{') depth++
      else if (svg[j] === '}' && --depth === 0) {
        end = j
        break
      }
    }
    if (end < 0) return out + svg.slice(i)
    out += svg.slice(i, at)
    i = end + 1
  }
}

/**
 * The drawings of a change review (before.json or recap.json): each one's change and today forms, read
 * beside the review, put in their light form under <reelDir>/drawings/. Pure but for the reads and the
 * copies. A review with no `diagrams` (no delta, or one older than the drawings) has none. A file that
 * is missing, empty, no SVG, too large, not a plain name, or leaves the review's folder is said in
 * `missing`, never drawn. `root`: what the paths are shown against.
 */
export function readDrawings(review: string, { reelDir, root, what }: { reelDir: string; root: string; what: string }): DrawingRead[] {
  const raw = readJsonObject(review)
  const list = raw && Array.isArray(raw.diagrams) ? raw.diagrams.filter(isObjectish) : []
  const dir = dirname(review)
  let real: string
  try {
    real = realpathSync(dir)
  } catch {
    return []
  }
  const out: DrawingRead[] = []
  const svgOf = (name: unknown, form: string): { svg: string } | { why: string } => {
    const file = strOf(name)
    if (file === null || !DRAWING_FILE.test(file)) return { why: `its ${form} file ${JSON.stringify(name ?? null)} is no file name beside ${what}` }
    const at = join(dir, file)
    if (!existsSync(at)) return { why: `${file}, its ${form}, is not beside ${what}` }
    let text: string
    try {
      if (dirname(realpathSync(at)) !== real) return { why: `${file}, its ${form}, leaves the folder of ${what}: it is not read` }
      if (!statSync(at).isFile()) return { why: `${file}, its ${form}, is no file` }
      if (statSync(at).size > DRAWING_MAX) return { why: `${file}, its ${form}, is over ${DRAWING_MAX / 1024} KB: too large to show` }
      text = readFileSync(at, 'utf8')
    } catch (error) {
      return { why: `${file}, its ${form}, could not be read: ${(error as Error).message}` }
    }
    if (!text.trim()) return { why: `${file}, its ${form}, is empty` }
    const root = svgRoot(text)
    if (root === null) return { why: `${file}, its ${form}, is no SVG` }
    return { svg: lightForm(root) }
  }
  const keep = (file: string, svg: string): string => {
    mkdirSync(join(reelDir, DRAWINGS_DIR), { recursive: true })
    writeFileSync(join(reelDir, DRAWINGS_DIR, file), svg)
    return `${DRAWINGS_DIR}/${file}`
  }
  for (const d of list) {
    const kind = strOf(d.kind) ?? 'drawing'
    const title = strOf(d.title) ?? DRAWING_WORD[kind] ?? 'A drawing'
    const alt = strOf(d.alt) ?? title
    const file = strOf(d.file)
    const from = shownPath(file !== null && DRAWING_FILE.test(file) ? join(dir, file) : review, root)
    const change = svgOf(d.file, 'change')
    if ('why' in change) {
      out.push({ text: title, detail: null, missing: change.why, from, drawing: null, svgs: { today: null, change: null } })
      continue
    }
    // only an explicit null says nothing of it is there today; any other today it cannot show is missing
    const t = isObjectish(d.today) ? d.today : null
    const today =
      d.today === null ? null
      : d.today === undefined ? { why: `${what} holds no today form: it was written before change-review.mjs drew one (run it again)` }
      : t === null ? { why: `its today form ${JSON.stringify(d.today)} is no object naming its file` }
      : svgOf(t.file, 'today form')
    const todayPic = today !== null && 'svg' in today ? { title: strOf(t?.title) ?? title, alt: strOf(t?.alt) ?? alt, image: keep(strOf(t?.file)!, today.svg) } : null
    out.push({
      text: title,
      detail: alt,
      missing: today !== null && 'why' in today ? `${today.why}: the change is shown alone` : null,
      from,
      drawing: { kind, today: todayPic, change: { title, alt, image: keep(file!, change.svg) }, empty: today === null },
      svgs: { today: today !== null && 'svg' in today ? today.svg : null, change: change.svg },
    })
  }
  return out
}

/**
 * An SVG file from its `<svg` root: an XML prolog, comments and a doctype before it are dropped. Null
 * when no `<svg` root follows them, or when the doctype declares its own entities (`[…]`): never read.
 */
export function svgRoot(text: string): string | null {
  let rest = text.replace(/^\uFEFF/, '').trimStart()
  for (;;) {
    const lead = /^(?:<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>[]*>)/i.exec(rest)
    if (!lead) break
    rest = rest.slice(lead[0].length).trimStart()
  }
  return /^<svg[\s>]/.test(rest) ? rest : null
}

/** A drawing scene's own style: the drawing on a white card, filling the stage under its caption. */
export const DRAWING_CSS = '.drawing{flex:1;min-height:0;margin:0;display:flex;flex-direction:column;gap:22px}.drawing figcaption{font:600 34px/1.2 var(--sans);color:var(--ink)}.drawing img{flex:1;min-height:0;width:100%;object-fit:contain;padding:24px;border-radius:18px;background:#fff}.drawing p{margin:auto 0;font:500 40px/1.3 var(--sans);color:var(--ink);text-align:center}'

const escHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)

/**
 * A drawing's two beats, as `html` scenes (types.ts HtmlScene): today, then the change, each its
 * drawing inline (an <img> of a data: URL, so its own styles and ids stay its own) under its title.
 * Today with nothing in it says so in words (`none`); today missing from the review is left out.
 * The narrator writes each beat's `say` only.
 */
export function drawingScenes(d: Drawing, svgOf: (image: string) => string | null, { id, persona, none }: { id: string; persona: string; none: { caption: string; text: string } }): Scene[] {
  const beat = (form: 'today' | 'change', html: string): Scene => ({ kind: 'html', id: `${id}-${form}`, persona, say: '', html, css: DRAWING_CSS })
  const picture = (p: DrawnPicture, svg: string) => `<figure class="drawing"><figcaption>${escHtml(p.title)}</figcaption><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" alt="${escHtml(p.alt)}"></figure>`
  const scenes: Scene[] = []
  const today = d.today ? svgOf(d.today.image) : null
  if (d.today && today !== null) scenes.push(beat('today', picture(d.today, today)))
  else if (d.empty) scenes.push(beat('today', `<figure class="drawing none"><figcaption>${escHtml(`${DRAWING_WORD[d.kind] ?? 'The drawing'}: ${none.caption}`)}</figcaption><p>${escHtml(none.text)}</p></figure>`))
  const change = svgOf(d.change.image)
  if (change !== null) scenes.push(beat('change', picture(d.change, change)))
  return scenes
}

/** The SVGs of read drawings, by their picture's path in the reel's folder: what the scenes carry inline. */
export const drawingSvgs = (reads: readonly DrawingRead[]): Map<string, string> =>
  new Map(reads.flatMap((r): [string, string][] => [...(r.drawing?.today && r.svgs.today !== null ? [[r.drawing.today.image, r.svgs.today] as [string, string]] : []), ...(r.drawing && r.svgs.change !== null ? [[r.drawing.change.image, r.svgs.change] as [string, string]] : [])]))

/** One task of the run. `start` and `end`: its implementer's first and last message (impl and fix dispatches). */
export type OutTask = {
  id: string
  repo: string | null
  title: string | null
  slice: number | null
  status: string | null
  landed: boolean
  dispatches: number
  fixes: number // fix dispatches of any stage, the precheck's included
  fixRounds: number // fix rounds after a review (the precheck's fixes not counted)
  start: string | null
  end: string | null
  minutes: number | null
  effective: number | null
  files: string[] | null // the declared files and those the implementer reported changed, as landed.jsonl holds them; null: no record
  declared: string[] | null // null: the record has no declared files
  outside: string[] // files changed outside the declared ones
}

export type OutFacts = {
  schema: 1
  video: 'out'
  runId: string
  project: string | null
  status: string | null
  halt: { reason: string; kind: string | null } | null
  read: { run: boolean; events: number; chunks: number; landed: boolean; preview: boolean; result: boolean; recap: string | null; transcripts: number | null }
  missing: { what: string; why: string }[]
  tasks: OutTask[]
  prs: { repo: string; url: string; draft: boolean }[]
  quality: { reviews: number; passed: number; failed: number; fixRounds: number; overturned: number; advisory: number; classes: { class: string; severity: string; count: number }[] }
  bill: { effective: number | null; maxCost: number | null; wallClockMin: number | null; wallClockFrom: 'transcripts' | 'journal' | null; estimateHours: { low: number; high: number } | null; underEstimate: boolean | null; underCap: boolean | null }
  chapters: { id: string; title: string; groups: OutGroup[] }[]
  items: OutItem[]
  flows: FlowFacts | null // the user flows the run reaches, and how each is filmed (flows.ts)
}

/** Video out's chapters, in order (spec D10), and the groups each one shows. */
export const OUT_CHAPTERS: readonly { id: string; title: string; groups: OutGroup[] }[] = [
  { id: 'got', title: 'What you got', groups: ['got'] },
  { id: 'run', title: 'See it run', groups: ['run'] },
  { id: 'screens', title: 'What changed on screen', groups: ['screens'] },
  { id: 'built', title: "How it's built", groups: ['built'] },
  { id: 'plan', title: 'Changes to the plan', groups: ['plan'] },
  { id: 'well-wrong', title: 'Went well and went wrong', groups: ['well', 'wrong'] },
  { id: 'added', title: 'What was added', groups: ['added'] },
  { id: 'hard', title: 'What was hard', groups: ['hard'] },
  { id: 'quality', title: 'Quality', groups: ['quality'] },
  { id: 'bill', title: 'The bill and your call', groups: ['bill', 'call'] },
]

/** Who speaks each group's scenes: a persona id of the engine's five. */
const OUT_PERSONA: Record<OutGroup, string> = { got: 'po', run: 'design', screens: 'design', built: 'arch', plan: 'lead', well: 'po', wrong: 'lead', added: 'arch', hard: 'lead', quality: 'qa', bill: 'lead', call: 'po' }

/** A scene shows at most this many rows (more do not fit the status template at 1080p), and a group at most OUT_SHOWN items. */
export const OUT_ROWS = 4
export const OUT_SHOWN = 8
/** The ask scene shows at most this many calls; past it, one fewer and how many more are on the review page. */
export const OUT_ASKED = 6
/** "How it's built" shows at most this many drawings, two beats each; the rest are rows. */
export const OUT_DRAWINGS = 4
/** What video out's today beat says when nothing of a drawing was there before the run. */
const OUT_NONE = { caption: 'before the run', text: 'None of it was there before the run: the run added all of it.' }

const OUT_LANDED = new Set(['DONE', 'DONE_WITH_CONCERNS', 'DONE_PENDING_GATE'])
const STATUS_WORDS: Record<string, string> = {
  DONE: 'landed',
  DONE_WITH_CONCERNS: 'landed, with concerns',
  DONE_PENDING_GATE: 'landed, its gate still to pass',
  SPEC_FAILED: 'failed its spec review',
  QUALITY_FAILED: 'failed its quality review',
  PRECHECK_FAILED: 'failed its precheck',
  BLOCKED: 'was blocked',
  NEEDS_CONTEXT: 'needed context nobody gave',
  DIED: 'its agent returned nothing',
  ERROR: 'hit an error',
  MERGE_CONFLICT: 'could not be merged',
  FENCED: 'was fenced off',
  REVIEWERS_UNAVAILABLE: 'no reviewer answered',
  STILL_RUNNING: 'was still running',
  BLOCKED_NOT_RUN: 'blocked, never reached',
}
const statusWords = (status: string | null): string => (status ? (STATUS_WORDS[status] ?? status.toLowerCase().replace(/_/g, ' ')) : 'never settled: the run ended first')

/** What a run older than the journal's causes (0.65.0) lacks. */
const NO_CAUSE = "no cause recorded: the run is older than the journal's causes (0.65.0)"
const NO_ISSUES = "no issues recorded: the run is older than the journal's causes (0.65.0)"
const NO_RECAP = 'no recap: run change-review.mjs recap for this run'
const NO_RESULT = 'no result.json'

const isObjectish = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const strOf = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const numOf = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const listOfStrings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : [])
const idsIn = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => (isObjectish(x) ? strOf(x.id) : strOf(x))).filter((x): x is string => x !== null) : [])
const isFinal = (task: string): boolean => /:final$/.test(task)

/** A finding a journal event names (`found`, `overturnedAt`, from 0.109.0), with its event's task. */
interface Named { task: string | null; file: string; line: number; issue: string; severity: string | null; followUp: boolean; harness: boolean }
function foundOf(e: Json, list: unknown): Named[] {
  return (Array.isArray(list) ? list : []).filter(isObjectish).map((x) => {
    const at = strOf(x.at) ?? '?'
    const m = /^(.*):(\d+)$/.exec(at)
    return { task: strOf(e.task), file: m ? m[1]! : at, line: m ? Number(m[2]) : 0, issue: strOf(x.issue) ?? '', severity: strOf(x.severity), followUp: x.followUp === true, harness: x.harness === true }
  })
}
// The engine's sameFinding (workflows/orchestrate-loop.js), kept in step with it: the same task and
// file, then on the same non-zero line issues that share words (a third of the shorter's), otherwise
// (a moved line, or none) the same words (80% of the shorter's).
const issueWords = (s: string): Set<string> => new Set(s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [])
function wordsOverlap(a: string, b: string): number {
  const A = issueWords(a)
  const B = issueWords(b)
  if (!A.size || !B.size) return a.trim().toLowerCase() === b.trim().toLowerCase() ? 1 : 0
  let n = 0
  for (const w of A) if (B.has(w)) n++
  return n / Math.min(A.size, B.size)
}
function sameFinding(a: Named, b: Named): boolean {
  if (a.task !== b.task || a.file !== b.file) return false
  const o = wordsOverlap(a.issue, b.issue)
  return a.line && a.line === b.line ? o >= 1 / 3 : o >= 0.8
}
const distinctFindings = (list: Named[]): Named[] => list.reduce<Named[]>((out, x) => (out.some((y) => sameFinding(x, y)) ? out : [...out, x]), [])

/** A declared or changed file as its path: "path — what", "path: what" and "path (what)" are cut to the path. */
export const pathOfEntry = (entry: string): string =>
  entry
    .replace(/`/g, '')
    .trim()
    .replace(/^-\s+/, '')
    .split(/ [—-] |: | \(/)[0]!
    .trim()
    .replace(/^\.\//, '')

const minutesBetween = (a: string, b: string): number | null => {
  const ms = Date.parse(b) - Date.parse(a)
  return Number.isFinite(ms) && ms >= 0 ? ms / 60000 : null
}
const tenth = (x: number): number => Math.round(x * 10) / 10

/** A number of tokens as a stat: 392000 → 392 k, 2154491 → 2.15 M. */
export function tokensStat(n: number): { value: string; unit?: string } {
  if (n < 1000) return { value: String(Math.round(n)) }
  if (n < 1e6) return { value: String(Math.round(n / 1000)), unit: 'k' }
  return { value: String(Number((n / 1e6).toFixed(2))), unit: 'M' }
}
const tokensWords = (n: number): string => {
  const s = tokensStat(n)
  return `${s.value}${s.unit === 'k' ? 'k' : s.unit === 'M' ? 'M' : ''}`
}
/** Minutes as a stat: under two hours in minutes, else in hours to a tenth. */
export function minutesStat(m: number): { value: string; unit: string } {
  if (m < 1) return { value: '<1', unit: 'min' }
  if (m < 120) return { value: String(Math.round(m)), unit: 'min' }
  return { value: String(tenth(m / 60)), unit: 'h' }
}
const minutesWords = (m: number): string => {
  const s = minutesStat(m)
  return `${s.value} ${s.unit}`
}
const hoursWords = (e: { low: number; high: number }): string => `${e.low}–${e.high} h`

/** A task as a row names it: its id, then its title without a trailing "(path)". */
function taskLabel(id: string, title: string | null): string {
  if (isFinal(id)) return `The terminal review of ${id.replace(/:final$/, '')}`
  const t = title ? title.replace(/\s*\([^()]*\)\s*$/, '').trim() : ''
  return t ? `${id} ${t.length > 48 ? `${t.slice(0, 47).trimEnd()}…` : t}` : id
}

/**
 * The halt the run ended on: the newest session's, from the journal, else result.json's, else
 * run.json's summary. A session that halted and was resumed is history, not the run's end.
 */
function haltOf(f: RunFolder): { reason: string; kind: string | null; from: string; seq: number | null } | null {
  const last = f.events.length ? Math.max(...f.events.map((x) => x.attempt)) : null
  const e = [...f.events].reverse().find((x) => x.type === 'halt' && x.attempt === last)
  if (e) return { reason: strOf(e.reason) ?? '(no reason recorded)', kind: strOf(e.kind), from: e.file, seq: e.seq }
  if (f.events.some((x) => x.type === 'run.end' && x.attempt === last)) return null
  const h = f.result?.halt ?? (isObjectish(f.run?.summary) ? f.run.summary.halt : null)
  if (!h) return null
  const from = f.result?.halt ? RUN_FILES.result : RUN_FILES.run
  if (typeof h === 'string') return { reason: h, kind: null, from, seq: null }
  return isObjectish(h) ? { reason: strOf(h.reason) ?? '(no reason recorded)', kind: strOf(h.kind), from, seq: null } : null
}

/** A halt's reason without the kind it starts with ("environment: …"): the item's text names the kind. */
const haltCause = (reason: string | null, kind: string | null): string | null => (reason && kind && reason.startsWith(`${kind}: `) ? reason.slice(kind.length + 2) : reason)

/** run.json's status, unless the newest session's run.end says otherwise (a dying writer loses the last run.json). */
function statusOfRun(f: RunFolder): string | null {
  const last = f.events.length ? Math.max(...f.events.map((e) => e.attempt)) : null
  const end = [...f.events].reverse().find((e) => e.type === 'run.end' && e.attempt === last)
  const declared = strOf(f.run?.status)
  return end && (!declared || declared === 'running') ? (strOf(end.status) ?? declared) : declared
}

/** A run that reached its end (not still running, or killed while it was) without a halt. */
const endedWithoutHalt = (status: string | null, halt: unknown): boolean => halt === null && status !== null && status !== 'running' && status !== 'halted'

/** Wall-clock minutes: each session's span of messages from the transcripts, summed; else each session's span of journal events. */
function wallClockOf(f: RunFolder): { min: number | null; from: 'transcripts' | 'journal' | null } {
  if (f.bill) {
    const spans = new Map<string, { a: string; b: string }>()
    for (const d of f.bill.dispatches) {
      if (!d.firstAt || !d.lastAt) continue
      const s = spans.get(d.wfId)
      if (!s) spans.set(d.wfId, { a: d.firstAt, b: d.lastAt })
      else {
        if (Date.parse(d.firstAt) < Date.parse(s.a)) s.a = d.firstAt
        if (Date.parse(d.lastAt) > Date.parse(s.b)) s.b = d.lastAt
      }
    }
    const total = [...spans.values()].reduce((sum, s) => sum + (minutesBetween(s.a, s.b) ?? 0), 0)
    if (spans.size > 0) return { min: tenth(total), from: 'transcripts' }
  }
  const byAttempt = new Map<number, { a: string; b: string }>()
  for (const e of f.events) {
    const at = strOf(e.at)
    if (!at || !Number.isFinite(Date.parse(at))) continue
    const s = byAttempt.get(e.attempt)
    if (!s) byAttempt.set(e.attempt, { a: at, b: at })
    else if (Date.parse(at) > Date.parse(s.b)) s.b = at
  }
  if (byAttempt.size === 0) return { min: null, from: null }
  return { min: tenth([...byAttempt.values()].reduce((sum, s) => sum + (minutesBetween(s.a, s.b) ?? 0), 0)), from: 'journal' }
}

/** The run's tasks, in the order the journal first names them, then those only landed.jsonl or result.json names. */
function tasksOf(f: RunFolder): OutTask[] {
  const order: string[] = []
  const add = (id: string | null) => {
    if (id && !isFinal(id) && !order.includes(id)) order.push(id)
  }
  const TASK_EVENTS = new Set(['route', 'dispatch', 'precheck', 'review', 'verify', 'fix', 'escalate', 'integrate', 'settle', 'absorb', 'resolve', 'guard', 'late', 'late-result', 'model'])
  for (const e of f.events) if (TASK_EVENTS.has(e.type)) add(strOf(e.task))
  for (const r of f.landed ?? []) add(r.id)
  for (const id of [...idsIn(f.result?.done), ...idsIn(f.result?.needsAttention)]) add(id)
  const landedById = new Map((f.landed ?? []).map((r) => [r.id, r]))
  const planned = new Map<string, { title: string | null; slice: number | null }>()
  for (const s of Array.isArray(f.preview?.plan) ? f.preview.plan : []) {
    if (!isObjectish(s)) continue
    for (const i of Array.isArray(s.issues) ? s.issues : []) if (isObjectish(i) && strOf(i.id)) planned.set(strOf(i.id)!, { title: strOf(i.title), slice: numOf(s.slice) })
  }
  for (const t of Array.isArray(f.recap?.tasks) ? f.recap.tasks : []) if (isObjectish(t) && strOf(t.id) && !planned.has(strOf(t.id)!)) planned.set(strOf(t.id)!, { title: strOf(t.title), slice: numOf(t.slice) })
  const done = new Set(idsIn(f.result?.done))
  return order.map((id) => {
    const of = (type: string) => f.events.filter((e) => e.type === type && e.task === id)
    const settles = of('settle')
    const fixes = of('fix')
    const lastSettle = settles.at(-1)
    const rec: LandedRecord | undefined = landedById.get(id)
    const absorbed = of('absorb').length > 0
    const status = strOf(lastSettle?.status) ?? rec?.status ?? (absorbed || done.has(id) ? 'DONE' : null)
    const landed = (status !== null && OUT_LANDED.has(status)) || absorbed || done.has(id) || rec !== undefined
    const own = f.bill ? f.bill.dispatches.filter((d) => d.task === id) : null
    const impl = (own ?? []).filter((d) => d.kind === 'impl' || d.kind === 'fix')
    const starts = impl.map((d) => d.firstAt).filter((x): x is string => x !== null).sort((a, b) => Date.parse(a) - Date.parse(b))
    const ends = impl.map((d) => d.lastAt).filter((x): x is string => x !== null).sort((a, b) => Date.parse(a) - Date.parse(b))
    const start = starts[0] ?? null
    const end = ends.at(-1) ?? null
    const minutes = start && end ? minutesBetween(start, end) : null
    const declared = rec?.declared ? [...new Set(rec.declared.map(pathOfEntry).filter(Boolean))] : null
    const files = rec ? [...new Set(rec.files.map(pathOfEntry).filter(Boolean))] : null
    const repo = strOf(f.events.find((e) => e.task === id && strOf(e.repo))?.repo) ?? rec?.repo ?? null
    return {
      id,
      repo,
      title: rec?.title ?? planned.get(id)?.title ?? null,
      slice: planned.get(id)?.slice ?? null,
      status,
      landed,
      dispatches: of('dispatch').length,
      fixes: fixes.length,
      fixRounds: fixes.filter((e) => e.stage !== 'precheck').length,
      start,
      end,
      minutes: minutes === null ? null : tenth(minutes),
      effective: own ? Math.round(own.reduce((sum, d) => sum + d.effective, 0)) : null,
      files,
      declared,
      outside: files && declared ? files.filter((p) => !declared.includes(p)) : [],
    }
  })
}

/**
 * The facts of a run, classified by D10's rules. Pure: the folder as read in, the facts out.
 *  - went well: a task that landed on its first dispatch with no fix round; a run under the preview's
 *    estimate, and under the cost cap;
 *  - went wrong: a task that failed (its reason), a fix round (its issues), a replan or a halt (its
 *    reason), a precheck that failed (its problems). A replan that decided to halt is shown as the halt;
 *  - hard: replans, two or more fix rounds on one task, blocked tasks, halts, and a precheck that could
 *    not run (impossible);
 *  - added without a plan line: the recap's unplanned and kept-unplanned items, and each file a task
 *    changed outside its declared ones;
 *  - changes to the plan: the recap's built-differently, not-built, task-not-done and replanned;
 *  - quality: the review verdicts and finding classes, overturned findings, advisory notes, what needs
 *    attention and the ungated repos;
 *  - the bill: effective tokens against maxCost, and wall-clock against the preview's estimate.
 */
export function outFacts(
  f: RunFolder,
  { flows = null, screens = sigmaNotGiven(), drawings = [], designed = [], unfinished = null }: { flows?: FlowFacts | null; screens?: readonly SigmaItem[]; drawings?: readonly DrawingRead[]; designed?: readonly DesignedItem[]; unfinished?: string | null } = {},
): OutFacts {
  const items: OutItem[] = []
  // each item's id is given once its group is in order, at the end
  const push = (group: OutGroup, kind: string, fields: { task?: string | null; text: string; cause?: string | null; detail?: string | null; missing?: string | null; from: string | null; seq?: number | null }) => {
    items.push({ id: '', group, kind, task: fields.task ?? null, text: fields.text, cause: fields.cause ?? null, detail: fields.detail ?? null, missing: fields.missing ?? null, from: fields.from, seq: fields.seq ?? null })
  }
  const tasks = tasksOf(f)
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const label = (id: string) => taskLabel(id, byId.get(id)?.title ?? null)
  const start = f.events.find((e) => e.type === 'run.start')
  const lastStart = [...f.events].reverse().find((e) => e.type === 'run.start')
  const knobs = isObjectish(lastStart?.knobs) ? lastStart.knobs : {}
  const telemetry = isObjectish(f.result?.telemetry) ? f.result.telemetry : {}
  const summary = isObjectish(f.run?.summary) ? f.run.summary : {}
  const halt = haltOf(f)
  const result = f.result
  const needsAttention = result
    ? (Array.isArray(result.needsAttention) ? result.needsAttention : []).filter(isObjectish).map((x) => ({ id: strOf(x.id) ?? '?', status: strOf(x.status), from: RUN_FILES.result }))
    : tasks.filter((t) => !t.landed).map((t) => ({ id: t.id, status: t.status, from: 'events' }))
  const lastReason = (id: string): { cause: string | null; missing: string | null } => {
    const s = [...f.events].reverse().find((e) => e.type === 'settle' && e.task === id && !OUT_LANDED.has(String(e.status)))
    const reason = strOf(s?.reason)
    return { cause: reason, missing: reason || !s ? null : NO_CAUSE }
  }
  const hasCauses = f.events.some((e) => (e.type === 'settle' && strOf(e.reason)) || (e.type === 'fix' && Array.isArray(e.issues)))
  const lacksCauses = !hasCauses && f.events.some((e) => (e.type === 'settle' && !OUT_LANDED.has(String(e.status))) || e.type === 'fix')

  // ── the bill ──
  const wall = wallClockOf(f)
  const maxCost = numOf(telemetry.maxCost) ?? numOf(knobs.maxCost) ?? numOf(f.preview?.maxCost)
  const est = isObjectish(f.preview?.estimate) && isObjectish(f.preview.estimate.hours) ? f.preview.estimate.hours : null
  const estimateHours = est && numOf(est.low) !== null && numOf(est.high) !== null ? { low: numOf(est.low)!, high: numOf(est.high)! } : null
  const effective = f.bill ? Math.round(f.bill.effective) : null
  const underEstimate = wall.min !== null && estimateHours ? wall.min <= estimateHours.high * 60 : null
  const underCap = effective !== null && maxCost !== null ? effective <= maxCost : null
  const status = statusOfRun(f)
  const endedWell = endedWithoutHalt(status, halt)

  // ── what you got: every task, landed or still open ──
  for (const t of tasks) {
    if (t.landed) push('got', 'landed', { task: t.id, text: label(t.id), detail: statusWords(t.status), from: f.landed?.some((r) => r.id === t.id) ? RUN_FILES.landed : 'events' })
    else push('got', 'open', { task: t.id, text: label(t.id), detail: statusWords(t.status), ...lastReason(t.id), from: 'events' })
  }

  // ── see it run: the user flows the run reaches, filmed or not (flows.ts); what changed on screen: Sigma's recapture (sigma-screens.ts) ──
  const seen = flowSeeItRun(flows)
  for (const x of seen.items) push('run', x.kind, x)
  // the designed screens first, each beside what was built (designed.ts); then Sigma's before and after
  for (const d of designed) items.push({ id: '', group: 'screens', kind: d.kind, task: null, text: d.text, cause: d.cause, detail: d.detail, missing: d.missing, from: d.from, seq: null, ...(d.designed ? { designed: d.designed } : {}) })
  for (const s of screens) items.push({ id: '', group: 'screens', kind: s.kind, task: null, text: s.text, cause: s.cause, detail: s.detail, missing: s.missing, from: s.from, seq: null, ...(s.screen ? { screen: s.screen } : {}) })

  // ── how it's built: the recap's drawings first (readDrawings), then each landed task, its files and its time ──
  for (const d of drawings) items.push({ id: '', group: 'built', kind: d.drawing ? 'drawing' : 'no-drawing', task: null, text: d.text, cause: null, detail: d.detail, missing: d.missing, from: d.from, seq: null, ...(d.drawing ? { drawing: d.drawing } : {}) })
  // landed.jsonl's files are the declared ones and those the implementer reported changed, in one
  // list (orchestrate-loop.js, doneTasks): a declared file may be untouched, so the row says both.
  for (const t of tasks.filter((x) => x.landed)) {
    const files = t.files ? `${t.files.length} file${t.files.length === 1 ? '' : 's'} declared or changed${t.files.length ? `: ${t.files.join(', ')}` : ''}` : null
    const time = t.minutes !== null ? `${minutesWords(t.minutes)} of work` : null
    push('built', 'task', { task: t.id, text: label(t.id), detail: [time, files].filter(Boolean).join(' · ') || null, missing: f.landed ? null : 'no landed.jsonl: its files are not known', from: f.landed ? RUN_FILES.landed : 'events' })
  }

  // ── changes to the plan: the recap's ──
  const drift = f.recap && Array.isArray(f.recap.drift) ? f.recap.drift.filter(isObjectish) : []
  if (!f.recap) push('plan', 'no-recap', { text: 'The changes to the plan are not known', missing: NO_RECAP, from: null })
  for (const d of drift) {
    const kind = strOf(d.kind)
    if (kind && ['built-differently', 'not-built', 'task-not-done', 'replanned'].includes(kind)) push('plan', kind, { text: strOf(d.text) ?? kind, from: f.recapFile })
  }

  // ── went well ──
  for (const t of tasks) {
    const failedOnce = f.events.some((e) => e.type === 'settle' && e.task === t.id && !OUT_LANDED.has(String(e.status)))
    if (t.landed && t.dispatches === 1 && t.fixes === 0 && !failedOnce) {
      const s = [...f.events].reverse().find((e) => e.type === 'settle' && e.task === t.id)
      push('well', 'first-try', { task: t.id, text: label(t.id), detail: 'landed on its first dispatch, with no fix round', from: s?.file ?? 'events', seq: s?.seq ?? null })
    }
  }
  // a halted run being quick is no success: under the estimate goes well only for a run that ended without a halt
  if (endedWell && underEstimate && wall.min !== null && estimateHours) push('well', 'under-estimate', { text: `The run took ${minutesWords(wall.min)}`, detail: `under the preview's estimate of ${hoursWords(estimateHours)}`, from: RUN_FILES.preview })
  if (underCap && effective !== null && maxCost !== null) push('well', 'under-cap', { text: `It cost ${tokensWords(effective)} effective tokens`, detail: `under the cost cap of ${tokensWords(maxCost)}`, from: 'transcripts' })

  // ── went wrong, and what was hard: from the journal, as it happened (ordered by slice below) ──
  const fixesSeen = new Map<string, number>()
  const roundsOf = (task: string) => f.events.filter((x) => x.type === 'fix' && x.task === task && x.stage !== 'precheck').length
  for (const e of f.events) {
    const task = strOf(e.task)
    const at = { from: e.file, seq: e.seq }
    if (e.type === 'precheck' && e.verdict === 'FAIL' && task) {
      const problems = listOfStrings(e.problems)
      push('wrong', 'precheck-failed', { task, text: `${label(task)}: its precheck failed`, cause: problems.join('; ') || null, ...at })
    } else if (e.type === 'precheck' && e.verdict === 'UNRUNNABLE' && task) {
      push('hard', 'impossible', { task, text: `${label(task)}: its precheck could not run`, cause: strOf(e.reason), ...at })
    } else if (e.type === 'fix' && task) {
      const issues = listOfStrings(e.issues)
      const stage = strOf(e.stage) ?? 'review'
      const what = stage === 'precheck' ? 'sent back by its precheck' : `fix round ${numOf(e.round) ?? '?'} after its ${stage} review`
      const fields = { task, cause: issues.join('; ') || null, missing: Array.isArray(e.issues) ? null : NO_ISSUES, ...at }
      push('wrong', 'fix-round', { ...fields, text: `${label(task)}: ${what}` })
      if (stage !== 'precheck') {
        const n = (fixesSeen.get(task) ?? 0) + 1
        fixesSeen.set(task, n)
        // two or more rounds on one task: once, at its last round
        if (n >= 2 && n === roundsOf(task)) push('hard', 'fix-rounds', { ...fields, text: `${label(task)}: ${n} fix rounds` })
      }
    } else if (e.type === 'settle' && task && !OUT_LANDED.has(String(e.status))) {
      const reason = strOf(e.reason)
      push('wrong', 'task-failed', { task, text: `${label(task)}: ${statusWords(strOf(e.status))}`, cause: reason, missing: reason ? null : NO_CAUSE, ...at })
    } else if (e.type === 'replan' && e.decision !== 'HALT') {
      const fields = { text: `${numOf(e.n) !== null ? `Replan ${e.n}` : 'A replan'}: the plan was revised`, cause: strOf(e.reason), detail: numOf(e.requeued) !== null ? `${e.requeued} task${e.requeued === 1 ? '' : 's'} requeued` : null, ...at }
      push('wrong', 'replan', fields)
      push('hard', 'replan', fields)
    } else if (e.type === 'halt') {
      const fields = { text: `The run halted${strOf(e.kind) ? ` (${strOf(e.kind)})` : ''}`, cause: haltCause(strOf(e.reason), strOf(e.kind)), ...at }
      push('wrong', 'halt', fields)
      push('hard', 'halt', fields)
    }
  }
  if (halt && !f.events.some((e) => e.type === 'halt')) {
    const fields = { text: `The run halted${halt.kind ? ` (${halt.kind})` : ''}`, cause: haltCause(halt.reason, halt.kind), from: halt.from }
    push('wrong', 'halt', fields)
    push('hard', 'halt', fields)
  }
  if (result) {
    for (const b of (Array.isArray(result.blocked) ? result.blocked : []).filter(isObjectish)) {
      const id = strOf(b.id) ?? '?'
      const deps = listOfStrings(b.dependsOn)
      push('hard', 'blocked', { task: id, text: `${label(id)}: blocked, never reached`, detail: deps.length ? `waiting on ${deps.join(', ')}` : null, from: RUN_FILES.result })
    }
  } else if ((numOf(summary.blocked) ?? 0) > 0) {
    const n = numOf(summary.blocked)!
    push('hard', 'blocked', { text: `${n} task${n === 1 ? '' : 's'} blocked, never reached`, missing: `${NO_RESULT}: the blocked tasks are counted, not named`, from: RUN_FILES.run })
  }

  // ── added without a plan line ──
  for (const d of drift) {
    const kind = strOf(d.kind)
    if (kind === 'unplanned' || kind === 'kept-unplanned') push('added', kind, { text: strOf(d.text) ?? kind, from: f.recapFile })
  }
  for (const t of tasks) for (const file of t.outside) push('added', 'outside-declared', { task: t.id, text: `${label(t.id)}: changed ${file}`, detail: 'outside its declared files', from: RUN_FILES.landed })
  if ((f.landed ?? []).some((r) => r.declared === null)) push('added', 'no-declared', { text: 'Files changed outside the declared ones are not known', missing: 'landed.jsonl holds no declared files: the run is older than the field', from: RUN_FILES.landed })
  if (!f.recap) push('added', 'no-recap', { text: 'Unplanned changes to the design are not known', missing: NO_RECAP, from: null })

  // ── quality ──
  const reviews = f.events.filter((e) => e.type === 'review' && e.discarded !== true)
  const classes = new Map<string, { class: string; severity: string; count: number }>()
  for (const r of reviews) {
    for (const c of Array.isArray(r.classes) ? r.classes : []) {
      if (!isObjectish(c) || !strOf(c.class)) continue
      const key = `${strOf(c.class)}|${strOf(c.severity) ?? '?'}`
      const had = classes.get(key)
      if (had) had.count++
      else classes.set(key, { class: strOf(c.class)!, severity: strOf(c.severity) ?? '?', count: 1 })
    }
  }
  const SEVERITY = ['blocker', 'major', 'minor', 'nit']
  const rank = (s: string) => (SEVERITY.includes(s) ? SEVERITY.indexOf(s) : SEVERITY.length)
  const classList = [...classes.values()].sort((a, b) => rank(a.severity) - rank(b.severity) || b.count - a.count || a.class.localeCompare(b.class))
  const overturnedList = result && Array.isArray(result.overturnedFindings) ? result.overturnedFindings.filter(isObjectish) : null
  const advisoryList = result && Array.isArray(result.advisoryNotes) ? result.advisoryNotes.filter(isObjectish) : null
  // With no result.json, the journal says what is left. Before 0.109.0 each review event's `advisory`
  // count was left for a person. Since, every minor/nit buys a fix: the review events name each one
  // (`found`), the verify events what they overturned, and `left` events what no fix round cleared,
  // so the findings are counted once each (sameFinding), follow-ups, harness findings and overturned
  // ones apart. A journal that only counts (`polish`) can say "up to" a sum, repeats included.
  const detailed = !advisoryList && reviews.some((r) => Array.isArray(r.found))
  const polishJournal = !advisoryList && !detailed && reviews.some((r) => r.polish !== undefined)
  const overturnedAt = f.events.filter((e) => e.type === 'verify').flatMap((e) => foundOf(e, e.overturnedAt))
  const raised = detailed
    ? distinctFindings(reviews.flatMap((r) => foundOf(r, r.found)).filter((x) => !x.followUp && !x.harness && !overturnedAt.some((o) => sameFinding(o, x))))
    : []
  const leftFound = detailed ? distinctFindings(f.events.filter((e) => e.type === 'left').flatMap((e) => foundOf(e, e.found))) : []
  const advisoryCount = advisoryList ? advisoryList.length : detailed ? leftFound.length : reviews.reduce((sum, r) => sum + (numOf(r.polish ?? r.advisory) ?? 0), 0)
  for (const n of needsAttention) push('quality', 'needs-attention', { task: n.id, text: `${label(n.id)}: ${statusWords(n.status)}`, ...lastReason(n.id), from: n.from })
  const ungated: { repo: string; why: string | null; from: string }[] = result
    ? listOfStrings(result.ungatedRepos).map((repo) => ({ repo, why: isObjectish(result.ungatedReasons) ? strOf(result.ungatedReasons[repo]) : null, from: RUN_FILES.result }))
    : [...new Set(tasks.filter((t) => t.landed && t.repo).map((t) => t.repo!))].filter((repo) => !f.events.some((e) => e.type === 'gate' && e.repo === repo && e.status === 'DONE')).map((repo) => ({ repo, why: null, from: 'events' }))
  for (const u of ungated) push('quality', 'ungated', { text: `${u.repo}: its work was never gated`, cause: u.why, detail: u.why ? null : 'no gate passed before the run ended', from: u.from })
  if (overturnedList) {
    for (const o of overturnedList) push('quality', 'overturned', { task: strOf(o.task), text: `${strOf(o.task) ?? 'A task'}: a ${strOf(o.severity) ?? 'gating'} finding was overturned`, cause: strOf(o.evidence), detail: strOf(o.issue), from: RUN_FILES.result })
  } else {
    for (const v of f.events.filter((e) => e.type === 'verify' && (numOf(e.overturned) ?? 0) > 0)) push('quality', 'overturned', { task: strOf(v.task), text: `${strOf(v.task) ?? 'A task'}: ${v.overturned} finding${v.overturned === 1 ? '' : 's'} overturned`, cause: listOfStrings(v.reasons).join('; ') || null, from: v.file, seq: v.seq })
  }
  for (const c of classList) push('quality', 'finding-class', { text: c.class, detail: `${c.severity}, ${c.count} time${c.count === 1 ? '' : 's'}`, from: 'events' })
  if (advisoryList) for (const a of advisoryList) push('quality', 'advisory', { task: strOf(a.task), text: `${strOf(a.task) ?? 'The run'}: ${strOf(a.issue) ?? 'an advisory note'}`, detail: [strOf(a.persona), strOf(a.where)].filter(Boolean).join(' · ') || null, from: RUN_FILES.result })
  else if (detailed) {
    for (const l of leftFound) push('quality', 'advisory', { task: l.task, text: `${l.task ?? 'The run'}: ${l.issue || 'a minor/nit finding'}`, detail: [l.severity, `${l.file}:${l.line}`].filter(Boolean).join(' · '), from: 'events' })
    const fixed = raised.filter((x) => !leftFound.some((l) => sameFinding(l, x))).length
    if (fixed) push('quality', 'polish-fixed', { text: `${fixed} minor/nit finding${fixed === 1 ? '' : 's'} raised and fixed`, from: 'events' })
  } else if (advisoryCount > 0 && polishJournal) push('quality', 'advisory', { text: `up to ${advisoryCount} minor/nit finding${advisoryCount === 1 ? '' : 's'} raised`, missing: `${NO_RESULT}: this journal counts them per round, repeats included, and does not say which ones a fix cleared`, from: 'events' })
  else if (advisoryCount > 0) push('quality', 'advisory', { text: `${advisoryCount} advisory finding${advisoryCount === 1 ? '' : 's'}`, missing: `${NO_RESULT}: their texts are not on disk`, from: 'events' })
  if (!result) push('quality', 'no-result', { text: 'This run was not read back through the skill', missing: `${NO_RESULT}: what needs attention and the ungated repos come from the journal`, from: null })

  // ── the bill ──
  push('bill', 'spent', {
    text: effective !== null ? `Spent ${tokensWords(effective)} effective tokens` : 'The effective tokens are not known',
    detail: effective === null ? null : maxCost !== null ? `the cost cap is ${tokensWords(maxCost)}` : 'no cost cap was set',
    missing: effective === null ? `no transcripts: ${f.billWhy ?? 'none was read'}` : null,
    from: effective !== null ? 'transcripts' : null,
  })
  push('bill', 'took', {
    text: wall.min !== null ? `Took ${minutesWords(wall.min)} of wall-clock` : 'The wall-clock is not known',
    detail: estimateHours ? `the preview estimated ${hoursWords(estimateHours)}` : null,
    missing: estimateHours ? null : 'no preview.json: no estimate to compare with',
    from: wall.from === 'transcripts' ? 'transcripts' : wall.from === 'journal' ? 'events' : null,
  })

  // ── your call: what waits for the owner, from the facts above ──
  const prs: { repo: string; url: string; draft: boolean }[] = []
  if (result) {
    for (const p of (Array.isArray(result.prs) ? result.prs : []).filter(isObjectish)) if (strOf(p.pr)) prs.push({ repo: strOf(p.repo) ?? '?', url: strOf(p.pr)!, draft: false })
    if (isObjectish(result.draftPrs)) for (const [repo, url] of Object.entries(result.draftPrs)) if (strOf(url) && !prs.some((p) => p.url === url)) prs.push({ repo, url: strOf(url)!, draft: true })
  } else {
    // each repo's last ship that opened a pull request
    for (const e of f.events.filter((x) => x.type === 'ship' && /^https?:\/\//.test(strOf(x.prUrl) ?? ''))) {
      const repo = strOf(e.repo) ?? '?'
      const entry = { repo, url: strOf(e.prUrl)!, draft: e.draft === true }
      const at = prs.findIndex((p) => p.repo === repo)
      if (at < 0) prs.push(entry)
      else prs[at] = entry
    }
  }
  // ordered by what each one needs from the owner: the decisions first, then the pull requests, then the rest
  if (unfinished) push('call', 'unfinished', { text: 'The feature is not done: finish it, or drop what is open', cause: unfinished, from: 'done/done.json' })
  if (needsAttention.length) push('call', 'decide', { text: `Decide on ${needsAttention.map((n) => n.id).join(', ')}: resume, replan or drop`, from: needsAttention[0]!.from })
  if (halt) push('call', 'resume', { text: "Fix the halt's cause, then resume the run", cause: haltCause(halt.reason, halt.kind), from: halt.from, seq: halt.seq })
  const theN = (n: number, one: string, many: string) => (n === 1 ? `the ${one}` : `the ${n} ${many}`)
  const added = items.filter((i) => i.group === 'added' && !i.missing).length
  if (added) push('call', 'keep-or-remove', { text: `Keep or remove ${theN(added, 'change', 'changes')} added without a plan line`, from: null })
  const planned = items.filter((i) => i.group === 'plan' && !i.missing).length
  if (planned) push('call', 'acknowledge', { text: `Acknowledge or send back ${theN(planned, 'change', 'changes')} to the plan`, from: f.recapFile })
  for (const p of prs) {
    const number = /\/pull\/(\d+)$/.exec(p.url)?.[1]
    const name = number ? `pull request #${number} of ${p.repo}` : `the pull request of ${p.repo}`
    push('call', p.draft ? 'read-draft' : 'merge-pr', { text: p.draft ? `Read the draft ${name}: its work is not gated yet` : `Review and merge ${name}`, detail: p.url, from: result ? RUN_FILES.result : 'events' })
  }
  if (advisoryCount && polishJournal) push('call', 'triage', { text: `Check which of up to ${advisoryCount} minor/nit finding${advisoryCount === 1 ? ' was' : 's were'} left for a person`, from: 'events' })
  else if (advisoryCount && detailed) push('call', 'triage', { text: `Triage ${theN(advisoryCount, 'finding left for a person', 'findings left for a person')}`, from: 'events' })
  else if (advisoryCount) push('call', 'triage', { text: `Triage ${theN(advisoryCount, 'advisory note', 'advisory notes')}`, from: advisoryList ? RUN_FILES.result : 'events' })
  if (!f.recap) push('call', 'recap', { text: 'Run the recap to see what drifted from the plan', missing: NO_RECAP, from: null })

  // ── what the folder lacks ──
  const missing: { what: string; why: string }[] = []
  if (!f.run) missing.push({ what: RUN_FILES.run, why: "the run's status and summary come from its events" })
  if (f.events.length === 0) missing.push({ what: 'events', why: 'the journal holds no event: nothing went well or wrong that video out can see' })
  if (!f.landed) missing.push({ what: RUN_FILES.landed, why: "each task's files are not known" })
  if (!f.preview) missing.push({ what: RUN_FILES.preview, why: "no estimate to compare the wall-clock with" })
  if (!result) missing.push({ what: RUN_FILES.result, why: 'the run was not read back through the skill: what needs attention, the blocked tasks and the ungated repos come from the journal and run.json' })
  if (!f.recap) missing.push({ what: 'recap.json', why: 'the changes to the plan and the unplanned changes are not known: run change-review.mjs recap' })
  if (!f.bill) missing.push({ what: 'transcripts', why: `${f.billWhy ?? 'none was read'}: no effective tokens and no task times` })
  if (lacksCauses) missing.push({ what: "the journal's causes", why: 'the run is older than 0.65.0: its failed tasks and fix rounds show no cause' })
  if ((f.landed ?? []).some((r) => r.declared === null)) missing.push({ what: 'declared files', why: 'landed.jsonl holds none: the files changed outside them are not known' })
  missing.push(...seen.missing)

  // a long run: a task's items grouped by its slice (a task of no known slice, such as a terminal
  // review, after them), and the run's own items (a halt, a replan) first; otherwise as they happened.
  // Then each item is numbered in its group's order.
  const BY_SLICE: OutGroup[] = ['got', 'built', 'well', 'wrong', 'hard', 'added']
  const rankOf = (i: OutItem) => (!BY_SLICE.includes(i.group) ? 0 : i.task === null ? -1 : (byId.get(i.task)?.slice ?? Infinity))
  const ordered = OUT_CHAPTERS.flatMap((c) => c.groups).flatMap((g) => items.filter((i) => i.group === g).map((item, n) => ({ item, n })).sort((a, b) => rankOf(a.item) - rankOf(b.item) || a.n - b.n).map((x, n) => ({ ...x.item, id: `${g}-${n + 1}` })))
  return {
    schema: 1,
    video: 'out',
    runId: f.runId,
    project: strOf(f.run?.project) ?? strOf(start?.project),
    status,
    halt: halt ? { reason: halt.reason, kind: halt.kind } : null,
    read: {
      run: f.run !== null,
      events: f.events.length,
      chunks: new Set(f.events.map((e) => e.file)).size,
      landed: f.landed !== null,
      preview: f.preview !== null,
      result: result !== null,
      recap: f.recapFile,
      transcripts: f.bill ? f.bill.dispatches.length : null,
    },
    missing,
    tasks,
    prs,
    quality: {
      reviews: reviews.length,
      passed: reviews.filter((r) => r.verdict === 'PASS').length,
      failed: reviews.filter((r) => r.verdict === 'FAIL').length,
      fixRounds: f.events.filter((e) => e.type === 'fix' && e.stage !== 'precheck').length,
      overturned: overturnedList ? overturnedList.length : f.events.filter((e) => e.type === 'verify').reduce((sum, e) => sum + (numOf(e.overturned) ?? 0), 0),
      advisory: advisoryCount,
      classes: classList,
    },
    bill: { effective, maxCost, wallClockMin: wall.min, wallClockFrom: wall.from, estimateHours, underEstimate, underCap },
    chapters: OUT_CHAPTERS.map((c) => ({ id: c.id, title: c.title, groups: [...c.groups] })),
    items: ordered,
    flows,
  }
}

// ── the skeleton: the storyboard with every data field filled and the words empty ──

const OUT_MARK: Record<string, Mark> = {
  landed: 'done', open: 'missing', task: 'done', 'first-try': 'done', 'under-estimate': 'done', 'under-cap': 'done',
  'precheck-failed': 'missing', 'fix-round': 'other', 'task-failed': 'missing', replan: 'other', halt: 'stop',
  'fix-rounds': 'hard', impossible: 'stop', blocked: 'stop',
  'kept-unplanned': 'extra', unplanned: 'extra', 'outside-declared': 'extra',
  'built-differently': 'other', 'not-built': 'missing', 'task-not-done': 'missing', replanned: 'other',
  'needs-attention': 'missing', ungated: 'stop', overturned: 'other', 'finding-class': 'hard', advisory: 'other', 'polish-fixed': 'done',
  changed: 'other', new: 'extra', unchanged: 'done', 'no-change': 'done', 'may-render': 'other', 'preview-left': 'other', component: 'other',
  film: 'done', 'not-reached': 'other',
  drawing: 'other', 'no-drawing': 'missing',
  designed: 'done', 'designed-missing': 'missing', 'designed-unread': 'missing',
}
const markOfItem = (i: OutItem): Mark => (i.group === 'hard' && i.kind === 'replan' ? 'hard' : (OUT_MARK[i.kind] ?? 'missing'))

/** What a group with no item shows instead. */
const OUT_EMPTY: Partial<Record<OutGroup, { mark: Mark; text: string }>> = {
  got: { mark: 'missing', text: 'No task landed or failed in this run' },
  built: { mark: 'missing', text: 'Nothing landed' },
  plan: { mark: 'done', text: 'Built as planned: no change to the plan' },
  well: { mark: 'other', text: 'Nothing landed on its first dispatch' },
  wrong: { mark: 'done', text: 'Nothing went wrong' },
  added: { mark: 'done', text: 'Nothing was added without a plan line' },
  hard: { mark: 'done', text: 'Nothing was hard' },
  quality: { mark: 'done', text: 'Nothing needs attention' },
}

/** The words the engine's own lowercase phrases start with (its statuses, details and gaps, and a finding's severity). */
const OWN_FIRST_WORDS = new Set(['blocked', 'blocker', 'could', 'failed', 'hit', 'its', 'landed', 'major', 'minor', 'needed', 'never', 'nit', 'no', 'outside', 'the', 'under', 'video', 'waiting', 'was'])

/**
 * One line of data for a row: no line break, at most `n` characters, and no `*` (the templates read
 * *x* as emphasis). A first word is capitalised only when it is one of the engine's own (OWN_FIRST_WORDS):
 * a cause's first word, a tool's name ("npm"), a path or an id stays as written.
 * A longer text keeps its sentences that fit, else its start and an ellipsis; the card holds it whole.
 */
export function rowLine(s: string, n: number): string {
  const one = s.replace(/\s+/g, ' ').trim().replace(/\*/g, '∗')
  const first = /^[a-z]+(?=[ ,]|$)/.exec(one)?.[0]
  const capped = first && OWN_FIRST_WORDS.has(first) ? one.charAt(0).toUpperCase() + one.slice(1) : one
  if (capped.length <= n) return capped
  const end = capped.lastIndexOf('. ', n - 1)
  return end >= 20 ? capped.slice(0, end + 1) : `${capped.slice(0, n - 1).trimEnd()}…`
}
const ROW_TEXT = 80
const ROW_WHY = 110

/** A grouped row's words, for more than two pull requests of one kind. */
const GROUPED_PRS: Record<string, (n: number) => string> = {
  'merge-pr': (n) => `Review and merge the ${n} pull requests: `,
  'read-draft': (n) => `Read the ${n} draft pull requests: `,
}
const ASK_LINE = 90

/**
 * The ask scene's rows, in the calls' order: one row a call, except more than two pull requests of one
 * kind, which share one row naming those that fit. Each row keeps the calls it stands for.
 */
function askRows(calls: OutItem[], prs: OutFacts['prs']): { text: string; calls: OutItem[] }[] {
  const rows: { text: string; calls: OutItem[] }[] = []
  for (const c of calls) {
    const head = GROUPED_PRS[c.kind]
    const same = head ? calls.filter((x) => x.kind === c.kind) : [c]
    if (same.length <= 2) rows.push({ text: rowLine(c.text, ASK_LINE), calls: [c] })
    else if (same[0] === c) {
      const names = same.map((x) => {
        const repo = prs.find((p) => p.url === x.detail)?.repo ?? '?'
        const number = /\/pull\/(\d+)$/.exec(x.detail ?? '')?.[1]
        return number ? `#${number} of ${repo}` : repo
      })
      let text = head!(same.length)
      for (const [k, name] of names.entries()) {
        const more = k < names.length - 1 ? ', …' : ''
        if (`${text}${name}${more}`.length > ASK_LINE) {
          text += '…'
          break
        }
        text += k < names.length - 1 ? `${name}, ` : name
      }
      rows.push({ text, calls: same })
    }
  }
  return rows
}

const rowOf = (i: OutItem): StatusScene['rows'][number] => {
  const why = i.cause ?? i.detail ?? i.missing
  return { mark: markOfItem(i), text: rowLine(i.text, ROW_TEXT), ...(why ? { why: rowLine(why, ROW_WHY) } : {}) }
}

/** The storyboard of video out, and where each item shows (its scene's id); the rest of a group is on the review page only. */
export function outStoryboard(facts: OutFacts, svgs: ReadonlyMap<string, string> = new Map()): { skeleton: Reel; placed: Record<string, string> } {
  const placed: Record<string, string> = {}
  const of = (g: OutGroup) => facts.items.filter((i) => i.group === g)
  const words = { say: '' }
  const persona = (g: OutGroup) => ({ persona: OUT_PERSONA[g] })
  const status = (g: OutGroup, list = of(g).filter((i) => !placed[i.id])): Scene[] => {
    // an item a scene already shows is not a row too
    if (list.length === 0) {
      const empty = OUT_EMPTY[g] ?? { mark: 'done' as Mark, text: 'Nothing to show' }
      return [{ kind: 'status', id: `${g}-1`, ...persona(g), ...words, label: '', heading: '', rows: [{ mark: empty.mark, text: empty.text }] }]
    }
    const shown = list.length > OUT_SHOWN ? list.slice(0, OUT_SHOWN - 1) : list
    const scenes: Scene[] = []
    for (let at = 0; at < shown.length; at += OUT_ROWS) {
      const id = `${g}-${scenes.length + 1}`
      const part = shown.slice(at, at + OUT_ROWS)
      for (const i of part) placed[i.id] = id
      const rows = part.map(rowOf)
      if (at + OUT_ROWS >= shown.length && list.length > shown.length) rows.push({ mark: 'other', text: `${list.length - shown.length} more on the review page` })
      scenes.push({ kind: 'status', id, ...persona(g), ...words, label: '', heading: '', rows })
    }
    return scenes
  }
  const t = facts.tasks
  const open = facts.items.filter((i) => i.group === 'quality' && i.kind === 'needs-attention').length
  const ready = facts.prs.filter((p) => !p.draft).length
  const drafts = facts.prs.length - ready
  const wall = facts.bill.wallClockMin
  const stat = (value: string, label: string, tone?: Tone, unit?: string): StatsScene['items'][number] => ({ value, ...(unit ? { unit } : {}), label, ...(tone ? { tone } : {}) })
  const landedN = t.filter((x) => x.landed).length
  const gotStats: StatsScene['items'] = [
    stat(String(landedN), landedN === 1 ? 'task landed' : 'tasks landed', 'green'),
    stat(String(open), open === 1 ? 'task still open' : 'tasks still open', open ? 'red' : 'mute'),
    ready || !drafts ? stat(String(ready), ready === 1 ? 'pull request ready' : 'pull requests ready', 'slate') : stat(String(drafts), drafts === 1 ? 'draft pull request' : 'draft pull requests', 'amber'),
    wall !== null ? stat(minutesStat(wall).value, 'of wall-clock', 'violet', minutesStat(wall).unit) : stat('?', 'wall-clock: no event has a time', 'mute'),
  ]
  const q = facts.quality
  const qualityStats: StatsScene['items'] = [
    stat(String(q.passed), q.passed === 1 ? 'review passed' : 'reviews passed', 'green'),
    stat(String(q.failed), q.failed === 1 ? 'review failed' : 'reviews failed', q.failed ? 'red' : 'mute'),
    stat(String(q.fixRounds), q.fixRounds === 1 ? 'fix round' : 'fix rounds', q.fixRounds ? 'amber' : 'mute'),
    stat(String(q.overturned), q.overturned === 1 ? 'finding overturned' : 'findings overturned', 'violet'),
  ]
  const b = facts.bill
  const spent = b.effective !== null ? tokensStat(b.effective) : null
  const cap = b.maxCost !== null ? tokensStat(b.maxCost) : null
  const tokenStats: StatsScene['items'] = [
    spent ? stat(spent.value, 'effective tokens spent', b.underCap === null ? 'slate' : b.underCap ? 'green' : 'red', spent.unit) : stat('?', 'effective tokens: no transcripts', 'mute'),
    cap ? stat(cap.value, 'the cost cap (maxCost)', 'slate', cap.unit) : stat('none', 'no cost cap was set', 'mute'),
  ]
  const timeStats: StatsScene['items'] = [
    // green only for a run that ended without a halt: a halted run being quick is no success
    wall !== null ? stat(minutesStat(wall).value, `wall-clock, from the ${b.wallClockFrom === 'transcripts' ? 'transcripts' : 'journal'}`, b.underEstimate === null || (b.underEstimate && !endedWithoutHalt(facts.status, facts.halt)) ? 'slate' : b.underEstimate ? 'green' : 'red', minutesStat(wall).unit) : stat('?', 'wall-clock: not known', 'mute'),
    b.estimateHours ? stat(`${b.estimateHours.low}–${b.estimateHours.high}`, "the preview's estimate", 'slate', 'h') : stat('?', 'no preview estimate', 'mute'),
  ]
  // the ask scene: past OUT_ASKED rows, one fewer and how many calls are on the review page only
  const rows = askRows(of('call'), facts.prs)
  const asked = rows.length > OUT_ASKED ? rows.slice(0, OUT_ASKED - 1) : rows
  for (const r of asked) for (const c of r.calls) placed[c.id] = 'call-1'
  const unasked = rows.slice(asked.length).reduce((n, r) => n + r.calls.length, 0)
  const askItems = rows.length ? [...asked.map((r) => r.text), ...(unasked ? [`${unasked} more on the review page`] : [])] : ['Nothing waits for you: watch it, then close the run']
  for (const i of of('bill')) placed[i.id] = i.kind === 'spent' ? 'bill-1' : 'bill-2'
  const scenesOf = (chapter: string): Scene[] => {
    switch (chapter) {
      case 'got':
        return [
          { kind: 'title', id: 'got-title', ...persona('got'), ...words, tab: 'Video out', heading: '', sub: '' },
          { kind: 'stats', id: 'got-stats', ...persona('got'), ...words, label: '', heading: '', items: gotStats },
          ...status('got'),
        ]
      case 'run': {
        // each filmed flow its clip, then the rest as rows
        const clips = flowClipScenes(facts.flows, of('run'), placed, OUT_PERSONA.run, OUT_SHOWN)
        return clips.length > 0 && of('run').every((i) => placed[i.id]) ? clips : [...clips, ...status('run')]
      }
      case 'well-wrong':
        return [...status('well'), ...status('wrong')]
      case 'screens': {
        // each designed screen beside what was built; each changed state side by side (its clip after it); then the rest as rows
        const shots = [...designedScenes(of('screens'), OUT_PERSONA.screens, placed), ...sigmaScenes(of('screens'), OUT_PERSONA.screens, placed)]
        const rest = of('screens').filter((i) => !placed[i.id])
        return [...shots, ...(rest.length || !shots.length ? status('screens', rest) : [])]
      }
      case 'built': {
        // each drawing before the run, then as built against the plan; then the tasks (and the drawings past OUT_DRAWINGS) as rows
        const drawn = of('built')
          .filter((i) => i.drawing)
          .slice(0, OUT_DRAWINGS)
          .flatMap((i, n) => {
            const beats = drawingScenes(i.drawing!, (image) => svgs.get(image) ?? null, { id: `built-draw-${n + 1}`, persona: OUT_PERSONA.built, none: OUT_NONE })
            if (beats[0]?.id) placed[i.id] = beats[0].id
            return beats
          })
        return [...drawn, ...status('built')]
      }
      case 'quality':
        return [{ kind: 'stats', id: 'quality-stats', ...persona('quality'), ...words, label: '', heading: '', items: qualityStats }, ...status('quality')]
      case 'bill':
        return [
          { kind: 'stats', id: 'bill-1', ...persona('bill'), ...words, label: '', heading: '', items: tokenStats },
          { kind: 'stats', id: 'bill-2', ...persona('bill'), ...words, label: '', heading: '', items: timeStats },
          { kind: 'ask', id: 'call-1', ...persona('call'), ...words, heading: '', items: askItems },
        ]
      default:
        return status(OUT_CHAPTERS.find((c) => c.id === chapter)!.groups[0]!)
    }
  }
  const skeleton: Reel = {
    title: `Video out · ${facts.project ?? facts.runId}`,
    chapters: facts.chapters.map((c) => ({ id: c.id, title: c.title, scenes: scenesOf(c.id) })),
  }
  return { skeleton, placed }
}

/** Every item as a card under its chapter, with the scene that shows it (null: the review page only). */
export function outCards(facts: OutFacts, skeleton: Reel, placed: Record<string, string>) {
  const pathOf = new Map<string, string>()
  skeleton.chapters.forEach((c, ci) => c.scenes.forEach((s, si) => s.id && pathOf.set(s.id, `chapters[${ci}].scenes[${si}]`)))
  return {
    schema: 1,
    reel: `${facts.runId}-out`,
    runId: facts.runId,
    chapters: facts.chapters.map((c) => ({
      id: c.id,
      title: c.title,
      cards: facts.items.filter((i) => c.groups.includes(i.group)).map((i) => ({ ...i, scene: placed[i.id] ?? null, path: placed[i.id] ? (pathOf.get(placed[i.id]!) ?? null) : null })),
    })),
  }
}

/** Where video out's files go: <root>/.grimoire/reels/<runId>-out. */
export const outDir = (root: string, runId: string): string => join(resolve(root), '.grimoire', 'reels', `${runId}-out`)

const writeJsonAtomic = (file: string, value: unknown): void => {
  writeFileSync(`${file}.part`, `${JSON.stringify(value, null, 1)}\n`)
  renameSync(`${file}.part`, file)
}

export const FACTS_USAGE = 'reel facts out --run <run dir> [--recap <recap.json>] [--root <dir>] [--sigma <hub> --design <folder> [--drawn]] [--unfinished]'

/** `reel facts out …` (argv after `facts out`). `wait`: the wait on the machine before a recapture. Resolves to the exit code. */
export async function factsOutMain(argv: readonly string[], { cwd = process.cwd(), log = (line: string) => process.stderr.write(`${line}\n`), wait }: { cwd?: string; log?: (line: string) => void; wait?: () => Promise<number | null> } = {}): Promise<number> {
  const opts: Record<string, string> = {}
  const switches = new Set<string>()
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i]!
    const value = argv[i + 1]
    // --drawn: the frames the model pass drew since the last facts out with --sigma; --unfinished: the
    // owner asked for the video of a factory's run that is not done
    if (flag === '--drawn' || flag === '--unfinished') {
      if (switches.has(flag)) {
        log(`reel: ${flag} is given twice\nusage: ${FACTS_USAGE}`)
        return 2
      }
      switches.add(flag)
      i -= 1
      continue
    }
    if (!['--run', '--recap', '--root', '--sigma', '--design'].includes(flag) || value === undefined || value.startsWith('--') || opts[flag] !== undefined) {
      log(`reel: ${value === undefined || value.startsWith('--') ? `${flag} needs a value` : opts[flag] !== undefined ? `${flag} is given twice` : `${flag} is not an option of facts out`}\nusage: ${FACTS_USAGE}`)
      return 2
    }
    opts[flag] = value
  }
  if (!opts['--run']) {
    log(`reel: facts out needs --run <run dir>\nusage: ${FACTS_USAGE}`)
    return 2
  }
  const root = resolve(cwd, opts['--root'] ?? '.')
  const recap = opts['--recap'] ? resolve(cwd, opts['--recap']) : null
  if (recap && !existsSync(recap)) {
    log(`reel: --recap ${opts['--recap']}: no such file`)
    return 2
  }
  const hub = opts['--sigma'] ? resolve(cwd, opts['--sigma']) : null
  if (hub && !(existsSync(hub) && statSync(hub).isDirectory())) {
    log(`reel: --sigma ${opts['--sigma']}: no such folder`)
    return 2
  }
  const design = opts['--design'] ? resolve(cwd, opts['--design']) : null
  if (design && !hub) {
    log(`reel: --design is read with --sigma: the changes canvas comes from Sigma's recapture\nusage: ${FACTS_USAGE}`)
    return 2
  }
  const drawn = switches.has('--drawn')
  if (drawn && !design) {
    log(`reel: --drawn is read with --sigma and --design: it draws the changes canvas again from the frames the model pass drew\nusage: ${FACTS_USAGE}`)
    return 2
  }
  if (design && (flowOutside(design, root) || (existsSync(design) && !statSync(design).isDirectory()))) {
    log(`reel: --design ${opts['--design']}: a folder inside the root (${root}), where the render can read its artboards`)
    return 2
  }
  let folder: RunFolder
  try {
    folder = await readRunFolder(resolve(cwd, opts['--run']), { root, recap })
  } catch (error) {
    log(`reel: ${(error as Error).message}`)
    return 2
  }
  const unfinished = await notDone(resolve(cwd, opts['--run']), root)
  if (unfinished && !switches.has('--unfinished')) {
    log(`reel: the feature this run was built for is not done, so there is no video out yet: ${unfinished}. Finish it (the factory skill, "Is it done?"). --unfinished makes the video all the same, when the owner asks for it`)
    return 1
  }
  const dir = outDir(root, folder.runId)
  // a clip filmed before the run's last landing shows the app as it was: landed.jsonl's time says when
  const landedAt = (() => {
    try {
      return statSync(join(resolve(cwd, opts['--run']), RUN_FILES.landed)).mtimeMs
    } catch {
      return null
    }
  })()
  const flows = await flowRead({ root, out: dir, changed: folder.landed && folder.landed.flatMap((r) => r.files.map((x) => ({ repo: r.repo, path: pathOfEntry(x) }))), since: landedAt })
  const screens = await sigmaScreens({ hub, design, drawn, folder, root, reelDir: dir, log, ...(wait ? { wait } : {}) })
  // the recap's drawings, beside it (where run-folder.ts reads the recap), kept in the reel's own folder
  rmSync(join(dir, DRAWINGS_DIR), { recursive: true, force: true })
  const drawings = folder.recap ? readDrawings(recap ?? join(root, '.grimoire', 'changes', folder.runId, 'recap.json'), { reelDir: dir, root, what: 'the recap' }) : []
  // the design's screens, beside what was built: paired again after the recapture when a hub is given
  // (with no recap, readDesigned still removes an earlier run's designed/)
  const designed = readDesigned(folder.recap ? (recap ?? join(root, '.grimoire', 'changes', folder.runId, 'recap.json')) : null, { reelDir: dir, root, hub })
  const facts = outFacts(folder, { flows, screens, drawings, designed, unfinished })
  const { skeleton, placed } = outStoryboard(facts, drawingSvgs(drawings))
  const cards = outCards(facts, skeleton, placed)
  mkdirSync(dir, { recursive: true })
  writeJsonAtomic(join(dir, 'facts.json'), facts)
  writeJsonAtomic(join(dir, 'skeleton.json'), skeleton)
  writeJsonAtomic(join(dir, 'cards.json'), cards)
  const scenes = skeleton.chapters.reduce((n, c) => n + c.scenes.length, 0)
  console.log(`reel: wrote facts.json, skeleton.json and cards.json to ${dir}: ${facts.items.length} items, ${skeleton.chapters.length} chapters, ${scenes} scenes`)
  for (const m of facts.missing) console.log(`reel: missing: ${m.what}: ${m.why}`)
  for (const p of flows.flows) if (p.command && !p.filmed) console.log(`reel: film: ${flowShell(p.command)}`)
  for (const i of facts.items.filter((x) => x.group === 'screens' && x.missing)) console.log(`reel: screens: ${i.text}: ${i.missing}`)
  for (const i of facts.items.filter((x) => (x.kind === 'drawing' || x.kind === 'no-drawing') && x.missing)) console.log(`reel: drawings: ${i.text}: ${i.missing}`)
  return 0
}

