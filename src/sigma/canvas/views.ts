// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · `sigma views`: the app's screens captured and drawn at its device views
// ════════════════════════════════════════════════════════════════════════════
//
//  A device view (views.ts) is an extra screen the canvas draws each of the app's screens at: a
//  foldable iPhone closed, the same one open. Spec 2026-12-12-sigma-device-views. Three commands:
//    sigma views                    what each view still has to capture and to write; writes nothing
//    sigma views --capture <view>   captures them, in the view's folder. No command folds a simulator:
//                                   its posture is set first, and the capture refuses another
//                                   (drivers/rn/view.ts)
//    sigma views --write            writes the captured ones into the canvas, each beside its screen
//
//  What is to capture is read from the canvas: each screen it draws that the view has not captured as
//  it is now, never or before it changed (its tree's hash, view-folder.ts). So a capture that stopped
//  goes on where it stopped, and one that ended asks for nothing again: a state that failed on the
//  view is named, and not tried again until its screen changes or `--only` names it. A screen and its
//  views show the same code: the app must be at the commit the canvas was written from, its tree
//  clean. The capture holds the gate's lock (gate/lock.ts), as it uses the gate's simulators. Every
//  screen at once is a full capture of the view, which only a person asks for, with `--full` (full.ts);
//  what a capture that stopped left is not.

import { existsSync, rmSync } from 'node:fs'
import path from 'node:path'
import { keptOnResume } from '../capture/loop.ts'
import { createFsStore } from '../capture/store.ts'
import { askForFull, namesEvery } from '../full.ts'
import { lockBlockedMessage, takeGateLock } from '../gate/lock.ts'
import { repoState } from '../gate/repo.ts'
import { codeVersionOf } from '../gate/resume.ts'
import { hubApp, readHub, type Hub, type HubApp } from '../hub.ts'
import { onlyPattern } from '../reach.ts'
import { captureResumingOnce } from '../recapture.ts'
import { viewStateId, type ViewFolder } from '../views.ts'
import type { ArtboardDrawer } from './artboard-compare.ts'
import type { CdnFetch } from './cdn.ts'
import { viewsGuard } from './input.ts'
import { canvasCommitOf, readCanvasRecord, type CanvasRecord } from './record.ts'
import { canvasChanges, previousCanvasOf, type CanvasRewrite } from './rewrite.ts'
import { toDrawOf } from './to-draw.ts'
import { sameTreeHash } from './tree-hash.ts'
import { heldOnView, viewBasesOf, writeViewBases } from './view-folder.ts'

/** What a view still needs, by the screen's state id. */
export type ViewWork = {
  view: string
  label: string
  /** The canvas's screens it did not capture as they are now. */
  toCapture: string[]
  /** Among them, those whose frame on the canvas is of an earlier version of the screen. */
  stale: string[]
  /** Those it captured, the canvas not written with them yet. */
  toWrite: string[]
  /** Those that failed on it, with why: not tried again until their screen changes. */
  failed: { state: string; why: string }[]
}

/** The canvas's screens at the app's own size: those its views are drawn beside. */
const viewedScreens = (record: CanvasRecord) => record.states.flatMap((state) => (state.kind === 'screen' && state.view === undefined ? [state] : []))

