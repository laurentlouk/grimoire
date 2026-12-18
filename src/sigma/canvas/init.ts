// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · `sigma init`: each app captured whole once, written as Claude Design files
// ════════════════════════════════════════════════════════════════════════════
//
//  Run after `sigma setup` (spec S1). Per app of the hub, or the one `app` names:
//  1. Its repo must be on main with a clean tree: the files are main's. A web app needs Chromium:
//     it is the owner's download (`sigma install-browser`), never made unasked.
//     Captured whole, it needs `--full`, which only a person asks for (full.ts): without it the app is
//     skipped, with how many stories it would capture and about how long that takes.
//  2. `--dry-run` stops here: it prints what would run and writes nothing.
//  3. The machine's gate lock (gate/lock.ts): init captures on the gate's devices.
//  4. One whole capture through the capture path the gate uses (resume.ts, recapture.ts), trees
//     kept. A capture of this code that stopped is resumed (`--resume`, or found by its mark), and
//     one that stops is resumed once.
//  5. The catalog from the code (build.ts `catalogFromCode`), the trees, the bundled images and
//     fonts they name, the images they load from the asset CDN (fetched once each, cdn.ts), and
//     where each component and screen is declared, given to the writer (writer.ts), which returns
//     the files.
//  6. The files land in `<design>/<app>/`, whole or not at all: written in a folder beside it,
//     then put in its place, as the capture store writes a file. What a run that stopped mid-swap
//     left there is put right before the capture: the old folder back, the half-written one gone.
//  7. Each frame, a screen's in its artboard and a component story's in its preview, is written "to
//     draw", unless a model already drew it from the same tree (writer.ts), and its brief goes to the
//     capture folder's `draw/` (brief.ts). The session's model pass draws each one from its brief
//     and the screenshot (skills/sigma/draw.md).
//  8. The size report: the files and bytes written against the pictures the capture took. Those are
//     deleted, but the screenshots the briefs name, kept for the model pass and listed in
//     `draw/pictures.json`: `sigma init --cleanup` deletes them, with the briefs and the overlays,
//     once every frame is drawn. A failed capture keeps every picture, for `--resume`.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createFsStore } from '../capture/store.ts'
import type { StoryResult } from '../capture/types.ts'
import { isWebCaptureConfig } from '../config.ts'
import { installedChromium, loadPlaywright } from '../deps.ts'
import { readCaptureManifest } from '../generator/site.ts'
import { lockBlockedMessage, takeGateLock } from '../gate/lock.ts'
import { clearFolderLock, leftoverName, processAlive, processStartOf, runName, runsNow, takeFolderLock, type RunCheck } from '../gate/run-lock.ts'
import { repoState } from '../gate/repo.ts'
import { codeVersionOf, endCapture, markCapture, prepareWholeCapture, resumes } from '../gate/resume.ts'
import { askForFull, declaredIds, fullSize, namesEvery, type FullScope } from '../full.ts'
import { hubApp, readHub, type Hub, type HubApp } from '../hub.ts'
import type { NativePlatform, Platform } from '../types.ts'
import { captureResumingOnce, ownPlatformArgs } from '../recapture.ts'
import { onlyPattern } from '../reach.ts'
import { viewStateId } from '../views.ts'
import type { ArtboardDrawer } from './artboard-compare.ts'
import type { CdnFetch } from './cdn.ts'
import { canvasInputOf, canvasScreenshotsOf } from './input.ts'
import { baselineDirOf } from '../gate/baseline.ts'
import { drawDirOf, dropPictures, inCaptureImages, keptPicturesFileOf, writeBriefs } from './brief.ts'
import { artboardOfState, frameToDraw } from './frames.ts'
import { withPublished } from './publish.ts'
import { designDirOf, readCanvasRecord } from './record.ts'
import { correctedCanvas, earlierCanvasesOf, previousCanvasOf } from './rewrite.ts'
import { CANVAS_LIMITS, type CanvasLimits, type CanvasReport } from './types.ts'
import { viewWorkOf } from './views.ts'
import { canvasPlatformOf } from './writer.ts'

