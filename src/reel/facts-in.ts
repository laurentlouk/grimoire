// reel · video in's facts: a prototype folder (docs/prototypes/<id>/, the prototype skill's) made into
// facts.json (every item, classified by a script, never a model), skeleton.json (the storyboard with
// every data field filled and the words empty, for the narrator) and cards.json (every item under its
// chapter, for the review page).
//
//   reel facts in --prototype <dir> [--sigma <hub>] [--review <before.json>] [--root <dir>]
//      → <root>/.grimoire/reels/<id>-in/{facts,skeleton,cards}.json (root: the folder's project when
//        it sits in docs/prototypes/, else the cwd). Exit 0 when written, 2 on a bad call or a folder
//        with no decision log. What the folder lacks (prototype.json, a variant's spec, a run journal
//        for the bill, a hub for the screens) is said where it is missing.
//
// The chapters follow spec D8: a 45-second summary, the ask, what A and B share (the decisions a source
// settled), A and B (their screens and their recommendations, B's runner-ups apart), side by side, the
// one-way doors (at most three, red, the least sure first), the bill and your call. The bill is the
// median per task of this machine's run journals (the workspace's own, and every loop launch Claude
// Code recorded under <config>/projects/), times each variant's slices, with its spec's risks and
// non-goals. With --sigma, each variant's screens come from its own worktree: `sigma states --since
// <base> --preview` names the states that show it first, and the board the factory's step 2 left
// there gives their pictures and clips, copied under screens/. Nothing is captured here, and nothing
// is guessed. The shared chapter opens on the drawings of the spec's delta both variants share (spec
// 2026-12-09 D8): the change review's (scripts/change-review.mjs before), --review or else
// <root>/.grimoire/changes/<id>/before.json, each today then with the change, as html scenes.
//
// Each variant's measured delta (<v>.delta.json, `graph changes --json`, spec 2026-12-09 D11) is
// drawn the same way (drawings-in.ts), under drawings/: what both deltas change alike in the shared
// chapter, what only one changes in its own chapter, and side by side A's drawing of each kind beside
// B's. A variant's design folder (<v>.design/) lists its designed screens, and side by side the
// artboards the two design differently. A delta that is missing, or does not hold as one, is said.
// Each new or changed artboard is drawn offline (designed.ts, under designed-<a|b>/): its row then
// carries its picture, two to a stills scene in the variant's chapter; one not drawn says why.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { drawVariantDesign } from './designed.ts'
import type { DesignShot } from './designed.ts'
import { drawingScenes, drawingSvgs, minutesStat, readDrawings, rowLine, tokensStat } from './facts-out.ts'
import type { Drawing, DrawingRead } from './facts-out.ts'
import { readJsonObject, shownPath } from './run-folder.ts'
import type { Json } from './run-folder.ts'
import { SIGMA_CLI, SIGMA_KIND_NONE, sigmaAppsOf, sigmaBaseOf, sigmaBytes, sigmaCall, sigmaConfigOf, sigmaHashOf, sigmaImageOf, sigmaObject, sigmaSaid, sigmaString, sigmaStrings } from './sigma-screens.ts'
import { STILLS_MAX_BYTES, STILLS_PAN_RATIO } from './scenes.ts'
import { measureIn, sideScene } from './drawings-in.ts'
import type { InBoard, InDrawn, InMeasured, InRead } from './drawings-in.ts'
import type { Mark, Reel, Scene, StatsScene, StatusScene, Tone } from './types.ts'

/** Where an item shows: a chapter's group. */
export type InGroup = 'summary' | 'ask' | 'shared' | 'a' | 'b' | 'side' | 'doors' | 'bill' | 'call'
type InV = 'a' | 'b'

/** A screen a variant reaches, as video in shows it: its picture (and clip) beside the reel, under screens/. */
export type InShot = { variant: InV; app: string; platform: string; state: string; title: string; image: string; clip: string | null; tall: boolean }

/**
 * One fact of the prototype. `decision`: the decision log's id it comes from; `cause`: why it happened;
 * `detail`: what else is known; `missing`: what the folder lacks to say more; `from`: the file it came
 * from, relative to the prototype folder (or the root).
 */
export type InItem = { id: string; group: InGroup; kind: string; decision: string | null; text: string; cause: string | null; detail: string | null; missing: string | null; from: string | null; screen?: InShot; pair?: { a: InShot; b: InShot }; drawing?: Drawing; drawings?: { a: Drawing | null; b: Drawing | null }; door?: { choice: string; rejected: { name: string; why: string }[] } }

type InDecision = { id: string; question: string; answer: string; options: { option: string; rejected: string }[]; kind: string; ref: string | null; checked: string[]; confidence: string | null; oneWay: boolean; owner: boolean }
type InEntry = { lead: string; rest: string | null }
export type InVariant = {
  spec: string | null
  branch: string | null
  worktree: string | null
  slices: number | null
  built: number | null
  stoppedBy: string | null
  reason: string | null
  minutes: number | null
  outputTokens: number | null
  smoke: string | null
  differsOn: string[]
  plan: { slices: InEntry[]; risks: InEntry[]; outOfScope: InEntry[] } | null
}
type InEstimate = { slices: number; tokens: number; minutes: number }

export type InFacts = {
  schema: 1
  video: 'in'
  prototype: string
  intent: string | null
  repo: string | null
  base: string | null
  folder: string
  read: { prototype: boolean; decisions: number; specs: { a: boolean; b: boolean | null }; journals: number; sigma: string | null; review: string | null }
  missing: { what: string; why: string }[]
  decisions: { total: number; sourced: number; recommendations: number; oneWay: number; kinds: Record<string, number> }
  variants: { a: InVariant | null; b: InVariant | null }
  bill: { basis: { runs: number; tokensPerTask: number; minutesPerTask: number } | null; a: InEstimate | null; b: InEstimate | null }
  chapters: { id: string; title: string; groups: InGroup[] }[]
  items: InItem[]
}

/** Video in's chapters, in order (spec D8). */
export const IN_CHAPTERS: readonly { id: string; title: string; groups: InGroup[] }[] = [
  { id: 'summary', title: 'In 45 seconds', groups: ['summary'] },
  { id: 'ask', title: 'The ask', groups: ['ask'] },
  { id: 'shared', title: 'What A and B share', groups: ['shared'] },
  { id: 'a', title: 'A', groups: ['a'] },
  { id: 'b', title: 'B', groups: ['b'] },
  { id: 'side', title: 'Side by side', groups: ['side'] },
  { id: 'doors', title: 'One-way doors', groups: ['doors'] },
  { id: 'bill', title: 'The bill', groups: ['bill'] },
  { id: 'call', title: 'Your call', groups: ['call'] },
]
const IN_PERSONA: Record<InGroup, string> = { summary: 'po', ask: 'po', shared: 'arch', a: 'design', b: 'design', side: 'design', doors: 'arch', bill: 'lead', call: 'po' }

/** A scene shows at most this many rows, and a group at most IN_SHOWN items; the rest are on the review page. */
const IN_ROWS = 4
const IN_SHOWN = 8
/** Stills scenes a chapter shows at most (two screens each), and clips after them. */
const IN_PAIRS = 3
const IN_CLIPS = 2
/** Drawings a chapter shows at most, two beats each (side by side: A-and-B pairs, one beat each); the rest are rows. */
export const IN_DRAWINGS = 4
/** What video in's today beat says when nothing of a drawing is there today. */
const IN_NONE = { caption: 'today', text: 'None of it is there today: the change adds all of it.' }
/** One-way doors shown as decision scenes, at most (spec D8). */
export const IN_DOORS = 3
const IN_ROW_TEXT = 80
const IN_ROW_WHY = 110
const IN_PAN_HOLD = 6
const IN_CONFIDENCE_RANK: Record<string, number> = { low: 0, medium: 1, high: 2 }
export const IN_NO_HUB = 'no Sigma hub was given: facts in reads the screens with --sigma <hub>'
const IN_NO_JOURNAL = 'no run journal on this machine records a finished task (.grimoire/runs/<run>/run.json): the estimate needs at least one'