/** What each view of an app still needs, from its canvas and the views' folders; none for an app with no view, or no canvas from iOS. */
export function viewWorkOf(hub: Hub, app: HubApp): ViewWork[] {
  const record = readCanvasRecord(hub.design, app.name)
  if (app.views === undefined || record === null || record.platform !== 'ios') return []
  const bases = new Map(record.states.flatMap((state) => (state.kind === 'screen' && state.view !== undefined ? [[state.id, state] as const] : [])))
  const noted = new Set((record.uncaptured ?? []).map(({ id }) => id))
  // A frame to draw whose brief is gone: written again from the capture, when it still has its picture.
  const noBrief = new Set(toDrawOf(hub.hub, app.name).flatMap((frame) => (frame.brief === null && bases.has(frame.state) ? [frame.state] : [])))
  return app.views.map((view): ViewWork => {
    const work: ViewWork = { view: view.name, label: view.label, toCapture: [], stale: [], toWrite: [], failed: [] }
    const held = new Map(heldOnView(view).map((entry) => [entry.story.id, entry]))
    for (const screen of viewedScreens(record)) {
      const id = viewStateId(screen.id, view.name)
      const taken = held.get(screen.id)
      const drawn = bases.get(id)
      // The canvas draws it beside the screen as it is now, at the view's window.
      const current = sameTreeHash(drawn?.base ?? null, screen.treeHash) && drawn?.window?.width === view.screen.width && drawn.window.height === view.screen.height
      if (taken !== undefined && sameTreeHash(taken.base, screen.treeHash)) {
        const { story } = taken
        const picture = story.image !== null && existsSync(path.join(view.dir, 'images', `${story.image.hash}.png`))
        if (story.status !== 'captured') {
          work.failed.push({ state: screen.id, why: story.failure === null ? story.status : `${story.failure.class}: ${story.failure.reason}` })
          // Its page says so once; a frame it already has stays.
          if (drawn === undefined && !noted.has(id)) work.toWrite.push(screen.id)
        } else if (noBrief.has(id) && !picture) work.toCapture.push(screen.id)
        else if (!current || noBrief.has(id)) work.toWrite.push(screen.id)
      } else if (!current || noBrief.has(id)) {
        work.toCapture.push(screen.id)
        if (drawn !== undefined && !current) work.stale.push(screen.id)
      }
    }
    return work
  })
}

/** `sigma views`: what each app's views still need; an app with none is left out. */
export function viewsOf(options: { hub: string; app: string | null }): { app: string; views: ViewWork[]; note: string | null }[] {
  const hub = readHub(options.hub)
  const apps = options.app === null ? hub.apps : [hubApp(hub, options.app)]
  return apps.flatMap((app) => {
    const record = readCanvasRecord(hub.design, app.name)
    const guarded = viewsGuard(app, 'ios', null)
    if (app.views === undefined && guarded === null) return []
    const note = guarded ?? (record === null ? 'no canvas yet: run sigma init first' : record.platform !== 'ios' ? `its canvas is drawn from ${record.platform}, and a view is an iOS screen` : null)
    return [{ app: app.name, views: note === null ? viewWorkOf(hub, app) : [], note }]
  })
}

/** Why an app's views cannot be captured or written now: no canvas, or its code is not the canvas's. */
function viewsRefusal(hub: Hub, app: HubApp): string | null {
  const record = readCanvasRecord(hub.design, app.name)
  if (record === null) return `${app.name} has no canvas: run sigma init first`
  if (record.platform !== 'ios') return `${app.name}'s canvas is drawn from ${record.platform}, and a view is an iOS screen`
  const guarded = viewsGuard(app, record.platform, previousCanvasOf(hub.design, app.name, record.platform))
  if (guarded !== null) return guarded
  const repo = repoState(app.root)
  if (repo.commit !== canvasCommitOf(record)) return `${app.name} is at ${repo.commit.slice(0, 7)}, and its canvas stands for ${canvasCommitOf(record).slice(0, 7)}: a screen and its views show the same code. Run sigma update, or check that commit out`
  if (repo.dirty.length > 0) return `${app.name} has uncommitted changes: its views are captured from the code its canvas was written from. Commit them or set them aside first`
  return null
}

export type CaptureViewOptions = {
  hub: string
  /** The app whose view it is; null when one app alone has a view of that name. */
  app: string | null
  view: string
  /** The screens to capture, captured before or not; null: those the view still needs. */
  only: readonly string[] | null
  /** Every screen of the canvas may be captured on the view at once: a person asked for it, in those words (full.ts). Those it has as they are now are not taken again. */
  full?: boolean
  lockWait: number
  lockDir: string
  pid: number
  /** Runs `sigma capture` with these arguments; its exit code. */
  capture: (args: string[]) => Promise<number>
  now: () => Date
  log: (line: string) => void
  isAlive?: (pid: number) => boolean
  sleep?: (ms: number) => Promise<void>
}