/** What `sigma init` did for one app: written, with its size report; skipped, with why; or failed. */
export type InitApp =
  | {
      name: string
      written: string
      platform: string
      commit: string
      files: number
      bytes: number
      /** The pictures the capture took: images and clips, deleted but for those `kept` for the model pass. */
      pictures: { files: number; bytes: number }
      /** The screenshots the briefs name, kept until `sigma init --cleanup`. */
      kept: { files: number; bytes: number }
      /** The folder of the briefs, one per frame to draw (`canvas.toDraw`). */
      briefs: string
      canvas: CanvasReport
      /** The drawings of an earlier canvas corrected with no model. */
      patched?: string[]
    }
  | { name: string; planned: string }
  | { name: string; skipped: string }
  | { name: string; failed: string }

export type InitReport = {
  /** `done`: every app written or skipped; `planned`: a dry run; `blocked` by the lock; `failed` by a capture or the writer. */
  status: 'done' | 'planned' | 'blocked' | 'failed'
  message: string
  apps: InitApp[]
}

export type InitOptions = {
  hub: string
  app: string | null
  resume: boolean
  dryRun: boolean
  /**
   * The states to capture, the rest of the app left as this code's capture took it (its journal); null:
   * the app whole. Of code no capture took before, the canvas holds only these.
   */
  only?: readonly string[] | null
  /** Each app captured whole: a person asked for it, in those words (full.ts). Without it and without `only`, each is skipped. */
  full?: boolean
  /**
   * A React Native app's capture on this platform alone: its canvas is drawn from one. Null: both,
   * the canvas drawn from the first that captured a state. A web app is captured in Chromium.
   */
  platform?: NativePlatform | null
  lockWait: number
  lockDir: string
  pid: number
  /** Runs `sigma capture` with these arguments; its exit code. */
  capture: (args: string[]) => Promise<number>
  now: () => Date
  log: (line: string) => void
  /** The canvas's caps; Claude Design's by default. */
  limits?: CanvasLimits
  isAlive?: (pid: number) => boolean
  /** When a process started, as a tag (`processStartOf` by default): what tells a run from a later process given its pid. */
  startOf?: (pid: number) => string | null
  /** How long a run waits for another's lock on an app's design folder before it refuses, in ms; 60 s by default. */
  swapWait?: number
  sleep?: (ms: number) => Promise<void>
  /** Fetches an asset CDN image; Node's own by default. */
  fetch?: CdnFetch
  /** The browser each drawing the capture found changed is corrected in (atomic.ts); none: each is left to draw. */
  drawer?: () => ArtboardDrawer
  /** Whether Playwright's Chromium is installed, which a web app is captured in; Sigma's own check by default. */
  browser?: () => boolean | Promise<boolean>
}

/** True when the app's capture config is a web one (`"platform": "web"`). */
function initIsWeb(app: HubApp): boolean {
  if (app.captureConfig === null) return false
  try {
    return isWebCaptureConfig(JSON.parse(readFileSync(app.captureConfig, 'utf8')))
  } catch {
    return false
  }
}

/** Whether Playwright's Chromium is installed, without installing anything. */
async function initHasChromium(): Promise<boolean> {
  try {
    return installedChromium(await loadPlaywright({ install: false })) !== null
  } catch {
    return false
  }
}

/**
 * Why an app is not written: nothing captures it, its repo is not main's clean code, or it is a web
 * app and Chromium is not installed (`chromium`, asked only then).
 */
async function initSkip(app: HubApp, chromium: () => Promise<boolean>): Promise<string | null> {
  if (app.captureConfig === null) return 'it has no capture config in the sigma block: nothing captures it'
  const repo = repoState(app.root)
  if (repo.branch !== 'main') return `its repo is on ${repo.branch ?? `a detached HEAD (${repo.commit.slice(0, 7)})`}, not main: check out main, then run sigma init`
  if (repo.dirty.length > 0) return "its repo has uncommitted changes: the design files are main's committed code, so commit them or set them aside first"
  if (initIsWeb(app) && !(await chromium())) return 'Chromium is not installed, and a web app is captured in it: run sigma install-browser, then sigma init'
  return null
}

