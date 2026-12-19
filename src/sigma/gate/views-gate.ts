// ════════════════════════════════════════════════════════════════════════════
//  sigma · gate · the app's device views in a PR's gate
// ════════════════════════════════════════════════════════════════════════════
//
//  Spec 2026-12-19-sigma-views-in-the-gate. A view the capture config marks `"gate": true` (views.ts)
//  checks the screens the iPhone checks (D2): the own states of the changed code and the ones the AI
//  picked, when main's canvas draws them as screens; with --full, every screen it draws.
//  1. Before the iPhone, each view is captured in its own folder (`sigma capture --view`), what this
//     code already took there kept (D4). Sigma reads which screen each view's device shows: the view it
//     shows goes first. When no view left is shown, the gate stops, status `posture`, for whoever runs
//     it to fold the device and run it again. Nothing of the iPhone was captured yet.
//  2. Once the iPhone is captured, each view's states are judged as the iPhone's are (D5): one that
//     ended failed, or that the view never took while the iPhone took its screen, nobody can review.
//     The before is main's canvas (D3): the view's frame there, when it stands beside the screen as the
//     same canvas has it, at the view's window. `gate.json` in the view's folder keeps each state's
//     before and after, and the stamp gets a `view:` line per view.
//  3. `view.json` records the PR's screen beside each state the gate took (D6): `sigma canvas --pr`
//     then draws the PR's view frames.

import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { CdnFetch } from '../canvas/cdn.ts'
import { canvasPathOf, readCanvasRecord, type CanvasRecord } from '../canvas/record.ts'
import { sameTreeHash } from '../canvas/tree-hash.ts'
import { clearOnView, viewBasesOf, writeViewBases } from '../canvas/view-folder.ts'
import type { Catalog } from '../catalog/types.ts'
import { keptOnResume } from '../capture/loop.ts'
import type { FailedState } from '../capture/manifest.ts'
import { createFsStore } from '../capture/store.ts'
import type { StoryResult } from '../capture/types.ts'
import { sameSize, viewSize } from '../drivers/rn/view.ts'
import { sigmaCommand } from '../full.ts'
import type { Hub, HubApp } from '../hub.ts'
import { onlyPattern, someFiles } from '../reach.ts'
import { captureResumingOnce, looksOf } from '../recapture.ts'
import { byCodePoint, type Manifest } from '../types.ts'
import { viewStateId, type ViewFolder } from '../views.ts'

/** A window's size in points. */
type Size = { width: number; height: number }

/** What the gate checks on an app's views: the views marked, the screens each takes, and what it says of them. */
export type GateViews = { app: HubApp; views: ViewFolder[]; screens: string[]; notes: string[] }

/** One state of a view as the gate judged it: its before on main's canvas, its after in the view's folder. */
export type GatedViewState = {
  id: string
  screen: string
  status: StoryResult['status']
  changed: boolean
  before: { tree: string; canvas: string | null } | null
  after: { tree: string | null; picture: string | null } | null
}

/** `<view folder>/gate.json`: what the last gate took on the view, and the app's commit it took it from. */
export type GateViewsRecord = { version: 1; at: string; commit: string; view: string; screen: Size; states: GatedViewState[] }

/** Why the views stopped the gate: a posture to set, or a capture that stopped. */
export type ViewsStop = { status: 'posture' | 'failed'; message: string }

/** What judging an app's views gives the gate: the states nobody can review, its notes, and the stamp's lines. */
export type ViewsJudged = { unreviewed: (FailedState & { ended: 'failed' | 'missing' })[]; notes: string[]; stamp: string[] }

/** The views of an app the gate checks: those its capture config marks. */
export const gatedViewsOf = (app: HubApp): ViewFolder[] => (app.views ?? []).filter((view) => view.gate === true)

/** The screens main's canvas draws at the app's own size; none when it is drawn from another platform. */
const canvasScreensOf = (record: CanvasRecord | null): string[] => (record === null || record.platform !== 'ios' ? [] : record.states.flatMap((state) => (state.kind === 'screen' && state.view === undefined ? [state.id] : [])))

const screensCounted = (count: number): string => `${count} ${count === 1 ? 'screen' : 'screens'}`

/**
 * What the gate checks on an app's views: of `checked` (the states the iPhone checks; null: every one),
 * those main's canvas draws as screens. `added`: the new states the iPhone checks, which no view can.
 */
