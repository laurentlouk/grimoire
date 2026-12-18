// ════════════════════════════════════════════════════════════════════════════
//  sigma recapture — capture again only what a change reaches, and show before and after
// ════════════════════════════════════════════════════════════════════════════
//
//  For each app of the hub's `sigma` block:
//  1. The changed files: those that differ from a git ref (committed or not), and new files git
//     does not ignore, from the app root. Or the files given.
//     An app never captured on this machine starts from the trees its canvas keeps in git
//     (canvas/trees.ts), and one `sigma init` just captured needs no board built first.
//  2. The states their imports reach (reach.ts), from the app's built board (its catalog). A changed
//     file that reaches none yet may still change what renders (package.json, a config: reach.ts)
//     is warned about: the states not captured again keep a capture that may be stale.
//     A change that reaches every story stops here: that is a full capture, which only a person asks
//     for, with `--full` (full.ts). With it, every state of the board is captured again.
//  3. A capture of only those (`sigma capture --only ^(?:id|…)$`), into the app's capture folder.
//     The other states keep their capture, carried into the new code version (out of the change's
//     reach, it stands for it).
//  4. Each state before and after, recorded in `<capture>/recaptures/latest.json`: its tree hash
//     (canvas/hash.ts), and its picture where the capture folder keeps one. A state changed when its
//     tree hash did, never its pixels (spec D1); "before" is the hash `sigma.json` records for it,
//     else its tree's before the capture. The app's board is rebuilt, and the board of all apps
//     after it. The record is what the changes canvas and the review video show (the board's Changed
//     view retired, spec D10).
//  5. The app's canvas (`sigma/design/<app>/`, written by `sigma init`) is drawn again from the new
//     trees, and only the files that differ are written (canvas/rewrite.ts).
//  Its pictures and clips land in the feature's own capture folder (capture/pictures.ts).
//
//  With a preview (spec D12), step 2 takes what shows the change first, up to the hub's cap, on one
//  platform (reach.ts `previewSelection`), from a catalog rebuilt from the code. What it reached and
//  does not capture again is stale: it keeps its old capture, under the old code version, off the
//  new board, until a whole capture or the gate takes it. The record says where the run's time went (D15).
//
//  With `--baseline <hub>` (spec D13), each app's board starts from main's baseline as that hub
//  recorded it (gate/baseline.ts): a prototype's worktree, whose own capture folder is empty, is
//  recaptured over main's board, and before is main's. The restore takes away an earlier run's
//  record, and the restored board is built even when nothing is captured again or the capture fails.
//  A dry run selects from the baseline itself and writes nothing.
//
//  The gate (gate/against.ts) selects against main's baseline instead, and hands its selection to
//  `captureSelection` and `selectionRecord`: there a selection may hold new states (captured as new)
//  and gone ones (dropped from the board, never captured).

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { catalogFromCode, runHubBuild, type HubBuildOthers } from './build.ts'
import { appPlatforms, isWebCaptureConfig, readBuildConfig, type SigmaBuildConfig } from './config.ts'
import { everyState, fullStop, whyEvery } from './full.ts'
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
import type { ArtboardDrawer } from './canvas/artboard-compare.ts'
import type { CdnFetch } from './canvas/cdn.ts'
import { treeHashesOf } from './canvas/hash.ts'
import { canvasCommitOf, canvasPathOf, designDirOf, readCanvasRecord, type CanvasRecord } from './canvas/record.ts'
import { rewriteCanvas, rewriteLine, type CanvasRewrite } from './canvas/rewrite.ts'
import { sameTreeHash } from './canvas/tree-hash.ts'
import { keptCapture } from './canvas/trees.ts'
import type { Catalog } from './catalog/types.ts'
import { keptOnResume } from './capture/loop.ts'
import { createFsStore } from './capture/store.ts'
import type { GitInfo } from './capture/git.ts'
import { buildManifest, manifestOn } from './capture/manifest.ts'
import { readBaseline, recaptureBaselineOf, restoreBaseline } from './gate/baseline.ts'
import { keptImage, useFeaturePictures } from './capture/pictures.ts'
import { readTreeOf } from './generator/site.ts'
import { BOTH_NATIVE, PLATFORMS, byCodePoint, type CollectedTree, type Manifest, type Platform, type StoryStatus } from './types.ts'

