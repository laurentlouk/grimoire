// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · `sigma compare-artboard`: one drawn artboard against the device's screenshot
// ════════════════════════════════════════════════════════════════════════════
//
//  The model pass's loop closes here (issue #283). For one screen state of an app's canvas:
//    1. its artboard is drawn offline in headless Chromium at the device's size and density: the
//       helmet's styles to the head, the script's holes filled, every address that is not a file
//       refused. An `<x-import>` cannot be drawn without the canvas's runtime, so it is refused too;
//    2. the screenshot the capture took of the state is read: the one its brief names, else the one
//       the capture folder holds. It is only read, never kept;
//    3. the two are compared pixel by pixel over the screenshot, less the rows of the status bar and
//       the home indicator: the capture's insets, from a safe area view covering the window, or
//       given with `--insets`. A pixel differs when a channel differs by more than
//       `ARTBOARD_TOLERANCE`; a pixel the drawing does not cover differs;
//    4. it prints the share of differing pixels against `ARTBOARD_TARGET`, the differing regions in
//       points, and writes an overlay for the model to look at: the screenshot faded, the differing
//       pixels in magenta, the rows left out tinted. The overlay is in the capture folder's `draw/`,
//       replaced on the next run, and deleted by `sigma init --cleanup`.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { installedChromium, loadPlaywright, type PlaywrightApi } from '../deps.ts'
import { readCaptureManifest, readTreeOf } from '../generator/site.ts'
import { hubApp, readHub } from '../hub.ts'
import { decodePng, encodePng, type Raster } from '../png.ts'
import type { Box, WindowMetrics } from '../types.ts'
import { frameToDraw, overlayFileOf, readBrief, safeAreaInsetsOf, type LeftOut } from './brief.ts'
import { screenshotsOf } from './input.ts'
import { readCanvasRecord } from './rewrite.ts'

/** A pixel differs when one of its channels differs by more than this, of 255. */
export const ARTBOARD_TOLERANCE = 16

/**
 * The share of differing pixels an artboard is drawn under. Set from a measurement on the fixture
 * `tools/sigma/tests/fixtures/model-canvas/`: a sign-in screen, 390 × 844 points at 3 px per point,
 * its screenshot drawn by CoreText as a device draws it.
 * - The model pass's first drawing, every box and style from the tree, differed by 1.31%.
 * - Its rounds took it to 0.62%: a field's text inset by 1 pt, then each text run moved by a third
 *   of a point. What is left is glyph edges, where CoreText and Chromium set one font apart.
 * - A screen with twice the text sits near 1.2% at that floor; a button left out is about 5%.
 * So 1.5%: a drawing with every element in place passes, one with an element missing does not.
 */
export const ARTBOARD_TARGET = 0.015

/** The rounds a model takes at most to bring an artboard under the target (skills/sigma/draw.md). */
export const ARTBOARD_ROUNDS = 4

export type ArtboardCompare = {
  app: string
  state: string
  artboard: string
  screenshot: string
  overlay: string
  /** The device's pixels per point. */
  scale: number
  sizes: { drawn: { width: number; height: number }; shot: { width: number; height: number } }
  leftOut: LeftOut | null
  compared: number
  differing: number
  share: number
  target: number
  under: boolean
  /** Whether the frame is still the one `sigma init` wrote to draw. */
  toDraw: boolean
  /** The differing regions, in points, the largest first: at most 12. */
  regions: Box[]
}

/** What the comparison of two pictures finds, and the overlay it paints. */
export type ArtboardDiff = { compared: number; differing: number; regions: Box[]; overlay: Raster }

