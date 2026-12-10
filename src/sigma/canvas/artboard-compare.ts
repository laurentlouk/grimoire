// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · `sigma compare-artboard`: one drawn frame against the device's screenshot
// ════════════════════════════════════════════════════════════════════════════
//
//  The model pass's loop closes here (issue #283). For one captured state of an app's canvas, a
//  screen (its artboard) or a component's story (its preview in the system):
//    1. its frame is drawn offline in headless Chromium at the device's size and density: the
//       helmet's styles to the head, the script's holes filled, every address outside the app's
//       design folder refused, a file elsewhere on the machine as much as the network. An
//       `<x-import>` cannot be drawn without the canvas's runtime, so it is refused too;
//    2. the screenshot the capture took of the state is read: the one the capture folder holds,
//       else the one its brief names. A component's is cut to the box its story shows it in. It is
//       only read, never kept;
//    3. the two are compared pixel by pixel over the screenshot, less the rows of the status bar and
//       the home indicator: the capture's insets, from a safe area view covering the window, or
//       given with `--insets`. A pixel differs when a channel differs by more than
//       `ARTBOARD_TOLERANCE`; a pixel the drawing does not cover differs;
//    4. every text of the captured tree is looked for as live text in the drawing, in the tree's
//       order, and roughly where the capture measured it (`ARTBOARD_TEXT_SLACK`);
//    5. it prints the share of differing pixels against `ARTBOARD_TARGET`, each text missing or out
//       of place by its reference, each region past `ARTBOARD_REGION_LIMIT`, the differing regions in
//       points, and writes an overlay for the model to look at: the screenshot faded, the differing
//       pixels in magenta, the rows left out tinted. The overlay is in the brief's folder, replaced
//       on the next run, and deleted by `sigma init --cleanup`.
//  It passes when no frame is still to draw, the share is under the target, every text is in place,
//  and no region is past the limit: exit 0, else 1.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { installedChromium, loadPlaywright, type PlaywrightApi } from '../deps.ts'
import { readCaptureManifest, readTreeOf } from '../generator/site.ts'
import { hubApp, readHub } from '../hub.ts'
import { decodePng, encodePng, type Raster } from '../png.ts'
import { elementRefs } from '../refs.ts'
import type { Box, TreeNode, WindowMetrics } from '../types.ts'
import { overlayFileOf, readBrief, readBriefTree, safeAreaInsetsOf, type BriefLine, type LeftOut } from './brief.ts'
import { artboardOfState, frameToDraw } from './frames.ts'
import { screenshotsOf } from './input.ts'
import { designDirOf, readCanvasRecord } from './rewrite.ts'

/** A pixel differs when one of its channels differs by more than this, of 255. */
export const ARTBOARD_TOLERANCE = 16

/**
 * The share of differing pixels a frame is drawn under. Set from a measurement on the fixture
 * `tools/sigma/tests/fixtures/model-canvas/`: a sign-in screen, 390 × 844 points at 3 px per point,
 * its screenshot drawn by CoreText as a device draws it.
 * - The model pass's first drawing, every box and style from the tree, differed by 1.31%.
 * - Its rounds took it to 0.62%: a field's text inset by 1 pt, then each text run moved by a third
 *   of a point. What is left is glyph edges, where CoreText and Chromium set one font apart.
 * So 1.5%, over twice that floor. The share alone misses a small element: that same drawing with a
 * line of text left out differs by 0.77%, with a word left out by 0.79%. The text check catches
 * both; a button left out is 6.51%, over the target, and over the region limit too
 * (model-canvas.test.mjs).
 */
export const ARTBOARD_TARGET = 0.015

/** The rounds a model takes at most to bring a frame to pass (skills/sigma/draw.md). */
export const ARTBOARD_ROUNDS = 4

/**
 * How far, in points, a text's drawing may sit from where the capture measured it: the centre of
 * its drawn glyphs within its captured box grown by this.
 */
export const ARTBOARD_TEXT_SLACK = 8