/** What `sigma views --capture` did: `done` with the states captured and failed, or why it did not (`refused`, `blocked` by the lock, `failed` by the capture). */
export type CaptureViewReport = { status: 'done' | 'refused' | 'blocked' | 'failed'; message: string; captured: string[]; failed: ViewWork['failed'] }

/** The app and the view a name names. */
function viewNamed(hub: Hub, app: string | null, name: string): { app: HubApp; view: ViewFolder } {
  const apps = app === null ? hub.apps : [hubApp(hub, app)]
  const found = apps.flatMap((entry) => (entry.views ?? []).filter((view) => view.name === name).map((view) => ({ app: entry, view })))
  const [first] = found
  if (first === undefined) {
    const listed = apps.flatMap((entry) => (entry.views ?? []).map((view) => view.name))
    throw new Error(`no capture config names a view ${name} (${listed.length === 0 ? 'none names a view' : `they list: ${listed.join(', ')}`})`)
  }
  if (found.length > 1) throw new Error(`${found.map((entry) => entry.app.name).join(' and ')} each have a view ${name}: name one with --app`)
  return first
}

/** Captures a view's states in its folder: those it still needs, or those `only` names. */
export async function captureView(options: CaptureViewOptions): Promise<CaptureViewReport> {
  const { log, now } = options
  const hub = readHub(options.hub)
  const { app, view } = viewNamed(hub, options.app, options.view)
  const none = (status: CaptureViewReport['status'], message: string): CaptureViewReport => ({ status, message, captured: [], failed: [] })
  const lock = await takeGateLock({
    dir: options.lockDir,
    waitSeconds: options.lockWait,
    owner: { pid: options.pid, hub: hub.hub, since: now().toISOString() },
    log,
    ...(options.isAlive === undefined ? {} : { isAlive: options.isAlive }),
    ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
  })
  if (!lock.taken) return none('blocked', lockBlockedMessage(options.lockDir, lock.holder))
  try {
    const refused = viewsRefusal(hub, app)
    if (refused !== null) return none('refused', refused)
    const hashes = new Map(viewedScreens(readCanvasRecord(hub.design, app.name) as CanvasRecord).map((screen) => [screen.id, screen.treeHash]))
    const unknown = (options.only ?? []).filter((id) => !hashes.has(id))
    if (unknown.length > 0) return none('refused', `${unknown.join(', ')}: no such screen on ${app.name}'s canvas`)
    const states = options.only === null ? (viewWorkOf(hub, app).find((work) => work.view === view.name)?.toCapture ?? []) : [...options.only]
    if (options.full !== true && namesEvery(states, [...hashes.keys()], hub.preview.max)) {
      const command = ['views', '--hub', hub.hub, '--app', app.name, '--capture', view.name, '--full']
      return none('refused', `${app.name}: every screen on ${view.label} is a full capture of that view: nothing was captured.\nFor some screens: --only <state>[,<state>…].\n${await askForFull(app, hub, command, { platforms: ['ios'], screens: states.length })}`)
    }
    if (states.length === 0) return none('done', `${app.name}: ${view.name} has every screen as it is now: nothing to capture`)

    // What a capture of this code that stopped took is kept; any other result of these states goes first.
    const { versionKey } = await codeVersionOf(app, hub.hub)
    const store = createFsStore(view.dir)
    const recorded = viewBasesOf(view)
    // A folder of another window, or of no capture `sigma views` made: nothing in it is the view's.
    if (recorded === null) for (const held of ['results', 'trees', 'images']) rmSync(path.join(view.dir, held), { recursive: true, force: true })
    const bases = recorded ?? new Map<string, string>()
    for (const state of states) {
      const result = store.read('ios', state)
      if (options.only === null && !bases.has(state) && keptOnResume(result, versionKey)) continue
      bases.delete(state)
      rmSync(path.join(view.dir, 'results', 'ios', `${state}.json`), { force: true })
      rmSync(path.join(view.dir, 'trees', 'ios', `${state}.json`), { force: true })
    }
    writeViewBases(view, bases)
    log(`${app.name}: capturing ${states.length} ${states.length === 1 ? 'screen' : 'screens'} on ${view.label}`)
    const args = ['capture', '--hub', hub.hub, '--app', app.root, '--config', app.captureConfig ?? '', '--view', view.name, '--only', onlyPattern(states)]
    const exit = await captureResumingOnce({ capture: options.capture, args, resume: true, log, name: `${app.name} ${view.name}` })

    // Each state this code gave a result stands beside its screen as it is now, whether the run ended or not.
    const taken = states.flatMap((state) => {
      const result = store.read('ios', state)
      return result?.versionKey === versionKey ? [result] : []
    })
    for (const result of taken) bases.set(result.id, hashes.get(result.id) as string)
    writeViewBases(view, bases)
    const captured = taken.filter((result) => result.status === 'captured').map((result) => result.id)
    const failed = taken.filter((result) => result.status !== 'captured').map((result) => ({ state: result.id, why: result.failure === null ? result.status : `${result.failure.class}: ${result.failure.reason}` }))
    const left = states.length - taken.length
    // With no screen taken, every one is left: a full capture still.
    const again = taken.length === 0 && options.full === true ? 'run it again, with --full,' : 'run it again'
    if (exit !== 0) return { status: 'failed', message: `${app.name}: the capture on ${view.label} stopped (exit ${exit}), ${taken.length} of ${states.length} screens taken: ${again} for the ${left} left`, captured, failed }
    return { status: 'done', message: left === 0 ? '' : `${app.name}: ${left} of ${states.length} screens gave no result on ${view.label}: run it again`, captured, failed }
  } finally {
    lock.release()
  }
}

