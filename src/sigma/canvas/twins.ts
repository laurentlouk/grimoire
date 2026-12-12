// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · a tree drawn once: a screen story copied from its component's drawing
// ════════════════════════════════════════════════════════════════════════════
//
//  A screen story that mounts a component the catalog lists is a state of both: the component's
//  story, in its preview, and the screen, in its artboard (spec 2026-12-11 D3). It has one id and
//  one tree, captured once, and one brief, whose artboard is the component's preview. So a model
//  draws it once, there, and `sigma twins` copies that drawing into the screen's artboard:
//
//  1. Twins are the states of an app's `sigma.json` listed both as a component and as a screen,
//     with one tree hash.
//  2. A twin is copied only into a screen frame still to draw, from a component frame a model
//     drew: a screen frame a model drew stays as it is.
//  3. The component's frame is drawn in the box its story shows it in. When that box is the
//     window, the frame is copied as it is. Otherwise it is placed in a window-sized frame where
//     the brief's `frame` puts it (a sheet below the status bar). With no brief to place it, the
//     twin is named `unplaced`: its screen is a model's to draw.
//  4. A preview links the system as `../../`, an artboard as `ds/<folder>/`: each link is rewritten.

import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { hubApp, readHub } from '../hub.ts'
import { readBrief } from './brief.ts'
import { artboardOfState, frameOf, frameToDraw } from './frames.ts'
import { designDirOf, readCanvasRecord } from './record.ts'
import { canvasEscape, inlineCss } from './style.ts'
import { sameTreeHash } from './tree-hash.ts'
import type { CanvasState } from './types.ts'

type ComponentState = Extract<CanvasState, { kind: 'component' }>
type ScreenState = Extract<CanvasState, { kind: 'screen' }>

/** A state drawn twice over: its component's story and its screen, one tree. */
export type Twin = { id: string; component: ComponentState; screen: ScreenState }

/**
 * What `sigma twins` did for one app: the twins it copied into their screens, those whose component
 * is still to draw, and those it cannot place in their screen. Or why it skipped the app.
 */
export type TwinsApp = { name: string; copied: string[]; waiting: string[]; unplaced: string[] } | { name: string; skipped: string }

/** The twins of a canvas's states, by id, in the order `sigma.json` lists their components. */
export function twinsOf(states: readonly CanvasState[]): Map<string, Twin> {
  const screens = new Map<string, ScreenState>()
  for (const state of states) if (state.kind === 'screen') screens.set(state.id, state)
  const twins = new Map<string, Twin>()
  for (const state of states) {
    const screen = state.kind === 'component' ? screens.get(state.id) : undefined
    if (state.kind === 'component' && screen !== undefined && sameTreeHash(screen.treeHash, state.treeHash)) twins.set(state.id, { id: state.id, component: state, screen })
  }
  return twins
}

