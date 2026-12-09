// ════════════════════════════════════════════════════════════════════════════
//  sigma recapture — capture again only what a change reaches, and show before and after
// ════════════════════════════════════════════════════════════════════════════
//
//  For each app of the hub's `sigma` block:
//  1. The changed files: those that differ from a git ref (committed or not), and new files git
//     does not ignore, from the app root. Or the files given.
//  2. The states their imports reach (reach.ts), from the app's built board (its catalog). A changed
//     file that reaches none yet may still change what renders (package.json, a config: reach.ts)
//     is warned about: the states not captured again keep a capture that may be stale.
//  3. A capture of only those (`sigma capture --only ^(?:id|…)$`), into the app's capture folder.
//     The other states keep their capture, carried into the new code version (out of the change's
//     reach, it stands for it).
//  4. Each state's image before and after, recorded in `<capture>/recaptures/latest.json`; the
//     app's board is rebuilt with a Changed view, and the board of all apps after it.
//
//  With a preview (spec D12), step 2 takes what shows the change first, up to the hub's cap, on one
//  platform (reach.ts `previewSelection`), from a catalog rebuilt from the code. What it reached and
//  does not capture again is stale: it keeps its old capture, under the old code version, off the
//  new board, until a whole capture or the gate takes it. The record says where the run's time went (D15).
//
//  The gate (gate/against.ts) selects against main's baseline instead, and hands its selection to
//  `captureSelection` and `selectionRecord`: there a selection may hold new states (captured as new)
//  and gone ones (dropped from the board, never captured).

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { catalogFromCode, runHubBuild, type HubBuildOthers } from './build.ts'
import { readBuildConfig, type SigmaBuildConfig } from './config.ts'
import { readHub, hubApp, type HubApp } from './hub.ts'
import {
  narrowToPlatform,
  onlyPattern,
  previewSelection,
  recaptureSelection,
  renderingUnreached,
  someFiles,
  type LeftState,
  type PreviewCatalog,
  type ReachCatalog,
  type RecaptureSelection,
  type SelectedState,
} from './reach.ts'
import { createFsStore } from './capture/store.ts'
import type { GitInfo } from './capture/git.ts'
import { buildManifest } from './capture/manifest.ts'
import { PLATFORMS, byCodePoint, type Manifest, type Platform, type StoryStatus } from './types.ts'

/** One recaptured state on one platform, as the Changed view shows it. */
export type RecapturedState = {
  id: string
  platform: Platform
  title: string
  name: string
  via: string[]
  before: { hash: string; width: number; height: number } | null
  after: { hash: string; width: number; height: number } | null
  /** Its status after the recapture; `missing` when the capture did not record it; `gone` when the changed code no longer declares it, so the board dropped it. */
  status: StoryStatus | 'missing' | 'gone'
  /** False only when it was captured again with the same image. */
  changed: boolean
}

/** The main board a gated PR is compared with (gate/baseline.ts): its ref, commit and when it was recorded. */
export type RecaptureBaseline = { ref: string; commit: string; at: string }

/** Where a recapture's time went: the whole capture as the recapture waited on it, and Metro's start and the devices' preparation as the capture recorded them (null when it did not). */
export type RecaptureTiming = { runSeconds: number; metroSeconds: number | null; prepareSeconds: number | null }

/**
 * `<capture>/recaptures/latest.json`. `since` is the git ref the files were compared with; null when
 * they were given. `baseline` is there when `sigma gate` compared the PR with main's baseline. A
 * preview adds its settings, what it left, and what it left stale; a recapture, where its time went.
 */
export type RecaptureRecord = {
  version: 1
  at: string
  since: string | null
  baseline?: RecaptureBaseline
  files: string[]
  states: RecapturedState[]
  preview?: { platform: Platform; max: number }
  left?: LeftState[]
  stale?: SelectedState[]
  timing?: RecaptureTiming
}

