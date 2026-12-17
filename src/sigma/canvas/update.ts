// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · `sigma update`: each app's canvas brought to its code, only where it changed
// ════════════════════════════════════════════════════════════════════════════
//
//  `sigma init` captures an app whole, once. Every change of the code after it is an update (spec
//  2026-12-12-sigma-atomic-update D2): it starts from what the canvas stands for, and touches only what
//  the code changed since. Per app, on main with a clean tree, under the gate's lock:
//  1. The trees the canvas was drawn from are read from the design folder, where git keeps them
//     (trees.ts): any machine can update a canvas, with no capture folder. A canvas written before they
//     were kept gets them first, from a capture folder that still holds those very trees.
//  2. The change is every file that differs since the commit the canvas stands for (`canvasCommitOf`),
//     and the states it reaches are selected as the gate selects a PR's (gate/against.ts), less those
//     whose code shows nothing of it (reach-names.ts): new states are captured, and those the code no
//     longer declares leave.
//  3. Those states alone are captured, on the platform the canvas is drawn from. An update never
//     captures an app whole (full.ts): a changed file nothing ties to a state (a Babel config, say)
//     stops it, named, until `--accept` says it changes no drawing; so does a change every story shows.
//     Past those, only a person can ask for the app whole, with `sigma init --full`.
//     A file where only the app's version changed is noted, and stops nothing.
//  4. The canvas is drawn again (rewrite.ts): a state whose tree did not change keeps its drawing to the
//     byte; one whose colour, text, image or place changed is corrected with no model, and checked
//     (atomic.ts); only what is left goes to the model pass, with its brief and its screenshot.
//  5. `sigma.json` records the commit the canvas stands for now (`upTo`), changed or not, and the
//     pictures the capture took are deleted, but the screenshots the briefs name.
//  A capture that stops is resumed once, then by the next update. Committing the design folder is the
//  session's; `sigma baseline --refresh` does it after a merge, for an app that has a baseline.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, copyFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { runHubBuild } from '../build.ts'
import { failedStates } from '../capture/manifest.ts'
import { selectAgainstBaseline, selectionNotes } from '../gate/against.ts'
import { lockBlockedMessage, takeGateLock } from '../gate/lock.ts'
import { changesSince, repoState, textAt } from '../gate/repo.ts'
import { codeVersionOf, endCapture, markCapture, resetForSelection, resumes } from '../gate/resume.ts'
import { sigmaCommand, whyEvery } from '../full.ts'
import { hubApp, readHub, type Hub, type HubApp } from '../hub.ts'
import { someFiles, type RecaptureSelection } from '../reach.ts'
import { captureSelection, recaptureRecordFile, restampCapture, untaken } from '../recapture.ts'
import { byCodePoint } from '../types.ts'
import type { ArtboardDrawer } from './artboard-compare.ts'
import { dropPictures, keptPicturesOf } from './brief.ts'
import type { CdnFetch } from './cdn.ts'
import { canvasCommitOf, designDirOf, readCanvasRecord, type CanvasRecord } from './record.ts'
import { canvasChanges, rewriteCanvas, rewriteLine, type CanvasRewrite } from './rewrite.ts'
import { marksFirstRead } from './tree-hash.ts'
import { keptCapture, keptIndexIn } from './trees.ts'

/** The states an update captures: again, or for the first time; those that leave; those the change reaches and cannot show. */
type UpdateStates = { captured: string[]; added: string[]; gone: string[]; unseen: string[] }

/** What an update did for one app, or would do. */
export type UpdatedApp =
  | { name: string; skipped: string }
  | { name: string; failed: string }
  /** The canvas stands for the app's code already. */
  | { name: string; current: string }
  /** Files that may change what renders and that no state is tied to: nothing was captured. */
  | { name: string; stopped: string[]; from: string; to: string }
  /** Every story of the canvas shows the change, made in the files `every` names: nothing was captured. */
  | { name: string; every: string[]; from: string; to: string }
  | ({ name: string; planned: true; from: string; to: string; keepsTrees?: true } & UpdateStates)
  | ({ name: string; from: string; to: string; canvas: Exclude<CanvasRewrite, { skipped: string }> } & UpdateStates)