/**
 * The differing pixels one region may hold, in square points, whatever the share: a block a
 * drawing leaves out (a button, an icon, an image) is one region of solid difference, where glyph
 * edges are thin. Measured on the fixture (model-canvas.test.mjs):
 * - the drawing that passes: its largest region holds 161 pt²;
 * - its footer, a 200 pt line, drawn a point lower: 652 pt², and two points lower: 890 pt²;
 * - the word `back` of its heading left out: 616 pt², as much as a line a point off, so a word is
 *   the text check's to catch, not this limit's;
 * - its sign-in button left out: 17,450 pt².
 * So 2,000 pt²: over what text moved by a point or two draws, far under a button's block.
 */
export const ARTBOARD_REGION_LIMIT = 2000

/** A text of the captured tree the drawing does not hold in place: its reference, its text, its box in the frame, and where it was drawn when it was. */
export type TextFinding = { ref: string; text: string; box: Box; drawn?: Box }

export type ArtboardCompare = {
  app: string
  state: string
  kind: 'screen' | 'component'
  artboard: string
  screenshot: string
  overlay: string
  /** The device's pixels per point. */
  scale: number
  /** The frame's box in the window the state was captured in, points: a screen's is the window. */
  frame: Box
  sizes: { drawn: { width: number; height: number }; shot: { width: number; height: number } }
  leftOut: LeftOut | null
  compared: number
  differing: number
  share: number
  target: number
  /** Whether the share is under the target, with a frame drawn: a frame still to draw is never under. */
  under: boolean
  /** Whether the frame is still the one Sigma wrote to draw. */
  toDraw: boolean
  /** The tree's texts looked for, and those missing (or out of the tree's order) and those out of place. */
  texts: { checked: number; missing: TextFinding[]; misplaced: TextFinding[] }
  /** The differing regions, in points, the largest first: at most 12. */
  regions: Box[]
  /** The regions past the limit, each with its differing pixels in square points. */
  regionsOver: { box: Box; area: number }[]
  regionLimit: number
  /** Whether the frame passes: drawn, under the target, every text in place, no region past the limit. */
  passes: boolean
}

/** A differing region: its box in points, and its differing pixels in square points. */
export type ArtboardRegion = { box: Box; area: number }

/** What the comparison of two pictures finds, and the overlay it paints. */
export type ArtboardDiff = { compared: number; differing: number; regions: ArtboardRegion[]; overlay: Raster }

/**
 * Connected cells of 4 points that hold a differing pixel, as regions in points, the most differing
 * first, at most `limit`. Cells that touch merge: two text lines whose edges differ make one region
 * when their cells touch. That is left as it is: a region says where to look, and its area how much
 * differs there.
 */
function acRegions(marks: Uint8Array, width: number, height: number, scale: number, limit = 12): ArtboardRegion[] {
  const cell = Math.max(1, Math.round(4 * scale))
  const columns = Math.ceil(width / cell)
  const rows = Math.ceil(height / cell)
  const counts = new Uint32Array(columns * rows)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (marks[y * width + x] === 1) {
        const at = Math.floor(y / cell) * columns + Math.floor(x / cell)
        counts[at] = (counts[at] ?? 0) + 1
      }
  const seen = new Uint8Array(columns * rows)
  const regions: { box: Box; pixels: number }[] = []
  for (let start = 0; start < counts.length; start++) {
    if (counts[start] === 0 || seen[start] === 1) continue
    const stack = [start]
    seen[start] = 1
    let [cx0, cy0, cx1, cy1] = [columns, rows, 0, 0]
    let pixels = 0
    while (stack.length > 0) {
      const at = stack.pop() as number
      const cx = at % columns
      const cy = Math.floor(at / columns)
      pixels += counts[at] ?? 0
      cx0 = Math.min(cx0, cx)
      cy0 = Math.min(cy0, cy)
      cx1 = Math.max(cx1, cx + 1)
      cy1 = Math.max(cy1, cy + 1)
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx
        const ny = cy + dy
        if (nx < 0 || ny < 0 || nx >= columns || ny >= rows) continue
        const next = ny * columns + nx
        if ((counts[next] ?? 0) > 0 && seen[next] !== 1) {
          seen[next] = 1
          stack.push(next)
        }
      }
    }
    const x0 = (cx0 * cell) / scale
    const y0 = (cy0 * cell) / scale
    regions.push({ box: { x: acRound(x0), y: acRound(y0), width: acRound(Math.min(width, cx1 * cell) / scale - x0), height: acRound(Math.min(height, cy1 * cell) / scale - y0) }, pixels })
  }
  return regions
    .sort((a, b) => b.pixels - a.pixels || a.box.y - b.box.y || a.box.x - b.box.x)
    .slice(0, limit)
    .map((region) => ({ box: region.box, area: acRound(region.pixels / (scale * scale)) }))
}