/** A frame's size, read from its opening tag's style; null when it does not say. */
function frameSizeOf(frame: string): { width: number; height: number } | null {
  const tag = frame.slice(0, frame.indexOf('>') + 1)
  const width = /[;"\s]width:\s*([0-9.]+)px/.exec(tag)
  const height = /[;"\s]height:\s*([0-9.]+)px/.exec(tag)
  return width === null || height === null ? null : { width: Number(width[1]), height: Number(height[1]) }
}

/** Each link of a preview's frame into the system (`../../…`), as an artboard links it (`ds/<folder>/…`). */
const relinked = (frame: string, folder: string): string => frame.replace(/((?:["'(]|&quot;|&#39;)\s*)\.\.\/\.\.\//g, `$1ds/${folder}/`)

/** Writes `text` to `file` whole: into a temp beside it, renamed into place. */
function writeArtboardWhole(file: string, text: string): void {
  const temp = `${file}.tmp`
  writeFileSync(temp, text)
  renameSync(temp, file)
}

/**
 * The screen frame a twin's drawing makes, or null when it cannot be placed: the component's frame
 * itself when its box is the window, else that frame placed where the brief puts it.
 */
function screenFrameOf(twin: Twin, drawn: string, screenFrame: string, folder: string, captureDir: string): string | null {
  const window = frameSizeOf(screenFrame)
  const brief = readBrief(captureDir, twin.id)
  const box = brief?.frame ?? (() => {
    const size = frameSizeOf(drawn)
    return size === null ? null : { x: 0, y: 0, ...size }
  })()
  if (window === null || box === null) return null
  const frame = relinked(drawn, folder)
  if (box.x === 0 && box.y === 0 && box.width === window.width && box.height === window.height) return frame
  if (brief === null) return null
  const named = `data-sigma-state="${canvasEscape(twin.id)}"`
  const inner = frame.replace(named, `data-sigma-copy-of="${canvasEscape(twin.id)}"`)
  const outer = inlineCss([
    ['width', `${window.width}px`],
    ['height', `${window.height}px`],
    ['position', 'relative'],
    ['overflow', 'hidden'],
    ['flex-shrink', '0'],
  ])
  return `<div ${named} style="${outer}"><div style="${inlineCss([['position', 'absolute'], ['left', `${box.x}px`], ['top', `${box.y}px`]])}">${inner}</div></div>`
}

/**
 * `sigma twins`: each twin whose component a model drew, copied into its screen's frame still to
 * draw. Writes only the artboards it fills.
 */
export function runTwins(options: { hub: string; app: string | null }): TwinsApp[] {
  const hub = readHub(options.hub)
  const apps = options.app === null ? hub.apps : [hubApp(hub, options.app)]
  return apps.map((app): TwinsApp => {
    const record = readCanvasRecord(hub.design, app.name)
    if (record === null) return { name: app.name, skipped: 'no sigma.json: run sigma init first' }
    const design = designDirOf(hub.design, app.name)
    const read = (file: string): string | null => {
      try {
        return readFileSync(path.join(design, file), 'utf8')
      } catch {
        return null
      }
    }
    const copied: string[] = []
    const waiting: string[] = []
    const unplaced: string[] = []
    for (const twin of twinsOf(record.states).values()) {
      const screenFile = artboardOfState(twin.screen)
      const screenHtml = read(screenFile)
      if (screenHtml === null || !frameToDraw(screenHtml, twin.id)) continue
      const previewHtml = read(artboardOfState(twin.component))
      const drawn = previewHtml === null ? null : frameOf(previewHtml, twin.id)
      if (previewHtml === null || drawn === null || frameToDraw(previewHtml, twin.id)) {
        waiting.push(twin.id)
        continue
      }
      const folder = /href="ds\/([^"/]+)\/tokens\.css"/.exec(screenHtml)?.[1]
      const screenFrame = frameOf(screenHtml, twin.id)
      const frame = folder === undefined || screenFrame === null ? null : screenFrameOf(twin, drawn, screenFrame, folder, app.captureDir)
      if (frame === null || screenFrame === null) {
        unplaced.push(twin.id)
        continue
      }
      writeArtboardWhole(path.join(design, screenFile), screenHtml.replace(screenFrame, () => frame))
      copied.push(twin.id)
    }
    return { name: app.name, copied, waiting, unplaced }
  })
}

const twinsCount = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** What `sigma twins` prints. */
export function formatTwins(apps: readonly TwinsApp[]): string {
  return apps
    .map((app) => {
      if ('skipped' in app) return `${app.name}: skipped: ${app.skipped}\n`
      const clauses = [app.copied.length === 0 ? 'copied nothing' : `copied ${twinsCount(app.copied.length, 'drawing into its screen', 'drawings into their screens')}: ${app.copied.join(', ')}`]
      if (app.waiting.length > 0) clauses.push(`${twinsCount(app.waiting.length, "twin waits on its component's drawing", "twins wait on their component's drawing")}: ${app.waiting.join(', ')}`)
      if (app.unplaced.length > 0) clauses.push(`${twinsCount(app.unplaced.length, 'twin cannot be copied: its component is drawn in a box that is not its screen, and no brief places it', 'twins cannot be copied: their component is drawn in a box that is not their screen, and no brief places it')}: ${app.unplaced.join(', ')}: draw ${app.unplaced.length === 1 ? 'its screen' : 'their screens'}`)
      if (clauses.length === 1 && app.copied.length === 0) clauses.push('every twin is drawn')
      // After "copied nothing", the reason; after what it copied, what it left.
      const [first, ...rest] = clauses
      return `${app.name}: ${first}${rest.map((clause, at) => `${at === 0 && app.copied.length === 0 ? ': ' : '; '}${clause}`).join('')}\n`
    })
    .join('')
}