export type RecaptureAppReport = {
  name: string
  changed: string[]
  selection: RecaptureSelection | null
  /** The changed files no state reaches that may still change what renders; there only when there are some. */
  mayRender?: string[]
  captured: boolean
  /** Why the app was left out. */
  skipped?: string
  /** The capture's exit code, when it ran; not 0: nothing was recorded. */
  exit?: number
  /** The record written, when it ran. */
  record?: string
  /** A preview's platform, cap, and the catalog it placed the files with: `rebuilt` from the code, or `saved: <why it could not be>`. */
  preview?: { platform: Platform; max: number; catalog: string }
}

export type RecaptureReport = { apps: RecaptureAppReport[]; board: string | null }

const git = (cwd: string, args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

/** The files of the app at `root` that differ from `since` (committed or not), and the new ones git does not ignore; relative to `root`, sorted. Read NUL-separated, so a path git would quote is the path itself. */
export function changedFiles(root: string, since: string): string[] {
  let diff: string
  try {
    diff = git(root, ['diff', '--name-only', '-z', '--relative', since, '--', '.'])
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr ?? ''
    throw new Error(`git cannot compare with ${since}: ${stderr.trim().split('\n')[0] ?? ''}`)
  }
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '-z', '--', '.'])
  return [...new Set([...diff.split('\0'), ...untracked.split('\0')].filter((file) => file !== ''))].sort(byCodePoint)
}

const readManifestOf = (app: HubApp): Manifest => JSON.parse(readFileSync(path.join(app.captureDir, 'manifest.json'), 'utf8')) as Manifest

/** The `<platform>/<id>` keys of states on their platforms. */
const keysOf = (states: readonly SelectedState[]): Set<string> => new Set(states.flatMap((state) => state.platforms.map((platform) => `${platform}/${state.id}`)))

/** The devices a manifest's platforms were captured on. */
const journalDevices = (...manifests: Manifest[]): Partial<Record<Platform, string>> =>
  Object.fromEntries(
    PLATFORMS.flatMap((platform) => {
      const device = manifests.map((manifest) => manifest.platforms[platform]?.device).find((name) => name !== undefined)
      return device === undefined ? [] : [[platform, device]]
    }),
  )

/** Takes states (`<platform>/<id>` keys) out of a capture folder's journal: their results and trees (their images may be another state's, and stay). */
function forgetKeys(captureDir: string, keys: Iterable<string>): void {
  for (const key of keys) {
    rmSync(path.join(captureDir, 'results', `${key}.json`), { force: true })
    rmSync(path.join(captureDir, 'trees', `${key}.json`), { force: true })
  }
}

/** Takes the gone states out of a capture folder's journal. */
const forget = (captureDir: string, gone: readonly SelectedState[]): void => forgetKeys(captureDir, keysOf(gone))

/** The selected states a capture did not take on one of their platforms (it found no trace of them): none of the board `after`. */
export const untaken = (selection: RecaptureSelection, after: Manifest): SelectedState[] =>
  selection.states.filter((state) => state.platforms.some((platform) => !after.stories.some((story) => story.id === state.id && story.platform === platform)))