const inStr = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const inNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const inTenth = (x: number): number => Math.round(x * 10) / 10
const inPlural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
const inReal = (p: string): string => {
  try {
    return realpathSync(p)
  } catch {
    return resolve(p)
  }
}
const inInside = (child: string, parent: string): boolean => child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep)
const inDirs = (dir: string): string[] => {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
  } catch {
    return []
  }
}
const inFiles = (dir: string): string[] => {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name)
  } catch {
    return []
  }
}
const inText = (file: string): string | null => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

// ── the folder ──

/** The decision log's decisions, or why it is not one. */
export function decisionsOf(log: unknown): InDecision[] | string {
  const doc = sigmaObject(log)
  if (doc === null) return 'it is not a JSON object'
  if (!Array.isArray(doc.decisions) || doc.decisions.length === 0) return 'it lists no decision'
  const out: InDecision[] = []
  for (const [i, raw] of doc.decisions.entries()) {
    const d = sigmaObject(raw)
    const id = inStr(d?.id)
    const question = inStr(d?.question)
    const answer = inStr(d?.answer)
    if (d === null || id === null || question === null || answer === null) return `decisions[${i}] needs an id, a question and an answer`
    const source = sigmaObject(d.source) ?? {}
    const options = (Array.isArray(d.options) ? d.options : []).map(sigmaObject).filter((o): o is Json => o !== null && inStr(o.option) !== null).map((o) => ({ option: inStr(o.option)!, rejected: inStr(o.rejected) ?? 'no reason recorded' }))
    out.push({ id, question, answer, options, kind: inStr(source.kind) ?? 'recommendation', ref: inStr(source.ref), checked: sigmaStrings(source.checked), confidence: inStr(d.confidence), oneWay: d.oneWay === true, owner: d.owner === true })
  }
  return out
}

/** A spec section's top-level list items, each split into its bold lead and the rest. */
export function sectionList(text: string, title: RegExp): InEntry[] {
  const out: InEntry[] = []
  let level = 0
  for (const line of text.split('\n')) {
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    if (h) {
      if (level && h[1]!.length <= level) break
      if (!level && title.test(h[2]!.trim())) level = h[1]!.length
      continue
    }
    if (!level) continue
    const item = /^(?:[-*]|\d+\.)\s+(.*\S)\s*$/.exec(line)
    if (!item) continue
    const bold = /^\*\*(.+?)\*\*\s*(.*)$/.exec(item[1]!)
    out.push(bold ? { lead: bold[1]!.trim(), rest: bold[2]!.trim() || null } : { lead: item[1]!.replace(/\*\*/g, '').trim(), rest: null })
  }
  return out
}

function inVariantOf(raw: unknown, v: InV, dir: string): { variant: InVariant | null; specRead: boolean } {
  const o = sigmaObject(raw)
  const fallback = `${v}-design.md`
  if (o === null && raw !== undefined) return { variant: null, specRead: false } // null: no such variant
  const spec = inStr(o?.spec) ?? (existsSync(join(dir, fallback)) ? fallback : null)
  const text = spec === null ? null : inText(join(dir, spec))
  const plan = text === null ? null : { slices: sectionList(text, /^vertical slices/i), risks: sectionList(text, /^edge cases/i), outOfScope: sectionList(text, /^non-goals/i) }
  return {
    variant: {
      spec,
      branch: inStr(o?.branch),
      worktree: inStr(o?.worktree),
      slices: inNum(o?.slices) ?? (plan && plan.slices.length ? plan.slices.length : null),
      built: inNum(o?.built),
      stoppedBy: inStr(o?.stoppedBy),
      reason: inStr(o?.reason),
      minutes: inNum(o?.minutes),
      outputTokens: inNum(o?.outputTokens),
      smoke: inStr(o?.smoke),
      differsOn: sigmaStrings(o?.differsOn),
      plan,
    },
    specRead: text !== null,
  }
}

// ── the bill: this machine's run journals ──

/** Every run journal (run.json) on this machine: the workspace's own, and each loop launch Claude Code recorded. */
export function journalFiles(root: string, env: NodeJS.ProcessEnv = process.env): string[] {
  const found = new Map<string, string>()
  const add = (file: string) => {
    if (existsSync(file)) found.set(inReal(file), file)
  }
  const own = join(root, '.grimoire', 'runs')
  for (const run of inDirs(own)) add(join(own, run, 'run.json'))
  const projects = join(inStr(env.CLAUDE_CONFIG_DIR) ?? join(homedir(), '.claude'), 'projects')
  for (const project of inDirs(projects)) {
    for (const session of inDirs(join(projects, project))) {
      const workflows = join(projects, project, session, 'workflows')
      for (const name of inFiles(workflows)) {
        if (!/^wf_.*\.json$/.test(name)) continue
        const wf = readJsonObject(join(workflows, name))
        const scriptPath = inStr(wf?.scriptPath) ?? ''
        if (!/orchestrate-loop/.test(scriptPath)) continue
        const args = sigmaObject(wf?.args) ?? {}
        const runId = inStr(args.runId)
        if (runId === null || /[\\/]/.test(runId) || runId === '.' || runId === '..') continue
        const at = inStr(args.root) ?? (scriptPath.includes('/.grimoire/engine-') ? scriptPath.slice(0, scriptPath.indexOf('/.grimoire/engine-')) : null)
        if (at === null || !isAbsolute(at)) continue
        const runs = inStr(sigmaObject(args.telemetry)?.dir) ?? inStr(args.runsDir) ?? join('.grimoire', 'runs')
        add(resolve(at, runs, runId, 'run.json'))
      }
    }
  }
  return [...found.values()]
}

const inMedian = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

/** The median output tokens and minutes per finished task, over the runs that finished one. */
export function billBasis(files: readonly string[]): { runs: number; tokensPerTask: number; minutesPerTask: number } | null {
  const tokens: number[] = []
  const minutes: number[] = []
  for (const file of files) {
    const run = readJsonObject(file)
    const summary = sigmaObject(run?.summary)
    const done = inNum(summary?.done)
    const spent = inNum(summary?.tokens)
    const ms = Date.parse(inStr(run?.updatedAt) ?? '') - Date.parse(inStr(run?.startedAt) ?? '')
    if (done === null || done <= 0 || spent === null || spent < 0 || !(ms > 0)) continue
    tokens.push(spent / done)
    minutes.push(ms / 60000 / done)
  }
  return tokens.length ? { runs: tokens.length, tokensPerTask: Math.round(inMedian(tokens)), minutesPerTask: inTenth(inMedian(minutes)) } : null
}

// ── the screens: Sigma, in each variant's worktree ──

type InScreenNote = { kind: string; text: string; cause: string | null; missing: string | null; from: string | null }
type InScreens = { shots: InShot[]; notes: InScreenNote[] }

const inGit = (cwd: string, args: string[]): string | null => {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}