/** Files and bytes under a folder, recursively; nothing when it is absent. */
function initSizeOf(dir: string): { files: number; bytes: number } {
  if (!existsSync(dir)) return { files: 0, bytes: 0 }
  let files = 0
  let bytes = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const at = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      const inner = initSizeOf(at)
      files += inner.files
      bytes += inner.bytes
    } else {
      files += 1
      bytes += statSync(at).size
    }
  }
  return { files, bytes }
}

/**
 * What a run stopped mid-write left beside `target`: a half-written `.<name>.writing-*` folder is
 * removed; when `target` is gone and a `.<name>.old-*` folder holds it, it is put back first (the
 * first by name), and any other old copy removed. A leftover named after a run that still runs (its
 * pid, started when its name says: src/sigma/gate/run-lock.ts) is another run's write in progress:
 * it is left alone, never put back or removed. What stopped runs left of the folder's lock goes too.
 */
function initRecover(target: string, check: RunCheck): void {
  const parent = path.dirname(target)
  const name = path.basename(target)
  if (!existsSync(parent)) return
  clearFolderLock(target, check)
  const dead = (entry: string, prefix: string): boolean => {
    const { pid, start } = leftoverName(entry.slice(prefix.length))
    return !runsNow(pid, start, check)
  }
  const left = readdirSync(parent).sort()
  for (const entry of left.filter((entry) => entry.startsWith(`.${name}.writing-`) && dead(entry, `.${name}.writing-`))) rmSync(path.join(parent, entry), { recursive: true, force: true })
  const olds = left.filter((entry) => entry.startsWith(`.${name}.old-`) && dead(entry, `.${name}.old-`))
  const [first] = olds
  if (!existsSync(target) && first !== undefined) renameSync(path.join(parent, first), target)
  for (const entry of olds) rmSync(path.join(parent, entry), { recursive: true, force: true })
}

/**
 * Writes `files` as the folder `target`, whole or not at all, one run at a time: under the folder's
 * lock (takeFolderLock), after initRecover, beside it first, then swapped into its place. Its
 * leftovers are named `.<name>.writing-<pid>-<start>` and `.<name>.old-<pid>-<start>`.
 */
function initWriteWhole(target: string, files: readonly { path: string; bytes: Buffer }[], pid: number, wait: number, check: RunCheck): void {
  const release = takeFolderLock(target, { pid, wait, check, busy: `another Sigma run is writing ${target}`, again: 'run it again once that one is done' })
  try {
    initRecover(target, check)
    const parent = path.dirname(target)
    const name = path.basename(target)
    const named = runName(pid, check.startOf)
    const staging = path.join(parent, `.${name}.writing-${named}`)
    const old = path.join(parent, `.${name}.old-${named}`)
    rmSync(staging, { recursive: true, force: true })
    rmSync(old, { recursive: true, force: true })
    try {
      for (const file of files) {
        const at = path.join(staging, file.path)
        mkdirSync(path.dirname(at), { recursive: true })
        writeFileSync(at, file.bytes)
      }
      if (existsSync(target)) renameSync(target, old)
      renameSync(staging, target)
    } catch (error) {
      rmSync(staging, { recursive: true, force: true })
      if (!existsSync(target) && existsSync(old)) renameSync(old, target)
      throw error
    }
    rmSync(old, { recursive: true, force: true })
  } finally {
    release()
  }
}