/** A picture a capture folder keeps: its content hash, and its size in pixels. */
export type RecapturedPicture = { hash: string; width: number; height: number }

/** One recaptured state on one platform, as the record keeps it. */
export type RecapturedState = {
  id: string
  platform: Platform
  title: string
  name: string
  via: string[]
  /** Its picture before and after, when the capture folder keeps one: main keeps none (spec D1). */
  before: RecapturedPicture | null
  after: RecapturedPicture | null
  /** Its tree hash before and after (canvas/hash.ts); null where it had no tree. */
  trees: { before: string | null; after: string | null }
  /** Where its before is drawn when no picture of it is kept: its artboard in the app's canvas, from the hub. */
  canvas?: string
  /** Its status after the recapture; `missing` when the capture did not record it; `gone` when the changed code no longer declares it, so the board dropped it. */
  status: StoryStatus | 'missing' | 'gone'
  /** False only when it was captured again with the same tree hash. */
  changed: boolean
}

/** A state at one side of a change: its tree hash, its picture when one is kept, and where the app's canvas draws it. */
export type StateLook = { tree: string | null; picture: RecapturedPicture | null; canvas: string | null }

/** The look of each state, by `<platform>/<id>`. */
export type StateLooks = ReadonlyMap<string, StateLook>

/**
 * The look of each state of `manifest` that `keys` names (`<platform>/<id>`): its tree hash (the one
 * `recorded` gives, else its tree's in `treesDir`, hashed with the app's bytes now), its picture when
 * `picturesDir` keeps it, and its artboard in the app's canvas.
 */
export async function looksOf(
  app: HubApp,
  input: { treesDir: string; picturesDir: string; manifest: Manifest; keys: Iterable<string>; recorded: (key: string) => string | null; canvas: (id: string, platform: Platform) => string | null; fonts: Catalog['tokens']['fonts']; fetch: CdnFetch },
): Promise<Map<string, StateLook>> {
  const wanted = new Set(input.keys)
  const treeOf = readTreeOf(input.treesDir)
  const stories = input.manifest.stories.filter((story) => wanted.has(`${story.platform}/${story.id}`))
  const trees = new Map<string, CollectedTree>()
  for (const story of stories) {
    const key = `${story.platform}/${story.id}`
    if (story.status !== 'captured' || input.recorded(key) !== null) continue
    const tree = treeOf(story)
    if (tree !== null) trees.set(key, tree)
  }
  const hashed = await treeHashesOf(app, { assetsDir: readBuildConfig(app.buildConfig).tokens.assetsDir, fonts: input.fonts, trees, fetch: input.fetch })
  return new Map(
    stories.map((story) => {
      const key = `${story.platform}/${story.id}`
      return [key, { tree: story.status === 'captured' ? (input.recorded(key) ?? hashed.get(key) ?? null) : null, picture: keptImage(input.picturesDir, story.image), canvas: input.canvas(story.id, story.platform) }]
    }),
  )
}

/** The fonts a catalog declares: what a tree hash matches text to. */
const fontsIn = (catalog: object): Catalog['tokens']['fonts'] => (catalog as Partial<Pick<Catalog, 'tokens'>>).tokens?.fonts ?? []

/** The fonts a saved catalog declares. */
export const catalogFontsOf = (file: string): Catalog['tokens']['fonts'] => {
  try {
    return fontsIn(JSON.parse(readFileSync(file, 'utf8')) as object)
  } catch {
    return []
  }
}

/** Where the app's canvas draws a state, when `sigma.json` holds it on that platform. */
export const canvasOf = (record: CanvasRecord | null, hub: { design: string; hub: string }) => (id: string, platform: Platform): string | null =>
  record === null || record.platform !== platform ? null : canvasPathOf(record, hub.design, hub.hub, id)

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
  /** There when the gate left states at risk (gate/steps.ts): how many there were, those the AI picked and why, and those nobody looked at. */
  check?: { atRisk: number; picked: string[]; why: string; left: string[] }
}