/** The variant's hub: prototype.json's sigma.<v>.hub, else the given hub as it sits in the variant's worktree. */
function inVariantHubOf(v: InV, variant: InVariant, hub: string | null, refs: Json | null, root: string): string | { why: string } {
  const ref = inStr(sigmaObject(refs?.[v])?.hub)
  if (ref !== null) {
    const at = resolve(root, ref)
    return existsSync(at) && statSync(at).isDirectory() ? at : { why: `prototype.json's sigma.${v}.hub ${ref} is no folder` }
  }
  if (hub === null) return { why: IN_NO_HUB }
  if (variant.worktree === null) return { why: `prototype.json names no worktree for ${v.toUpperCase()}, so its screens cannot be read` }
  const worktree = resolve(root, variant.worktree)
  if (!existsSync(worktree)) return { why: `its worktree ${variant.worktree} is gone` }
  const common = inGit(worktree, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  const top = inGit(worktree, ['rev-parse', '--show-toplevel'])
  if (common === null || top === null) return { why: `its worktree ${variant.worktree} is no git checkout` }
  const main = inReal(basename(common) === '.git' ? dirname(common) : top)
  const at = inReal(hub)
  if (!inInside(at, main)) return { why: `the hub ${hub} is outside the variant's repository (${main}): record the variant's own hub in prototype.json's sigma.${v}.hub` }
  return join(inReal(top), relative(main, at))
}

async function inVariantScreens(v: InV, variant: InVariant, ctx: { hub: string | null; refs: Json | null; root: string; base: string | null; badBase: string | null; screensDir: string; env: NodeJS.ProcessEnv }): Promise<InScreens> {
  const notes: InScreenNote[] = []
  const shots: InShot[] = []
  const none = (missing: string, from: string | null = null): InScreens => ({ shots, notes: [...notes, { kind: 'no-screens', text: `${v.toUpperCase()}: no screens`, cause: null, missing, from }] })
  const hub = inVariantHubOf(v, variant, ctx.hub, ctx.refs, ctx.root)
  if (typeof hub !== 'string') return none(hub.why)
  if (ctx.badBase !== null) return none(`prototype.json's base ${JSON.stringify(ctx.badBase)} is no revision Sigma can read: it starts with "-" or holds a space`)
  if (ctx.base === null) return none('prototype.json records no base: the states each variant reaches are counted from it')
  const loaded = await sigmaConfigOf(hub)
  const configFile = shownPath(join(hub, 'grimoire.config.json'), ctx.root)
  if (loaded.config === null) return none(loaded.error ?? 'grimoire.config.json could not be read', configFile)
  const block = sigmaObject(loaded.config.sigma)
  if (block === null) return none(`Sigma is not set up in ${hub}: its grimoire.config.json has no sigma block (sigma setup --hub ${hub})`, configFile)
  const apps = sigmaAppsOf(hub, loaded.config, block)
  if (typeof apps === 'string') return none(`the sigma block of ${configFile} is not valid: ${apps}`, configFile)
  const cli = inStr(ctx.env.REEL_SIGMA) ?? SIGMA_CLI
  for (const app of apps.apps) {
    const note = (kind: string, text: string, fields: Partial<InScreenNote>) => notes.push({ kind, text, cause: null, missing: null, from: null, ...fields })
    if (app.name.startsWith('-')) {
      note('no-screens', `${app.name}: no screens`, { missing: `its name starts with "-": Sigma's command line would read it as an option` })
      continue
    }
    if (app.kind === 'none') {
      note('cannot-capture', `${app.name}: no screens`, { cause: SIGMA_KIND_NONE, from: configFile })
      continue
    }
    // the preview: the states the factory's step 2 captured, a few on one platform (a whole board's reach would name states it left off)
    const states = await sigmaCall(cli, ['states', '--hub', hub, '--app', app.name, '--since', ctx.base, '--preview'], hub, ctx.env)
    if (states.code !== 0) {
      note('no-screens', `${app.name}: no screens`, { missing: `sigma states failed (exit ${states.code ?? 'none'}): ${sigmaSaid(states)}` })
      continue
    }
    let answer: Json | null = null
    try {
      answer = sigmaObject(sigmaObject(JSON.parse(states.stdout))?.[app.name])
    } catch {
      answer = null
    }
    if (answer === null || !Array.isArray(answer.states)) {
      note('no-screens', `${app.name}: no screens`, { missing: answer === null ? `sigma states gave no answer for ${app.name}` : `Sigma skipped it: ${sigmaString(answer.skipped) ?? 'it gave no reason'}` })
      continue
    }
    const boardFile = join(app.captureDir, 'manifest.json')
    const board = readJsonObject(boardFile)
    const from = shownPath(boardFile, ctx.root)
    if (board === null) {
      note('no-screens', `${app.name}: no screens`, { missing: `no board at ${from}: run sigma recapture --preview in the worktree first` })
      continue
    }
    const stories = (Array.isArray(board.stories) ? board.stories : []).map(sigmaObject).filter((s): s is Json => s !== null)
    for (const raw of answer.states) {
      const s = sigmaObject(raw)
      const id = inStr(s?.id)
      if (s === null || id === null) continue
      for (const platform of sigmaStrings(s.platforms)) {
        const story = stories.find((x) => x.id === id && x.platform === platform) ?? null
        const title = [inStr(story?.title), inStr(story?.name)].filter((x) => x !== null).join(' · ') || id
        const text = `${title} (${app.name}, ${platform})`
        const image = sigmaImageOf(story?.image)
        const picture = image === null ? null : join(app.captureDir, 'images', `${image.hash}.png`)
        if (story === null || inStr(story.status) !== 'captured' || image === null || picture === null || !existsSync(picture)) {
          const failure = sigmaObject(story?.failure)
          note('no-picture', text, { cause: inStr(failure?.reason) ?? (story === null ? 'the board holds no such story' : `its capture is ${inStr(story.status) ?? 'not known'}`), from })
          continue
        }
        const bytes = sigmaBytes(picture)
        if (bytes > STILLS_MAX_BYTES) {
          note('no-picture', text, { missing: `its picture ${image.hash}.png is over ${STILLS_MAX_BYTES / 1024 / 1024} MB: too large to show`, from })
          continue
        }
        const clipHash = sigmaHashOf(sigmaObject(story.clip)?.hash)
        const clipFile = clipHash === null ? null : join(app.captureDir, 'clips', `${clipHash}.mp4`)
        try {
          mkdirSync(ctx.screensDir, { recursive: true })
          copyFileSync(picture, join(ctx.screensDir, `${image.hash}.png`))
          if (clipFile !== null && existsSync(clipFile)) copyFileSync(clipFile, join(ctx.screensDir, `${clipHash}.mp4`))
        } catch (error) {
          note('no-picture', text, { missing: `its picture could not be copied beside the reel: ${(error as Error).message}`, from })
          continue
        }
        shots.push({ variant: v, app: app.name, platform, state: id, title, image: `screens/${image.hash}.png`, clip: clipFile !== null && existsSync(clipFile) ? `screens/${clipHash}.mp4` : null, tall: image.height > image.width * STILLS_PAN_RATIO })
      }
    }
  }
  return { shots, notes }
}

// ── the facts ──

const inSourceLine = (d: InDecision): string => `${d.kind}${d.ref ? ` · ${d.ref}` : ''}`
const inRecLine = (d: InDecision): string => `A recommendation, ${d.confidence ?? 'no'} confidence${d.checked.length ? `; checked: ${d.checked.join(', ')}` : ''}${d.owner ? '; only you could settle it' : ''}`
const inByDoubt = (a: InDecision, b: InDecision): number => (a.kind === 'recommendation' ? (IN_CONFIDENCE_RANK[a.confidence ?? ''] ?? 2) : 3) - (b.kind === 'recommendation' ? (IN_CONFIDENCE_RANK[b.confidence ?? ''] ?? 2) : 3)

/** A designed artboard in words: the state it stands for, else its file. */
const inBoardText = (b: InBoard): string => `Designed: ${b.board.replace(/\.dc\.html$/, '')} (${b.role})`
/** Where a designed artboard stands: its route and the state it stands for, as its design.json says. */
const inBoardWhere = (b: InBoard): string | null => [b.route, b.state].filter((x) => x !== null).join(' · ') || null

type InAdd = (group: InGroup, kind: string, text: string, fields?: Partial<Omit<InItem, 'id' | 'group' | 'kind' | 'text'>>) => InItem

/** A set of drawn changes as items: the changes in words, then each drawing, or why none is drawn. */
function inDrawnItems(group: InGroup, drawn: InDrawn, what: string, from: string, item: InAdd): void {
  item(group, 'measured', `${what[0]!.toUpperCase()}${what.slice(1)}: ${drawn.changes}`, { detail: 'measured on the branch against the base', from })
  for (const d of drawn.reads) item(group, d.drawing ? 'drawing' : 'no-drawing', d.text, { detail: d.detail, missing: d.missing, from: d.from, ...(d.drawing ? { drawing: d.drawing } : {}) })
  if (drawn.why) item(group, 'no-drawing', `${what[0]!.toUpperCase()}${what.slice(1)}: not drawn`, { missing: drawn.why, from })
}

/** Side by side: A's drawing of each table set, diagram and map beside B's of the same, then the designed artboards that differ or only one has. */
function inSideMeasured(m: InMeasured, item: InAdd): void {
  const drawn = (reads: InRead[] | undefined) => (reads ?? []).flatMap((r) => (r.drawing ? [{ name: r.name, drawing: r.drawing }] : []))
  const a = drawn(m.drawn.a?.reads)
  const b = drawn(m.drawn.b?.reads)
  const word: Record<string, string> = { tables: 'The tables', arch: 'The architecture', flows: 'The user flows' }
  for (const name of [...new Set([...a, ...b].map((d) => d.name))]) {
    const x = a.find((d) => d.name === name)?.drawing ?? null
    const y = b.find((d) => d.name === name)?.drawing ?? null
    const kind = (x ?? y)!.kind
    // a diagram or map by its title, as its drawing's caption names it
    const title = kind === 'tables' ? '' : `, ${(x ?? y)!.change.title.replace(/^[AB]: /, '').replace(/, as it changes$/, '')}`
    const them = kind === 'tables' ? 'them' : 'it'
    item('side', 'drawn', `${word[kind] ?? 'The drawing'}${title}: ${x && y ? 'A beside B' : x ? `only A changes ${them}` : `only B changes ${them}`}`, { detail: [x ? `A: ${x.change.alt}` : null, y ? `B: ${y.change.alt}` : null].filter(Boolean).join(' · '), from: 'a.delta.json, b.delta.json', drawings: { a: x, b: y } })
  }
  const boardsA = Array.isArray(m.designs.a) ? m.designs.a : []
  const boardsB = Array.isArray(m.designs.b) ? m.designs.b : []
  // each side's artboards by file, looked up once (a design.json's boards are unique keys)
  const namesA = new Set(boardsA.map((x) => x.board))
  const byBoardB = new Map<string, InBoard>()
  for (const y of boardsB) if (!byBoardB.has(y.board)) byBoardB.set(y.board, y)
  for (const x of boardsA) {
    const y = byBoardB.get(x.board)
    if (!y) item('side', 'only-a', inBoardText(x), { detail: ['only A designs it', inBoardWhere(x)].filter(Boolean).join(' · '), from: `a.design/${x.board}` })
    else if (x.hash !== y.hash) item('side', 'designed-differs', inBoardText(x), { detail: ['A and B design it differently', inBoardWhere(x)].filter(Boolean).join(' · '), from: `a.design/${x.board}, b.design/${y.board}` })
  }
  for (const y of boardsB) if (!namesA.has(y.board)) item('side', 'only-b', inBoardText(y), { detail: ['only B designs it', inBoardWhere(y)].filter(Boolean).join(' · '), from: `b.design/${y.board}` })
}

/** Video in's facts, one pure function of what was read. */
export function inFacts(read: {
  id: string
  dir: string
  root: string
  prototype: Json | null
  decisions: InDecision[]
  variants: { a: InVariant | null; b: InVariant | null }
  specRead: { a: boolean; b: boolean | null }
  journals: number
  basis: InFacts['bill']['basis']
  screens: { a: InScreens | null; b: InScreens | null }
  /** Each variant's own design drawn (drawVariantDesign): null when it has none. */
  designed?: { a: DesignShot[] | null; b: DesignShot[] | null }
  sigma: string | null
  /** The change review the shared drawings come from (shown path), and its drawings (readDrawings). */
  review?: string | null
  drawings?: readonly DrawingRead[]
  /** Each variant's measured delta and designs, drawn (drawings-in.ts measureIn). */
  measured?: InMeasured
}): InFacts {
  const { id, decisions, variants } = read
  const items: InItem[] = []
  const counts: Partial<Record<InGroup, number>> = {}
  const item = (group: InGroup, kind: string, text: string, fields: Partial<Omit<InItem, 'id' | 'group' | 'kind' | 'text'>> = {}): InItem => {
    counts[group] = (counts[group] ?? 0) + 1
    const i: InItem = { id: `${group}-${counts[group]}`, group, kind, decision: null, text, cause: null, detail: null, missing: null, from: null, ...fields }
    items.push(i)
    return i
  }
  const missing: { what: string; why: string }[] = []
  if (read.prototype === null) missing.push({ what: 'prototype.json', why: 'it is missing or no JSON object: how far each variant got is not known' })
  for (const v of ['a', 'b'] as const) {
    const variant = variants[v]
    if (variant !== null && !read.specRead[v]) missing.push({ what: `${v}-design.md`, why: `${v.toUpperCase()}'s spec could not be read: its slices, risks and non-goals are not known` })
  }
  const intent = inStr(read.prototype?.intent)
  const base = inStr(read.prototype?.base)
  const repo = inStr(read.prototype?.repo)
  const caps = sigmaObject(read.prototype?.caps)
  const sourced = decisions.filter((d) => d.kind !== 'recommendation')
  const recs = decisions.filter((d) => d.kind === 'recommendation').sort(inByDoubt)
  const kinds: Record<string, number> = {}
  for (const d of decisions) kinds[d.kind] = (kinds[d.kind] ?? 0) + 1

  // the ask
  item('ask', 'intent', intent ?? 'The intent is not recorded', intent ? { from: 'prototype.json' } : { missing: 'prototype.json records no intent' })
  item('ask', 'base', `Built in ${repo ?? 'the project'}, from ${base ?? 'an unrecorded base'}`, { from: 'prototype.json' })
  const capMin = inNum(caps?.maxMinutes)
  const capTok = inNum(caps?.maxOutputTokens)
  item('ask', 'cap', capMin !== null && capTok !== null ? `Each variant capped at ${minutesStat(capMin).value} ${minutesStat(capMin).unit} and ${tokensStat(capTok).value}${tokensStat(capTok).unit ?? ''} output tokens` : 'The cap is not recorded', { from: 'prototype.json' })

  // what A and B share: the spec's drawings, then what a source settled, then what both branches changed alike, drawn
  for (const d of read.drawings ?? []) item('shared', d.drawing ? 'drawing' : 'no-drawing', d.text, { detail: d.detail, missing: d.missing, from: d.from, ...(d.drawing ? { drawing: d.drawing } : {}) })
  for (const d of sourced) item('shared', d.kind, `${d.question} → ${d.answer}`, { decision: d.id, detail: inSourceLine(d), from: `decisions.json#${d.id}` })
  const m = read.measured ?? null
  if (m?.drawn.shared) inDrawnItems('shared', m.drawn.shared, 'what A and B both change', 'a.delta.json, b.delta.json', item)

  // each variant: how far it got, its recommendations (B: its runner-ups), its screens
  for (const v of ['a', 'b'] as const) {
    const variant = variants[v]
    if (variant === null) {
      item(v, 'no-b', 'No B: no recommendation, so nothing for B to differ on', { from: 'prototype.json' })
      continue
    }
    const of = variant.slices === null ? '?' : String(variant.slices)
    const done = variant.built === null ? null : `Built ${variant.built} of ${inPlural(variant.slices ?? 0, 'slice').replace(/^\d+ /, `${of} `)}`
    const facts = [variant.smoke ? `smoke ${variant.smoke}` : null, variant.minutes !== null ? `${inTenth(variant.minutes)} min` : null, variant.outputTokens !== null ? `${tokensStat(variant.outputTokens).value}${tokensStat(variant.outputTokens).unit ?? ''} output tokens` : null].filter((x) => x !== null).join(', ')
    item(v, 'progress', done ?? 'How far it got is not known', {
      cause: variant.stoppedBy ? `${variant.stoppedBy}${variant.reason ? `: ${variant.reason}` : ''}` : null,
      detail: [variant.branch, facts].filter((x) => x).join(' · ') || null,
      missing: done === null ? 'prototype.json records no progress' : null,
      from: 'prototype.json',
    })
    for (const d of recs) {
      if (v === 'b' && variant.differsOn.includes(d.id) && d.options[0]) item('b', 'runner-up', `${d.question} → ${d.options[0].option}`, { decision: d.id, cause: `B takes the runner-up; A takes ${d.answer}`, detail: inRecLine(d), from: `decisions.json#${d.id}` })
      else item(v, 'recommendation', `${d.question} → ${d.answer}`, { decision: d.id, detail: inRecLine(d), from: `decisions.json#${d.id}` })
    }
    const screens = read.screens[v]
    if (screens === null) item(v, 'no-screens', `${v.toUpperCase()}: no screens`, { missing: IN_NO_HUB })
    else {
      for (const shot of screens.shots) item(v, 'screen', `${shot.title} (${shot.app}, ${shot.platform})`, { screen: shot })
      for (const n of screens.notes) item(v, n.kind, n.text, { cause: n.cause, missing: n.missing, from: n.from })
    }
    if (m) {
      const design = m.designs[v]
      if (typeof design === 'string') item(v, 'no-design', `${v.toUpperCase()}: its designed screens could not be read`, { missing: design, from: `${v}.design/design.json` })
      else {
        // each artboard's row carries its picture, drawn offline (drawVariantDesign), or why it has none
        const shots = read.designed?.[v] ?? null
        const whole = shots?.find((d) => d.file === '') ?? null
        for (const board of design ?? []) {
          const shot = shots?.find((d) => d.file === board.board) ?? null
          const why = shot && shot.image === null ? shot.why : board.role === 'today' || shots === null ? null : (whole?.why ?? null)
          item(v, 'designed', inBoardText(board), {
            detail: inBoardWhere(board),
            from: `${v}.design/${board.board}`,
            ...(why ? { missing: `not drawn: ${why}` } : {}),
            ...(shot && shot.image !== null ? { screen: { variant: v, app: 'design', platform: 'designed', state: board.board, title: shot.title, image: shot.image, clip: null, tall: shot.tall } } : {}),
          })
        }
      }
      const delta = v === 'a' ? m.deltas.a : m.deltas.b
      const drawn = m.drawn[v]
      if (delta === null) continue
      if (delta.parts === null) {
        const why = delta.missing ?? `${delta.file} does not hold as a delta: ${delta.problems.join('; ')}`
        if (!delta.nothing) missing.push({ what: delta.file, why })
        item(v, 'no-delta', `${v.toUpperCase()}: what its branch changed is not measured`, { missing: why, from: delta.file })
      } else if (drawn && drawn.changes !== 'no change') inDrawnItems(v, drawn, `what only ${v.toUpperCase()} changes`, delta.file, item)
      else item(v, 'no-change', `${v.toUpperCase()}: ${m.drawn.shared ? 'no change of its own: what it changes, B changes too' : 'its branch changes no table, diagram or user flow'}`, { detail: delta.left ? `${inPlural(delta.left, 'change')} the delta's words cannot state` : null, from: delta.file })
    }
  }

  // side by side: the screens both reach, what differs, and what only one reaches
  const a = variants.a
  const b = variants.b
  if (b === null) item('side', 'alone', 'No B: A stands alone, so there is nothing to set beside it')
  else {
    const shotsA = read.screens.a?.shots ?? []
    const shotsB = read.screens.b?.shots ?? []
    const key = (s: InShot) => `${s.app}\n${s.platform}\n${s.state}`
    for (const sa of shotsA) {
      const sb = shotsB.find((x) => key(x) === key(sa))
      if (sb) item('side', 'both', `${sa.title} (${sa.app}, ${sa.platform})`, { pair: { a: sa, b: sb } })
    }
    for (const d of recs) if (b.differsOn.includes(d.id) && d.options[0]) item('side', 'differs', d.question, { decision: d.id, detail: `A: ${d.answer} · B: ${d.options[0].option}`, from: `decisions.json#${d.id}` })
    for (const sa of shotsA) if (!shotsB.some((x) => key(x) === key(sa))) item('side', 'only-a', `${sa.title} (${sa.app}, ${sa.platform})`, { detail: 'only A reaches it' })
    for (const sb of shotsB) if (!shotsA.some((x) => key(x) === key(sb))) item('side', 'only-b', `${sb.title} (${sb.app}, ${sb.platform})`, { detail: 'only B reaches it' })
    if (m) inSideMeasured(m, item)
  }

  // the one-way doors: recommendations least sure first, then what a source settled
  const doors = decisions.filter((d) => d.oneWay).sort(inByDoubt)
  if (doors.length === 0) item('doors', 'none', 'No one-way door: each choice can be undone')
  for (const d of doors) item('doors', 'one-way', d.question, { decision: d.id, detail: d.kind === 'recommendation' ? inRecLine(d) : `Settled by its source: ${inSourceLine(d)}`, from: `decisions.json#${d.id}`, door: { choice: d.answer, rejected: d.options.map((o) => ({ name: o.option, why: o.rejected })) } })

  // the bill
  const estimate = (variant: InVariant | null): InEstimate | null => (variant === null || variant.slices === null || read.basis === null ? null : { slices: variant.slices, tokens: Math.round(read.basis.tokensPerTask * variant.slices), minutes: inTenth(read.basis.minutesPerTask * variant.slices) })
  if (read.basis === null) {
    missing.push({ what: 'the bill', why: IN_NO_JOURNAL })
    item('bill', 'no-basis', 'No estimate', { missing: IN_NO_JOURNAL })
  } else {
    const t = tokensStat(read.basis.tokensPerTask)
    item('bill', 'basis', `The median task on this machine: ${t.value}${t.unit ?? ''} output tokens and ${minutesStat(read.basis.minutesPerTask).value} ${minutesStat(read.basis.minutesPerTask).unit}`, { detail: `over ${inPlural(read.basis.runs, 'run')} that finished a task, times each variant's slices` })
  }
  const both = (pick: (p: NonNullable<InVariant['plan']>) => InEntry[], kind: string) => {
    const lists = (['a', 'b'] as const).map((v) => ({ v, list: variants[v]?.plan ? pick(variants[v]!.plan!) : [] }))
    const same = (x: InEntry, y: InEntry) => x.lead === y.lead && x.rest === y.rest
    for (const { v, list } of lists) {
      for (const e of list) {
        const other = lists.find((l) => l.v !== v)!.list
        if (other.some((o) => same(o, e))) {
          if (v === 'a') item('bill', kind, `A and B · ${e.lead}`, { detail: e.rest, from: 'a-design.md, b-design.md' })
        } else item('bill', kind, `${v.toUpperCase()} · ${e.lead}`, { detail: e.rest, from: variants[v]?.spec ?? null })
      }
    }
  }
  both((p) => p.risks, 'risk')
  both((p) => p.outOfScope, 'out-of-scope')
  for (const v of ['a', 'b'] as const) for (const e of variants[v]?.plan?.slices ?? []) item('bill', 'slice', `${v.toUpperCase()} · ${e.lead}`, { detail: e.rest, from: variants[v]?.spec ?? null })

  // your call
  const pickLine = (v: InV, variant: InVariant): string => {
    const est = estimate(variant)
    const built = variant.built !== null && variant.slices !== null ? `${variant.built} of ${variant.slices} slices built` : 'its progress unknown'
    return `Pick ${v.toUpperCase()}: ${built}${est ? `, about ${minutesStat(est.minutes).value} ${minutesStat(est.minutes).unit} to build` : ''}`
  }
  if (a) item('call', 'pick-a', pickLine('a', a))
  if (b) item('call', 'pick-b', pickLine('b', b))
  item('call', 'neither', 'Neither: say what to change, for a new round')

  return {
    schema: 1,
    video: 'in',
    prototype: id,
    intent,
    repo,
    base,
    folder: shownPath(read.dir, read.root),
    read: { prototype: read.prototype !== null, decisions: decisions.length, specs: read.specRead, journals: read.journals, sigma: read.sigma, review: read.review ?? null },
    missing,
    decisions: { total: decisions.length, sourced: sourced.length, recommendations: recs.length, oneWay: doors.length, kinds },
    variants,
    bill: { basis: read.basis, a: estimate(a), b: estimate(b) },
    chapters: IN_CHAPTERS.map((c) => ({ ...c, groups: [...c.groups] })),
    items,
  }
}

// ── the skeleton: the storyboard with every data field filled and the words empty ──

const IN_MARK: Record<string, Mark> = {
  intent: 'done', base: 'done', cap: 'done',
  recommendation: 'hard', 'runner-up': 'extra', 'no-b': 'other', screen: 'done', 'no-screens': 'missing', 'no-picture': 'missing', 'cannot-capture': 'other',
  alone: 'other', both: 'done', differs: 'other', 'only-a': 'extra', 'only-b': 'extra',
  none: 'done', 'one-way': 'stop',
  basis: 'done', 'no-basis': 'missing', risk: 'hard', 'out-of-scope': 'missing', slice: 'extra',
  drawing: 'other', 'no-drawing': 'missing',
  designed: 'done', 'no-design': 'missing', measured: 'extra', 'no-delta': 'missing', 'no-change': 'other', drawn: 'other', 'designed-differs': 'other',
}
const inMarkOf = (i: InItem, facts: InFacts): Mark => {
  if (i.group === 'shared') return IN_MARK[i.kind] === undefined || i.decision ? 'done' : IN_MARK[i.kind]!
  if (i.kind !== 'progress') return IN_MARK[i.kind] ?? 'other'
  const variant = facts.variants[i.group as InV]
  if (!variant || variant.built === null) return 'missing'
  if (variant.stoppedBy) return 'stop'
  return variant.slices !== null && variant.built >= variant.slices ? 'done' : 'other'
}

/** The storyboard of video in, and where each item shows (its scene's id); the rest of a group is on the review page only. */
export function inStoryboard(facts: InFacts, svgs: ReadonlyMap<string, string> = new Map()): { skeleton: Reel; placed: Record<string, string> } {
  const placed: Record<string, string> = {}
  const of = (g: InGroup) => facts.items.filter((i) => i.group === g)
  const words = { say: '' }
  const persona = (g: InGroup) => ({ persona: IN_PERSONA[g] })
  const rowOf = (i: InItem): StatusScene['rows'][number] => {
    const why = i.cause ?? i.detail ?? i.missing
    return { mark: inMarkOf(i, facts), text: rowLine(i.text, IN_ROW_TEXT), ...(why ? { why: rowLine(why, IN_ROW_WHY) } : {}) }
  }
  const status = (g: InGroup, list: InItem[], first = 1): Scene[] => {
    if (list.length === 0) return [{ kind: 'status', id: `${g}-${first}`, ...persona(g), ...words, label: '', heading: '', rows: [{ mark: 'other', text: 'Nothing to show' }] }]
    const shown = list.length > IN_SHOWN ? list.slice(0, IN_SHOWN - 1) : list
    const scenes: Scene[] = []
    for (let at = 0; at < shown.length; at += IN_ROWS) {
      const id = `${g}-${first + scenes.length}`
      const part = shown.slice(at, at + IN_ROWS)
      for (const i of part) placed[i.id] = id
      const rows = part.map(rowOf)
      if (at + IN_ROWS >= shown.length && list.length > shown.length) rows.push({ mark: 'other', text: `${list.length - shown.length} more on the review page` })
      scenes.push({ kind: 'status', id, ...persona(g), ...words, label: '', heading: '', rows })
    }
    return scenes
  }
  const stat = (value: string, label: string, tone?: Tone, unit?: string): StatsScene['items'][number] => ({ value, ...(unit ? { unit } : {}), label, ...(tone ? { tone } : {}) })
  const d = facts.decisions
  const builtStat = (v: InV): StatsScene['items'][number] => {
    const x = facts.variants[v]
    if (x === null) return stat('none', 'no B: no recommendation', 'mute')
    if (x.built === null) return stat('?', `${v.toUpperCase()}: progress not recorded`, 'mute')
    const tone: Tone = x.stoppedBy === 'failed' ? 'red' : x.stoppedBy ? 'amber' : x.slices !== null && x.built >= x.slices ? 'green' : 'slate'
    return stat(`${x.built}/${x.slices ?? '?'}`, `${v.toUpperCase()}: slices built${x.stoppedBy ? `, stopped by ${x.stoppedBy}` : ''}`, tone)
  }

  /** A variant's screens: two to a stills scene, then the clips of those shown; the rest are rows. Two screens are not a before and an after: no ring. */
  const shotScenes = (g: 'a' | 'b'): Scene[] => {
    const shots = of(g).filter((i) => i.screen)
    const shown = shots.slice(0, IN_PAIRS * 2)
    const scenes: Scene[] = []
    for (let at = 0; at < shown.length; at += 2) {
      const id = `${g}-shot-${at / 2 + 1}`
      const [x, y] = [shown[at]!, shown[at + 1]]
      placed[x.id] = id
      if (y) placed[y.id] = id
      const still = (i: InItem) => ({ label: `${i.screen!.title} · ${i.screen!.platform}`, image: i.screen!.image })
      const tall = x.screen!.tall || (y?.screen?.tall ?? false)
      scenes.push({ kind: 'stills', id, ...persona(g), ...words, label: '', heading: '', a: still(x), b: y ? still(y) : { label: 'No other screen' }, ...(y ? { ring: false as const } : {}), ...(tall ? { hold: IN_PAN_HOLD } : {}) })
    }
    shown.filter((i) => i.screen!.clip).slice(0, IN_CLIPS).forEach((i, n) => scenes.push({ kind: 'clip', id: `${g}-motion-${n + 1}`, ...persona(g), ...words, label: '', heading: '', clip: i.screen!.clip! }))
    return scenes
  }
  /** A group's drawings, each today then with the change (facts-out.ts drawingScenes), at most IN_DRAWINGS. */
  const drawnScenes = (g: InGroup): Scene[] =>
    of(g)
      .filter((i) => i.drawing)
      .slice(0, IN_DRAWINGS)
      .flatMap((i, n) => {
        const beats = drawingScenes(i.drawing!, (image) => svgs.get(image) ?? null, { id: `${g}-draw-${n + 1}`, persona: IN_PERSONA[g], none: IN_NONE })
        if (beats[0]?.id) placed[i.id] = beats[0].id
        return beats
      })
  /** Side by side: A's change beside B's, a scene for each kind either changes. */
  const sideDrawnScenes = (): Scene[] =>
    of('side')
      .filter((i) => i.drawings)
      .slice(0, IN_DRAWINGS)
      .map((i, n) => {
        const id = `side-draw-${n + 1}`
        placed[i.id] = id
        return sideScene(i.drawings!, (image) => svgs.get(image) ?? null, { id, persona: IN_PERSONA.side })
      })
  const sideScenes = (): Scene[] => {
    const pairs = of('side').filter((i) => i.pair).slice(0, IN_PAIRS)
    return pairs.flatMap((i, n): Scene[] => {
      const id = `side-shot-${n + 1}`
      placed[i.id] = id
      const { a, b } = i.pair!
      const stills: Scene = { kind: 'stills', id, ...persona('side'), ...words, label: '', heading: '', a: { label: `A: ${a.title}`, image: a.image }, b: { label: `B: ${b.title}`, image: b.image }, ...(a.tall || b.tall ? { hold: IN_PAN_HOLD } : {}) }
      return a.clip && b.clip ? [stills, { kind: 'compare', id: `side-motion-${n + 1}`, ...persona('side'), ...words, label: '', heading: '', a: { label: 'A', clip: a.clip }, b: { label: 'B', clip: b.clip } }] : [stills]
    })
  }
  const doorScenes = (): Scene[] => {
    const doors = of('doors').filter((i) => i.kind === 'one-way')
    const scenes: Scene[] = doors.slice(0, IN_DOORS).map((i, n): Scene => {
      const id = `doors-${n + 1}`
      placed[i.id] = id
      const dec = i.door
      return {
        kind: 'decision',
        id,
        ...persona('doors'),
        ...words,
        label: '',
        question: rowLine(i.text, 120),
        choice: rowLine(dec?.choice ?? '?', IN_ROW_TEXT),
        why: [rowLine(i.detail ?? 'no source recorded', IN_ROW_WHY)],
        rejected: (dec?.rejected ?? []).slice(0, 2).map((o) => ({ name: rowLine(o.name, 60), why: rowLine(o.why, 90) })),
        oneWay: true,
      }
    })
    const rest = doors.length - IN_DOORS
    const others = of('doors').filter((i) => i.kind !== 'one-way')
    if (rest > 0) scenes.push({ kind: 'status', id: `doors-${IN_DOORS + 1}`, ...persona('doors'), ...words, label: '', heading: '', rows: [{ mark: 'stop', text: `${inPlural(rest, 'more one-way door')} on the review page` }] })
    return [...scenes, ...(others.length ? status('doors', others, scenes.length + 1) : [])]
  }
  const billScenes = (): Scene[] => {
    const est = (v: InV): Scene | null => {
      const x = facts.variants[v]
      if (x === null) return null
      const e = facts.bill[v]
      const named = v.toUpperCase()
      const items: StatsScene['items'] = [stat(x.slices === null ? '?' : String(x.slices), `${named} · slices to build`, 'slate')]
      if (e) {
        const t = tokensStat(e.tokens)
        const m = minutesStat(e.minutes)
        items.push(stat(t.value, `${named} · output tokens, estimated`, 'amber', t.unit), stat(m.value, `${named} · wall-clock, estimated`, 'violet', m.unit))
      } else items.push(stat('?', `${named} · no estimate: no run journal`, 'mute'))
      return { kind: 'stats', id: `bill-${v}`, ...persona('bill'), ...words, label: '', heading: '', items }
    }
    const order = ['basis', 'no-basis', 'risk', 'out-of-scope', 'slice']
    const rows = [...of('bill')].sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind))
    return [...[est('a'), est('b')].filter((s): s is Scene => s !== null), ...status('bill', rows)]
  }
  const callScene = (): Scene => {
    const calls = of('call')
    for (const c of calls) placed[c.id] = 'call-1'
    return { kind: 'ask', id: 'call-1', ...persona('call'), ...words, heading: '', items: calls.map((c) => rowLine(c.text, 90)), footer: 'The pick is a question in this session: nothing is built until you answer it' }
  }

  const scenesOf = (chapter: string): Scene[] => {
    switch (chapter) {
      case 'summary':
        return [
          // the opening types the intent live (spec D6): a prototype that records none has no prompt
          { kind: 'title', id: 'summary-title', ...persona('summary'), ...words, tab: 'Video in', heading: '', sub: '', ...(facts.intent ? { prompt: facts.intent } : {}) },
          { kind: 'stats', id: 'summary-decisions', ...persona('summary'), ...words, label: '', heading: '', items: [stat(String(d.total), 'decisions', 'slate'), stat(String(d.sourced), 'settled by a source', 'green'), stat(String(d.recommendations), d.recommendations === 1 ? 'recommendation' : 'recommendations', d.recommendations ? 'amber' : 'mute'), stat(String(d.oneWay), d.oneWay === 1 ? 'one-way door' : 'one-way doors', d.oneWay ? 'red' : 'mute')] },
          { kind: 'stats', id: 'summary-built', ...persona('summary'), ...words, label: '', heading: '', items: [builtStat('a'), builtStat('b')] },
        ]
      case 'shared': {
        // the drawings both variants share, each today then with the change; then the rest as rows
        const drawn = drawnScenes('shared')
        const rest = of('shared').filter((i) => !placed[i.id])
        if (rest.length) return [...drawn, ...status('shared', rest)]
        return [...drawn, ...(facts.decisions.sourced ? [] : [{ kind: 'status' as const, id: 'shared-1', ...persona('shared'), ...words, label: '', heading: '', rows: [{ mark: 'missing' as const, text: 'No decision had a source: every answer is a recommendation' }] }])]
      }
      case 'a':
      case 'b': {
        const shots = [...shotScenes(chapter), ...drawnScenes(chapter)]
        const rest = of(chapter).filter((i) => !placed[i.id])
        return [...shots, ...(rest.length || !shots.length ? status(chapter, rest) : [])]
      }
      case 'side': {
        const shots = [...sideScenes(), ...sideDrawnScenes()]
        const rest = of('side').filter((i) => !placed[i.id])
        return [...shots, ...(rest.length || !shots.length ? status('side', rest) : [])]
      }
      case 'doors':
        return doorScenes()
      case 'bill':
        return billScenes()
      case 'call':
        return [callScene()]
      default:
        return status(chapter as InGroup, of(chapter as InGroup))
    }
  }
  const skeleton: Reel = {
    title: `Video in · ${facts.intent ? rowLine(facts.intent, 60) : facts.prototype}`,
    chapters: facts.chapters.map((c) => ({ id: c.id, title: c.title, scenes: scenesOf(c.id) })),
  }
  return { skeleton, placed }
}