export type UpdateReport = {
  /** `done`: every app updated, current, skipped or stopped; `blocked` by the lock; `failed` by a capture or the writer. */
  status: 'done' | 'blocked' | 'failed'
  message: string
  apps: UpdatedApp[]
  notes: string[]
}

export type UpdateOptions = {
  hub: string
  app: string | null
  dryRun: boolean
  resume: boolean
  /** Changed files said to change no drawing, relative to the app. */
  accept: readonly string[]
  lockWait: number
  lockDir: string
  pid: number
  /** Runs `sigma capture` with these arguments; its exit code. */
  capture: (args: string[]) => Promise<number>
  now: () => Date
  log: (line: string) => void
  fetch?: CdnFetch
  /** The browser each changed drawing is corrected in (atomic.ts); none: each is left to draw. */
  drawer?: () => ArtboardDrawer
  isAlive?: (pid: number) => boolean
  sleep?: (ms: number) => Promise<void>
  /** How long the canvas rewrite waits for another run's hold on the app's design folder, in ms. */
  folderWait?: number
}

/** The fields that say an app's version, by the file that holds them. */
const VERSION_FIELDS: Record<string, readonly (readonly string[])[]> = {
  'package.json': [['version']],
  'package-lock.json': [['version'], ['packages', '', 'version']],
  'app.json': [['version'], ['expo', 'version'], ['expo', 'runtimeVersion'], ['expo', 'ios', 'buildNumber'], ['expo', 'android', 'versionCode']],
}

/** Whether two texts of a file differ only by the app's version: a release's bump, which no import reads. */
export function onlyVersionChanged(file: string, was: string | null, is: string | null): boolean {
  const fields = VERSION_FIELDS[path.posix.basename(file)]
  if (fields === undefined || was === null || is === null) return false
  const without = (text: string): string => {
    const value = JSON.parse(text) as Record<string, unknown>
    for (const field of fields) {
      let at: unknown = value
      for (const key of field.slice(0, -1)) at = typeof at === 'object' && at !== null ? (at as Record<string, unknown>)[key] : undefined
      if (typeof at === 'object' && at !== null) delete (at as Record<string, unknown>)[field[field.length - 1] as string]
    }
    return JSON.stringify(value)
  }
  try {
    return without(was) === without(is)
  } catch {
    return false
  }
}

/** Why an app cannot be updated, else its canvas's record and its HEAD commit. */
function updateBlock(app: HubApp, design: string): { skipped: string } | { record: CanvasRecord; head: string } {
  if (app.captureConfig === null) return { skipped: 'it has no capture config in the sigma block: nothing captures it' }
  const record = readCanvasRecord(design, app.name)
  if (record === null) return { skipped: 'no canvas yet: run sigma init' }
  if (record.version !== 1) return { skipped: `its sigma.json is version ${record.version}, not one this Sigma writes: run sigma init` }
  const repo = repoState(app.root)
  if (repo.branch !== 'main') return { skipped: `its repo is on ${repo.branch ?? `a detached HEAD (${repo.commit.slice(0, 7)})`}, not main: the canvas is main's. Check out main, then run sigma update; for work in progress, sigma recapture` }
  if (repo.dirty.length > 0) return { skipped: "its repo has uncommitted changes: the canvas is main's committed code, so commit them or set them aside first; for work in progress, sigma recapture" }
  return { record, head: repo.commit }
}

const updateFetch = (options: UpdateOptions): CdnFetch => options.fetch ?? ((url, init) => fetch(url, init))

const folderWaitOf = (options: UpdateOptions): { wait?: number } => (options.folderWait === undefined ? {} : { wait: options.folderWait })

/**
 * Gives a canvas written before Sigma kept its trees the trees it was drawn from, out of the app's
 * capture folder, when it still holds them: why it cannot, or null once they are kept. A dry run writes nothing.
 */