/** `a`, `a and b`, `a, b and c`. */
const initListed = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`)

/** What the capture is asked for: the app whole, or only `only`, every other state of the canvas kept. */
const captureWhat = (only: readonly string[] | null, platform: NativePlatform | null): string =>
  `${only === null ? 'it whole' : `only ${initListed(only)}, keeping every other state the canvas holds`}${platform === null ? '' : `, on ${platform}`}`

/**
 * The states of the app's canvas a capture takes itself: not a web component's variant (its page's),
 * nor a device view's state (its view's). With no canvas yet, every state the code declares.
 */
async function capturedStates(app: HubApp, hub: { hub: string; design: string }): Promise<string[]> {
  const record = readCanvasRecord(hub.design, app.name)
  if (record === null) return declaredIds(app, hub.hub)
  return record.states.flatMap((state) => ((record.platform === 'web' && state.kind === 'component') || (state.kind === 'screen' && state.view !== undefined) ? [] : [state.id]))
}

/** Why init stops before it captures an app, when that would be a full capture and `--full` was not given; null when it goes on. */
async function initFullWhy(app: HubApp, hub: Hub, options: InitOptions): Promise<string | null> {
  const only = options.only ?? null
  if (options.full === true || options.dryRun) return null
  if (only === null) return 'sigma init starts with a full capture: nothing was captured.\nFor some states: --only <state>[,<state>…].'
  return namesEvery(only, await capturedStates(app, hub), hub.preview.max) ? '--only names every state, which is a full capture: nothing was captured.' : null
}

/** The command that captures an app whole, as this run was asked for it, with `--full`. */
const initFullCommand = (app: HubApp, hub: { hub: string }, options: InitOptions): string[] => {
  const alone = initPlatformGiven(app, options)
  return ['init', '--hub', hub.hub, '--app', app.name, ...(alone === null ? [] : ['--platform', alone]), ...(options.resume ? ['--resume'] : []), '--full']
}

/** What a full capture of the app is asked for: one platform, or all of them. */
const initScope = (app: HubApp, options: InitOptions): FullScope => {
  const alone = initPlatformGiven(app, options)
  return alone === null ? {} : { platforms: [alone] }
}

/** The platform a React Native app is captured on alone, as `--platform` says; null when it says none, and for a web app. */
const initPlatformGiven = (app: HubApp, options: InitOptions): NativePlatform | null => (initIsWeb(app) ? null : (options.platform ?? null))

/**
 * The capture folder's journal results of the states the canvas drew that `only` leaves out, each
 * with its tree, as `sigma canvas` carries them through; and the states it cannot carry (no captured
 * result, or its tree gone), which `--only` would drop. On the web, a component's variant is drawn
 * from the page it is seen on, never captured itself: it is carried with the pages. A device view's
 * state is its view's (views.ts): no capture of the app takes it, and the writer keeps it.
 */
function carriedThrough(app: HubApp, design: string, only: readonly string[]): { platform: Platform | null; carried: StoryResult[]; dropped: string[] } {
  const record = readCanvasRecord(design, app.name)
  if (record === null) return { platform: null, carried: [], dropped: [] }
  const journal = new Map(createFsStore(app.captureDir).list(record.platform).map((result) => [result.id, result]))
  const carried: StoryResult[] = []
  const dropped: string[] = []
  for (const state of record.states) {
    if (only.includes(state.id) || (record.platform === 'web' && state.kind === 'component') || (state.kind === 'screen' && state.view !== undefined)) continue
    const result = journal.get(state.id)
    if (result !== undefined && result.status === 'captured' && typeof result.tree === 'string' && existsSync(path.join(app.captureDir, result.tree))) carried.push(result)
    else dropped.push(state.id)
  }
  return { platform: record.platform, carried, dropped }
}

/** Captures one app, whole or the states `only` names, and writes its design files; its entry, else why it failed. */
async function initApp(app: HubApp, hub: { hub: string; design: string }, options: InitOptions): Promise<InitApp> {
  const { capture, log, now } = options
  // A run that stopped while it swapped the folder in left it beside its place: put right first.
  const check: RunCheck = { isAlive: options.isAlive ?? processAlive, startOf: options.startOf ?? processStartOf }
  initRecover(path.join(hub.design, app.name), check)
  const version = await codeVersionOf(app, hub.hub)
  const resume = options.resume || resumes(app, version.versionKey)
  const at = now().toISOString()
  const only = options.only ?? null
  // A capture of some states keeps every other state the canvas holds, from the capture folder's
  // journal; one it no longer holds would be dropped, so the run stops before it captures.
  if (only !== null) {
    const { dropped } = carriedThrough(app, hub.design, only)
    if (dropped.length > 0) {
      return {
        name: app.name,
        failed: `${app.name}: --only would drop ${initListed(dropped)} from the canvas: the capture folder holds no captured tree of ${dropped.length === 1 ? 'it' : 'them'} to carry through. Capture ${dropped.length === 1 ? 'it' : 'them'} too (--only ${[...only, ...dropped].join(',')}), or run sigma init --full, which only a person can ask for: nothing written`,
      }
    }
  }
  const platformAlone = initPlatformGiven(app, options)
  log(`${app.name}: capturing ${captureWhat(only, platformAlone)}${resume ? ', resuming the capture of this code that stopped' : ''}`)
  if (only === null) prepareWholeCapture(app, version.versionKey, resume)
  markCapture(app, version.versionKey, at)
  const args = ['capture', '--hub', hub.hub, '--app', app.root, '--config', app.captureConfig ?? '', ...(only === null ? ['--full'] : ['--only', onlyPattern(only)]), ...(platformAlone === null ? ownPlatformArgs(app) : ['--platform', platformAlone])]
  const exit = await captureResumingOnce({ capture, args, resume, log, name: app.name })
  if (exit !== 0) return { name: app.name, failed: `${app.name}: the capture failed (exit ${exit}): nothing written; its pictures are kept for sigma init${only === null ? ' --full' : ''} --resume` }
  endCapture(app)

  const manifest = readCaptureManifest(app.captureDir)
  const platform = canvasPlatformOf(manifest.stories)
  if (platform === null) return { name: app.name, failed: `${app.name}: the capture took no state on a device: nothing to draw` }
  // The states `--only` left out, as the journal holds them: those this capture did not take again.
  const onBoard = new Set(manifest.stories.filter((story) => story.platform === platform).map((story) => story.id))
  const carried = only === null ? null : carriedThrough(app, hub.design, only)
  // The canvas drawn from one platform, this capture from another: its states cannot be carried, never
  // dropped unsaid. Checked here, after the capture, not before: init asks the capture for both
  // platforms (its default), and the canvas is written from the first in `PLATFORMS` that captured a
  // state (`canvasPlatformOf`). Neither the capture config, which pins a device for each, nor the
  // journal says which that will be until the capture ran. Nothing is written before this check.
  const stranded = carried === null || carried.platform === null || carried.platform === platform ? [] : carried.carried.map((result) => result.id)
  if (stranded.length > 0) {
    return {
      name: app.name,
      failed: `${app.name}: the canvas was drawn from ${carried?.platform}, and this capture took ${platform}: --only cannot carry ${initListed(stranded)} through. Capture on ${carried?.platform}, or run sigma init --full, which only a person can ask for: nothing written`,
    }
  }
  const also = carried === null ? [] : carried.carried.filter((result) => !onBoard.has(result.id)).map(({ versionKey: _version, ...story }) => story)
  // What a model already drew from these same trees stays drawn, or comes back from the hub's history.
  const previous = previousCanvasOf(hub.design, app.name, platform)
  const input = await canvasInputOf(app, { platform, commit: manifest.commit, at, fetch: options.fetch ?? ((url, init) => fetch(url, init)), limits: options.limits ?? CANVAS_LIMITS, also, previous })
  const earlier = earlierCanvasesOf(hub.design, app.name, platform)
  const target = path.join(hub.design, app.name)
  const screenshots = canvasScreenshotsOf(app, input)
  const { output, patched } = await correctedCanvas({ ...input, earlier }, { dir: target, screenshots, drawer: options.drawer })
  // The record of what was published is no writer's: it is carried through (publish.ts).
  initWriteWhole(target, withPublished(target, output.files), options.pid, options.swapWait ?? 60_000, check)
  const briefs = writeBriefs(app, target, output.briefs, screenshots)

  // The pictures the capture took: measured, then deleted (spec D1), but the screenshots the briefs name.
  const keep = new Set(briefs.flatMap((brief) => (brief.screenshot === null ? [] : [brief.screenshot])))
  const pictures = [path.join(app.captureDir, 'images'), path.join(app.captureDir, 'clips')]
  const measured = pictures.map(initSizeOf).reduce((sum, size) => ({ files: sum.files + size.files, bytes: sum.bytes + size.bytes }), { files: 0, bytes: 0 })
  const kept = dropPictures(app.captureDir, keep)
  if (kept.length > 0) writeFileSync(keptPicturesFileOf(app.captureDir), `${JSON.stringify({ version: 1, pictures: kept }, null, 2)}\n`)
  else rmSync(keptPicturesFileOf(app.captureDir), { force: true })
  return {
    name: app.name,
    written: target,
    platform,
    commit: manifest.commit,
    files: output.files.length,
    bytes: output.files.reduce((sum, file) => sum + file.bytes.length, 0),
    pictures: measured,
    kept: { files: kept.length, bytes: kept.reduce((sum, file) => sum + statSync(file).size, 0) },
    briefs: drawDirOf(app.captureDir),
    canvas: output.report,
    ...(patched.length === 0 ? {} : { patched }),
  }
}

/** Writes each app's Design System and screens canvas (or the one `app` names), from one whole capture of main. */
export async function runInit(options: InitOptions): Promise<InitReport> {
  const { now, log } = options
  const hub = readHub(options.hub)
  const apps = options.app === null ? hub.apps : [hubApp(hub, options.app)]
  const entries: InitApp[] = []
  const work: { at: number; app: HubApp }[] = []
  // Asked once, and only when a web app needs it.
  let chromium: Promise<boolean> | null = null
  const hasChromium = (): Promise<boolean> => (chromium ??= Promise.resolve((options.browser ?? initHasChromium)()))
  for (const app of apps) {
    const skipped = await initSkip(app, hasChromium)
    const whole = (options.only ?? null) === null
    const why = skipped !== null ? null : await initFullWhy(app, hub, options)
    if (skipped !== null) entries.push({ name: app.name, skipped })
    else if (why !== null) {
      entries.push({ name: app.name, skipped: `${why}\n${await askForFull(app, hub, initFullCommand(app, hub, options), initScope(app, options))}` })
    } else {
      work.push({ at: entries.length, app })
      const size = whole && options.dryRun ? ` (${await fullSize(app, hub, initScope(app, options))}: a full capture, which needs --full, and only a person can ask for it)` : ''
      entries.push(
        options.dryRun
          ? { name: app.name, planned: `capture ${captureWhat(options.only ?? null, initPlatformGiven(app, options))}${size}${options.resume ? ', resuming' : ''}, then write ${path.relative(hub.hub, path.join(hub.design, app.name)) || '.'}/: system/, screens/ and sigma.json, a brief per frame to draw; then delete the capture's pictures but the screenshots the briefs name` }
          : { name: app.name, skipped: 'not written: the run stopped before it' },
      )
    }
  }
  if (options.dryRun) return { status: 'planned', message: '', apps: entries }
  if (work.length === 0) return { status: 'done', message: '', apps: entries }
  const lock = await takeGateLock({
    dir: options.lockDir,
    waitSeconds: options.lockWait,
    owner: { pid: options.pid, hub: hub.hub, since: now().toISOString() },
    log,
    ...(options.isAlive === undefined ? {} : { isAlive: options.isAlive }),
    ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
  })
  if (!lock.taken) return { status: 'blocked', message: lockBlockedMessage(options.lockDir, lock.holder), apps: [] }
  try {
    for (const { at, app } of work) {
      // Read again under the lock: the repo may have moved while this run waited.
      const skipped = await initSkip(app, hasChromium)
      if (skipped !== null) {
        entries[at] = { name: app.name, skipped }
        continue
      }
      let entry: InitApp
      try {
        entry = await initApp(app, hub, options)
      } catch (error) {
        entry = { name: app.name, failed: `${app.name}: ${error instanceof Error ? error.message : String(error)}: nothing written` }
      }
      entries[at] = entry
      if ('failed' in entry) return { status: 'failed', message: entry.failed, apps: entries }
    }
  } finally {
    lock.release()
  }
  return { status: 'done', message: '', apps: entries }
}

