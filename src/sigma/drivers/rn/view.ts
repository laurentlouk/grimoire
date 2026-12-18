// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · a capture on a device view: its screen checked, then captured alone
// ════════════════════════════════════════════════════════════════════════════
//
//  A foldable iPhone has two screens, one lit at a time, and no command of Xcode folds it (spec
//  2026-12-12-sigma-device-views D3): its posture is set from outside, before the run. So the run
//  reads which screen is lit, and its size, and refuses one that is not the view's before anything
//  starts. `simctl io screenshot` cannot choose between two screens: it is given the lit one's id.
//  Each state is then checked against the view's window, so a device folded mid-run fails a state
//  and never passes for the right one.

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { StateFailedError } from '../../capture/loop.ts'
import type { RunFn, TreeSource } from '../../capture/types.ts'
import type { SigmaCaptureConfig } from '../../config.ts'
import { viewDirOf, type DeviceView } from '../../views.ts'
import { findBootedSimulator } from './discover.ts'

/** A simulator's lit screen: its id, as `simctl io --display` takes it, and its size in points as it is turned. */
export type LitDisplay = { id: number; width: number; height: number }

/** A view ready to capture: its simulator, booted, and its lit screen. */
export type ViewTarget = { view: DeviceView; udid: string; display: number }

/** The view `name` of a capture config, and the config a capture of it runs with: its device, its own folder. */
export function viewCaptureOf(config: SigmaCaptureConfig, name: string): { view: DeviceView; config: SigmaCaptureConfig } {
  const views = config.views ?? []
  const view = views.find((entry) => entry.name === name)
  if (view === undefined) throw new Error(`the capture config has no view ${name} (it lists${views.length === 0 ? ' none' : `: ${views.map((entry) => entry.name).join(', ')}`})`)
  return { view, config: { ...config, devices: { ...config.devices, ios: view.device }, outDir: viewDirOf(config.outDir, name) } }
}

type DevicectlDisplay = { active?: unknown; displayId?: unknown; nativeSize?: unknown; pointScale?: unknown; currentOrientation?: unknown }

/** The lit screen, from `xcrun devicectl device info displays -j`. */
export function litDisplayOf(json: string): LitDisplay {
  let displays: DevicectlDisplay[] | null = null
  try {
    const listed = (JSON.parse(json) as { result?: { displays?: unknown } }).result?.displays
    if (Array.isArray(listed)) displays = listed as DevicectlDisplay[]
  } catch {
    // Said below.
  }
  if (displays === null) throw new Error('devicectl did not say which screen of the simulator is lit: Xcode 27 or later says it')
  const lit = displays.find((display) => display.active === true)
  if (lit === undefined) throw new Error('no screen of the simulator is lit: is it booted and awake?')
  const [across, down] = Array.isArray(lit.nativeSize) ? (lit.nativeSize as unknown[]) : []
  if (typeof lit.displayId !== 'number' || typeof across !== 'number' || typeof down !== 'number' || typeof lit.pointScale !== 'number' || lit.pointScale <= 0) {
    throw new Error("devicectl did not say the lit screen's id and size")
  }
  const size = [across / lit.pointScale, down / lit.pointScale] as const
  // A quarter turn swaps the sides.
  const [width, height] = lit.currentOrientation === 'rot90' || lit.currentOrientation === 'rot270' ? [size[1], size[0]] : size
  return { id: lit.displayId, width, height }
}

/** Whether two windows are one size, within half a point. */
export const sameSize = (a: { width: number; height: number }, b: { width: number; height: number }): boolean => Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5
/** A window's size as Sigma says it: `466 × 678 pt`. */
export const viewSize = (size: { width: number; height: number }): string => `${Math.round(size.width * 100) / 100} × ${Math.round(size.height * 100) / 100} pt`

/** A booted simulator, by name or UDID, and its lit screen; throws when it is not booted, or does not say. */
export async function litScreenOf(device: string, run: RunFn): Promise<LitDisplay & { udid: string }> {
  const udid = findBootedSimulator((await run('xcrun', ['simctl', 'list', 'devices', '-j'])).toString(), device)
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-displays-'))
  try {
    const file = path.join(dir, 'displays.json')
    await run('xcrun', ['devicectl', 'device', 'info', 'displays', '-d', udid, '-q', '-j', file])
    return { ...litDisplayOf(readFileSync(file, 'utf8')), udid }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The booted simulator of a view and its lit screen; throws when it is not booted, or its lit screen is not the view's. */
export async function viewTargetOf(view: DeviceView, run: RunFn): Promise<ViewTarget> {
  const { udid, ...lit } = await litScreenOf(view.device, run)
  if (!sameSize(lit, view.screen)) {
    throw new Error(`the view ${view.name} is ${view.label}, ${viewSize(view.screen)}, and the lit screen of ${view.device} is ${viewSize(lit)}: fold, unfold or turn the device to that size, then run again`)
  }
  return { view, udid, display: lit.id }
}

/** The app's trees as a view takes them: stills alone (a clip is the base's), each state in the view's window or failed. */
export const treesInView = (trees: TreeSource, view: DeviceView): TreeSource => ({
  collect: async (id) => {
    const collected = await trees.collect(id)
    const window = collected.tree?.window
    if (window !== undefined && !sameSize(window, view.screen)) {
      throw new StateFailedError('window', `shown in a window of ${viewSize(window)}, not the ${viewSize(view.screen)} of ${view.label}: was the device folded, unfolded or turned, or is the app letterboxed?`)
    }
    return collected
  },
  parameters: async (id) => {
    const { motion: _motion, ...still } = await trees.parameters(id)
    return still
  },
  motion: (id, on) => trees.motion(id, on),
})