/** Connected cells of 4 points that hold a differing pixel, as boxes in points, the largest first, at most `limit`. */
function acBoxes(marks: Uint8Array, width: number, height: number, scale: number, limit = 12): Box[] {
  const cell = Math.max(1, Math.round(4 * scale))
  const columns = Math.ceil(width / cell)
  const rows = Math.ceil(height / cell)
  const cells = new Uint8Array(columns * rows)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (marks[y * width + x] === 1) cells[Math.floor(y / cell) * columns + Math.floor(x / cell)] = 1
  const seen = new Uint8Array(columns * rows)
  const boxes: { box: Box; area: number }[] = []
  for (let start = 0; start < cells.length; start++) {
    if (cells[start] !== 1 || seen[start] === 1) continue
    const stack = [start]
    seen[start] = 1
    let [cx0, cy0, cx1, cy1] = [columns, rows, 0, 0]
    let area = 0
    while (stack.length > 0) {
      const at = stack.pop() as number
      const cx = at % columns
      const cy = Math.floor(at / columns)
      area += 1
      cx0 = Math.min(cx0, cx)
      cy0 = Math.min(cy0, cy)
      cx1 = Math.max(cx1, cx + 1)
      cy1 = Math.max(cy1, cy + 1)
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx
        const ny = cy + dy
        if (nx < 0 || ny < 0 || nx >= columns || ny >= rows) continue
        const next = ny * columns + nx
        if (cells[next] === 1 && seen[next] !== 1) {
          seen[next] = 1
          stack.push(next)
        }
      }
    }
    const round = (value: number): number => Math.round(value * 100) / 100
    const x0 = (cx0 * cell) / scale
    const y0 = (cy0 * cell) / scale
    boxes.push({ box: { x: round(x0), y: round(y0), width: round(Math.min(width, cx1 * cell) / scale - x0), height: round(Math.min(height, cy1 * cell) / scale - y0) }, area })
  }
  return boxes.sort((a, b) => b.area - a.area || a.box.y - b.box.y || a.box.x - b.box.x).slice(0, limit).map((entry) => entry.box)
}

/**
 * `drawn` against `shot` (the screenshot), over the screenshot less the rows and columns `leftOut`
 * names: the pixels compared, those that differ, their regions in points, and the overlay.
 */
export function diffArtboard(input: { drawn: Raster; shot: Raster; scale: number; leftOut: LeftOut | null; tolerance?: number }): ArtboardDiff {
  const { drawn, shot, scale, leftOut } = input
  const tolerance = input.tolerance ?? ARTBOARD_TOLERANCE
  const { width, height } = shot
  const top = leftOut === null ? 0 : Math.min(height, Math.ceil(leftOut.top * scale))
  const bottom = leftOut === null ? height : Math.max(top, height - Math.ceil(leftOut.bottom * scale))
  const left = leftOut === null ? 0 : Math.min(width, Math.ceil(leftOut.left * scale))
  const right = leftOut === null ? width : Math.max(left, width - Math.ceil(leftOut.right * scale))
  const marks = new Uint8Array(width * height)
  const overlay = new Uint8Array(width * height * 4)
  let compared = 0
  let differing = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      const r = shot.rgba[at] ?? 0
      const g = shot.rgba[at + 1] ?? 0
      const b = shot.rgba[at + 2] ?? 0
      overlay[at + 3] = 255
      if (y < top || y >= bottom || x < left || x >= right) {
        // Left out: the screenshot, tinted.
        overlay[at] = Math.round(r * 0.5 + 120 * 0.5)
        overlay[at + 1] = Math.round(g * 0.5 + 140 * 0.5)
        overlay[at + 2] = Math.round(b * 0.5 + 170 * 0.5)
        continue
      }
      compared += 1
      let differs = x >= drawn.width || y >= drawn.height
      if (!differs) {
        const d = (y * drawn.width + x) * 4
        differs = Math.abs((drawn.rgba[d] ?? 0) - r) > tolerance || Math.abs((drawn.rgba[d + 1] ?? 0) - g) > tolerance || Math.abs((drawn.rgba[d + 2] ?? 0) - b) > tolerance
      }
      if (differs) {
        differing += 1
        marks[y * width + x] = 1
        overlay[at] = 255
        overlay[at + 1] = 0
        overlay[at + 2] = 160
      } else {
        // The same: the screenshot, faded, so what differs stands out.
        overlay[at] = Math.round(r * 0.3 + 255 * 0.7)
        overlay[at + 1] = Math.round(g * 0.3 + 255 * 0.7)
        overlay[at + 2] = Math.round(b * 0.3 + 255 * 0.7)
      }
    }
  }
  return { compared, differing, regions: acBoxes(marks, width, height, scale), overlay: { width, height, rgba: overlay } }
}

/**
 * Draws an artboard with no runtime, in its own page: the helmet's styles to the head, the holes
 * filled from its script's values; then waits for the fonts and the pictures, and resolves to the
 * box of the frame of `state` (`data-sigma-state`), else of the artboard's first element.
 */