async function keepTrees(app: HubApp, design: string, options: UpdateOptions): Promise<string | null> {
  const again = `It needs sigma init --app ${app.name} --full once, a full capture only a person can ask for: it keeps every drawing whose tree did not change, and every update after it starts from there`
  let held: CanvasRewrite
  try {
    held = (await canvasChanges(app, design, { fetch: updateFetch(options), write: false })).rewrite
  } catch {
    return `its canvas was written before Sigma kept the trees beside it, and its capture folder holds none. ${again}`
  }
  if ('skipped' in held) return held.skipped
  if (held.changed.length > 0) return `its canvas was written before Sigma kept the trees beside it, and its capture folder holds other trees for ${someFiles(held.changed)}. ${again}`
  if (!options.dryRun) {
    const kept = await rewriteCanvas(app, design, { fetch: updateFetch(options), ...folderWaitOf(options) })
    if ('skipped' in kept) return kept.skipped
    options.log(`${app.name}: the trees its canvas was drawn from are kept beside it now`)
  }
  return null
}

/** Copies what a web app's kept pages drew (their CDN images, their fonts) beside its trees, where the capture folder lacks it. */
function bringAssets(from: string, captureDir: string): void {
  for (const folder of ['assets', 'fonts']) {
    if (!existsSync(path.join(from, folder))) continue
    mkdirSync(path.join(captureDir, folder), { recursive: true })
    for (const name of readdirSync(path.join(from, folder))) if (!existsSync(path.join(captureDir, folder, name))) copyFileSync(path.join(from, folder, name), path.join(captureDir, folder, name))
  }
}

