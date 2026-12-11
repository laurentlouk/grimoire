// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · the frames still to draw, each with its brief (`sigma to-draw`)
// ════════════════════════════════════════════════════════════════════════════

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { hubApp, readHub } from '../hub.ts'
import { briefFileOf, readBrief } from './brief.ts'
import { artboardOfState, frameToDraw } from './frames.ts'
import { readCanvasRecord } from './rewrite.ts'
import { twinsOf } from './twins.ts'
import type { CanvasState } from './types.ts'

/**
 * A frame still to draw, with its artboard and its brief. `copyOf`: a screen story whose component's
 * preview holds its drawing, for `sigma twins` to copy, no model's to draw.
 */
export type ToDraw = { app: string; state: string; kind: 'screen' | 'component'; artboard: string; brief: string | null; copyOf?: string }

/**
 * Each state of the hub's canvases (or one app's) whose frame is still to draw, screens first. A
 * twin (twins.ts) is listed once: its component while a model has to draw it, then its screen as a
 * copy of that drawing.
 */
export function toDrawOf(hubDir: string, only: string | null): ToDraw[] {
  const hub = readHub(hubDir)
  const apps = only === null ? hub.apps : [hubApp(hub, only)]
  return apps.flatMap((app) => {
    const states = readCanvasRecord(hub.design, app.name)?.states ?? []
    const design = join(hub.design, app.name)
    const toDraw = (state: CanvasState): boolean => {
      try {
        return frameToDraw(readFileSync(join(design, artboardOfState(state)), 'utf8'), state.id)
      } catch {
        return false
      }
    }
    const twins = twinsOf(states)
    const listed = states.flatMap((state): { state: CanvasState; copyOf?: string }[] => {
      if (!toDraw(state)) return []
      const twin = twins.get(state.id)
      if (twin === undefined || state.kind === 'component') return [{ state }]
      return toDraw(twin.component) ? [] : [{ state, copyOf: join(design, artboardOfState(twin.component)) }]
    })
    return [...listed.filter(({ state }) => state.kind === 'screen'), ...listed.filter(({ state }) => state.kind === 'component')].map(({ state, copyOf }) => ({
      app: app.name,
      state: state.id,
      kind: state.kind,
      artboard: join(design, artboardOfState(state)),
      brief: readBrief(app.captureDir, state.id) === null ? null : briefFileOf(app.captureDir, state.id),
      ...(copyOf === undefined ? {} : { copyOf }),
    }))
  })
}