/** Every item as a card under its chapter, with the scene that shows it (null: the review page only). */
export function inCards(facts: InFacts, skeleton: Reel, placed: Record<string, string>) {
  const pathOf = new Map<string, string>()
  skeleton.chapters.forEach((c, ci) => c.scenes.forEach((s, si) => s.id && pathOf.set(s.id, `chapters[${ci}].scenes[${si}]`)))
  return {
    schema: 1,
    reel: `${facts.prototype}-in`,
    prototype: facts.prototype,
    chapters: facts.chapters.map((c) => ({
      id: c.id,
      title: c.title,
      cards: facts.items.filter((i) => c.groups.includes(i.group)).map((i) => ({ ...i, scene: placed[i.id] ?? null, path: placed[i.id] ? (pathOf.get(placed[i.id]!) ?? null) : null })),
    })),
  }
}

/** Where video in's files go: <root>/.grimoire/reels/<id>-in. */
export const inDir = (root: string, id: string): string => join(resolve(root), '.grimoire', 'reels', `${id}-in`)

const inWriteJson = (file: string, value: unknown): void => {
  writeFileSync(`${file}.part`, `${JSON.stringify(value, null, 1)}\n`)
  renameSync(`${file}.part`, file)
}

export const FACTS_IN_USAGE = 'reel facts in --prototype <dir> [--sigma <hub>] [--review <before.json>] [--root <dir>]'