const acRound = (value: number): number => Math.round(value * 100) / 100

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
  return { compared, differing, regions: acRegions(marks, width, height, scale), overlay: { width, height, rgba: overlay } }
}

/** A run of live text the drawing holds, in the frame's points. */
export type DrawnText = { text: string; x: number; y: number; width: number; height: number }

/** A text of the captured tree: its reference, its text, its box in the frame's points. */
export type ExpectedText = { ref: string; text: string; box: Box }

const acWords = (text: string): string => text.replace(/\s+/g, ' ').trim()

/**
 * Each expected text looked for in the drawing's live text, in order: as whole words, from where the
 * last one was found. Missing when the drawing does not hold it there (left out, cut, or out of
 * order); misplaced when the centre of its drawn glyphs is outside its captured box grown by `slack`.
 */
export function checkTexts(expected: readonly ExpectedText[], drawn: readonly DrawnText[], slack = ARTBOARD_TEXT_SLACK): { missing: TextFinding[]; misplaced: TextFinding[] } {
  const runs = drawn.map((run) => ({ ...run, words: acWords(run.text) })).filter((run) => run.words !== '')
  const spans: { start: number; end: number; run: (typeof runs)[number] }[] = []
  let stream = ''
  for (const run of runs) {
    if (stream !== '') stream += ' '
    spans.push({ start: stream.length, end: stream.length + run.words.length, run })
    stream += run.words
  }
  // A match starts and ends at a word's edge: `or` is not found inside `Forgot`.
  const findFrom = (words: string, from: number): number => {
    for (let at = stream.indexOf(words, from); at >= 0; at = stream.indexOf(words, at + 1)) {
      const end = at + words.length
      if ((at === 0 || stream[at - 1] === ' ') && (end === stream.length || stream[end] === ' ')) return at
    }
    return -1
  }
  const missing: TextFinding[] = []
  const misplaced: TextFinding[] = []
  let cursor = 0
  for (const entry of expected) {
    const words = acWords(entry.text)
    if (words === '') continue
    const at = findFrom(words, cursor)
    if (at < 0) {
      missing.push({ ref: entry.ref, text: entry.text, box: entry.box })
      continue
    }
    cursor = at + words.length
    const covering = spans.filter((span) => span.start < cursor && span.end > at).map((span) => span.run)
    const x0 = Math.min(...covering.map((run) => run.x))
    const y0 = Math.min(...covering.map((run) => run.y))
    const x1 = Math.max(...covering.map((run) => run.x + run.width))
    const y1 = Math.max(...covering.map((run) => run.y + run.height))
    const cx = (x0 + x1) / 2
    const cy = (y0 + y1) / 2
    const { box } = entry
    if (cx < box.x - slack || cx > box.x + box.width + slack || cy < box.y - slack || cy > box.y + box.height + slack) {
      misplaced.push({ ref: entry.ref, text: entry.text, box, drawn: { x: acRound(x0), y: acRound(y0), width: acRound(x1 - x0), height: acRound(y1 - y0) } })
    }
  }
  return { missing, misplaced }
}

/** A node of the captured tree, or one rebuilt from a brief's lines. */
type TextNode = { type: string; text: string | null; box: Box | null; ref: string; children: TextNode[] }