/** A size in bytes, as people read it: `1.2 MB`. */
const initBytes = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

/** What `sigma init` prints: per app, what it wrote against the pictures it no longer keeps, or why not. */
export function formatInitReport(report: InitReport): string {
  const lines: string[] = []
  for (const app of report.apps) {
    if ('planned' in app) lines.push(`${app.name}: would ${app.planned}`)
    else if ('skipped' in app) lines.push(`${app.name}: skipped: ${app.skipped}`)
    else if ('failed' in app) lines.push(app.failed)
    else {
      const { canvas } = app
      lines.push(
        `${app.name}: wrote ${app.written} from ${app.commit.slice(0, 7)} on ${app.platform}: ${canvas.components} ${canvas.components === 1 ? 'component' : 'components'}, ${canvas.artboards} ${canvas.artboards === 1 ? 'artboard' : 'artboards'} on ${canvas.pages} ${canvas.pages === 1 ? 'page' : 'pages'}`,
        `${app.name}: size: ${app.files} files, ${initBytes(app.bytes)} (${app.bytes} bytes) written, against ${app.pictures.files} pictures, ${initBytes(app.pictures.bytes)} (${app.pictures.bytes} bytes), no longer kept: ${app.kept.files === 0 ? 'deleted' : `${app.pictures.files - app.kept.files} deleted, ${app.kept.files} kept for the model pass until sigma init --cleanup`}`,
        canvas.toDraw.length === 0
          ? `${app.name}: every frame is drawn: none to draw`
          : `${app.name}: ${canvas.toDraw.length} ${canvas.toDraw.length === 1 ? 'frame' : 'frames'} to draw, a brief each in ${app.briefs}: ${canvas.toDraw.join(', ')}`,
      )
      if (app.patched !== undefined) lines.push(`${app.name}: ${app.patched.length} ${app.patched.length === 1 ? 'drawing' : 'drawings'} of the canvas before corrected with no model: ${app.patched.join(', ')}`)
      lines.push(`${app.name}: CDN images: ${canvas.cdn.files} ${canvas.cdn.files === 1 ? 'file' : 'files'}, ${initBytes(canvas.cdn.bytes)} (${canvas.cdn.bytes} bytes), copied into system/project/assets/cdn/; ${canvas.cdn.missing.length} not copied, named in the briefs as picture slots`)
      for (const missing of canvas.cdn.missing) lines.push(`${app.name}: picture slot for ${missing.address}: ${missing.why}`)
      for (const merge of canvas.merged) lines.push(`${app.name}: past the page cap, ${merge.from.join(', ')} merged into ${merge.into}`)
      for (const sheet of canvas.sheets) lines.push(`${app.name}: past the file cap, the page ${sheet} drawn on one artboard`)
      for (const note of canvas.notes) lines.push(`${app.name}: note: ${note}`)
    }
  }
  return lines.length === 0 ? '' : `${lines.join('\n')}\n`
}