export function gateViewsOf(app: HubApp, hub: Hub, checked: readonly string[] | null, added: readonly string[]): GateViews {
  const views = gatedViewsOf(app)
  if (views.length === 0 || (checked !== null && checked.length === 0)) return { app, views, screens: [], notes: [] }
  const record = readCanvasRecord(hub.design, app.name)
  const drawn = canvasScreensOf(record)
  if (drawn.length === 0) {
    const why = record === null ? 'is not written yet (sigma init)' : record.platform !== 'ios' ? `is drawn from ${record.platform}, and a view is an iOS screen` : 'draws no screen'
    return { app, views, screens: [], notes: [`${app.name}: no view is checked: main's canvas ${why}`] }
  }
  const screens = [...new Set(checked === null ? drawn : checked.filter((id) => drawn.includes(id)))].sort(byCodePoint)
  const one = added.length === 1
  const notes = added.length === 0 ? [] : [`${app.name}: ${someFiles([...added].sort(byCodePoint))} ${one ? 'is' : 'are'} new: main's canvas does not draw ${one ? 'it' : 'them'}, so no view checks ${one ? 'it' : 'them'}`]
  return { app, views, screens, notes }
}

/** The line a stop that asks for --full adds when the app's views are checked too: how many screens, on which views; null when none is. */
export function fullOnViews(app: HubApp, hub: Hub): string | null {
  const views = gatedViewsOf(app)
  const screens = canvasScreensOf(readCanvasRecord(hub.design, app.name)).length
  if (views.length === 0 || screens === 0) return null
  return `With --full, the views check every screen of main's canvas too: ${screensCounted(screens)}, on ${views.map((view) => view.label).join(' and on ')}.`
}

/**
 * The screens a view still has to take: those this code has no capture of. A folder of another window,
 * or of none, keeps nothing. Unlike `sigma views --capture`, a state with a screen recorded is kept too:
 * this code's capture of it is the same, whoever made it.
 */
function leftOnView(view: ViewFolder, screens: readonly string[], versionKey: string): string[] {
  if (viewBasesOf(view) === null) return [...screens]
  const store = createFsStore(view.dir)
  return screens.filter((id) => !keptOnResume(store.read('ios', id), versionKey))
}

/** Captures `states` on a view, in its folder: their results and trees there go first, and their screens in `view.json` until they are judged. */
function captureOnView(input: { app: HubApp; view: ViewFolder; states: readonly string[]; hub: Hub; capture: (args: string[]) => Promise<number>; log: (line: string) => void }): Promise<number> {
  const { app, view, states, log } = input
  clearOnView(view, states)
  log(`${app.name}: capturing ${screensCounted(states.length)} on ${view.label}`)
  const args = ['capture', '--hub', input.hub.hub, '--app', app.root, '--config', app.captureConfig ?? '', '--view', view.name, '--only', onlyPattern(states)]
  return captureResumingOnce({ capture: input.capture, args, resume: true, log, name: `${app.name} ${view.name}` })
}

/** What the gate says when no view left is shown: each view, its size and what its device shows, then how to go on. */
function postureText(app: HubApp, left: readonly { view: ViewFolder; states: string[] }[], shows: ReadonlyMap<string, Size | string>, again: readonly string[]): string {
  const lines = left.map(({ view, states }) => {
    const shown = shows.get(view.device)
    const what = typeof shown === 'object' ? `shows ${viewSize(shown)}` : `cannot say what it shows: ${shown ?? ''}`
    return `${app.name}: on ${view.label}, the gate checks ${screensCounted(states.length)}, at ${viewSize(view.screen)}, and ${view.device} ${what}`
  })
  const devices = [...new Set(left.map(({ view }) => view.device))]
  const set = devices.length > 1 ? `Set ${devices.join(' and ')} to their screens (one is enough to go on)` : `Set ${devices[0] ?? ''} to ${left.length === 1 ? 'that screen' : 'one of those screens'}`
  return [...lines, `${set}: the simulator tool's set_posture, or by hand in the Simulator. Boot it first if it is off. Then run the gate again:`, `  ${sigmaCommand(again)}`, 'What the gate took is kept. No stamp.'].join('\n')
}