export type RecaptureAppReport = {
  name: string
  /** What the app's canvas rewrite did, when it has one (`sigma init` wrote its sigma.json). */
  canvas?: CanvasRewrite
  changed: string[]
  selection: RecaptureSelection | null
  /** The changed files no state reaches that may still change what renders; there only when there are some. */
  mayRender?: string[]
  captured: boolean
  /** Why the app was left out. */
  skipped?: string
  /** Why nothing was captured though the change reaches states: it reaches every story, and --full was not given (full.ts). */
  stopped?: string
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

/** The app's board as its capture folder holds it, on the app's platforms alone. */
const readManifestOf = (app: HubApp): Manifest => manifestOn(JSON.parse(readFileSync(path.join(app.captureDir, 'manifest.json'), 'utf8')) as Manifest, appPlatforms(app))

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
function carryOver(captureDir: string, before: Manifest, captured: Manifest, selection: RecaptureSelection, own: readonly Platform[]): Manifest {
  const store = createFsStore(captureDir)
  forget(captureDir, selection.gone)
  const selected = keysOf(selection.states)
  const dropped = keysOf(selection.gone)
  // Reached and not captured again: it keeps its old code version, so the new board leaves it out.
  const stale = keysOf(selection.stale ?? [])
  const kept = new Set(before.stories.map((story) => `${story.platform}/${story.id}`).filter((key) => !selected.has(key) && !dropped.has(key) && !stale.has(key)))
  const results = own.flatMap((platform) => store.list(platform))
  const versionKey = results.find((result) => selected.has(`${result.platform}/${result.id}`) && captured.stories.some((story) => story.id === result.id && story.platform === result.platform))?.versionKey
  if (versionKey === undefined) return writeManifest(captureDir, dropGone(captureDir, before, [...selection.gone, ...selection.states], own))
  forgetKeys(
    captureDir,
    [...selected].filter((key) => !results.some((result) => `${result.platform}/${result.id}` === key && result.versionKey === versionKey)),
  )
  for (const result of results) if (kept.has(`${result.platform}/${result.id}`) && result.versionKey !== versionKey) store.write({ ...result, versionKey })
  return writeManifest(
    captureDir,
    buildManifest({ git: { commit: captured.commit, treeHash: captured.treeHash, dirty: captured.dirty, versionKey }, devices: journalDevices(captured, before), results: own.flatMap((platform) => store.list(platform)), ...(captured.timing === undefined ? {} : { timing: captured.timing }) }),
  )
}

/**
 * Drops states (the gone ones, or those a capture did not take) from a capture folder that captured
 * nothing again: the journal without them, the manifest written again from it, on the app's platforms
 * (`own`) alone, the code version unchanged.
 */
function dropGone(captureDir: string, before: Manifest, gone: readonly SelectedState[], own: readonly Platform[]): Manifest {
  // None gone: the board as read, on the app's platforms; what the folder held of another goes.
  if (gone.length === 0) return writeManifest(captureDir, before)
  forget(captureDir, gone)
  const store = createFsStore(captureDir)
  const current = new Set(before.stories.map((story) => `${story.platform}/${story.id}`))
  const results = own.flatMap((platform) => store.list(platform))
  const versionKey = results.find((result) => current.has(`${result.platform}/${result.id}`))?.versionKey
  // None left: every state the board held is gone.
  if (versionKey === undefined) return writeManifest(captureDir, { ...before, platforms: {}, stories: [] })
  return writeManifest(captureDir, buildManifest({ git: { commit: before.commit, treeHash: before.treeHash, dirty: before.dirty, versionKey }, devices: journalDevices(before), results, ...(before.timing === undefined ? {} : { timing: before.timing }) }))
}

/**
 * Stamps every state of an app's board with the code version `git`, the one a capture of that code
 * would record (capture/git.ts): their results in the journal, and the manifest written again from
 * it, on the app's platforms alone. For a board the code's change reaches in no state, so each one
 * stands for the new code as it is (gate/refresh.ts).
 */
export function restampCapture(app: HubApp, git: GitInfo): Manifest {
  const { captureDir } = app
  const own = appPlatforms(app)
  const before = readManifestOf(app)
  const store = createFsStore(captureDir)
  const onBoard = new Set(before.stories.map((story) => `${story.platform}/${story.id}`))
  const results = own.flatMap((platform) => store.list(platform))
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

/**
 * What capturing a selection did: whether a capture ran, its exit code (0 when none ran), the app's
 * manifest before and after, the platforms the capture was asked for, and those its manifest lists
 * (a platform is listed once it has a result); none when it ran none, or failed.
 */
export type SelectionCapture = { ran: boolean; exit: number; before: Manifest; after: Manifest; asked: Platform[]; took: Platform[] }

/** The platforms `sigma capture` is asked for: a web app's, web; a native app's, the one native platform given with --platform, else those the app is captured on (`own`). */
export const askedPlatforms = (web: boolean, native: readonly Platform[], own: readonly Platform[] = BOTH_NATIVE): Platform[] => (web ? ['web'] : native.length === 1 ? [...native] : [...own])

/** The `--platform` a capture of the app is asked with when nothing narrower is: the one platform a native app is captured on; none for both, and for a web app. */
export const ownPlatformArgs = (app: HubApp): string[] => {
  const own = appPlatforms(app)
  const [alone] = own
  return own.length === 1 && alone !== undefined && alone !== 'web' ? ['--platform', alone] : []
}

/** A baseline as an app reads it: its board on the app's platforms alone. */
export const baselineOn = <B extends { manifest: Manifest }>(baseline: B | null, app: HubApp): B | null => (baseline === null ? null : { ...baseline, manifest: manifestOn(baseline.manifest, appPlatforms(app)) })

/** Whether an app's capture config is a web one (its `platform`); a config that cannot be read is an error naming it. */
export function capturesWeb(captureConfig: string): boolean {
  let value: unknown
  try {
    value = JSON.parse(readFileSync(captureConfig, 'utf8'))
  } catch (error) {
    throw new Error(`cannot read the capture config at ${captureConfig}: ${error instanceof Error ? error.message : String(error)}`)
  }
  return isWebCaptureConfig(value)
}

/**
 * Captures the selected states of an app again, the new ones included (`sigma capture --only`, on
 * the one native platform when they are all on it), drops the gone ones from its capture folder,
 * and carries the others over into the new code version. With no state to capture, nothing runs,
 * and the gone ones are dropped all the same. `resume`: the capture resumes one of this code that
 * stopped (gate/resume.ts); otherwise the selected states are taken out of the journal first. With
 * `taken`, the code version, a resumed one whose states the journal all holds from that code runs
 * nothing: the manifest is written from the journal. A
 * capture that stops is resumed once (captureResumingOnce); one that stops again is left where it
 * stopped: `after` is then the manifest from before.
 */
export async function captureSelection(input: { hub: string; app: HubApp; selection: RecaptureSelection; capture: (args: string[]) => Promise<number>; log: (line: string) => void; resume?: boolean; taken?: GitInfo }): Promise<SelectionCapture> {
  const { hub, app, selection, capture, log, taken } = input
  const before = readManifestOf(app)
  if (selection.states.length === 0) {
    if (selection.gone.length > 0) log(`${app.name}: dropping ${selection.gone.length} states the code no longer declares: ${selection.gone.map((state) => state.id).join(', ')}`)
    return { ran: false, exit: 0, before, after: dropGone(app.captureDir, before, selection.gone, appPlatforms(app)), asked: [], took: [] }
  }
  if (app.captureConfig === null) throw new Error(`${app.name} has no capture config in the sigma block`)
  const ids = selection.states.map((state) => state.id)
  const native = [...new Set(selection.states.flatMap((state) => state.platforms))].filter((platform) => platform !== 'web')
  const args = ['capture', '--hub', hub, '--app', app.root, '--config', app.captureConfig, '--only', onlyPattern(ids)]
  if (native.length === 1) args.push('--platform', native[0] ?? '')
  const asked = askedPlatforms(capturesWeb(app.captureConfig), native, appPlatforms(app))
  const platforms = (manifest: Manifest): Platform[] => PLATFORMS.filter((platform) => manifest.platforms[platform] !== undefined)
  if (input.resume === true && taken !== undefined) {
    const store = createFsStore(app.captureDir)
    const results = selection.states.flatMap((state) => state.platforms.map((platform) => store.read(platform, state.id)))
    if (results.every((result) => result !== null && keptOnResume(result, taken.versionKey))) {
      log(`${app.name}: its ${ids.length} ${ids.length === 1 ? 'state was' : 'states were'} captured from this code already`)
      const held = buildManifest({ git: taken, devices: journalDevices(before), results: results.flatMap((result) => (result === null ? [] : [result])), ...(before.timing === undefined ? {} : { timing: before.timing }) })
      return { ran: false, exit: 0, before, after: carryOver(app.captureDir, before, held, selection, appPlatforms(app)), asked, took: platforms(held) }
    }
  }
  const added = selection.states.filter((state) => state.added === true).length
  log(`${app.name}: capturing ${ids.length} states again${added === 0 ? '' : ` (${added} new)`}: ${ids.join(', ')}`)
  // Starting over, what the journal holds of the selection goes first: a capture that stops is resumed
  // with only what it took, never a state an earlier capture of the same commit took before an edit.
  if (input.resume !== true) forgetKeys(app.captureDir, keysOf(selection.states))
  const exit = await captureResumingOnce({ capture, args, resume: input.resume === true, log, name: app.name })
  // A failed run may have stopped anywhere: nothing is carried over from it.
  if (exit !== 0) return { ran: true, exit, before, after: before, asked, took: [] }
  const captured = readManifestOf(app)
  return { ran: true, exit, before, after: carryOver(app.captureDir, before, captured, selection, appPlatforms(app)), asked, took: platforms(captured) }
}

/** A state's before and after as the record keeps them: pictures where kept, tree hashes, and the canvas when no before picture is. */
export function sidesOf(was: StateLook | undefined, is: StateLook | undefined): Pick<RecapturedState, 'before' | 'after' | 'trees' | 'canvas'> {
  const canvas = was !== undefined && was.picture === null && was.tree !== null ? was.canvas : null
  return { before: was?.picture ?? null, after: is?.picture ?? null, trees: { before: was?.tree ?? null, after: is?.tree ?? null }, ...(canvas === null ? {} : { canvas }) }
}

/**
 * The record of a selection captured: each state reached, before and after (a new
 * one the capture did not take is left out: it is no state of the board), and each gone one, its
 * before main's and no after; by id, then platform. `looks` give each side's tree hash and picture:
 * a state changed unless it was captured again with the same tree hash.
 */
export function selectionRecord(input: { selection: RecaptureSelection; before: Manifest; after: Manifest; looks: { before: StateLooks; after: StateLooks }; at: string; since: string | null; baseline?: RecaptureBaseline; files: string[] }): RecaptureRecord {
  const { selection, before, after, looks } = input
  const find = (manifest: Manifest, id: string, platform: Platform) => manifest.stories.find((entry) => entry.id === id && entry.platform === platform)
  const reached = selection.states.flatMap((state) =>
    state.platforms.flatMap((platform): RecapturedState[] => {
      const was = find(before, state.id, platform)
      const is = find(after, state.id, platform)
      if (state.added === true && is === undefined) return []
      const sides = sidesOf(was === undefined ? undefined : looks.before.get(`${platform}/${state.id}`), is === undefined ? undefined : looks.after.get(`${platform}/${state.id}`))
      return [
        {
          id: state.id,
          platform,
          title: is?.title ?? was?.title ?? state.id,
          name: is?.name ?? was?.name ?? '',
          via: state.via,
          ...sides,
          status: is?.status ?? 'missing',
          changed: !(is?.status === 'captured' && sameTreeHash(sides.trees.before, sides.trees.after)),
        },
      ]
    }),
  )
  const gone = selection.gone.flatMap((state) =>
    state.platforms.map((platform): RecapturedState => {
      const was = find(before, state.id, platform)
      return { id: state.id, platform, title: was?.title ?? state.id, name: was?.name ?? '', via: state.via, ...sidesOf(was === undefined ? undefined : looks.before.get(`${platform}/${state.id}`), undefined), status: 'gone', changed: true }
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

/** The platform a preview takes: a web app's, the web; else the one asked for, else the hub's, unless the app is captured on another alone. */
const previewPlatformOf = (app: HubApp, asked: Platform | null, hubPlatform: Platform): Platform => {
  if (app.kind === 'web-next' || app.kind === 'web-vite') return 'web'
  const own = appPlatforms(app)
  return asked ?? (own.includes(hubPlatform) ? hubPlatform : (own[0] ?? hubPlatform))
}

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
 * `catalogOf`: how a preview rebuilds an app's catalog from its code (a test's stand-in). `fetch`:
 * how the asset CDN's images a tree hash covers are read (Node's own by default).
 * `baseline`: the hub whose recorded baseline each app's board starts from.
 */
export async function runRecapture(options: RecaptureOptions): Promise<RecaptureReport> {
  const scratch: string[] = []
  try {
    return await recaptureApps(options, scratch)
  } finally {
    for (const dir of scratch) rmSync(dir, { recursive: true, force: true })
  }
}

export type RecaptureOptions = {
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
  /** Every state of each board captured again: a person asked for it, in those words (full.ts). Never with a preview. */
  full?: boolean
  platform?: Platform | null
  catalogOf?: (app: HubApp, layout: SigmaBuildConfig) => Promise<PreviewCatalog>
  fetch?: CdnFetch
  baseline?: string | null
  /** How long the canvas rewrite waits for another run's hold on the app's design folder, in ms (canvas/rewrite.ts). */
  folderWait?: number
  /** The browser each drawing the change reached is corrected in (canvas/atomic.ts); none: each is left to draw. */
  drawer?: () => ArtboardDrawer
}

/** `scratch`: the folders a dry run reads a canvas's kept trees in, for the caller to delete. */
async function recaptureApps(options: RecaptureOptions, scratch: string[]): Promise<RecaptureReport> {
  const { since, dryRun, capture, now } = options
  const log = options.log ?? (() => {})
  const fetchOf: CdnFetch = options.fetch ?? ((url, init) => fetch(url, init))
  const hub = readHub(options.hub)
  const baselineHub = options.baseline === undefined || options.baseline === null ? null : readHub(options.baseline)
  const apps = options.app === null ? hub.apps : [hubApp(hub, options.app)]
  const reports: RecaptureAppReport[] = []
  const rebuilt = new Set<string>()
  const catalogOf: (app: HubApp, layout: SigmaBuildConfig) => Promise<PreviewCatalog> = options.catalogOf ?? ((of, config) => catalogFromCode(of, config))
  for (const app of apps) {
    const changed = options.files === null ? changedFiles(app.root, since) : [...new Set(options.files)].sort(byCodePoint)
    const baseline = baselineHub === null ? null : baselineOn(readBaseline(baselineHub.out, app.name), app)
    if (baselineHub !== null && baseline === null) {
      reports.push({ name: app.name, changed, selection: null, captured: false, skipped: `no baseline of ${app.name} is recorded in ${baselineHub.hub}: record main's with sigma baseline --hub ${baselineHub.hub}` })
      continue
    }
    // The board starts from the baseline: put back in the capture folder, or, in a dry run, read where it is.
    // Put back, it is built whatever the capture does, and an earlier run's record no longer stands beside it.
    if (baseline !== null && !dryRun) {
      restoreBaseline(baseline.dir, app.captureDir)
      rmSync(recaptureRecordFile(app.captureDir), { force: true })
      rebuilt.add(app.name)
    }
    let board: HubApp = baseline !== null && dryRun ? { ...app, captureDir: baseline.dir } : app
    // Never captured on this machine: the board starts from the trees the app's canvas keeps (canvas/trees.ts).
    if (board === app && !existsSync(path.join(app.captureDir, 'manifest.json'))) {
      const drawn = readCanvasRecord(hub.design, app.name)
      const into = dryRun ? mkdtempSync(path.join(tmpdir(), 'sigma-recapture-')) : app.captureDir
      if (dryRun) scratch.push(into)
      const manifest = drawn === null ? null : keptCapture(designDirOf(hub.design, app.name), into, canvasCommitOf(drawn))
      if (manifest !== null) {
        log(`${app.name}: no capture folder here: starting from the trees its canvas keeps, main's as of ${manifest.commit.slice(0, 7)}`)
        if (dryRun) board = { ...app, captureDir: into }
      }
    }
    const catalogFile = board === app ? path.join(app.captureDir, 'site', 'data', 'catalog.json') : path.join(board.captureDir, 'catalog.json')
    if (!existsSync(path.join(board.captureDir, 'manifest.json'))) {
      reports.push({ name: app.name, changed, selection: null, captured: false, skipped: `it has no capture yet. For a few stories: sigma capture --only <regex>, then sigma build. The first capture of them all is a full one, and only a person can ask for it: sigma init --hub ${hub.hub} --full` })
      continue
    }
    const layout = readBuildConfig(app.buildConfig)
    // `sigma init` captures and builds no board: its catalog is then read from the code.
    const saved = existsSync(catalogFile) ? (JSON.parse(readFileSync(catalogFile, 'utf8')) as PreviewCatalog) : await catalogOf(board, layout)
    const manifest = readManifestOf(board)
    let selection: RecaptureSelection
    let previewed: RecaptureAppReport['preview']
    if (options.preview !== undefined && options.preview !== null) {
      const platform = previewPlatformOf(app, options.platform ?? null, hub.preview.platform)
      const placed = await previewCatalogOf(board, layout, saved, catalogOf)
      if (!placed.current) log(`${app.name}: the catalog could not be rebuilt from the code (${placed.note.slice('saved: '.length)}): the preview uses file reach`)
      selection = previewSelection({ root: app.root, layout, catalog: placed.catalog, manifest, changed, platform, max: hub.preview.max, named: options.preview.named, catalogCurrent: placed.current })
      previewed = { platform, max: hub.preview.max, catalog: placed.note }
    } else {
      const found = recaptureSelection({ root: app.root, layout, catalog: saved as ReachCatalog, manifest, changed })
      const reached = options.full === true ? everyState(found, manifest) : found
      selection = options.platform === undefined || options.platform === null ? reached : narrowToPlatform(reached, options.platform)
    }
    const mayRender = renderingUnreached(selection.unreached)
    if (mayRender.length > 0) {
      log(`${app.name}: warning: ${someFiles(mayRender)} ${mayRender.length === 1 ? 'reaches' : 'reach'} no captured state through an import but may still change what renders; the states not captured again keep their old capture. Read ${mayRender.length === 1 ? 'it' : 'them'}. Only a person can ask for every story: sigma recapture --full.`)
    }
    const report = { name: app.name, changed, ...(previewed === undefined ? {} : { preview: previewed }), selection, ...(mayRender.length === 0 ? {} : { mayRender }) }
    // A preview is held to its cap: it is never a full capture.
    const every = previewed !== undefined || options.full === true ? null : whyEvery(selection, manifest, hub.preview.max)
    if (every !== null) {
      const given = [...(options.files === null ? (since === 'HEAD' ? [] : ['--since', since]) : ['--files', changed.join(',')]), ...(options.platform === undefined || options.platform === null ? [] : ['--platform', options.platform]), ...(baselineHub === null ? [] : ['--baseline', baselineHub.hub])]
      const stopped = await fullStop({ app, hub, why: every, who: 'the change', left: `no capture. For what shows it first, at most ${hub.preview.max} ${hub.preview.max === 1 ? 'story' : 'stories'}: sigma recapture --preview`, again: 'the recapture', command: ['recapture', '--hub', hub.hub, '--app', app.name, ...given] })
      reports.push({ ...report, captured: false, stopped })
      continue
    }
    if (dryRun || selection.states.length === 0) {
      reports.push({ ...report, captured: false })
      continue
    }
    if (app.captureConfig === null) {
      reports.push({ ...report, captured: false, skipped: 'it has no capture config in the sigma block' })
      continue
    }
    // Every other feature's pictures deleted, `pictures.json` naming this one's; each state before, as the app's canvas records it, else its tree now.
    useFeaturePictures(app.root, app.captureDir)
    const canvasRecord = readCanvasRecord(hub.design, app.name)
    const fonts = fontsIn(saved)
    const keys = [...selection.states, ...selection.gone].flatMap((state) => state.platforms.map((platform) => `${platform}/${state.id}`))
    const recorded = (key: string): string | null => {
      const id = key.slice(key.indexOf('/') + 1)
      return canvasRecord !== null && key.startsWith(`${canvasRecord.platform}/`) ? (canvasRecord.states.find((state) => state.id === id)?.treeHash ?? null) : null
    }
    const beforeLooks = await looksOf(app, { treesDir: app.captureDir, picturesDir: app.captureDir, manifest, keys, recorded, canvas: canvasOf(canvasRecord, hub), fonts, fetch: fetchOf })
    const started = now()
    const done = await captureSelection({ hub: hub.hub, app, selection, capture, log })
    const ended = now()
    if (done.exit !== 0) {
      // A failed run may have stopped anywhere: no before and after is recorded from it. A board put
      // back from the baseline is put back again, the states it took out with it, and built as main's.
      if (baseline !== null) restoreBaseline(baseline.dir, app.captureDir)
      reports.push({ ...report, captured: false, exit: done.exit })
      continue
    }
    const afterLooks = await looksOf(app, { treesDir: app.captureDir, picturesDir: app.captureDir, manifest: done.after, keys, recorded: () => null, canvas: () => null, fonts, fetch: fetchOf })
    const timing: RecaptureTiming = { runSeconds: Math.round((ended.getTime() - started.getTime()) / 100) / 10, metroSeconds: done.after.timing?.metroSeconds ?? null, prepareSeconds: done.after.timing?.prepareSeconds ?? null }
    const record: RecaptureRecord = {
      ...selectionRecord({ selection, before: done.before, after: done.after, looks: { before: beforeLooks, after: afterLooks }, at: ended.toISOString(), since: options.files === null ? since : null, files: changed, ...(baseline === null ? {} : { baseline: recaptureBaselineOf(baseline.info) }) }),
      ...(previewed === undefined ? {} : { preview: { platform: previewed.platform, max: previewed.max }, left: (selection as { left?: LeftState[] }).left ?? [] }),
      ...((selection.stale ?? []).length === 0 ? {} : { stale: selection.stale }),
      timing,
    }
    const file = writeRecaptureRecord(app.captureDir, record)
    rebuilt.add(app.name)
    // The app's canvas, only where its trees changed (spec D1); none until sigma init wrote it.
    let canvas: CanvasRewrite | null = null
    if (canvasRecord !== null) {
      try {
        canvas = await rewriteCanvas(app, hub.design, { fetch: fetchOf, ...(options.drawer === undefined ? {} : { drawer: options.drawer }), ...(options.folderWait === undefined ? {} : { wait: options.folderWait }) })
      } catch (error) {
        canvas = { skipped: `its canvas could not be drawn again: ${error instanceof Error ? error.message : String(error)}` }
      }
      log(`${app.name}: canvas: ${'skipped' in canvas ? canvas.skipped : `${canvas.changed.length === 0 ? 'no state changed' : `changed: ${canvas.changed.join(', ')}`}; ${rewriteLine(canvas)}`}`)
    }
    reports.push({ ...report, captured: true, exit: done.exit, record: file, ...(canvas === null ? {} : { canvas }) })
  }
  const board = rebuilt.size === 0 ? null : (await runHubBuild({ hub: hub.hub, only: [...rebuilt], log, ...(options.others === undefined ? {} : { others: options.others }) })).board
  return { apps: reports, board }
}