export const ARTBOARD_SCRIPT = (state: string): string => `(async () => {
  const dc = document.querySelector('x-dc')
  if (!dc) throw new Error('no <x-dc>: not an artboard')
  if (dc.querySelector('x-import')) throw new Error('an x-import cannot be drawn offline: write its elements in the artboard')
  const script = document.querySelector('script[data-dc-script]')
  const values = script ? new Function('DCLogic', script.textContent + '\\nreturn new Component().renderVals();')(class {}) : {}
  const fill = (text) => text.replace(/\\{\\{\\s*([A-Za-z0-9_]+)\\s*\\}\\}/g, (all, key) => (key in values ? String(values[key]) : all))
  for (const helmet of [...dc.querySelectorAll('helmet')]) {
    for (const child of [...helmet.children]) document.head.appendChild(child)
    helmet.remove()
  }
  const texts = document.createTreeWalker(dc, NodeFilter.SHOW_TEXT)
  for (let node = texts.nextNode(); node; node = texts.nextNode()) if (node.nodeValue.includes('{{')) node.nodeValue = fill(node.nodeValue)
  for (const el of [...dc.querySelectorAll('*')]) for (const attr of [...el.attributes]) if (attr.value.includes('{{')) el.setAttribute(attr.name, fill(attr.value))
  dc.style.display = 'contents'
  document.body.style.margin = '0'
  await document.fonts.ready
  await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((done) => { img.onload = img.onerror = done }))))
  const frame = document.querySelector('[data-sigma-state="' + CSS.escape(${JSON.stringify(state)}) + '"]') || dc.firstElementChild
  if (!frame) throw new Error('the artboard draws nothing')
  const box = frame.getBoundingClientRect()
  return { x: box.x + window.scrollX, y: box.y + window.scrollY, width: box.width, height: box.height }
})()`

/** Draws the frame of `state` of an artboard at the window's size and density, offline: an address that is not a file fails it. */
export type ArtboardRender = (file: string, state: string, window: WindowMetrics) => Promise<Buffer>

/** The offline render, in Sigma's Chromium, else the machine's Chrome. */
export function playwrightRender(log: (line: string) => void): ArtboardRender {
  return async (file, state, window) => {
    const playwright: PlaywrightApi = await loadPlaywright({ log })
    const args = ['--allow-file-access-from-files', '--font-render-hinting=none']
    let browser
    try {
      browser = await playwright.chromium.launch({ headless: true, args, ...(installedChromium(playwright) === null ? { channel: 'chrome' } : {}) })
    } catch (error) {
      throw new Error(`no Chromium to draw the artboard in: run sigma install-browser, or install Google Chrome (${error instanceof Error ? error.message.split('\n')[0] : String(error)})`)
    }
    try {
      const context = await browser.newContext({ viewport: { width: Math.ceil(window.width), height: Math.ceil(window.height) }, deviceScaleFactor: window.scale, reducedMotion: 'reduce', colorScheme: 'light', serviceWorkers: 'block' })
      const reached: string[] = []
      await context.route('**/*', async (route) => {
        const url = route.request().url()
        if (/^(file|data|blob):/.test(url)) return route.continue()
        reached.push(url)
        return route.abort()
      })
      const page = await context.newPage()
      await page.goto(pathToFileURL(file).href, { waitUntil: 'load', timeout: 30_000 })
      const box = await page.evaluate<{ x: number; y: number; width: number; height: number }>(ARTBOARD_SCRIPT(state))
      if (reached.length > 0) throw new Error(`the artboard reached the network, which a canvas blocks: ${[...new Set(reached)].join(', ')}`)
      return await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide', scale: 'device', type: 'png', clip: box })
    } finally {
      await browser.close()
    }
  }
}

/** `--insets <top>,<bottom>[,<left>,<right>]` in points, or null when it is not that. */
export function parseInsets(text: string): LeftOut | null {
  const parts = text.split(',').map((part) => Number(part.trim()))
  if ((parts.length !== 2 && parts.length !== 4) || parts.some((part) => !Number.isFinite(part) || part < 0)) return null
  const [top = 0, bottom = 0, left = 0, right = 0] = parts
  return { top, bottom, left, right, from: 'given' }
}

