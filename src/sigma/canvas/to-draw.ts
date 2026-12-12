// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · the frames still to draw, each with its brief (`sigma to-draw`)
// ════════════════════════════════════════════════════════════════════════════

import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { hubApp, readHub } from '../hub.ts'
import { briefFileOf, readBrief } from './brief.ts'
import { artboardOfState, frameToDraw, isFramePath } from './frames.ts'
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

/**
 * What the draw workflow takes (`sigma to-draw --by-file`): per app, each file's frames a model
 * draws there, by the file's path in the app's design folder. A copy is `sigma twins`'s, and a
 * frame with no brief cannot be drawn: they are counted apart. Small enough to pass to a workflow
 * whatever the canvas's size; each agent lists its own file's frames with `--file`.
 */
export type ToDrawByFile = { files: Record<string, Record<string, number>>; copies: number; noBrief: { app: string; state: string }[] }

export function toDrawByFile(hubDir: string, only: string | null): ToDrawByFile {
  const hub = readHub(hubDir)
  const apps = only === null ? hub.apps : [hubApp(hub, only)]
  const files: Record<string, Record<string, number>> = Object.fromEntries(apps.map((app) => [app.name, {}]))
  let copies = 0
  const noBrief: { app: string; state: string }[] = []
  for (const frame of toDrawOf(hubDir, only)) {
    // The draw workflow puts each file's path in a command: a path sigma init never writes is refused.
    const file = relative(join(hub.design, frame.app), frame.artboard)
    if (!isFramePath(file)) throw new Error(`${frame.app}/${frame.state}: its file is not a canvas file: ${file}`)
    if (frame.copyOf !== undefined) copies += 1
    else if (frame.brief === null) noBrief.push({ app: frame.app, state: frame.state })
    else {
      const counts = files[frame.app] ?? {}
      counts[file] = (counts[file] ?? 0) + 1
      files[frame.app] = counts
    }
  }
  return { files, copies, noBrief }
}

/** One file's frames still to draw (`sigma to-draw --app <name> --file <artboard>`), its path in the app's design folder. */
export function toDrawOfFile(hubDir: string, app: string, file: string): ToDraw[] {
  if (!isFramePath(file)) throw new Error(`not a canvas file: ${file}`)
  const artboard = join(readHub(hubDir).design, app, file)
  return toDrawOf(hubDir, app).filter((frame) => frame.artboard === artboard)
}

/** What `sigma to-draw --by-file` prints: a line per file, then the copies and the frames with no brief. */
export function formatToDrawByFile(byFile: ToDrawByFile): string {
  const lines = Object.entries(byFile.files).flatMap(([app, files]) => Object.entries(files).map(([file, n]) => `${app} ${file}: ${n} ${n === 1 ? 'frame' : 'frames'} to draw`))
  if (lines.length === 0) lines.push('every frame is drawn: none to draw')
  const rest = [
    ...(byFile.copies === 0 ? [] : [`${byFile.copies} ${byFile.copies === 1 ? 'copy' : 'copies'} for sigma twins`]),
    ...(byFile.noBrief.length === 0 ? [] : [`${byFile.noBrief.length} ${byFile.noBrief.length === 1 ? 'frame' : 'frames'} with no brief: ${byFile.noBrief.map((frame) => `${frame.app}/${frame.state}`).join(', ')}`]),
  ]
  return `${[...lines, ...(rest.length === 0 ? [] : [rest.join('; ')])].join('\n')}\n`
}