/**
 * What `sigma init --cleanup` did for one app: what it deleted; or that it deleted nothing, as frames
 * are still to draw (`refused`); or why it skipped the app.
 */
export type CleanupApp = { name: string; pictures: number; files: number; toDraw: string[]; toWrite?: string[]; refused: boolean } | { name: string; skipped: string }

/**
 * The frames of an app's canvas still to draw: each state whose frame's opening tag carries the
 * mark, named once when it has two frames (a screen story that is also a component's story).
 */
export function framesToDraw(design: string, app: string): string[] {
  const ids = (readCanvasRecord(design, app)?.states ?? []).flatMap((state) => {
    try {
      return frameToDraw(readFileSync(path.join(designDirOf(design, app), artboardOfState(state)), 'utf8'), state.id) ? [state.id] : []
    } catch {
      return []
    }
  })
  return [...new Set(ids)]
}

/**
 * `sigma init --cleanup`: once the model pass drew every frame, each app's screenshots kept for it
 * (listed in its capture folder's `draw/pictures.json`: `sigma init`'s, a recapture's and `sigma
 * canvas --pr`'s) are deleted, and its `draw/` folder: the briefs and the overlays (spec D1: no
 * picture is kept). A device view's pictures are for the model pass alone: its whole `images/` goes.
 * The baseline's `draw/` goes too, its pictures kept: they are the gate's. While a
 * frame is still to draw it deletes nothing and names the frames, unless `force`: then a frame
 * still to draw keeps no brief, and the next `sigma init` or canvas rewrite with its screenshot
 * writes one again. A device view's captures not written into the canvas yet (`toWrite`) are kept
 * the same way: their screenshots are what their frames will be drawn from.
 */