/** A brief's tree lines as nodes: each line's children are the lines after it one deeper. */
function nodesOfLines(lines: readonly BriefLine[]): TextNode | null {
  const stack: { depth: number; node: TextNode }[] = []
  let root: TextNode | null = null
  for (const line of lines) {
    const node: TextNode = { type: line.type, text: line.text ?? null, box: line.box === undefined ? null : { x: line.box[0], y: line.box[1], width: line.box[2], height: line.box[3] }, ref: line.ref, children: [] }
    while (stack.length > 0 && (stack[stack.length - 1] as { depth: number }).depth >= line.depth) stack.pop()
    const parent = stack[stack.length - 1]
    if (parent === undefined) root ??= node
    else parent.node.children.push(node)
    stack.push({ depth: line.depth, node })
  }
  return root
}

/**
 * The texts of a tree a drawing must hold, in document order: each outermost text element with
 * words and a measured box whose centre is in the frame, its box moved into the frame's points.
 */
export function expectedTextsOf(root: TextNode, frame: Box): ExpectedText[] {
  const found: ExpectedText[] = []
  const visit = (node: TextNode): void => {
    if (node.text !== null && (/Text$/.test(node.type) || node.children.length === 0)) {
      const { box } = node
      if (box !== null && box.width > 0 && box.height > 0 && acWords(node.text) !== '') {
        const cx = box.x + box.width / 2
        const cy = box.y + box.height / 2
        if (cx >= frame.x && cx <= frame.x + frame.width && cy >= frame.y && cy <= frame.y + frame.height) found.push({ ref: node.ref, text: node.text, box: { x: acRound(box.x - frame.x), y: acRound(box.y - frame.y), width: box.width, height: box.height } })
      }
      // A nested text is part of its paragraph.
      return
    }
    node.children.forEach(visit)
  }
  visit(root)
  return found
}

/**
 * Draws an artboard with no runtime, in its own page: the helmet's styles to the head, the holes
 * filled from its script's values; then waits for the fonts and the pictures, and resolves to the
 * box of the frame of `state` (`data-sigma-state`), else of the page's first element, and the runs of
 * live text inside it, in document order, in the frame's points. A component's preview has no
 * `<x-dc>`: it is drawn as it is.
 */
export const ARTBOARD_SCRIPT = (state: string): string => `(async () => {
  const dc = document.querySelector('x-dc')
  const root = dc || document.body
  if (root.querySelector('x-import')) throw new Error('an x-import cannot be drawn offline: write its elements in the artboard')
  if (dc) {
    const script = document.querySelector('script[data-dc-script]')
    const values = script ? new Function('DCLogic', script.textContent + '\\nreturn new Component().renderVals();')(class {}) : {}
    const fill = (text) => text.replace(/\\{\\{\\s*([A-Za-z0-9_]+)\\s*\\}\\}/g, (all, key) => (key in values ? String(values[key]) : all))
    for (const helmet of [...dc.querySelectorAll('helmet')]) {
      for (const child of [...helmet.children]) document.head.appendChild(child)
      helmet.remove()
    }
    const holes = document.createTreeWalker(dc, NodeFilter.SHOW_TEXT)
    for (let node = holes.nextNode(); node; node = holes.nextNode()) if (node.nodeValue.includes('{{')) node.nodeValue = fill(node.nodeValue)
    for (const el of [...dc.querySelectorAll('*')]) for (const attr of [...el.attributes]) if (attr.value.includes('{{')) el.setAttribute(attr.name, fill(attr.value))
    dc.style.display = 'contents'
  }
  document.body.style.margin = '0'
  await document.fonts.ready
  await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((done) => { img.onload = img.onerror = done }))))
  const frame = root.querySelector('[data-sigma-state="' + CSS.escape(${JSON.stringify(state)}) + '"]') || root.firstElementChild
  if (!frame) throw new Error('the artboard draws nothing')
  const box = frame.getBoundingClientRect()
  const texts = []
  const walker = document.createTreeWalker(frame, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeValue.trim() === '') continue
    const range = document.createRange()
    range.selectNodeContents(node)
    const at = range.getBoundingClientRect()
    if (at.width === 0 || at.height === 0) continue
    texts.push({ text: node.nodeValue, x: at.x - box.x, y: at.y - box.y, width: at.width, height: at.height })
  }
  return { box: { x: box.x + window.scrollX, y: box.y + window.scrollY, width: box.width, height: box.height }, texts }
})()`