const IN_FLAGS = ['--prototype', '--sigma', '--review', '--root']

/** `reel facts in …` (argv after `facts in`). Resolves to the exit code. */
export async function factsInMain(argv: readonly string[], { cwd = process.cwd(), env = process.env, log = (line: string) => process.stderr.write(`${line}\n`) }: { cwd?: string; env?: NodeJS.ProcessEnv; log?: (line: string) => void } = {}): Promise<number> {
  const opts: Record<string, string> = {}
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i]!
    const value = argv[i + 1]
    if (!IN_FLAGS.includes(flag) || value === undefined || value.startsWith('--') || opts[flag] !== undefined) {
      log(`reel: ${!IN_FLAGS.includes(flag) ? `${flag} is not an option of facts in` : value === undefined || value.startsWith('--') ? `${flag} needs a value` : `${flag} is given twice`}\nusage: ${FACTS_IN_USAGE}`)
      return 2
    }
    opts[flag] = value
  }
  if (!opts['--prototype']) {
    log(`reel: facts in needs --prototype <dir>\nusage: ${FACTS_IN_USAGE}`)
    return 2
  }
  const dir = resolve(cwd, opts['--prototype'])
  if (!(existsSync(dir) && statSync(dir).isDirectory())) {
    log(`reel: --prototype ${opts['--prototype']}: no such folder`)
    return 2
  }
  const inDocs = basename(dirname(dir)) === 'prototypes' && basename(dirname(dirname(dir))) === 'docs'
  const root = resolve(cwd, opts['--root'] ?? (inDocs ? dirname(dirname(dirname(dir))) : '.'))
  const hub = opts['--sigma'] ? resolve(cwd, opts['--sigma']) : null
  if (hub && !(existsSync(hub) && statSync(hub).isDirectory())) {
    log(`reel: --sigma ${opts['--sigma']}: no such folder`)
    return 2
  }
  const review = opts['--review'] ? resolve(cwd, opts['--review']) : null
  if (review && !(existsSync(review) && statSync(review).isFile())) {
    log(`reel: --review ${opts['--review']}: no such file`)
    return 2
  }
  const logFile = join(dir, 'decisions.json')
  if (!existsSync(logFile)) {
    log(`reel: ${dir} holds no decisions.json: it is no prototype folder (run the prototype skill first)`)
    return 2
  }
  const raw = inText(logFile)
  let parsed: unknown = null
  try {
    parsed = JSON.parse(raw ?? '')
  } catch (error) {
    log(`reel: ${logFile} is not a decision log: ${(error as Error).message}`)
    return 2
  }
  const decisions = decisionsOf(parsed)
  if (typeof decisions === 'string') {
    log(`reel: ${logFile} is not a decision log: ${decisions}`)
    return 2
  }
  const prototype = readJsonObject(join(dir, 'prototype.json'))
  const id = inStr(prototype?.prototype) ?? inStr(sigmaObject(parsed)?.prototype) ?? basename(dir)
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(id)) {
    log(`reel: the prototype's id ${JSON.stringify(id)} is no name: it must be letters, digits, ".", "_" and "-"`)
    return 2
  }
  const variantsRaw = sigmaObject(prototype?.variants)
  const a = inVariantOf(variantsRaw ? variantsRaw.a : undefined, 'a', dir)
  const b = variantsRaw && Object.hasOwn(variantsRaw, 'b') ? inVariantOf(variantsRaw.b, 'b', dir) : inVariantOf(existsSync(join(dir, 'b-design.md')) ? undefined : null, 'b', dir)
  const out = inDir(root, id)
  const screensDir = join(out, 'screens')
  rmSync(screensDir, { recursive: true, force: true })
  const refs = sigmaObject(prototype?.sigma)
  // the base reaches `sigma states --since` only as Sigma's recap reads it: never an option, never two words
  const base = sigmaBaseOf(prototype)
  const badBase = base === null ? inStr(prototype?.base) : null
  const screensOf = async (v: InV, variant: InVariant | null): Promise<InScreens | null> => (variant === null || (hub === null && refs === null) ? null : inVariantScreens(v, variant, { hub, refs, root, base, badBase, screensDir, env }))
  const journals = journalFiles(root, env)
  // the drawings both variants share: the spec's change review, given or where change-review.mjs leaves it
  const reviewFile = review ?? join(root, '.grimoire', 'changes', id, 'before.json')
  rmSync(join(out, 'drawings'), { recursive: true, force: true })
  const drawings = existsSync(reviewFile) ? readDrawings(reviewFile, { reelDir: out, root, what: 'the review' }) : []
  // each variant's measured delta, drawn beside them (drawings-in.ts)
  const measured = await measureIn(dir, { root, out, built: { a: a.variant?.built ?? null, b: b.variant === null ? undefined : b.variant.built } })
  const facts = inFacts({
    id,
    dir,
    root,
    prototype,
    decisions,
    variants: { a: a.variant, b: b.variant },
    specRead: { a: a.specRead, b: b.variant === null ? null : b.specRead },
    journals: journals.length,
    basis: billBasis(journals),
    screens: { a: await screensOf('a', a.variant), b: await screensOf('b', b.variant) },
    designed: { a: drawVariantDesign(a.variant ? join(dir, 'a.design') : null, { reelDir: out, dir: 'designed-a' }), b: drawVariantDesign(b.variant ? join(dir, 'b.design') : null, { reelDir: out, dir: 'designed-b' }) },
    sigma: hub,
    review: existsSync(reviewFile) ? shownPath(reviewFile, root) : null,
    drawings,
    measured,
  })
  const measuredReads = [measured.drawn.shared, measured.drawn.a, measured.drawn.b].flatMap((d) => d?.reads ?? [])
  const { skeleton, placed } = inStoryboard(facts, drawingSvgs([...drawings, ...measuredReads]))
  const cards = inCards(facts, skeleton, placed)
  mkdirSync(out, { recursive: true })
  inWriteJson(join(out, 'facts.json'), facts)
  inWriteJson(join(out, 'skeleton.json'), skeleton)
  inWriteJson(join(out, 'cards.json'), cards)
  const scenes = skeleton.chapters.reduce((n, c) => n + c.scenes.length, 0)
  console.log(`reel: wrote facts.json, skeleton.json and cards.json to ${out}: ${facts.items.length} items, ${skeleton.chapters.length} chapters, ${scenes} scenes`)
  for (const m of facts.missing) console.log(`reel: missing: ${m.what}: ${m.why}`)
  for (const i of facts.items.filter((x) => x.kind === 'no-screens' && x.missing)) console.log(`reel: screens: ${i.text}: ${i.missing}`)
  for (const i of facts.items.filter((x) => (x.kind === 'drawing' || x.kind === 'no-drawing') && x.missing)) console.log(`reel: drawings: ${i.text}: ${i.missing}`)
  return 0
}