/** Compares one screen state's artboard with its screenshot, and writes the overlay. */
export async function compareArtboard(options: { hub: string; app: string; state: string; insets: LeftOut | null; render: ArtboardRender }): Promise<ArtboardCompare> {
  const hub = readHub(options.hub)
  const app = hubApp(hub, options.app)
  const record = readCanvasRecord(hub.design, app.name)
  if (record === null) throw new Error(`${app.name} has no canvas: run sigma init first`)
  const entry = record.states.find((state) => state.id === options.state)
  if (entry === undefined || entry.kind !== 'screen') throw new Error(`${options.state} is not a screen of ${app.name}'s canvas: ${entry === undefined ? 'its sigma.json does not name it' : 'it is a component state'}`)
  const artboard = path.join(hub.design, app.name, entry.artboard)
  if (!existsSync(artboard)) throw new Error(`${artboard}: listed in sigma.json and missing: run sigma init again`)
  const manifest = existsSync(path.join(app.captureDir, 'manifest.json')) ? readCaptureManifest(app.captureDir) : null
  const story = manifest?.stories.find((candidate) => candidate.id === options.state && candidate.platform === record.platform && candidate.status === 'captured')
  const brief = readBrief(app.captureDir, options.state)
  const tree = story === undefined ? null : readTreeOf(app.captureDir)(story)
  const window = tree?.window ?? (brief === null ? null : { width: brief.frame.width, height: brief.frame.height, scale: brief.frame.scale, fontScale: 1 })
  if (window === null) throw new Error(`the capture folder holds no tree of ${options.state}, and no brief names its frame: capture it first`)
  const screenshot = (story === undefined ? undefined : screenshotsOf(app.captureDir, [story]).get(options.state)) ?? (brief?.files.screenshot !== null && brief?.files.screenshot !== undefined && existsSync(brief.files.screenshot) ? brief.files.screenshot : null)
  if (screenshot === null) throw new Error(`no screenshot of ${options.state} in the capture folder: sigma init --cleanup deleted it, or it was never captured. Capture the state again to compare it`)
  const leftOut = options.insets ?? (tree === null ? (brief?.leftOut ?? null) : safeAreaInsetsOf(tree))
  const overlay = overlayFileOf(app.captureDir, options.state)
  // The last run's overlay goes first: what is left is this run's, or nothing.
  rmSync(overlay, { force: true })
  const html = readFileSync(artboard, 'utf8')
  const drawn = decodePng(await options.render(artboard, options.state, window))
  const shot = decodePng(readFileSync(screenshot))
  const diff = diffArtboard({ drawn, shot, scale: window.scale, leftOut })
  mkdirSync(path.dirname(overlay), { recursive: true })
  writeFileSync(overlay, encodePng(diff.overlay))
  const share = diff.compared === 0 ? 1 : diff.differing / diff.compared
  return {
    app: app.name,
    state: options.state,
    artboard,
    screenshot,
    overlay,
    scale: window.scale,
    sizes: { drawn: { width: drawn.width, height: drawn.height }, shot: { width: shot.width, height: shot.height } },
    leftOut,
    compared: diff.compared,
    differing: diff.differing,
    share: Math.round(share * 1e6) / 1e6,
    target: ARTBOARD_TARGET,
    under: share <= ARTBOARD_TARGET,
    toDraw: frameToDraw(html, options.state),
    regions: diff.regions,
  }
}

const acPercent = (share: number): string => `${(Math.round(share * 10000) / 100).toFixed(2)}%`

/** What `sigma compare-artboard` prints. */
export function formatArtboardCompare(result: ArtboardCompare): string {
  const { leftOut } = result
  const lines = [
    `${result.app}/${result.state}: ${acPercent(result.share)} of the pixels differ (${result.differing} of ${result.compared}), target ${acPercent(result.target)}: ${result.under ? 'under it' : 'over it'}${result.toDraw ? '; the frame is still to draw' : ''}`,
    `  compared at ${result.scale} px per point, a channel apart by more than ${ARTBOARD_TOLERANCE} of 255; ${
      leftOut === null
        ? 'nothing left out: no safe area view says where the status bar and the home indicator are (give --insets)'
        : `left out: ${leftOut.top} pt at the top, ${leftOut.bottom} pt at the bottom${leftOut.left + leftOut.right > 0 ? `, ${leftOut.left} pt left, ${leftOut.right} pt right` : ''} (${leftOut.from === 'given' ? 'given' : "a safe area view's insets"})`
    }`,
  ]
  const { drawn, shot } = result.sizes
  if (drawn.width !== shot.width || drawn.height !== shot.height) lines.push(`  size: drawn ${drawn.width} × ${drawn.height} px, screenshot ${shot.width} × ${shot.height} px: what the drawing does not cover differs`)
  lines.push(result.regions.length === 0 ? '  regions: none' : `  regions, in points, the largest first: ${result.regions.map((box) => `${box.x},${box.y} ${box.width}×${box.height}`).join('; ')}`)
  lines.push(`  overlay: ${result.overlay}`)
  return `${lines.join('\n')}\n`
}