/**
 * Captures each view's screens that this code has not taken there, the view its device shows first;
 * null when each one is taken. When no view left is shown, or its device cannot say, it stops for a
 * fold: `again` is the gate's command as it was given. `lit` reads the screen a simulator shows.
 */
export async function captureGateViews(input: { views: GateViews; hub: Hub; versionKey: string; capture: (args: string[]) => Promise<number>; lit: (device: string) => Promise<Size>; log: (line: string) => void; again: readonly string[] }): Promise<ViewsStop | null> {
  const { app, views, screens } = input.views
  let left = views.map((view) => ({ view, states: leftOnView(view, screens, input.versionKey) })).filter((work) => work.states.length > 0)
  while (left.length > 0) {
    // Read again before each view: a capture takes time, and the device may be folded meanwhile.
    const shows = new Map<string, Size | string>()
    for (const { view } of left) {
      if (shows.has(view.device)) continue
      shows.set(view.device, await input.lit(view.device).then((size): Size | string => size, (error: unknown) => (error instanceof Error ? error.message : String(error))))
    }
    const next = left.find(({ view }) => {
      const shown = shows.get(view.device)
      return typeof shown === 'object' && sameSize(shown, view.screen)
    })
    if (next === undefined) return { status: 'posture', message: postureText(app, left, shows, input.again) }
    const exit = await captureOnView({ app, view: next.view, states: next.states, hub: input.hub, capture: input.capture, log: input.log })
    if (exit !== 0) return { status: 'failed', message: `${app.name}: the capture on ${next.view.label} stopped (exit ${exit}): no stamp` }
    left = left.filter((work) => work !== next)
  }
  return null
}

/** A view's state as main's canvas draws it: its frame's tree hash and artboard, when the frame stands beside the screen as that canvas has it, at the view's window; else null. */
function beforeOnCanvas(record: CanvasRecord | null, hub: Hub, screen: string, view: ViewFolder): GatedViewState['before'] {
  if (record === null || record.platform !== 'ios') return null
  const id = viewStateId(screen, view.name)
  const frame = record.states.find((state) => state.id === id)
  const own = record.states.find((state) => state.id === screen)
  if (frame?.kind !== 'screen' || own === undefined || !sameTreeHash(frame.base ?? null, own.treeHash)) return null
  if (frame.window?.width !== view.screen.width || frame.window.height !== view.screen.height) return null
  return { tree: frame.treeHash, canvas: canvasPathOf(record, hub.design, hub.hub, id) }
}

/**
 * Judges each view's states once the iPhone is captured (`board`, the app's manifest then): which
 * changed against main's canvas, and which nobody can review, unless `--allow-failed` names them (they
 * are then noted, and marked used). Writes each view's `gate.json`, and its `view.json` with the PR's
 * screens. `fonts`: the catalog's, for the tree hashes.
 */