export function runInitCleanup(options: { hub: string; app: string | null; force?: boolean }): CleanupApp[] {
  const hub = readHub(options.hub)
  const apps = options.app === null ? hub.apps : [hubApp(hub, options.app)]
  return apps.map((app): CleanupApp => {
    const toDraw = framesToDraw(hub.design, app.name)
    const toWrite = viewWorkOf(hub, app).flatMap((work) => work.toWrite.map((state) => viewStateId(state, work.view)))
    if (toDraw.length + toWrite.length > 0 && options.force !== true) return { name: app.name, pictures: 0, files: 0, toDraw, ...(toWrite.length === 0 ? {} : { toWrite }), refused: true }
    const dir = drawDirOf(app.captureDir)
    let pictures = 0
    try {
      const listed = JSON.parse(readFileSync(keptPicturesFileOf(app.captureDir), 'utf8')) as { pictures?: unknown }
      // Only files of the capture folder's images/: the list is read, never trusted past it.
      const images = path.join(app.captureDir, 'images')
      for (const file of Array.isArray(listed.pictures) ? listed.pictures : []) {
        if (typeof file !== 'string' || !inCaptureImages(app.captureDir, file) || !existsSync(file)) continue
        rmSync(file, { force: true })
        pictures += 1
      }
      // An images/ folder left empty goes too: no feature's pictures are in it.
      if (existsSync(images) && readdirSync(images).length === 0) rmSync(images, { recursive: true, force: true })
    } catch {
      // No list: nothing kept a picture.
    }
    for (const view of app.views ?? []) {
      pictures += initSizeOf(path.join(view.dir, 'images')).files
      rmSync(path.join(view.dir, 'images'), { recursive: true, force: true })
    }
    const baselineDraw = drawDirOf(baselineDirOf(hub.out, app.name))
    const files = initSizeOf(dir).files + initSizeOf(baselineDraw).files
    rmSync(dir, { recursive: true, force: true })
    rmSync(baselineDraw, { recursive: true, force: true })
    return { name: app.name, pictures, files, toDraw, refused: false }
  })
}

/** What `sigma init --cleanup` prints. */
export function formatInitCleanup(apps: readonly CleanupApp[]): string {
  return apps
    .map((app) => {
      if ('skipped' in app) return `${app.name}: skipped: ${app.skipped}\n`
      if (app.refused && app.toDraw.length === 0) return `${app.name}: deleted nothing: ${app.toWrite?.length ?? 0} captured on a device view, not written into the canvas yet: ${(app.toWrite ?? []).join(', ')}. Run sigma views --write, or run with --force to delete their screenshots anyway\n`
      if (app.refused) return `${app.name}: deleted nothing: ${app.toDraw.length} ${app.toDraw.length === 1 ? 'frame is' : 'frames are'} still to draw, and their briefs and screenshots are what draws them: ${app.toDraw.join(', ')}. Draw them, or run with --force to delete them anyway\n`
      return `${app.name}: deleted ${app.pictures} ${app.pictures === 1 ? 'screenshot' : 'screenshots'} kept for the model pass, and ${app.files} ${app.files === 1 ? 'file' : 'files'} of briefs and overlays${app.toDraw.length === 0 ? '' : `; still to draw, with no brief now: ${app.toDraw.join(', ')}`}\n`
    })
    .join('')
}
