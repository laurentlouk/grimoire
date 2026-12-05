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

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { runHubBuild, type HubBuildOthers } from './build.ts'
import { readBuildConfig } from './config.ts'
import { readHub, hubApp, type HubApp } from './hub.ts'
import { onlyPattern, recaptureSelection, renderingUnreached, someFiles, type ReachCatalog, type RecaptureSelection } from './reach.ts'
import { createFsStore } from './capture/store.ts'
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
  /** Its status after the recapture; `missing` when the capture did not record it. */
  status: StoryStatus | 'missing'
  /** False only when it was captured again with the same image. */
  changed: boolean
}

/** The main board a gated PR is compared with (gate/baseline.ts): its ref, commit and when it was recorded. */
export type RecaptureBaseline = { ref: string; commit: string; at: string }

/**
 * `<capture>/recaptures/latest.json`. `since` is the git ref the files were compared with; null when
 * they were given. `baseline` is there when `sigma gate` compared the PR with main's baseline.
 */
export type RecaptureRecord = { version: 1; at: string; since: string | null; baseline?: RecaptureBaseline; files: string[]; states: RecapturedState[] }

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
}

export type RecaptureReport = { apps: RecaptureAppReport[]; board: string | null }

const git = (cwd: string, args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

/** The files of the app at `root` that differ from `since` (committed or not), and the new ones git does not ignore; relative to `root`, sorted. */
export function changedFiles(root: string, since: string): string[] {
  let diff: string
  try {
    diff = git(root, ['diff', '--name-only', '--relative', since, '--', '.'])
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr ?? ''
    throw new Error(`git cannot compare with ${since}: ${stderr.trim().split('\n')[0] ?? ''}`)
  }
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '--', '.'])
  return [...new Set([...diff.split('\n'), ...untracked.split('\n')].filter((line) => line !== ''))].sort(byCodePoint)
}

const readManifestOf = (app: HubApp): Manifest => JSON.parse(readFileSync(path.join(app.captureDir, 'manifest.json'), 'utf8')) as Manifest

/**
 * The capture writes the manifest of the new code version, which holds only the states it captured
 * again. The others are, by the selection, out of the change's reach: their results stand for the
 * new version too. They are stamped with it in the journal, and the manifest is written again from
 * the journal, every state in it.
 */