/** What `sigma views --write` did for an app: its rewrite, and the views it took out of the canvas, the config naming them no more. */
export type WrittenViews = { app: string; rewrite: CanvasRewrite; takenOut: string[] }

/** Writes the captured views into each app's canvas (or the one `app` names): nothing when the app's own screens would change too. */
export async function writeViews(options: { hub: string; app: string | null; fetch: CdnFetch; wait?: number; drawer?: () => ArtboardDrawer }): Promise<WrittenViews[]> {
  const hub = readHub(options.hub)
  // An app whose config names no view any more, its canvas still drawing one, is written too: it leaves.
  const drawnViews = (app: HubApp): string[] => [...new Set((readCanvasRecord(hub.design, app.name)?.states ?? []).flatMap((state) => (state.kind === 'screen' && state.view !== undefined ? [state.view] : [])))]
  const apps = (options.app === null ? hub.apps : [hubApp(hub, options.app)]).filter((app) => app.views !== undefined || drawnViews(app).length > 0)
  const written: WrittenViews[] = []
  for (const app of apps) {
    const refused = viewsRefusal(hub, app)
    const gone = drawnViews(app).filter((name) => app.views?.some((view) => view.name === name) !== true)
    const rewrite = refused !== null ? { skipped: refused } : (await canvasChanges(app, hub.design, { fetch: options.fetch, viewsOnly: true, ...(options.drawer === undefined ? {} : { drawer: options.drawer }), ...(options.wait === undefined ? {} : { wait: options.wait }) })).rewrite
    written.push({ app: app.name, rewrite, takenOut: 'skipped' in rewrite ? [] : gone })
  }
  return written
}

const viewsCount = (n: number, what: string): string => `${n} ${n === 1 ? 'screen' : 'screens'} ${what}`

/** What `sigma views` prints. */
export function formatViews(apps: ReturnType<typeof viewsOf>): string {
  if (apps.length === 0) return 'no capture config names a device view ("views")\n'
  return apps
    .flatMap(({ app, views, note }) =>
      note !== null
        ? [`${app}: ${note}`]
        : views.flatMap((work) => [
            `${app}: ${work.view} (${work.label}): ${viewsCount(work.toCapture.length, 'to capture')}${work.stale.length === 0 ? '' : ` (${work.stale.length} changed since)`}, ${work.toWrite.length} to write, ${work.failed.length} failed`,
            ...work.failed.map(({ state, why }) => `  failed: ${state}: ${why}`),
          ]),
    )
    .map((line) => `${line}\n`)
    .join('')
}
