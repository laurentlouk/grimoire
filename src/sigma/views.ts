// ════════════════════════════════════════════════════════════════════════════
//  sigma · device views: the extra sizes the canvas draws each screen at
// ════════════════════════════════════════════════════════════════════════════
//
//  A view (spec 2026-12-12-sigma-device-views) is a named extra screen of the canvas's platform, in
//  the capture config's `views`: a foldable iPhone closed, the same one open, an iPad. The canvas
//  draws each screen at its base size, the pinned device's, then at each view's, side by side.
//
//  Three names follow from a view's: the folder it captures into, `<outDir>--<view>`, beside the
//  app's; the state of a screen on it, `<state>--<view>`; and that state's references. Inside its
//  folder a state keeps its own id: it is the app's story, captured on another device.

import path from 'node:path'
import type { Box } from './types.ts'

/**
 * An extra screen each screen of the app is drawn at: a simulator, and its window in points, which
 * tells its posture. `statusBar`: the box the device draws its time and network in over the app, when
 * that is no band across the top (an open foldable's corner); the compare leaves it out. `gate`: the
 * PR gate checks the app's screens on it too (gate/views-gate.ts).
 */
export type DeviceView = { name: string; label: string; device: string; screen: { width: number; height: number }; statusBar?: Box; gate?: boolean }

/** A view, and the folder its captures land in. */
export type ViewFolder = DeviceView & { dir: string }

/** Letters and digits, single `-` or `_` between them: a view's name ends a state's id after `--`. */
export const VIEW_NAME = /^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/

/** Where a view of an app captured into `captureDir` captures: beside it. */
export const viewDirOf = (captureDir: string, view: string): string => `${captureDir}--${view}`

/** The state of the screen `state` on a view. */
export const viewStateId = (state: string, view: string): string => `${state}--${view}`

/**
 * The view and the screen a view's state names; null when `id` is no view's state. A story's id and a
 * route state's hold one `--` (`screens-home--default`), so a story named as a view is, `Default` on
 * a view `default`, is still the app's own.
 */
export function viewStateOf(views: readonly ViewFolder[], id: string): { view: ViewFolder; of: string } | null {
  for (const view of views) {
    const suffix = viewStateId('', view.name)
    const of = id.endsWith(suffix) ? id.slice(0, -suffix.length) : ''
    if (of.includes('--')) return { view, of }
  }
  return null
}

/**
 * The views a capture config names, read without checking the rest: one that is not valid is left out.
 * The capture refuses such a config, and so does every writer of the canvas (config.ts
 * `viewsProblemsOf`): a view left out by a slip is never taken for one the owner took out.
 */
export function viewFoldersOf(config: unknown, captureDir: string): ViewFolder[] {
  const views = typeof config === 'object' && config !== null ? (config as { views?: unknown }).views : undefined
  return (Array.isArray(views) ? views : []).flatMap((value: unknown): ViewFolder[] => {
    const { name, label, device, screen, statusBar, gate } = (typeof value === 'object' && value !== null ? value : {}) as Partial<DeviceView>
    if (typeof name !== 'string' || !VIEW_NAME.test(name) || typeof label !== 'string' || typeof device !== 'string') return []
    if (typeof screen?.width !== 'number' || typeof screen.height !== 'number') return []
    return [{ name, label, device, screen: { width: screen.width, height: screen.height }, ...(isBox(statusBar) ? { statusBar } : {}), ...(gate === true ? { gate } : {}), dir: path.resolve(viewDirOf(captureDir, name)) }]
  })
}

const isBox = (value: unknown): value is Box => typeof value === 'object' && value !== null && (['x', 'y', 'width', 'height'] as const).every((side) => typeof (value as Partial<Box>)[side] === 'number')

/** Where a state of the app's canvas was captured: a view's state in the view's folder, under its screen's id; any other in the app's. */
export function capturedAt(app: { captureDir: string; views?: readonly ViewFolder[] }, state: string): { dir: string; story: string; view: ViewFolder | null } {
  const at = viewStateOf(app.views ?? [], state)
  return at === null ? { dir: app.captureDir, story: state, view: null } : { dir: at.view.dir, story: at.of, view: at.view }
}