/** A frame drawn offline: its picture at the device's density, and its runs of live text. */
export type ArtboardDrawing = { png: Buffer; texts: DrawnText[] }

/**
 * Draws the frame of `state` of an artboard at the window's size and density, offline: an address
 * that is not a file under `root` (the app's design folder), nor data, fails it.
 */
export type ArtboardRender = (file: string, state: string, window: WindowMetrics, root: string) => Promise<ArtboardDrawing>

/** The offline render, in Sigma's Chromium, else the machine's Chrome. */
export function playwrightRender(log: (line: string) => void): ArtboardRender {
  return async (file, state, window, root) => {
    const playwright: PlaywrightApi = await loadPlaywright({ log })
    const args = ['--allow-file-access-from-files', '--font-render-hinting=none']
    let browser
    try {
      browser = await playwright.chromium.launch({ headless: true, args, ...(installedChromium(playwright) === null ? { channel: 'chrome' } : {}) })
    } catch (error) {
      throw new Error(`no Chromium to draw the artboard in: run sigma install-browser, or install Google Chrome (${error instanceof Error ? error.message.split('\n')[0] : String(error)})`)
    }
    const inside = path.resolve(root) + path.sep
    // The Claude Design viewer serves `./support.js` beside every artboard; Sigma writes none, so the
    // compare stands in for it with an empty script, as the viewer provides it, never a failed load.
    const provided = path.join(path.dirname(path.resolve(file)), 'support.js')
    try {
      const context = await browser.newContext({ viewport: { width: Math.ceil(window.width), height: Math.ceil(window.height) }, deviceScaleFactor: window.scale, reducedMotion: 'reduce', colorScheme: 'light', serviceWorkers: 'block' })
      const reached: string[] = []
      const outside: string[] = []
      await context.route('**/*', async (route) => {
        const url = route.request().url()
        if (/^(data|blob):/.test(url)) return route.continue()
        if (/^file:/.test(url)) {
          let at = ''
          try {
            at = path.resolve(fileURLToPath(url))
          } catch {
            // A file address that names no path is outside.
          }
          if (at === provided && !existsSync(at)) return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' })
          if (at.startsWith(inside)) return route.continue()
          outside.push(url)
          return route.abort()
        }
        reached.push(url)
        return route.abort()
      })
      const page = await context.newPage()
      await page.goto(pathToFileURL(file).href, { waitUntil: 'load', timeout: 30_000 })
      const drawn = await page.evaluate<{ box: Box; texts: DrawnText[] }>(ARTBOARD_SCRIPT(state))
      if (reached.length > 0) throw new Error(`the artboard reached the network, which a canvas blocks: ${[...new Set(reached)].join(', ')}`)
      if (outside.length > 0) throw new Error(`the artboard read a file outside the app's design folder, which a canvas cannot: ${[...new Set(outside)].join(', ')}`)
      const png = await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide', scale: 'device', type: 'png', clip: drawn.box })
      return { png, texts: drawn.texts }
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

/** The part of a picture a box in points covers, at `scale` pixels per point. */
function acCrop(shot: Raster, box: Box, scale: number): Raster {
  const x0 = Math.max(0, Math.round(box.x * scale))
  const y0 = Math.max(0, Math.round(box.y * scale))
  const width = Math.max(0, Math.min(shot.width - x0, Math.round(box.width * scale)))
  const height = Math.max(0, Math.min(shot.height - y0, Math.round(box.height * scale)))
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) rgba.set(shot.rgba.subarray(((y0 + y) * shot.width + x0) * 4, ((y0 + y) * shot.width + x0 + width) * 4), y * width * 4)
  return { width, height, rgba }
}

/** A captured tree as the text check reads it, each element with its reference. */
function acTextTree(node: TreeNode, refs: ReadonlyMap<TreeNode, string>): TextNode {
  return { type: node.type, text: node.text, box: node.box, ref: refs.get(node) ?? '', children: node.children.map((child) => acTextTree(child, refs)) }
}

/** Compares one state's frame with its screenshot, and writes the overlay. */
export async function compareArtboard(options: { hub: string; app: string; state: string; insets: LeftOut | null; render: ArtboardRender }): Promise<ArtboardCompare> {
  const hub = readHub(options.hub)
  const app = hubApp(hub, options.app)
  const record = readCanvasRecord(hub.design, app.name)
  if (record === null) throw new Error(`${app.name} has no canvas: run sigma init first`)
  const entry = record.states.find((state) => state.id === options.state)
  if (entry === undefined) throw new Error(`${options.state} is not a state of ${app.name}'s canvas: its sigma.json does not name it`)
  const design = designDirOf(hub.design, app.name)
  const artboard = path.join(design, artboardOfState(entry))
  if (!existsSync(artboard)) throw new Error(`${artboard}: listed in sigma.json and missing: run sigma init again`)
  const manifest = existsSync(path.join(app.captureDir, 'manifest.json')) ? readCaptureManifest(app.captureDir) : null
  const story = manifest?.stories.find((candidate) => candidate.id === options.state && candidate.platform === record.platform && candidate.status === 'captured')
  const brief = readBrief(app.captureDir, options.state)
  const tree = story === undefined ? null : readTreeOf(app.captureDir)(story)
  const window = tree?.window ?? (brief === null ? null : { width: brief.frame.width, height: brief.frame.height, scale: brief.frame.scale, fontScale: 1 })
  if (window === null) throw new Error(`the capture folder holds no tree of ${options.state}, and no brief names its frame: capture it first`)
  // A screen's frame is its window; a component's, the box its story shows it in, which its brief names.
  if (entry.kind === 'component' && brief === null) throw new Error(`${options.state} is a component's story, compared in the box its brief names, and it has no brief: run sigma init again, or capture the state`)
  const frame: Box = entry.kind === 'component' && brief !== null ? { x: brief.frame.x, y: brief.frame.y, width: brief.frame.width, height: brief.frame.height } : { x: 0, y: 0, width: window.width, height: window.height }
  const screenshot = (story === undefined ? undefined : screenshotsOf(app.captureDir, [story]).get(options.state)) ?? (brief?.screenshot !== null && brief?.screenshot !== undefined && existsSync(brief.screenshot) ? brief.screenshot : null)
  if (screenshot === null) throw new Error(`no screenshot of ${options.state} in the capture folder: sigma init --cleanup deleted it, or it was never captured. Capture the state again to compare it`)
  const leftOut = entry.kind === 'component' ? null : (options.insets ?? (tree === null ? (brief?.leftOut ?? null) : safeAreaInsetsOf(tree)))
  const overlay = overlayFileOf(app.captureDir, options.state)
  // The last run's overlay goes first: what is left is this run's, or nothing.
  rmSync(overlay, { force: true })
  const html = readFileSync(artboard, 'utf8')
  const drawing = await options.render(artboard, options.state, window, design)
  const drawn = decodePng(drawing.png)
  const whole = decodePng(readFileSync(screenshot))
  const shot = entry.kind === 'component' ? acCrop(whole, frame, window.scale) : whole
  const diff = diffArtboard({ drawn, shot, scale: window.scale, leftOut })
  mkdirSync(path.dirname(overlay), { recursive: true })
  writeFileSync(overlay, encodePng(diff.overlay))
  const share = diff.compared === 0 ? 1 : diff.differing / diff.compared
  const toDraw = frameToDraw(html, options.state)
  const textRoot = tree !== null ? acTextTree(tree.root, elementRefs(app.name, record.platform, options.state, tree)) : brief === null ? null : nodesOfLines(readBriefTree(brief))
  const expected = textRoot === null ? [] : expectedTextsOf(textRoot, frame)
  const texts = checkTexts(expected, drawing.texts)
  const regionsOver = diff.regions.filter((region) => region.area > ARTBOARD_REGION_LIMIT)
  const under = !toDraw && share <= ARTBOARD_TARGET
  return {
    app: app.name,
    state: options.state,
    kind: entry.kind,
    artboard,
    screenshot,
    overlay,
    scale: window.scale,
    frame,
    sizes: { drawn: { width: drawn.width, height: drawn.height }, shot: { width: shot.width, height: shot.height } },
    leftOut,
    compared: diff.compared,
    differing: diff.differing,
    share: Math.round(share * 1e6) / 1e6,
    target: ARTBOARD_TARGET,
    under,
    toDraw,
    texts: { checked: expected.length, ...texts },
    regions: diff.regions.map((region) => region.box),
    regionsOver,
    regionLimit: ARTBOARD_REGION_LIMIT,
    passes: under && texts.missing.length === 0 && texts.misplaced.length === 0 && regionsOver.length === 0,
  }
}

const acPercent = (share: number): string => `${(Math.round(share * 10000) / 100).toFixed(2)}%`

const acBox = (box: Box): string => `${box.x},${box.y} ${box.width}×${box.height}`

/** What `sigma compare-artboard` prints. */
export function formatArtboardCompare(result: ArtboardCompare): string {
  const { leftOut, texts } = result
  const lines = [`${result.app}/${result.state}: ${acPercent(result.share)} of the pixels differ (${result.differing} of ${result.compared}), target ${acPercent(result.target)}: ${result.under ? 'under it' : 'over it'}`]
  if (result.toDraw) lines.push('  still to draw: no model drew this frame yet, so it is over the target whatever it shares')
  const placed = texts.checked - texts.missing.length - texts.misplaced.length
  lines.push(`  texts: ${placed} of ${texts.checked} in place`)
  for (const finding of texts.missing) lines.push(`  missing text ${JSON.stringify(finding.text)} (${finding.ref}), captured at ${acBox(finding.box)}: not drawn, or not in the tree's order`)
  for (const finding of texts.misplaced) lines.push(`  misplaced text ${JSON.stringify(finding.text)} (${finding.ref}), captured at ${acBox(finding.box)}, drawn at ${finding.drawn === undefined ? 'nowhere' : acBox(finding.drawn)}`)
  lines.push(
    result.regionsOver.length === 0
      ? `  regions past ${result.regionLimit} pt²: none`
      : `  regions past ${result.regionLimit} pt²: ${result.regionsOver.map((region) => `${acBox(region.box)} (${region.area} pt²)`).join('; ')}`,
  )
  lines.push(
    `  compared at ${result.scale} px per point, a channel apart by more than ${ARTBOARD_TOLERANCE} of 255; ${
      result.kind === 'component'
        ? `the screenshot cut to the story's box, ${acBox(result.frame)}`
        : leftOut === null
          ? 'nothing left out: no safe area view says where the status bar and the home indicator are (give --insets)'
          : `left out: ${leftOut.top} pt at the top, ${leftOut.bottom} pt at the bottom${leftOut.left + leftOut.right > 0 ? `, ${leftOut.left} pt left, ${leftOut.right} pt right` : ''} (${leftOut.from === 'given' ? 'given' : "a safe area view's insets"})`
    }`,
  )
  const { drawn, shot } = result.sizes
  if (drawn.width !== shot.width || drawn.height !== shot.height) lines.push(`  size: drawn ${drawn.width} × ${drawn.height} px, screenshot ${shot.width} × ${shot.height} px: what the drawing does not cover differs`)
  lines.push(result.regions.length === 0 ? '  regions: none' : `  regions, in points, the most differing first: ${result.regions.map(acBox).join('; ')}`)
  lines.push(`  overlay: ${result.overlay}`)
  lines.push(`  ${result.passes ? 'passes' : 'fails'}`)
  return `${lines.join('\n')}\n`
}