function carryOver(captureDir: string, before: Manifest, captured: Manifest, selection: RecaptureSelection): Manifest {
  const store = createFsStore(captureDir)
  const selected = new Set(selection.states.flatMap((state) => state.platforms.map((platform) => `${platform}/${state.id}`)))
  const kept = new Set(before.stories.map((story) => `${story.platform}/${story.id}`).filter((key) => !selected.has(key)))
  const results = PLATFORMS.flatMap((platform) => store.list(platform))
  const versionKey = results.find((result) => selected.has(`${result.platform}/${result.id}`) && captured.stories.some((story) => story.id === result.id && story.platform === result.platform))?.versionKey
  if (versionKey === undefined) return captured
  for (const result of results) if (kept.has(`${result.platform}/${result.id}`) && result.versionKey !== versionKey) store.write({ ...result, versionKey })
  const devices = Object.fromEntries(PLATFORMS.flatMap((platform) => {
    const device = captured.platforms[platform]?.device ?? before.platforms[platform]?.device
    return device === undefined ? [] : [[platform, device]]
  }))
  const manifest = buildManifest({ git: { commit: captured.commit, treeHash: captured.treeHash, dirty: captured.dirty, versionKey }, devices, results: PLATFORMS.flatMap((platform) => store.list(platform)) })
  writeFileSync(path.join(captureDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  return manifest
}

/** Where an app's recapture is recorded. */
export const recaptureRecordFile = (captureDir: string): string => path.join(captureDir, 'recaptures', 'latest.json')

/**
 * Recaptures what the change reaches in each app (or the one `app` names). `capture` runs
 * `sigma capture` with the arguments it is given and returns its exit code; a dry run only selects.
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
  /** The gate's: the baseline the capture folder was reset to, named in the record (the Changed view says "Changed in this PR"). */
  baseline?: RecaptureBaseline
  /** The gate's: a change that reaches nothing is recorded too (no state), and the board rebuilt, so the PR's board says so. */
  recordEmpty?: boolean
  /** The other open PRs, listed when the boards are rebuilt. */
  others?: HubBuildOthers
}): Promise<RecaptureReport> {
  const { since, dryRun, capture, now, baseline } = options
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
    const before = readManifestOf(app)
    const selection = recaptureSelection({ root: app.root, layout: readBuildConfig(app.buildConfig), catalog: JSON.parse(readFileSync(catalogFile, 'utf8')) as ReachCatalog, manifest: before, changed })
    const mayRender = renderingUnreached(selection.unreached)
    if (mayRender.length > 0) {
      log(`${app.name}: warning: ${someFiles(mayRender)} ${mayRender.length === 1 ? 'reaches' : 'reach'} no captured state through an import but may still change what renders; the states not captured again keep their old capture. Capture the app whole to be sure: sigma capture, or sigma gate.`)
    }
    const report = { name: app.name, changed, selection, ...(mayRender.length === 0 ? {} : { mayRender }) }
    if (!dryRun && selection.states.length === 0 && options.recordEmpty === true) {
      const empty: RecaptureRecord = { version: 1, at: now().toISOString(), since: options.files === null ? since : null, ...(baseline === undefined ? {} : { baseline }), files: changed, states: [] }
      const file = recaptureRecordFile(app.captureDir)
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file, `${JSON.stringify(empty, null, 2)}\n`)
      rebuilt.push(app.name)
      reports.push({ ...report, captured: false, record: file })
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
    const ids = selection.states.map((state) => state.id)
    const platforms = new Set(selection.states.flatMap((state) => state.platforms))
    const native = [...platforms].filter((platform) => platform !== 'web')
    const args = ['capture', '--hub', hub.hub, '--app', app.root, '--config', app.captureConfig, '--only', onlyPattern(ids)]
    if (native.length === 1) args.push('--platform', native[0] ?? '')
    log(`${app.name}: capturing ${ids.length} states again: ${ids.join(', ')}`)
    const exit = await capture(args)
    if (exit !== 0) {
      // A failed run may have stopped anywhere: no before and after is recorded from it.
      reports.push({ ...report, captured: false, exit })
      continue
    }
    const after = carryOver(app.captureDir, before, readManifestOf(app), selection)
    const record: RecaptureRecord = {
      version: 1,
      at: now().toISOString(),
      since: options.files === null ? since : null,
      ...(baseline === undefined ? {} : { baseline }),
      files: changed,
      states: selection.states.flatMap((state) =>
        state.platforms.map((platform): RecapturedState => {
          const was = before.stories.find((entry) => entry.id === state.id && entry.platform === platform)
          const is = after.stories.find((entry) => entry.id === state.id && entry.platform === platform)
          const beforeImage = was?.image ?? null
          const afterImage = is?.image ?? null
          return {
            id: state.id,
            platform,
            title: is?.title ?? was?.title ?? state.id,
            name: is?.name ?? was?.name ?? '',
            via: state.via,
            before: beforeImage,
            after: afterImage,
            status: is?.status ?? 'missing',
            changed: !(is?.status === 'captured' && beforeImage !== null && afterImage !== null && beforeImage.hash === afterImage.hash),
          }
        }),
      ),
    }
    const file = recaptureRecordFile(app.captureDir)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`)
    rebuilt.push(app.name)
    reports.push({ ...report, captured: true, exit, record: file })
  }
  const board = rebuilt.length === 0 ? null : (await runHubBuild({ hub: hub.hub, only: rebuilt, log, ...(options.others === undefined ? {} : { others: options.others }) })).board
  return { apps: reports, board }
}