export async function judgeGateViews(input: {
  views: GateViews
  hub: Hub
  versionKey: string
  board: Manifest
  fonts: Catalog['tokens']['fonts']
  fetch: CdnFetch
  at: string
  allowed: { ids: ReadonlySet<string>; used: Set<string> }
}): Promise<ViewsJudged> {
  const { app, views, screens } = input.views
  const { hub, versionKey, board, fonts, fetch } = input
  const judged: ViewsJudged = { unreviewed: [], notes: [], stamp: [] }
  if (screens.length === 0) {
    // Nothing checked on the views: a record an earlier gate left is not this one's.
    for (const view of views) rmSync(path.join(view.dir, 'gate.json'), { force: true })
    return judged
  }
  const record = readCanvasRecord(hub.design, app.name)
  // The PR's screens as the iPhone took them: what each view's state stands beside.
  const phone = await looksOf(app, { treesDir: app.captureDir, picturesDir: app.captureDir, manifest: board, keys: screens.map((id) => `ios/${id}`), recorded: () => null, canvas: () => null, fonts, fetch })
  const tookOnPhone = (id: string): boolean => board.stories.some((story) => story.platform === 'ios' && story.id === id && story.status === 'captured')
  for (const view of views) {
    const store = createFsStore(view.dir)
    const taken = screens.flatMap((id) => {
      const result = store.read('ios', id)
      return result !== null && result.versionKey === versionKey ? [result] : []
    })
    // Hashed only where the tree is there: one captured whose tree is gone has no after.
    const withTree = taken.filter((result) => result.status === 'captured' && result.tree !== null && existsSync(path.join(view.dir, result.tree)))
    const looks = await looksOf(app, { treesDir: view.dir, picturesDir: view.dir, manifest: { ...board, stories: withTree }, keys: withTree.map((result) => `ios/${result.id}`), recorded: () => null, canvas: () => null, fonts, fetch })
    const states = taken.map((result): GatedViewState => {
      const before = beforeOnCanvas(record, hub, result.id, view)
      const look = looks.get(`ios/${result.id}`)
      // A capture whose tree is gone cannot be compared: it is no after.
      const after = result.status === 'captured' && look?.tree !== null && look?.tree !== undefined ? { tree: look.tree, picture: look.picture === null ? null : path.join(view.dir, 'images', `${look.picture.hash}.png`) } : null
      return { id: viewStateId(result.id, view.name), screen: result.id, status: result.status, changed: after !== null && before !== null && !sameTreeHash(before.tree, after.tree), before, after }
    })
    // Nobody reviews a state that ended failed, one captured whose tree is gone, nor one the iPhone took
    // and the view did not: the iPhone's own misses are its verdict's.
    const untaken = screens.filter((id) => tookOnPhone(id) && !taken.some((result) => result.id === id))
    const unreviewed = [
      ...taken.filter((result) => result.status === 'failed').map((result) => ({ id: result.id, why: result.failure === null ? 'no reason recorded' : `${result.failure.class}: ${result.failure.reason}`, ended: 'failed' as const })),
      ...states.filter((state) => state.status === 'captured' && state.after === null).map((state) => ({ id: state.screen, why: `captured on ${view.label}, but its tree is gone`, ended: 'missing' as const })),
      ...untaken.map((id) => ({ id, why: `the capture on ${view.label} did not take it`, ended: 'missing' as const })),
    ].sort((a, b) => byCodePoint(a.id, b.id))
    for (const state of unreviewed) {
      const id = viewStateId(state.id, view.name)
      const key = `ios/${id}`
      if (!input.allowed.ids.has(id)) {
        judged.unreviewed.push({ key, id, why: state.why, ended: state.ended })
        continue
      }
      input.allowed.used.add(id)
      judged.notes.push(`${app.name}: ${key} ended ${state.ended} on ${view.label}: ${state.why}; allowed by --allow-failed: nobody reviews it`)
    }
    // Each state taken stands beside the PR's screen: `sigma canvas --pr` draws it there.
    const bases = new Map(viewBasesOf(view) ?? [])
    for (const result of taken) {
      const screen = phone.get(`ios/${result.id}`)?.tree ?? null
      if (screen !== null) bases.set(result.id, screen)
    }
    writeViewBases(view, bases)
    const file = path.join(view.dir, 'gate.json')
    mkdirSync(view.dir, { recursive: true })
    const kept: GateViewsRecord = { version: 1, at: input.at, commit: board.commit, view: view.name, screen: view.screen, states }
    writeFileSync(file, `${JSON.stringify(kept, null, 2)}\n`)
    const checked = states.filter((state) => state.after !== null)
    const changed = checked.filter((state) => state.changed).map((state) => state.screen)
    const noBefore = checked.filter((state) => state.before === null).map((state) => state.screen)
    // Every screen the view was asked for, checked or not: a failed one is not hidden in the count.
    const tried = taken.length + untaken.length
    const count = checked.length === tried ? screensCounted(tried) : `${checked.length} of ${screensCounted(tried)}`
    const parts = [
      ...(changed.length > 0 ? [`${changed.length} changed: ${someFiles(changed)}`] : []),
      ...(noBefore.length > 0 ? [`${noBefore.length} with no before: ${someFiles(noBefore)} (main's canvas has no frame of this view beside ${noBefore.length === 1 ? 'its screen' : 'their screens'})`] : []),
    ]
    judged.notes.push(`${app.name}: on ${view.label}, ${count} checked, ${parts.length === 0 ? 'none changed' : `${parts.join('; ')}. Before and after: ${file}`}`)
    judged.stamp.push(`${app.name} ${view.name}: ${count} checked, ${changed.length} changed${noBefore.length === 0 ? '' : `, ${noBefore.length} with no before`}`)
  }
  return judged
}