/** Updates one app: what the code changed since its canvas is captured, and its canvas drawn again there. */
async function updateApp(app: HubApp, hub: Hub, checked: { record: CanvasRecord; head: string }, options: UpdateOptions, notes: string[]): Promise<UpdatedApp> {
  const { log } = options
  const { record, head: to } = checked
  const dir = designDirOf(hub.design, app.name)
  const keepsTrees = keptIndexIn(dir) === null
  if (keepsTrees) {
    const why = await keepTrees(app, hub.design, options)
    if (why !== null) return { name: app.name, skipped: why }
  }
  const at = canvasCommitOf(record)
  if (at === to && !keepsTrees) return { name: app.name, current: to }
  // The commit the canvas stands for may be a branch's, gone since: the one it was written from is main's.
  const from = [at, record.commit].find((commit) => changesSince(app.root, commit) !== null)
  if (from === undefined) return { name: app.name, skipped: `git holds no commit ${at.slice(0, 7)}, which its canvas stands for: run git fetch in ${app.root}, or sigma init` }

  const base = mkdtempSync(path.join(tmpdir(), 'sigma-update-'))
  try {
    // What the canvas stands for, as a capture folder: the kept trees, or, in the dry run that would keep them first, the capture's own.
    const manifest = keptCapture(dir, base, from, app.captureDir)
    if (manifest === null) return { name: app.name, planned: true, from, to, keepsTrees: true, captured: [], added: [], gone: [], unseen: [] }
    const against = await selectAgainstBaseline(app, hub.hub, { dir: base, commit: from, manifest }, { byName: true })
    if (against.selection === null) return { name: app.name, skipped: `git cannot compare ${app.name} with ${from.slice(0, 7)}, which its canvas stands for` }
    const accepted = new Set(options.accept)
    const unaccounted = (against.mode === 'undecided' ? against.unaccounted : []).filter((file) => !accepted.has(file))
    const versions = unaccounted.filter((file) => onlyVersionChanged(file, textAt(app.root, from, file), existsSync(path.join(app.root, file)) ? readFileSync(path.join(app.root, file), 'utf8') : null))
    if (versions.length > 0) notes.push(`${app.name}: only the app's version changed in ${someFiles(versions)}: no state is captured for it. One that shows the version keeps the old one until its own code changes, or sigma init --only <state>`)
    const stopped = unaccounted.filter((file) => !versions.includes(file))
    if (stopped.length > 0) return { name: app.name, stopped, from, to }

    // A state of the canvas no file is tied to any more, and the code no longer declares, leaves too.
    const declared = new Set(against.declared.map((state) => state.id))
    const orphans = against.selection.unmapped.filter((id) => !declared.has(id))
    const selection: RecaptureSelection = {
      ...against.selection,
      gone: [...against.selection.gone, ...orphans.map((id) => ({ id, platforms: [record.platform], via: [] }))].sort((a, b) => byCodePoint(a.id, b.id)),
      unmapped: against.selection.unmapped.filter((id) => declared.has(id)),
    }
    const every = whyEvery(selection, manifest, hub.preview.max)
    if (every?.kind === 'every') return { name: app.name, every: every.via, from, to }
    const states: UpdateStates = {
      captured: selection.states.filter((state) => state.added !== true).map((state) => state.id),
      added: selection.states.filter((state) => state.added === true).map((state) => state.id),
      gone: selection.gone.map((state) => state.id),
      unseen: selection.unseen ?? [],
    }
    if (options.dryRun) return { name: app.name, planned: true, from, to, ...states }

    const version = await codeVersionOf(app, hub.hub)
    const resume = options.resume || resumes(app, version.versionKey)
    log(`${app.name}: from ${from.slice(0, 7)} to ${to.slice(0, 7)}: ${selection.states.length === 0 ? 'nothing to capture' : `${selection.states.length} ${selection.states.length === 1 ? 'state' : 'states'} to capture`}`)
    // main's canvas, not a PR's board: no record of before and after, no other PRs.
    rmSync(recaptureRecordFile(app.captureDir), { force: true })
    rmSync(path.join(app.captureDir, 'others.json'), { force: true })
    const taken = resetForSelection(app, base, selection, version.versionKey, resume)
    bringAssets(base, app.captureDir)
    if (taken > 0) log(`${app.name}: resuming the capture of this code that stopped: ${taken} of its states already taken`)
    markCapture(app, version.versionKey, options.now().toISOString())
    const done = await captureSelection({ hub: hub.hub, app, selection, capture: options.capture, log, resume })
    if (done.exit !== 0) return { name: app.name, failed: `${app.name}: the capture failed (exit ${done.exit}): its canvas still stands for ${from.slice(0, 7)}. Run sigma update again: it goes on from the states it took` }
    endCapture(app)
    if (done.after.commit !== to) restampCapture(app.captureDir, version)

    notes.push(...selectionNotes(app.name, { ...selection, uncaptured: [] }, { who: 'main', code: "main's code", board: 'the canvas', kept: 'their drawing', on: 'it' }))
    if (selection.uncaptured.length > 0) notes.push(`${app.name}: main reaches ${someFiles(selection.uncaptured.map((state) => state.id))}, which the canvas never drew: to add ${selection.uncaptured.length === 1 ? 'it' : 'them'}, sigma init --only ${selection.uncaptured.map((state) => state.id).join(',')}`)
    const missed = untaken(selection, done.after).map((state) => state.id)
    if (missed.length > 0) notes.push(`${app.name}: the capture did not find ${missed.join(', ')}, which main changed: off the canvas until a capture finds ${missed.length === 1 ? 'it' : 'them'} (sigma init --only ${missed.join(',')})`)
    const failed = failedStates(done.after, new Set(selection.states.flatMap((state) => state.platforms.map((platform) => `${platform}/${state.id}`))))
    for (const state of failed) notes.push(`${app.name}: ${state.key} ended failed (${state.why}): the canvas notes it in place of its drawing. Take it again with sigma init --only ${state.key.slice(state.key.indexOf('/') + 1)}`)

    const hashesOf = (from: CanvasRecord | null): Map<string, string> => new Map((from?.states ?? []).map((state) => [state.id, state.treeHash]))
    const hashed = hashesOf(readCanvasRecord(hub.design, app.name))
    const canvas = await rewriteCanvas(app, hub.design, { fetch: updateFetch(options), upTo: to, settle: true, ...folderWaitOf(options), ...(options.drawer === undefined ? {} : { drawer: options.drawer }) })
    if ('skipped' in canvas) return { name: app.name, failed: `${app.name}: its canvas was not written: ${canvas.skipped}` }
    const marked = [...hashesOf(readCanvasRecord(hub.design, app.name))].filter(([id, hash]) => marksFirstRead(hashed.get(id) ?? null, hash)).map(([id]) => id)
    if (marked.length > 0) notes.push(`${app.name}: the colours and the outline of the icons of ${someFiles(marked)} were read for the first time: a change of an icon made since ${from.slice(0, 7)} does not show there. Look at ${marked.length === 1 ? 'it' : 'them'} if this change touched an icon`)
    dropPictures(app.captureDir, new Set(keptPicturesOf(app.captureDir)))
    await runHubBuild({ hub: hub.hub, only: [app.name], log })
    return { name: app.name, from, to, canvas, ...states }
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
}

/** Brings each app's canvas (or the one `app` names) to its code on main, capturing and drawing only what changed. */
export async function runUpdate(options: UpdateOptions): Promise<UpdateReport> {
  const hub = readHub(options.hub)
  const apps = options.app === null ? hub.apps : [hubApp(hub, options.app)]
  const entries: UpdatedApp[] = []
  const notes: string[] = []
  const one = async (app: HubApp): Promise<UpdatedApp> => {
    const checked = updateBlock(app, hub.design)
    if ('skipped' in checked) return { name: app.name, skipped: checked.skipped }
    try {
      return await updateApp(app, hub, checked, options, notes)
    } catch (error) {
      return { name: app.name, failed: `${app.name}: ${error instanceof Error ? error.message : String(error)}` }
    }
  }
  if (options.dryRun) {
    for (const app of apps) entries.push(await one(app))
    return { status: 'done', message: '', apps: entries, notes }
  }
  const lock = await takeGateLock({
    dir: options.lockDir,
    waitSeconds: options.lockWait,
    owner: { pid: options.pid, hub: hub.hub, since: options.now().toISOString() },
    log: options.log,
    ...(options.isAlive === undefined ? {} : { isAlive: options.isAlive }),
    ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
  })
  if (!lock.taken) return { status: 'blocked', message: lockBlockedMessage(options.lockDir, lock.holder), apps: [], notes }
  try {
    for (const app of apps) {
      const entry = await one(app)
      entries.push(entry)
      if ('failed' in entry) return { status: 'failed', message: entry.failed, apps: entries, notes }
    }
  } finally {
    lock.release()
  }
  return { status: 'done', message: '', apps: entries, notes }
}

/** What `sigma update` prints: per app, what it captured, what it corrected, and what is left to draw. `hub`: for the command a stop names. */
export function formatUpdate(report: UpdateReport, hub: string): string {
  const whole = (app: string): string => `only a person can ask for a full capture: ${sigmaCommand(['init', '--hub', hub, '--app', app, '--full'])}`
  const counted = (n: number, what: string): string[] => (n === 0 ? [] : [`${n} ${what}`])
  const statesLine = (app: UpdateStates, again: string): string => {
    const parts = [...counted(app.captured.length, again), ...counted(app.added.length, 'new'), ...counted(app.gone.length, 'gone')]
    return `${parts.length === 0 ? 'no state shows the change' : parts.join(', ')}${app.unseen.length === 0 ? '' : ` (${app.unseen.length} more reach it and do not show it)`}`
  }
  return report.apps
    .flatMap((app): string[] => {
      if ('skipped' in app) return [`${app.name}: skipped: ${app.skipped}`]
      if ('failed' in app) return [app.failed]
      if ('current' in app) return [`${app.name}: its canvas stands for main's ${app.current.slice(0, 7)} already: nothing to update`]
      if ('stopped' in app) return [`${app.name}: stopped before capturing: main changed ${app.stopped.join(', ')} since ${app.from.slice(0, 7)}, which no state is tied to and which may change what renders. Read ${app.stopped.length === 1 ? 'it' : 'them'}: if no drawing changes, run again with --accept ${app.stopped.join(',')}; else ${whole(app.name)}`]
      if ('every' in app) return [`${app.name}: stopped before capturing: every story shows what main changed since ${app.from.slice(0, 7)}${app.every.length === 0 ? '' : `, through ${app.every.join(', ')}`}: ${whole(app.name)}`]
      const span = `${app.from.slice(0, 7)} to ${app.to.slice(0, 7)}`
      if ('planned' in app) return [app.keepsTrees === true ? `${app.name}: would keep the trees its canvas was drawn from beside it, then update it from ${span}` : `${app.name}: would update from ${span}: ${statesLine(app, 'to capture again')}`, ...([['again', app.captured], ['new', app.added], ['gone', app.gone]] as const).flatMap(([what, ids]) => (ids.length === 0 ? [] : [`  ${what}: ${ids.join(', ')}`]))]
      return [`${app.name}: updated from ${span}: ${statesLine(app, 'captured again')}`, `${app.name}: canvas: ${app.canvas.changed.length === 0 ? 'no drawing changed' : `changed: ${app.canvas.changed.join(', ')}`}; ${rewriteLine(app.canvas)}`]
    })
    .map((line) => `${line}\n`)
    .join('')
}
