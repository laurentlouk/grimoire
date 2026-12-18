// ════════════════════════════════════════════════════════════════════════════
//  sigma · gate · main's baseline brought up to main's HEAD, capturing only what main changed
// ════════════════════════════════════════════════════════════════════════════
//
//  `sigma baseline --refresh` (spec D12). A merge moves main past its baseline. Rather than capture
//  main whole again, the refresh starts from the baseline and does what the gate does for a PR:
//  1. Each app must have a baseline, and its repo must be on the ref (main) with a clean tree; an
//     app whose baseline is already at the ref's commit is current, and nothing runs for it.
//  2. The machine's gate lock (lock.ts): the refresh captures on the gate's devices and browser.
//     Once it holds the lock, each app is read again: a refresh that ran meanwhile may have
//     recorded its baseline at the ref's HEAD already. A failure stops the run, naming every app.
//     An app still on the ref once read again then loses the pictures of every feature but the
//     ref's (capture/pictures.ts), and the report names them: a feature branch's are another's,
//     merged or not, and nobody asks GitHub. An app skipped then keeps its pictures.
//  3. Per app, what the ref's code changed since the baseline is read as the gate reads a
//     PR's change (against.ts), and the capture folder reset to the baseline to capture its first step
//     alone (steps.ts; spec 2026-12-17-sigma-own-first, D5): the changed files' own states. Those at risk
//     keep the capture they had, and the baseline marks each with the commit that is of (baseline.ts,
//     not-checked.json). `--check` names states to take again, marked or not, at any time. Files
//     added, deleted and renamed included, new states captured as new, gone ones dropped. When
//     nothing is reached, nothing is
//     captured: the board's states are stamped with the code version a capture of the ref's HEAD
//     would record (capture/git.ts), so the board is the HEAD's. The refresh never captures every
//     story by itself (full.ts; owner, 2026-12-17): when reach cannot decide (a changed package.json, a
//     Babel config), the own states are every story or git cannot compare, the app is skipped, its
//     baseline left where it is, with what to do. `--full`, which only a person asks for, captures it
//     whole, its baseline already at the ref's HEAD or not. A state
//     the change reaches that the capture does not find is left off the board, with a note; so is a
//     state the baseline never captured, and one no file is tied to keeps its capture, with a note
//     (against.ts, selectionNotes). A capture of this code that stopped is resumed, and one that
//     stops is resumed once (resume.ts). A state it captured that ends failed is recorded failed,
//     with no tree, and noted: the next gate has no before for it, and the canvas notes it in place
//     of its artboard (canvas/screens.ts).
//  4. The board is built (without a recapture's record or other PRs: it is main's) and recorded as the
//     baseline (baseline.ts), which refuses it unless it is the ref's HEAD, clean.
//  5. The safety net of "commit the canvas?" (spec D6), for each app refreshed or already current:
//     its canvas (`sigma/design/<app>/`, once `sigma init` wrote it) is drawn again from main's
//     baseline, by tree hash (canvas/rewrite.ts): what main changed is rewritten, and a PR committed
//     with a yes and then closed unmerged is drawn back to main. Last, one local hub commit when anything under the design
//     folder changed, naming each app's commit and the ref (canvas/commit.ts); none when nothing did.
//     While the baseline marks a state, the canvas keeps standing for the commit it did: `sigma update`
//     still finds what it does not show yet.
//  What the refresh never sees: a change outside the app's code, such as the hub's capture config or
//  quarantine file, or a file of its repo outside the app's root (the capture's code version leaves
//  it out too). After one, main needs a full capture: `--refresh --full`, on the owner's word.

import { readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { runHubBuild } from '../build.ts'
import type { ArtboardDrawer } from '../canvas/artboard-compare.ts'
import type { CdnFetch } from '../canvas/cdn.ts'
import { commitCanvas, type DrawnApp, type HubCommit } from '../canvas/commit.ts'
import { designDirOf, readCanvasRecord } from '../canvas/record.ts'
import { canvasChanges, takeDesignFolder, type CanvasRewrite } from '../canvas/rewrite.ts'
import { sameTreeHash } from '../canvas/tree-hash.ts'
import { failedStates } from '../capture/manifest.ts'
import { clearOtherPictures } from '../capture/pictures.ts'
import { fullStop } from '../full.ts'
import { hubApp, readHub, type Hub, type HubApp } from '../hub.ts'
import { someFiles, type RecaptureSelection, type SelectedState } from '../reach.ts'
import { PLATFORMS, byCodePoint, type Manifest } from '../types.ts'
import { baselineOn, captureResumingOnce, captureSelection, catalogFontsOf, looksOf, recaptureRecordFile, restampCapture, untaken, ownPlatformArgs } from '../recapture.ts'
import { selectAgainstBaseline, selectionNotes, whyFull, type AgainstBaseline } from './against.ts'
import { readBaseline, readNotChecked, recordBaseline, stateKey, type NotChecked } from './baseline.ts'
import { lockBlockedMessage, takeGateLock } from './lock.ts'
import { repoState } from './repo.ts'
import { codeVersionOf, endCapture, markCapture, prepareWholeCapture, resetForSelection, resumes } from './resume.ts'
import { atRisk, clearChoice, planSteps, type PlannedSteps } from './steps.ts'

/** An app whose baseline was refreshed from `from` to `to`: captured again where the change reaches (those states, and the gone ones dropped), or whole, with --full. */
export type RefreshedApp = { name: string; refreshed: string; from: string; to: string } & ({ mode: 'recapture'; captured: string[]; gone: string[] } | { mode: 'whole' })

export type RefreshReport = {
  /** `done` once every app was refreshed, found current or skipped (with why); `blocked` by the lock; `failed` by a capture or the recording. */
  status: 'done' | 'blocked' | 'failed'
  message: string
  /** `current`: the baseline, already at the ref's HEAD `commit`. `failed`: why its refresh failed; each app after it is skipped, the run having stopped. */
  apps: (RefreshedApp | { name: string; current: string; commit: string } | { name: string; skipped: string } | { name: string; failed: string })[]
  /** That an app was captured whole, as --full asked; why the pictures' cleanup deleted nothing. */
  notes: string[]
  /** Each app refreshed or current whose canvas `sigma init` wrote: what drawing it again from the ref did. */
  canvas: ({ name: string } & CanvasRewrite)[]
  /** Each app whose other features' pictures were deleted: those features. */
  pictures: { name: string; deleted: string[] }[]
  /** The hub commit of the canvas, or why none was made; null when nothing under the design folder changed. */
  commit: HubCommit | null
}

export type RefreshOptions = {
  hub: string
  app: string | null
  ref: string
  lockWait: number
  lockDir: string
  pid: number
  /** Runs `sigma capture` with these arguments; its exit code. */
  capture: (args: string[]) => Promise<number>
  now: () => Date
  log: (line: string) => void
  isAlive?: (pid: number) => boolean
  sleep?: (ms: number) => Promise<void>
  /** Reads the asset CDN's images the baseline's tree hashes cover; Node's own by default. */
  fetch?: CdnFetch
  /** How long the canvas rewrite waits for another run's hold on an app's design folder, in ms (canvas/rewrite.ts). */
  folderWait?: number
  /** The browser each drawing main changed is corrected in (canvas/atomic.ts); none: each is left to draw. */
  drawer?: () => ArtboardDrawer
  /** Changed files no state reaches, read and found to draw nothing: they stop nothing (against.ts). */
  accept?: readonly string[]
  /** Every story of each app captured: a person asked for it, in those words (full.ts). */
  full?: boolean
  /** States of the baselines to take again with the changed code's own, by id. */
  check?: readonly string[]
}

type Baseline = NonNullable<ReturnType<typeof readBaseline>>

const NO_STORIES: Manifest = { version: 1, commit: '', treeHash: '', dirty: false, platforms: {}, stories: [] }

/**
 * The notes on the states a refresh captured that ended failed (after the capture's end-of-run
 * retry): the baseline records each with no tree, so a gate has no before for it, and the canvas
 * draws a note in place of its artboard (canvas/screens.ts).
 */
const endedFailed = (app: string, manifest: Manifest, keys?: ReadonlySet<string>): string[] =>
  failedStates(manifest, keys).map((state) => `${app}: ${state.key} ended failed (${state.why}): the baseline records it failed, with no tree. A PR that reaches it has no before to compare with, and the canvas draws a note saying why, not an artboard.`)

/** Why an app cannot be refreshed, else its baseline and the ref's HEAD commit. */
function checkApp(app: HubApp, out: string, hubDir: string, ref: string): { skipped: string } | { baseline: Baseline; head: string } {
  if (app.captureConfig === null) return { skipped: 'it has no capture config in the sigma block: nothing captures it' }
  const baseline = baselineOn(readBaseline(out, app.name), app)
  if (baseline === null) return { skipped: `no baseline to refresh. The first one needs a full capture of ${ref}, and only a person can ask for it: sigma capture --full, sigma build, then sigma baseline --hub ${hubDir}` }
  const repo = repoState(app.root)
  if (repo.branch !== ref) return { skipped: `its repo is on ${repo.branch ?? `a detached HEAD (${repo.commit.slice(0, 7)})`}, not ${ref}: check out ${ref}, then refresh` }
  if (repo.dirty.length > 0) return { skipped: `its repo has uncommitted changes: the baseline is ${ref}'s committed code, so commit them or set them aside first` }
  return { baseline, head: repo.commit }
}

/** What the ref changed in an app since its baseline, the states to take again for it (null: every one, with `full`), and what it puts at risk. */
type RefreshPlan = { against: AgainstBaseline; steps: PlannedSteps | null; taking: SelectedState[] }

/** The states of a baseline `--check` names. */
const namedIn = (manifest: Manifest, check: readonly string[] | undefined): string[] => (check ?? []).filter((id) => manifest.stories.some((story) => story.id === id))

/** Plans an app's refresh, and why it stops rather than capture the app whole (null: it goes on, always with `full`). */
async function planRefresh(app: HubApp, baseline: Baseline, hub: Hub, options: RefreshOptions): Promise<RefreshPlan & { stop: string | null }> {
  const commit = baseline.info.commit
  const against = await selectAgainstBaseline(app, hub.hub, { dir: baseline.dir, commit, manifest: baseline.manifest }, { accept: options.accept ?? [], byName: options.full !== true })
  const steps = options.full === true ? null : await planSteps(app, baseline, against, (await codeVersionOf(app, hub.hub)).versionKey)
  const own = steps?.own ?? []
  const dropped = new Set(against.selection?.gone.map((state) => state.id) ?? [])
  const named = namedIn(baseline.manifest, options.check).filter((id) => !dropped.has(id) && !own.some((state) => state.id === id))
  const asked = named.map((id): SelectedState => against.selection?.states.find((state) => state.id === id) ?? { id, platforms: PLATFORMS.filter((platform) => baseline.manifest.stories.some((story) => story.id === id && story.platform === platform)), via: [] })
  const taking = [...own, ...asked].sort((a, b) => byCodePoint(a.id, b.id))
  const why = options.full === true ? null : whyFull(against, taking, { commit, manifest: baseline.manifest }, hub.preview.max)
  if (why === null) return { against, steps, taking, stop: null }
  const command = ['baseline', '--hub', hub.hub, '--app', app.name, ...(options.ref === 'main' ? [] : ['--ref', options.ref]), '--refresh']
  return { against, steps, taking, stop: await fullStop({ app, hub, why, who: options.ref, left: `no capture, and the baseline stays at ${commit.slice(0, 7)}`, again: 'the refresh', command, accepted: options.accept ?? [] }) }
}

/**
 * The states the refreshed baseline marks as not checked (baseline.ts), by `<platform>/<id>`: those it
 * marked and did not take now, and those at risk: they use code whose own states changed. Each with the
 * commit its capture is of.
 */
async function notCheckedNow(app: HubApp, baseline: Baseline, plan: RefreshPlan, after: Manifest, options: RefreshOptions): Promise<{ marks: NotChecked; risk: string[] }> {
  const taken = new Set(plan.taking.flatMap((state) => state.platforms.map((platform) => `${platform}/${state.id}`)))
  const onBoard = new Set(after.stories.map(stateKey))
  const marks: NotChecked = Object.fromEntries(Object.entries(readNotChecked(baseline.dir)).filter(([key]) => onBoard.has(key) && !taken.has(key)))
  if (plan.steps === null) return { marks, risk: [] }
  const { own } = plan.steps
  const added = own.filter((state) => state.added === true).map((state) => state.id)
  const keys = own.filter((state) => state.added !== true).flatMap((state) => state.platforms.map((platform) => `${platform}/${state.id}`))
  const looks = await looksOf(app, { treesDir: app.captureDir, picturesDir: app.captureDir, manifest: after, keys, recorded: () => null, canvas: () => null, fonts: catalogFontsOf(path.join(baseline.dir, 'catalog.json')), fetch: options.fetch ?? ((url, init) => fetch(url, init)) })
  const idsWhere = (is: (was: string | null, now: string | null) => boolean): Set<string> => new Set(keys.filter((key) => is(baseline.hashes[key] ?? null, looks.get(key)?.tree ?? null)).map((key) => key.slice(key.indexOf('/') + 1)))
  const risk = atRisk(
    plan.steps,
    idsWhere((was, now) => (was !== null || now !== null) && !sameTreeHash(was, now)),
    new Set([...added, ...idsWhere((was, now) => was === null && now === null)]),
  ).states.filter((state) => !plan.taking.some((taking) => taking.id === state.id))
  for (const state of risk) for (const platform of state.platforms) if (onBoard.has(`${platform}/${state.id}`)) marks[`${platform}/${state.id}`] ??= baseline.info.commit
  return { marks, risk: risk.map((state) => state.id) }
}

/** Refreshes one app's baseline, as `plan` says; the entry, else why it failed. */
async function refreshApp(app: HubApp, baseline: Baseline, plan: RefreshPlan, to: string, hub: { hub: string; out: string }, options: RefreshOptions, notes: string[]): Promise<RefreshedApp | string> {
  const { ref, capture, log, now } = options
  const from = baseline.info.commit
  const { against } = plan
  let marks: NotChecked = {}
  if (options.full !== true && against.accepted.length > 0) notes.push(`${app.name}: ${ref} changed ${someFiles(against.accepted)} since the baseline at ${from.slice(0, 7)}, which no captured state is known to reach and which --accept says draws nothing: not captured for ${against.accepted.length === 1 ? 'it' : 'them'}`)
  // A capture of this code that stopped here is resumed, not started over (resume.ts).
  const version = await codeVersionOf(app, hub.hub)
  const resume = resumes(app, version.versionKey)
  const at = now().toISOString()
  // main's board, not a PR's: no record of before and after, no other PRs, no list for the AI to pick from.
  rmSync(recaptureRecordFile(app.captureDir), { force: true })
  rmSync(path.join(app.captureDir, 'others.json'), { force: true })
  clearChoice(app.captureDir)
  let entry: RefreshedApp
  if (options.full !== true) {
    if (against.mode !== 'recapture') throw new Error(`${app.name}: the refresh has no selection to capture, and no --full`)
    log(`${app.name}: from the baseline at ${from.slice(0, 7)} to ${ref}'s ${to.slice(0, 7)}: capturing again the own states of what ${ref} changed`)
    const selection: RecaptureSelection = { ...against.selection, states: plan.taking }
    const kept = resetForSelection(app, baseline.dir, selection, version.versionKey, resume)
    if (resume) log(`${app.name}: resuming the capture of this code that stopped: ${kept} of its states already taken`)
    markCapture(app, version.versionKey, at)
    const done = await captureSelection({ hub: hub.hub, app, selection, capture, log, resume })
    if (done.exit !== 0) return `${app.name}: the capture failed (exit ${done.exit}): its baseline stays at ${from.slice(0, 7)}`
    endCapture(app)
    // Nothing captured, so nothing wrote the new code version: the board's states are stamped with it.
    if (done.after.commit !== to) restampCapture(app.captureDir, version)
    notes.push(...selectionNotes(app.name, against.selection, { who: ref, code: `${ref}'s code`, board: 'the baseline', kept: "the baseline's capture", on: 'it' }))
    const missed = new Set(untaken(selection, done.after).map((state) => state.id))
    if (missed.size > 0) notes.push(`${app.name}: the capture did not find ${someFiles([...missed])}, which ${ref} changed since the baseline: left off it until a capture finds it`)
    notes.push(...endedFailed(app.name, done.after, new Set(selection.states.flatMap((state) => state.platforms.map((platform) => `${platform}/${state.id}`)))))
    if (plan.steps?.note !== null && plan.steps?.note !== undefined) notes.push(plan.steps.note)
    const held = await notCheckedNow(app, baseline, plan, done.after, options)
    marks = held.marks
    if (held.risk.length > 0) notes.push(`${app.name}: ${held.risk.length} ${held.risk.length === 1 ? 'state uses' : 'states use'} what ${ref} changed and ${held.risk.length === 1 ? 'was' : 'were'} not captured again: ${someFiles(held.risk)}. The baseline marks ${held.risk.length === 1 ? 'it' : 'them'} as not checked since ${from.slice(0, 7)}. To take some: sigma baseline --refresh --check <state>[,<state>…]`)
    entry = {
      name: app.name,
      refreshed: baseline.dir,
      from,
      to,
      mode: 'recapture',
      captured: selection.states.map((state) => state.id).filter((id) => !missed.has(id)),
      gone: against.selection.gone.map((state) => state.id),
    }
  } else {
    notes.push(`${app.name}: captured whole, as --full asked`)
    log(`${app.name}: capturing it whole${resume ? ', resuming the capture of this code that stopped' : ''}`)
    prepareWholeCapture(app, version.versionKey, resume)
    markCapture(app, version.versionKey, at)
    const exit = await captureResumingOnce({ capture, args: ['capture', '--hub', hub.hub, '--app', app.root, '--config', app.captureConfig ?? '', '--full', ...ownPlatformArgs(app)], resume, log, name: app.name })
    if (exit !== 0) return `${app.name}: the capture failed (exit ${exit}): its baseline stays at ${from.slice(0, 7)}`
    endCapture(app)
    notes.push(...endedFailed(app.name, JSON.parse(readFileSync(path.join(app.captureDir, 'manifest.json'), 'utf8')) as Manifest))
    entry = { name: app.name, refreshed: baseline.dir, from, to, mode: 'whole' }
  }
  await runHubBuild({ hub: hub.hub, only: [app.name], log })
  const recorded = await recordBaseline(app, hub.out, ref, at, hub.hub, options.fetch ?? ((url, init) => fetch(url, init)), marks)
  return 'skipped' in recorded ? `${app.name}: the refreshed board was not recorded: ${recorded.skipped}` : entry
}

/**
 * Deletes the pictures in the app's capture folder of every feature but the ref's (capture/pictures.ts),
 * and reports them: before a capture would, which deletes them as it starts, saying nothing.
 */
function clearPictures(app: HubApp, report: Pick<RefreshReport, 'pictures' | 'notes'>): void {
  const pictures = clearOtherPictures(app.root, app.captureDir)
  if (pictures.deleted.length > 0) report.pictures.push({ name: app.name, deleted: pictures.deleted })
  report.notes.push(...pictures.notes.map((note) => `${app.name}: ${note}`))
}

/** Draws each app's canvas again from its baseline at the ref, and commits the canvas once. */
async function settleCanvas(hub: { hub: string; design: string; out: string }, apps: { app: HubApp; baseline: string; commit: string }[], options: RefreshOptions, report: Pick<RefreshReport, 'canvas' | 'commit'>): Promise<void> {
  const drawn: DrawnApp[] = []
  // Each app's design folder is held from its rewrite through the commit (canvas/rewrite.ts step 5).
  const releases: (() => void)[] = []
  try {
    for (const { app, baseline, commit } of apps) {
      if (readCanvasRecord(hub.design, app.name) !== null) {
        let rewrite: CanvasRewrite
        try {
          releases.push(takeDesignFolder(hub.design, app.name, options.folderWait === undefined ? {} : { wait: options.folderWait }))
          // main's baseline is a capture folder of main's HEAD: its manifest, journal and trees.
          rewrite = (await canvasChanges({ ...app, captureDir: baseline }, hub.design, { fetch: options.fetch ?? ((url, init) => fetch(url, init)), held: true, picturesIn: app.captureDir, ...(Object.keys(readNotChecked(baseline)).length === 0 ? { upTo: commit } : {}), ...(options.drawer === undefined ? {} : { drawer: options.drawer }) })).rewrite
        } catch (error) {
          rewrite = { skipped: `its canvas could not be drawn again: ${error instanceof Error ? error.message : String(error)}` }
        }
        report.canvas.push({ name: app.name, ...rewrite })
        if (!('skipped' in rewrite)) drawn.push({ name: app.name, dir: designDirOf(hub.design, app.name), commit })
      }
    }
    const changed = report.canvas.some((entry) => !('skipped' in entry) && entry.written.length + entry.removed.length > 0)
    report.commit = commitCanvas(hub.hub, drawn, options.ref, changed)
  } finally {
    for (const release of releases.reverse()) release()
  }
}

/** Brings each app's baseline (or the one `app` names) up to the ref's HEAD, capturing again only what the ref changed since it; then the canvas and the pictures. */
export async function runBaselineRefresh(options: RefreshOptions): Promise<RefreshReport> {
  const { ref, now, log } = options
  const hub = readHub(options.hub)
  const apps = options.app === null ? hub.apps : [hubApp(hub, options.app)]
  const entries: RefreshReport['apps'] = []
  const work: { at: number; app: HubApp }[] = []
  // The app's entry when it needs no refresh (skipped, or already current), else its baseline and the ref's HEAD.
  const triage = (app: HubApp): { entry: RefreshReport['apps'][number] } | { baseline: Baseline; head: string } => {
    const checked = checkApp(app, hub.out, hub.hub, ref)
    if ('skipped' in checked) return { entry: { name: app.name, skipped: checked.skipped } }
    if (checked.baseline.info.commit === checked.head && options.full !== true && namedIn(checked.baseline.manifest, options.check).length === 0) return { entry: { name: app.name, current: checked.baseline.dir, commit: checked.head } }
    return checked
  }
  for (const app of apps) {
    const triaged = triage(app)
    if ('entry' in triaged) entries.push(triaged.entry)
    else {
      work.push({ at: entries.length, app })
      entries.push({ name: app.name, skipped: 'not refreshed: the run stopped before it' })
    }
  }
  const notes: string[] = []
  for (const id of new Set(options.check ?? [])) if (!apps.some((app) => namedIn(readBaseline(hub.out, app.name)?.manifest ?? NO_STORIES, [id]).length > 0)) notes.push(`--check ${id}: no app's baseline holds it`)
  const settled: Pick<RefreshReport, 'canvas' | 'pictures' | 'notes' | 'commit'> = { canvas: [], pictures: [], notes, commit: null }
  const end = (status: RefreshReport['status'], message: string, reported: RefreshReport['apps']): RefreshReport => ({ status, message, apps: reported, ...settled })
  // Every app skipped: nothing to refresh, draw or clean.
  if (work.length === 0 && entries.every((entry) => 'skipped' in entry)) return end('done', '', entries)
  const lock = await takeGateLock({
    dir: options.lockDir,
    waitSeconds: options.lockWait,
    owner: { pid: options.pid, hub: hub.hub, since: now().toISOString() },
    log,
    ...(options.isAlive === undefined ? {} : { isAlive: options.isAlive }),
    ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
  })
  if (!lock.taken) return end('blocked', lockBlockedMessage(options.lockDir, lock.holder), [])
  try {
    // An app current before the wait loses every other feature's pictures only if, read again under
    // the lock, it is still on the ref: its repo may have left it while this run waited.
    apps.forEach((app, at) => {
      const entry = entries[at]
      if (entry === undefined || !('current' in entry)) return
      const again = triage(app)
      if ('entry' in again && 'current' in again.entry) clearPictures(app, settled)
    })
    for (const { at, app } of work) {
      // Read again under the lock: another refresh may have recorded the baseline while this one waited.
      const triaged = triage(app)
      if ('entry' in triaged) {
        entries[at] = triaged.entry
        if ('current' in triaged.entry) clearPictures(app, settled)
        continue
      }
      const planned = await planRefresh(app, triaged.baseline, hub, options)
      if (planned.stop !== null) {
        entries[at] = { name: app.name, skipped: planned.stop }
        continue
      }
      // On the ref, under the lock: every other feature's pictures go before its capture would.
      clearPictures(app, settled)
      const refreshed = await refreshApp(app, triaged.baseline, planned, triaged.head, hub, options, notes)
      if (typeof refreshed === 'string') {
        entries[at] = { name: app.name, failed: refreshed }
        return end('failed', refreshed, entries)
      }
      entries[at] = refreshed
    }
    // 5. Each app at the ref: its canvas drawn again from its baseline, one commit.
    const atRef = apps.flatMap((app, at) => {
      const entry = entries[at]
      if (entry === undefined) return []
      if ('current' in entry) return [{ app, baseline: entry.current, commit: entry.commit }]
      if ('refreshed' in entry) return [{ app, baseline: entry.refreshed, commit: entry.to }]
      return []
    })
    await settleCanvas(hub, atRef, options, settled)
  } finally {
    lock.release()
  }
  return end('done', '', entries)
}
