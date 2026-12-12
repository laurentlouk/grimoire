// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · an app's `sigma.json`: what its design files are drawn from
// ════════════════════════════════════════════════════════════════════════════

import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Platform } from '../types.ts'
import { artboardOfState } from './frames.ts'
import type { CanvasState, CdnMissing } from './types.ts'

/**
 * What `sigma.json` says of the files it sits beside: which code and when, on which platform, and each
 * state. `upTo`: the commit it stands for since an update moved it past `commit`, which the files name.
 */
export type CanvasRecord = { version: number; app: string; platform: Platform; commit: string; at: string; upTo?: string; states: CanvasState[]; uncaptured?: { id: string; why: string }[]; missingImages?: CdnMissing[] }

/** The app's design folder: `<design>/<app>/`. */
export const designDirOf = (design: string, app: string): string => path.join(design, app)

/** The app's `sigma.json`, null when `sigma init` never wrote it or it does not read. */
export function readCanvasRecord(design: string, app: string): CanvasRecord | null {
  try {
    const record = JSON.parse(readFileSync(path.join(designDirOf(design, app), 'sigma.json'), 'utf8')) as CanvasRecord
    return Array.isArray(record.states) ? record : null
  } catch {
    return null
  }
}

/** The commit an app's canvas stands for: the one an update brought it to, else the one it was written from. */
export const canvasCommitOf = (record: CanvasRecord): string => record.upTo ?? record.commit

/** Where a state is drawn in the app's canvas, from the hub: its artboard, or its component's preview in the system. */
export function canvasPathOf(record: CanvasRecord, design: string, hub: string, id: string): string | null {
  const state = record.states.find((entry) => entry.id === id)
  if (state === undefined) return null
  return path.relative(hub, path.join(designDirOf(design, record.app), artboardOfState(state))).split(path.sep).join('/')
}