/** Writes a capture folder's manifest. */
const writeManifest = (captureDir: string, manifest: Manifest): Manifest => {
  writeFileSync(path.join(captureDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  return manifest
}

/**
 * The capture writes the manifest of the new code version, which holds only the states it captured
 * again. The others are, by the selection, out of the change's reach: their results stand for the
 * new version too. They are stamped with it in the journal, and the manifest is written again from
 * the journal, every state in it. The gone states are taken out of the journal first, and so is a
 * selected state the capture did not take (it found no trace of it): its old image is no state of
 * the new code, so it is left off the board rather than passed off as one. A capture that took none
 * of the states asked for names no new version: the board stays the one from before, without them.
 */
function carryOver(captureDir: string, before: Manifest, captured: Manifest, selection: RecaptureSelection): Manifest {
  const store = createFsStore(captureDir)
  forget(captureDir, selection.gone)
  const selected = keysOf(selection.states)
  const dropped = keysOf(selection.gone)
  // Reached and not captured again: it keeps its old code version, so the new board leaves it out.
  const stale = keysOf(selection.stale ?? [])
  const kept = new Set(before.stories.map((story) => `${story.platform}/${story.id}`).filter((key) => !selected.has(key) && !dropped.has(key) && !stale.has(key)))
  const results = PLATFORMS.flatMap((platform) => store.list(platform))
  const versionKey = results.find((result) => selected.has(`${result.platform}/${result.id}`) && captured.stories.some((story) => story.id === result.id && story.platform === result.platform))?.versionKey
  if (versionKey === undefined) return writeManifest(captureDir, dropGone(captureDir, before, [...selection.gone, ...selection.states]))
  forgetKeys(
    captureDir,
    [...selected].filter((key) => !results.some((result) => `${result.platform}/${result.id}` === key && result.versionKey === versionKey)),
  )
  for (const result of results) if (kept.has(`${result.platform}/${result.id}`) && result.versionKey !== versionKey) store.write({ ...result, versionKey })
  return writeManifest(
    captureDir,
    buildManifest({ git: { commit: captured.commit, treeHash: captured.treeHash, dirty: captured.dirty, versionKey }, devices: journalDevices(captured, before), results: PLATFORMS.flatMap((platform) => store.list(platform)), ...(captured.timing === undefined ? {} : { timing: captured.timing }) }),
  )
}

/** Drops states (the gone ones, or those a capture did not take) from a capture folder that captured nothing again: the journal without them, the manifest written again from it, the code version unchanged. */
function dropGone(captureDir: string, before: Manifest, gone: readonly SelectedState[]): Manifest {
  if (gone.length === 0) return before
  forget(captureDir, gone)
  const store = createFsStore(captureDir)
  const current = new Set(before.stories.map((story) => `${story.platform}/${story.id}`))
  const results = PLATFORMS.flatMap((platform) => store.list(platform))
  const versionKey = results.find((result) => current.has(`${result.platform}/${result.id}`))?.versionKey
  // None left: every state the board held is gone.
  if (versionKey === undefined) return writeManifest(captureDir, { ...before, platforms: {}, stories: [] })
  return writeManifest(captureDir, buildManifest({ git: { commit: before.commit, treeHash: before.treeHash, dirty: before.dirty, versionKey }, devices: journalDevices(before), results, ...(before.timing === undefined ? {} : { timing: before.timing }) }))
}

/**
 * Stamps every state of a capture folder's board with the code version `git`, the one a capture of
 * that code would record (capture/git.ts): their results in the journal, and the manifest written
 * again from it. For a board the code's change reaches in no state, so each one stands for the new
 * code as it is (gate/refresh.ts).
 */
export function restampCapture(captureDir: string, git: GitInfo): Manifest {
  const before = JSON.parse(readFileSync(path.join(captureDir, 'manifest.json'), 'utf8')) as Manifest
  const store = createFsStore(captureDir)
  const onBoard = new Set(before.stories.map((story) => `${story.platform}/${story.id}`))
  const results = PLATFORMS.flatMap((platform) => store.list(platform))
    .filter((result) => onBoard.has(`${result.platform}/${result.id}`))
    .map((result) => ({ ...result, versionKey: git.versionKey }))
  for (const result of results) store.write(result)
  return writeManifest(captureDir, buildManifest({ git, devices: journalDevices(before), results, ...(before.timing === undefined ? {} : { timing: before.timing }) }))
}

/**
 * Runs `sigma capture` with `args` (with `--resume` when `resume`). One that stops (exit not 0: the
 * app stopped answering, say) is resumed once, keeping what it took, before it counts as failed.
 */
export async function captureResumingOnce(input: { capture: (args: string[]) => Promise<number>; args: readonly string[]; resume: boolean; log: (line: string) => void; name: string }): Promise<number> {
  const { capture, args, log, name } = input
  const exit = await capture(input.resume ? [...args, '--resume'] : [...args])
  if (exit === 0) return 0
  log(`${name}: the capture stopped (exit ${exit}): resuming it once, keeping what it took`)
  return capture([...args, '--resume'])
}

/** What capturing a selection did: whether a capture ran, its exit code (0 when none ran), and the app's manifest before and after. */
export type SelectionCapture = { ran: boolean; exit: number; before: Manifest; after: Manifest }

/**
 * Captures the selected states of an app again, the new ones included (`sigma capture --only`, on
 * the one native platform when they are all on it), drops the gone ones from its capture folder,
 * and carries the others over into the new code version. With no state to capture, nothing runs,
 * and the gone ones are dropped all the same. `resume`: the capture resumes one of this code that
 * stopped (gate/resume.ts); otherwise the selected states are taken out of the journal first. A
 * capture that stops is resumed once (captureResumingOnce); one that stops again is left where it
 * stopped: `after` is then the manifest from before.
 */
export async function captureSelection(input: { hub: string; app: HubApp; selection: RecaptureSelection; capture: (args: string[]) => Promise<number>; log: (line: string) => void; resume?: boolean }): Promise<SelectionCapture> {
  const { hub, app, selection, capture, log } = input
  const before = readManifestOf(app)
  if (selection.states.length === 0) {
    if (selection.gone.length > 0) log(`${app.name}: dropping ${selection.gone.length} states the code no longer declares: ${selection.gone.map((state) => state.id).join(', ')}`)
    return { ran: false, exit: 0, before, after: dropGone(app.captureDir, before, selection.gone) }
  }
  if (app.captureConfig === null) throw new Error(`${app.name} has no capture config in the sigma block`)
  const ids = selection.states.map((state) => state.id)
  const native = [...new Set(selection.states.flatMap((state) => state.platforms))].filter((platform) => platform !== 'web')
  const args = ['capture', '--hub', hub, '--app', app.root, '--config', app.captureConfig, '--only', onlyPattern(ids)]
  if (native.length === 1) args.push('--platform', native[0] ?? '')
  const added = selection.states.filter((state) => state.added === true).length
  log(`${app.name}: capturing ${ids.length} states again${added === 0 ? '' : ` (${added} new)`}: ${ids.join(', ')}`)
  // Starting over, what the journal holds of the selection goes first: a capture that stops is resumed
  // with only what it took, never a state an earlier capture of the same commit took before an edit.
  if (input.resume !== true) forgetKeys(app.captureDir, keysOf(selection.states))
  const exit = await captureResumingOnce({ capture, args, resume: input.resume === true, log, name: app.name })
  // A failed run may have stopped anywhere: nothing is carried over from it.
  if (exit !== 0) return { ran: true, exit, before, after: before }
  return { ran: true, exit, before, after: carryOver(app.captureDir, before, readManifestOf(app), selection) }
}

/**
 * The Changed view's record of a selection captured: each state reached, before and after (a new
 * one the capture did not take is left out: it is no state of the board), and each gone one, its
 * before main's and no after; by id, then platform.
 */
export function selectionRecord(input: { selection: RecaptureSelection; before: Manifest; after: Manifest; at: string; since: string | null; baseline?: RecaptureBaseline; files: string[] }): RecaptureRecord {
  const { selection, before, after } = input
  const find = (manifest: Manifest, id: string, platform: Platform) => manifest.stories.find((entry) => entry.id === id && entry.platform === platform)
  const reached = selection.states.flatMap((state) =>
    state.platforms.flatMap((platform): RecapturedState[] => {
      const was = find(before, state.id, platform)
      const is = find(after, state.id, platform)
      if (state.added === true && is === undefined) return []
      const beforeImage = was?.image ?? null
      const afterImage = is?.image ?? null
      return [
        {
          id: state.id,
          platform,
          title: is?.title ?? was?.title ?? state.id,
          name: is?.name ?? was?.name ?? '',
          via: state.via,
          before: beforeImage,
          after: afterImage,
          status: is?.status ?? 'missing',
          changed: !(is?.status === 'captured' && beforeImage !== null && afterImage !== null && beforeImage.hash === afterImage.hash),
        },
      ]
    }),
  )
  const gone = selection.gone.flatMap((state) =>
    state.platforms.map((platform): RecapturedState => {
      const was = find(before, state.id, platform)
      return { id: state.id, platform, title: was?.title ?? state.id, name: was?.name ?? '', via: state.via, before: was?.image ?? null, after: null, status: 'gone', changed: true }
    }),
  )
  const states = [...reached, ...gone].sort((a, b) => byCodePoint(a.id, b.id) || PLATFORMS.indexOf(a.platform) - PLATFORMS.indexOf(b.platform))
  return { version: 1, at: input.at, since: input.since, ...(input.baseline === undefined ? {} : { baseline: input.baseline }), files: input.files, states }
}

/** Where an app's recapture is recorded. */
export const recaptureRecordFile = (captureDir: string): string => path.join(captureDir, 'recaptures', 'latest.json')

/** Writes an app's recapture record. */
export function writeRecaptureRecord(captureDir: string, record: RecaptureRecord): string {
  const file = recaptureRecordFile(captureDir)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`)
  return file
}

/** The platform a preview of `app` is captured on: a web app's own, else the one asked for, else the hub's. */
const previewPlatformOf = (app: HubApp, asked: Platform | null, hubPlatform: Platform): Platform => (app.kind === 'web-next' || app.kind === 'web-vite' ? 'web' : (asked ?? hubPlatform))

/** The catalog a preview places the changed files with: rebuilt from the code, else the board's saved one and why. */
async function previewCatalogOf(app: HubApp, layout: SigmaBuildConfig, saved: PreviewCatalog, build: (app: HubApp, layout: SigmaBuildConfig) => Promise<PreviewCatalog>): Promise<{ catalog: PreviewCatalog; current: boolean; note: string }> {
  try {
    return { catalog: await build(app, layout), current: true, note: 'rebuilt' }
  } catch (error) {
    return { catalog: saved, current: false, note: `saved: ${error instanceof Error ? error.message : String(error)}` }
  }
}

/**
 * Recaptures what the change reaches in each app (or the one `app` names). `capture` runs
 * `sigma capture` with the arguments it is given and returns its exit code; a dry run only selects.
 * `preview`: the preview's selection instead (spec D12), with the states a design names. `platform`:
 * the preview's platform, or, without a preview, the one platform the selection is narrowed to.
 * `catalogOf`: how a preview rebuilds an app's catalog from its code (a test's stand-in).
 */
export async function runRecapture(options: {
  hub: string
  app: string | null
  since: string
  /** The changed files, relative to each app root; null: from git, against `since`. */
  files: string[] | null
  dryRun: boolean
  capture: (args: string[]) => Promise<number>
  now: () => Date
  log?: (line: string) => void
  /** The other open PRs, listed when the boards are rebuilt. */
  others?: HubBuildOthers
  preview?: { named: string[] } | null
  platform?: Platform | null
  catalogOf?: (app: HubApp, layout: SigmaBuildConfig) => Promise<PreviewCatalog>
}): Promise<RecaptureReport> {
  const { since, dryRun, capture, now } = options
  const log = options.log ?? (() => {})
  const hub = readHub(options.hub)
  const apps = options.app === null ? hub.apps : [hubApp(hub, options.app)]
  const reports: RecaptureAppReport[] = []
  const rebuilt: string[] = []
  for (const app of apps) {
    const changed = options.files === null ? changedFiles(app.root, since) : [...new Set(options.files)].sort(byCodePoint)
    const catalogFile = path.join(app.captureDir, 'site', 'data', 'catalog.json')
    if (!existsSync(path.join(app.captureDir, 'manifest.json')) || !existsSync(catalogFile)) {
      reports.push({ name: app.name, changed, selection: null, captured: false, skipped: `its board is not built: run sigma build --hub ${hub.hub}` })
      continue
    }
    const layout = readBuildConfig(app.buildConfig)
    const saved = JSON.parse(readFileSync(catalogFile, 'utf8')) as PreviewCatalog
    const manifest = readManifestOf(app)
    let selection: RecaptureSelection
    let previewed: RecaptureAppReport['preview']
    if (options.preview !== undefined && options.preview !== null) {
      const platform = previewPlatformOf(app, options.platform ?? null, hub.preview.platform)
      const placed = await previewCatalogOf(app, layout, saved, options.catalogOf ?? catalogFromCode)
      if (!placed.current) log(`${app.name}: the catalog could not be rebuilt from the code (${placed.note.slice('saved: '.length)}): the preview uses file reach`)
      selection = previewSelection({ root: app.root, layout, catalog: placed.catalog, manifest, changed, platform, max: hub.preview.max, named: options.preview.named, catalogCurrent: placed.current })
      previewed = { platform, max: hub.preview.max, catalog: placed.note }
    } else {
      const reached = recaptureSelection({ root: app.root, layout, catalog: saved as ReachCatalog, manifest, changed })
      selection = options.platform === undefined || options.platform === null ? reached : narrowToPlatform(reached, options.platform)
    }
    const mayRender = renderingUnreached(selection.unreached)
    if (mayRender.length > 0) {
      log(`${app.name}: warning: ${someFiles(mayRender)} ${mayRender.length === 1 ? 'reaches' : 'reach'} no captured state through an import but may still change what renders; the states not captured again keep their old capture. Capture the app whole to be sure: sigma capture, or sigma gate.`)
    }
    const report = { name: app.name, changed, ...(previewed === undefined ? {} : { preview: previewed }), selection, ...(mayRender.length === 0 ? {} : { mayRender }) }
    if (dryRun || selection.states.length === 0) {
      reports.push({ ...report, captured: false })
      continue
    }
    if (app.captureConfig === null) {
      reports.push({ ...report, captured: false, skipped: 'it has no capture config in the sigma block' })
      continue
    }
    const started = now()
    const done = await captureSelection({ hub: hub.hub, app, selection, capture, log })
    const ended = now()
    if (done.exit !== 0) {
      // A failed run may have stopped anywhere: no before and after is recorded from it.
      reports.push({ ...report, captured: false, exit: done.exit })
      continue
    }
    const timing: RecaptureTiming = { runSeconds: Math.round((ended.getTime() - started.getTime()) / 100) / 10, metroSeconds: done.after.timing?.metroSeconds ?? null, prepareSeconds: done.after.timing?.prepareSeconds ?? null }
    const record: RecaptureRecord = {
      ...selectionRecord({ selection, before: done.before, after: done.after, at: ended.toISOString(), since: options.files === null ? since : null, files: changed }),
      ...(previewed === undefined ? {} : { preview: { platform: previewed.platform, max: previewed.max }, left: (selection as { left?: LeftState[] }).left ?? [] }),
      ...((selection.stale ?? []).length === 0 ? {} : { stale: selection.stale }),
      timing,
    }
    const file = writeRecaptureRecord(app.captureDir, record)
    rebuilt.push(app.name)
    reports.push({ ...report, captured: true, exit: done.exit, record: file })
  }
  const board = rebuilt.length === 0 ? null : (await runHubBuild({ hub: hub.hub, only: rebuilt, log, ...(options.others === undefined ? {} : { others: options.others }) })).board
  return { apps: reports, board }
}
