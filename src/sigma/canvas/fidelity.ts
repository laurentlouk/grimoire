// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · fidelity: each screen artboard drawn offline, measured against the device
// ════════════════════════════════════════════════════════════════════════════
//
//  `sigma fidelity --hub <dir>` (and `sigma init --fidelity`, before it deletes the pictures). Per
//  screen state of each app's screens canvas:
//    1. its artboard (`screens/project/<file>.dc.html`) is drawn in headless Chromium, offline, as
//       the canvas draws it: the holes filled from its script, each `x-import` the boxes its frame
//       names (ARTBOARD_SCRIPT). The frame of that state is taken at the device's density;
//    2. the screenshot the capture took of the state on the device is read. It is used for this
//       measure only: never kept, never drawn (spec: no pictures kept);
//    3. the two are compared pixel by pixel, the status bar and the home indicator left out (the
//       safe area's insets, as the capture recorded them). A pixel differs when a channel differs by
//       more than `FIDELITY_TOLERANCE`;
//    4. each differing pixel is put in the first category whose region holds it (fidelityRegions):
//       native blur or shadow (a shadow's ring, a blur view's box, less what is painted over them),
//       text anti-aliasing (a text element's box, and only a glyph edge's pixel: fdAntialiased), an
//       animation still moving (a spinner, an animated element of a state captured moving). A
//       category holds when its differing share of its region is at most its threshold. What no
//       category holds is unexplained, reported as boxes in points.
//  A state matches when nothing is unexplained and every category holds.

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { installedChromium, loadPlaywright, type PlaywrightApi, type PlaywrightBrowser } from '../deps.ts'
import { readCaptureManifest, readTreeOf } from '../generator/site.ts'
import { hubApp, readHub, type HubApp } from '../hub.ts'
import { decodePng, type Raster } from '../png.ts'
import type { Box, CollectedTree, ManifestStory, TreeNode } from '../types.ts'

/** A pixel differs when one of its channels differs by more than this, of 255. */
export const FIDELITY_TOLERANCE = 2

/**
 * The categories a differing pixel may be explained by, in the order a pixel is put in one, each
 * with the share of its region that may differ. Where each threshold comes from: sigma fidelity on
 * 27 screen states of one app's capture, iOS simulator (iPhone 18 Pro, 3 px per point), one embedded
 * font family and the system font.
 *   • text 8%: the anti-aliased share of the text's pixels was 0.77% to 7.12% (median 3.93%, 24 of
 *     the 27 at most 4.87%) over the 27 states' 12.6 million text pixels; 8% is the largest, rounded up;
 *   • motion 40%: one sample, a native spinner, 35.28% of its 11,772 pixels; rounded up to the tens;
 *   • shadow 50%: no sample. The 27 states hold no native shadow, and their 7 blur views are covered
 *     whole by what is painted over them. Provisional until a capture with shadows measures one.
 */
export const FIDELITY_CATEGORIES = [
  { key: 'shadow', name: 'native blur or shadow', threshold: 0.5 },
  { key: 'text', name: 'text anti-aliasing (iOS CoreText vs Chrome)', threshold: 0.08 },
  { key: 'motion', name: 'an animation still moving', threshold: 0.4 },
] as const

export type FidelityCategory = (typeof FIDELITY_CATEGORIES)[number]['key']

export type CategoryMeasure = { key: FidelityCategory; name: string; region: number; differing: number; share: number; threshold: number; holds: boolean }

/** One state's measure: the pixels compared, those that differ, by category, and the boxes no category explains. */
export type StateFidelity = {
  app: string
  id: string
  artboard: string
  /** The device's pixels per point. */
  scale: number
  /**
   * Rows and columns left out, in points: the safe area's insets as the capture recorded them, else
   * as a full-window safe area view of the tree holds its children; null when neither says.
   */
  leftOut: { top: number; right: number; bottom: number; left: number; from: 'window' | 'safe area view' } | null
  /** When the drawing and the screenshot differ in size: both, in pixels; the overlap is compared. */
  sizes: { drawn: { width: number; height: number }; shot: { width: number; height: number } } | null
  compared: number
  differing: number
  categories: CategoryMeasure[]
  unexplained: { differing: number; boxes: Box[] }
  matches: boolean
}

/** A state not measured, and why. */
export type FidelitySkip = { app: string; id: string; why: string }

/**
 * The states measured; those skipped (nothing to measure them against); and those whose artboard
 * failed to draw (it reached the network, it has no frame for the state): each a failure of its own.
 */
export type FidelityReport = { states: StateFidelity[]; skipped: FidelitySkip[]; failed: FidelitySkip[] }

type Region = { x0: number; y0: number; x1: number; y1: number }

type Insets = { top: number; right: number; bottom: number; left: number }

/** The insets a safe area view covering the window holds its children at: a capture that recorded none still shows them. */
export function safeAreaInsetsOf(tree: CollectedTree): Insets | null {
  const { width, height } = tree.window
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.5
  for (const node of fdNodes(tree.root)) {
    const box = node.box
    if (!/SafeAreaView$/.test(node.type) || box === null || !near(box.x, 0) || !near(box.y, 0) || !near(box.width, width) || !near(box.height, height)) continue
    const held = node.children.flatMap((child) => (child.box !== null && child.box.width > 0 && child.box.height > 0 ? [child.box] : []))
    if (held.length === 0) continue
    const round = (value: number): number => Math.max(0, Math.round(value * 100) / 100)
    return {
      top: round(Math.min(...held.map((at) => at.y))),
      right: round(width - Math.max(...held.map((at) => at.x + at.width))),
      bottom: round(height - Math.max(...held.map((at) => at.y + at.height))),
      left: round(Math.min(...held.map((at) => at.x))),
    }
  }
  return null
}

/** Every node of a tree. */
const fdNodes = (node: TreeNode): TreeNode[] => [node, ...node.children.flatMap(fdNodes)]

const fdNumber = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

/** A box in points as a pixel region at `scale`, `grow` points wider on each side. */
const fdRegion = (box: Box, scale: number, grow = 0): Region => ({
  x0: Math.floor((box.x - grow) * scale),
  y0: Math.floor((box.y - grow) * scale),
  x1: Math.ceil((box.x + box.width + grow) * scale),
  y1: Math.ceil((box.y + box.height + grow) * scale),
})

const fdInside = (region: Region, x: number, y: number): boolean => x >= region.x0 && x < region.x1 && y >= region.y0 && y < region.y1

/** A part of a category's region: a box, less the boxes in it that are another element's own paint. */
export type FidelityArea = { include: Region; exclude: Region[] }

/** Whether an element paints something of its own: a colour, text, a picture, a gradient, a drawing, an input. */
const fdPaints = (node: TreeNode): boolean => {
  const background = node.style['backgroundColor']
  return (
    node.text !== null ||
    node.asset !== undefined ||
    (node.images ?? []).length > 0 ||
    (node.gradients ?? []).length > 0 ||
    node.svg !== undefined ||
    node.input !== undefined ||
    (typeof background === 'string' && background !== 'transparent' && !/^#(?:[0-9a-f]{3}0|[0-9a-f]{6}00)$/i.test(background) && !/rgba\([^)]*,\s*0\s*\)$/.test(background)) ||
    fdNumber(node.style['borderWidth']) > 0
  )
}

/** Whether an Animated component renders this element first: the hosts an animation moves. */
const fdAnimated = (node: TreeNode, parent: TreeNode | null): boolean => {
  const animated = (owners: readonly string[]): number => owners.filter((owner) => /^Animated|^AnimatedComponent|Animated\(/.test(owner)).length
  return animated(node.owners) > (parent === null ? 0 : animated(parent.owners))
}

/**
 * The regions of each category in a tree, as areas:
 *   • native blur or shadow: the ring a shadow casts round its element (not the element's own box),
 *     and a blur view's box, each less what elements painted after it (its children, those over it)
 *     paint of their own. A picture missing over a blur is never the blur's;
 *   • text: a text element's box and a point round it (inputs and svg text too);
 *   • motion: what keeps moving under the capture's reduced motion: a native spinner's box always,
 *     and, in a state the capture recorded moving (`moving`), the boxes of the elements an Animated
 *     component renders. Never the whole frame.
 */
export function fidelityRegions(tree: CollectedTree, moving: boolean): Record<FidelityCategory, FidelityArea[]> {
  const { scale } = tree.window
  const order: { node: TreeNode; parent: TreeNode | null }[] = []
  const walk = (node: TreeNode, parent: TreeNode | null): void => {
    order.push({ node, parent })
    for (const child of node.children) walk(child, node)
  }
  walk(tree.root, null)
  const painted = order.map(({ node }) => (node.box !== null && node.box.width > 0 && node.box.height > 0 && fdPaints(node) ? fdRegion(node.box, scale) : null))
  const overlaps = (a: Region, b: Region): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
  /** What the elements after the one at `index` paint over `area`. */
  const paintedAfter = (index: number, area: Region): Region[] => painted.slice(index + 1).flatMap((region) => (region !== null && overlaps(region, area) ? [region] : []))
  const areas: Record<FidelityCategory, FidelityArea[]> = { shadow: [], text: [], motion: [] }
  order.forEach(({ node, parent }, index) => {
    if (node.box === null) return
    const style = node.style
    const own = fdRegion(node.box, scale)
    if (/Blur|VisualEffect/.test(node.type)) areas.shadow.push({ include: own, exclude: paintedAfter(index, own) })
    const offset = (style['shadowOffset'] ?? {}) as Record<string, unknown>
    const spread = fdNumber(style['shadowRadius']) + Math.max(Math.abs(fdNumber(offset['width'])), Math.abs(fdNumber(offset['height'])))
    const cast = typeof style['shadowColor'] === 'string' && fdNumber(style['shadowOpacity']) > 0 && spread > 0 ? spread : fdNumber(style['elevation'])
    if (cast > 0) {
      const ring = fdRegion(node.box, scale, cast)
      areas.shadow.push({ include: ring, exclude: [own, ...paintedAfter(index, ring)] })
    }
    const isText = node.text !== null && (/Text$/.test(node.type) || node.children.length === 0)
    if (isText || node.input !== undefined || /TextInput/.test(node.type) || node.type === 'RNSVGText') areas.text.push({ include: fdRegion(node.box, scale, 1), exclude: [] })
    if (/ActivityIndicator/.test(node.type) || (moving && fdAnimated(node, parent) && node.box.width > 0 && node.box.height > 0)) areas.motion.push({ include: own, exclude: [] })
  })
  return areas
}

/**
 * Whether a differing pixel is anti-aliasing: a glyph's edge set with another coverage, or a pixel
 * apart. Each image's pixel lies, channel by channel, within the darkest and the lightest of the
 * other's pixels one pixel round it. A glyph missing, or out of place by more, is not: its pixels
 * have nothing like them in the other image.
 */
function fdAntialiased(drawn: Raster, shot: Raster, x: number, y: number): boolean {
  const within = (from: Raster, to: Raster): boolean => {
    const at = (y * from.width + x) * 4
    for (let channel = 0; channel < 3; channel++) {
      let low = 255
      let high = 0
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= to.width || ny >= to.height) continue
          const value = to.rgba[(ny * to.width + nx) * 4 + channel] ?? 0
          low = Math.min(low, value)
          high = Math.max(high, value)
        }
      }
      const value = from.rgba[at + channel] ?? 0
      if (value < low - FIDELITY_TOLERANCE || value > high + FIDELITY_TOLERANCE) return false
    }
    return true
  }
  return within(drawn, shot) && within(shot, drawn)
}

/** Connected cells of `cell` pixels that hold a differing pixel, as boxes in points, the largest first, at most `limit`. */
function fdBoxes(marks: Uint8Array, width: number, height: number, scale: number, limit = 12): Box[] {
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
 * The measure of one state: `drawn` (the artboard's frame at the device's density) against `shot`
 * (the device's screenshot), each differing pixel put in its category or left unexplained.
 */
export function measureFidelity(input: { app: string; id: string; artboard: string; tree: CollectedTree; drawn: Raster; shot: Raster; moving: boolean }): StateFidelity {
  const { drawn, shot, tree } = input
  const scale = tree.window.scale
  const width = Math.min(drawn.width, shot.width)
  const height = Math.min(drawn.height, shot.height)
  const recorded = tree.window.insets ?? null
  const insets = recorded ?? safeAreaInsetsOf(tree)
  const top = insets === null ? 0 : Math.ceil(insets.top * scale)
  const bottom = insets === null ? height : height - Math.ceil(insets.bottom * scale)
  const left = insets === null ? 0 : Math.ceil(insets.left * scale)
  const right = insets === null ? width : width - Math.ceil(insets.right * scale)
  const regions = fidelityRegions(tree, input.moving)
  const regionCount = Object.fromEntries(FIDELITY_CATEGORIES.map((category) => [category.key, 0])) as Record<FidelityCategory, number>
  const differingIn = Object.fromEntries(FIDELITY_CATEGORIES.map((category) => [category.key, 0])) as Record<FidelityCategory, number>
  const unexplained = new Uint8Array(width * height)
  let compared = 0
  let differing = 0
  let lost = 0
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      compared += 1
      const a = (y * drawn.width + x) * 4
      const b = (y * shot.width + x) * 4
      let differs = false
      for (let channel = 0; channel < 3; channel++) if (Math.abs((drawn.rgba[a + channel] ?? 0) - (shot.rgba[b + channel] ?? 0)) > FIDELITY_TOLERANCE) differs = true
      let category: FidelityCategory | null = null
      for (const { key } of FIDELITY_CATEGORIES) {
        if (regions[key].some((area) => fdInside(area.include, x, y) && !area.exclude.some((r) => fdInside(r, x, y)))) {
          category = key
          break
        }
      }
      if (category !== null) regionCount[category] += 1
      if (!differs) continue
      differing += 1
      // In a text box, only a glyph edge a pixel apart is anti-aliasing: a glyph out of place is not.
      if (category === 'text' && !fdAntialiased(drawn, shot, x, y)) category = null
      if (category !== null) differingIn[category] += 1
      else {
        unexplained[y * width + x] = 1
        lost += 1
      }
    }
  }
  const share = (part: number, whole: number): number => (whole === 0 ? 0 : Math.round((part / whole) * 1e6) / 1e6)
  const categories = FIDELITY_CATEGORIES.map(({ key, name, threshold }): CategoryMeasure => {
    const measured = share(differingIn[key], regionCount[key])
    return { key, name, region: regionCount[key], differing: differingIn[key], share: measured, threshold, holds: measured <= threshold }
  })
  const sameSize = drawn.width === shot.width && drawn.height === shot.height
  return {
    app: input.app,
    id: input.id,
    artboard: input.artboard,
    scale,
    leftOut: insets === null ? null : { top: insets.top, right: insets.right, bottom: insets.bottom, left: insets.left, from: recorded !== null ? 'window' : 'safe area view' },
    sizes: sameSize ? null : { drawn: { width: drawn.width, height: drawn.height }, shot: { width: shot.width, height: shot.height } },
    compared,
    differing,
    categories,
    unexplained: { differing: lost, boxes: fdBoxes(unexplained, width, height, scale) },
    matches: lost === 0 && sameSize && categories.every((category) => category.holds),
  }
}

/**
 * Draws an artboard as the canvas draws it, with no runtime, in its own page: the helmet's styles to
 * the head, the holes filled from its script's values, each `x-import` the boxes its frame names with
 * its markup placed where the frame says. Waits for the fonts and the pictures, and resolves to the
 * box of the frame of `state` (`data-sigma-state`).
 */
export const ARTBOARD_SCRIPT = (state: string): string => `(async () => {
  const dc = document.querySelector('x-dc')
  if (!dc || !dc.firstElementChild) throw new Error('no <x-dc> with an element: not an artboard')
  const script = document.querySelector('script[data-dc-script]')
  const values = script ? new Function('DCLogic', script.textContent + '\\nreturn new Component().renderVals();')(class {}) : {}
  const hole = (text) => {
    const found = /^\\s*\\{\\{\\s*([A-Za-z0-9_]+)\\s*\\}\\}\\s*$/.exec(text)
    return found ? values[found[1]] : undefined
  }
  for (const helmet of [...dc.querySelectorAll('helmet')]) {
    for (const child of [...helmet.children]) document.head.appendChild(child)
    helmet.remove()
  }
  const texts = document.createTreeWalker(dc, NodeFilter.SHOW_TEXT)
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const value = hole(node.nodeValue)
    if (value !== undefined) node.nodeValue = String(value)
  }
  const bundle = document.querySelector('script[src$="components/bundle.js"]')
  const base = bundle ? new URL('../', bundle.src).href : ''
  for (const el of [...dc.querySelectorAll('x-import')].reverse()) {
    const children = [...el.childNodes].filter((n) => n.nodeType === 1 || (n.nodeType === 3 && n.nodeValue.trim() !== ''))
    const frame = hole(el.getAttribute('frame') || '')
    const at = { next: 0 }
    const draw = (items) => items.flatMap((item) => {
      if (typeof item === 'number') {
        const placed = children.slice(at.next, at.next + item)
        at.next += item
        return placed
      }
      const box = document.createElement('div')
      for (const [key, value] of Object.entries(item.s || {})) box.style[key] = value
      if (item.a) Object.assign(box.style, { backgroundImage: 'url("' + base + item.a.src + '")', backgroundSize: item.a.size, backgroundRepeat: item.a.repeat ? 'repeat' : 'no-repeat', backgroundPosition: item.a.repeat ? '0 0' : 'center' })
      box.append(...draw(item.c || []))
      return [box]
    })
    const boxes = draw(Array.isArray(frame) ? frame : [children.length])
    el.replaceWith(...boxes, ...children.slice(at.next))
  }
  dc.style.display = 'contents'
  document.body.style.margin = '0'
  await document.fonts.ready
  await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((done) => { img.onload = img.onerror = done }))))
  const frame = document.querySelector('[data-sigma-state="' + CSS.escape(${JSON.stringify(state)}) + '"]')
  if (!frame) throw new Error('the artboard has no frame for this state')
  // The frame alone, at the page's corner: the other states of a sheet stay out of the picture.
  document.body.replaceChildren(frame)
  await document.fonts.ready
  const box = frame.getBoundingClientRect()
  return { x: box.x, y: box.y, width: box.width, height: box.height }
})()`

/** Chromium as the measure draws in it: file pages may load the fonts and pictures beside them. */
export const launchForFidelity = (playwright: PlaywrightApi): Promise<PlaywrightBrowser> => playwright.chromium.launch({ headless: true, args: ['--allow-file-access-from-files', '--font-render-hinting=none'] })

/** Draws one state's frame of an artboard at the device's size and density, offline: any address that is not a file fails it. */
export async function drawFrame(browser: PlaywrightBrowser, file: string, state: string, window: { width: number; height: number; scale: number }): Promise<Buffer> {
  const context = await browser.newContext({ viewport: { width: Math.ceil(window.width), height: Math.ceil(window.height) }, deviceScaleFactor: window.scale, reducedMotion: 'reduce', colorScheme: 'light', serviceWorkers: 'block' })
  try {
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
    if (reached.length > 0) throw new Error(`the artboard reached the network: ${[...new Set(reached)].join(', ')}`)
    return await page.screenshot({ fullPage: false, animations: 'disabled', caret: 'hide', scale: 'device', type: 'png', clip: { x: box.x, y: box.y, width: box.width, height: box.height } })
  } finally {
    await context.close()
  }
}

type Sidecar = { states: { id: string; kind: string; artboard?: string }[] }

/** Measures each screen state of one app (or those `only` names): its artboard drawn, against the screenshot its capture kept. */
export async function measureApp(app: HubApp, design: string, options: { playwright: PlaywrightApi; only?: readonly string[] }): Promise<FidelityReport> {
  let browser: PlaywrightBrowser | null = null
  try {
    return await measureWith(app, design, options.only, async () => (browser ??= await launchForFidelity(options.playwright)))
  } finally {
    if (browser !== null) await (browser as PlaywrightBrowser).close()
  }
}

async function measureWith(app: HubApp, design: string, only: readonly string[] | undefined, browserOf: () => Promise<PlaywrightBrowser>): Promise<FidelityReport> {
  const sidecarFile = path.join(design, 'sigma.json')
  if (!existsSync(sidecarFile)) return { states: [], skipped: [{ app: app.name, id: '*', why: `no ${sidecarFile}: run sigma init first` }], failed: [] }
  const sidecar = JSON.parse(readFileSync(sidecarFile, 'utf8')) as Sidecar
  const manifest = existsSync(path.join(app.captureDir, 'manifest.json')) ? readCaptureManifest(app.captureDir) : null
  const treeOf = readTreeOf(app.captureDir)
  const states: StateFidelity[] = []
  const skipped: FidelitySkip[] = []
  const failed: FidelitySkip[] = []
  for (const state of sidecar.states) {
    if (state.kind !== 'screen' || state.artboard === undefined) continue
    if (only !== undefined && only.length > 0 && !only.includes(state.id)) continue
    const story: ManifestStory | undefined = manifest?.stories.find((entry) => entry.id === state.id && entry.status === 'captured' && entry.platform !== 'web')
    const tree = story === undefined ? null : treeOf(story)
    const shotFile = story?.image ? path.join(app.captureDir, 'images', `${story.image.hash}.png`) : null
    if (story === undefined || tree === null) {
      skipped.push({ app: app.name, id: state.id, why: 'the capture folder holds no tree of it' })
      continue
    }
    if (shotFile === null || !existsSync(shotFile)) {
      skipped.push({ app: app.name, id: state.id, why: "no screenshot of it in the capture folder: sigma init deletes them; run it with --fidelity, or sigma capture first" })
      continue
    }
    const artboard = path.join(design, state.artboard)
    let drawn: Raster
    try {
      drawn = decodePng(await drawFrame(await browserOf(), artboard, state.id, tree.window))
    } catch (error) {
      // One artboard that reaches the network (or does not draw) fails its state: the others are still measured.
      failed.push({ app: app.name, id: state.id, why: error instanceof Error ? error.message : String(error) })
      continue
    }
    const shot = decodePng(readFileSync(shotFile))
    states.push(measureFidelity({ app: app.name, id: state.id, artboard: state.artboard, tree, drawn, shot, moving: story.clip !== null }))
  }
  return { states, skipped, failed }
}

const fdPercent = (share: number): string => `${(Math.round(share * 10000) / 100).toFixed(2)}%`

/** What the measure prints: per state, the share that differs, each category with its threshold, the unexplained boxes, the verdict. */
export function formatFidelity(report: FidelityReport): string {
  const lines: string[] = [`A pixel differs when a channel differs by more than ${FIDELITY_TOLERANCE} of 255.`]
  for (const state of report.states) {
    const leftOut = state.leftOut === null ? 'no insets captured: the whole screen compared' : `left out: ${state.leftOut.top} pt at the top, ${state.leftOut.bottom} pt at the bottom${state.leftOut.left + state.leftOut.right > 0 ? `, ${state.leftOut.left} pt left, ${state.leftOut.right} pt right` : ''}${state.leftOut.from === 'safe area view' ? ' (the capture recorded no insets: those its safe area view holds its children at)' : ''}`
    lines.push(`${state.app}/${state.id}: ${fdPercent(state.compared === 0 ? 0 : state.differing / state.compared)} of ${state.compared} pixels differ (${state.differing}); ${leftOut}`)
    if (state.sizes !== null) lines.push(`  size: drawn ${state.sizes.drawn.width} × ${state.sizes.drawn.height}, screenshot ${state.sizes.shot.width} × ${state.sizes.shot.height}: their overlap compared`)
    for (const category of state.categories) lines.push(`  ${category.name}: ${fdPercent(category.share)} of its ${category.region} pixels differ (${category.differing}), threshold ${fdPercent(category.threshold)}: ${category.holds ? 'holds' : 'past it'}`)
    lines.push(`  unexplained: ${state.unexplained.differing} pixels${state.unexplained.boxes.length === 0 ? '' : ` in ${state.unexplained.boxes.map((box) => `${box.x},${box.y} ${box.width}×${box.height} pt`).join('; ')}`}`)
    lines.push(`  ${state.matches ? 'matches' : 'does not match'}`)
  }
  for (const skip of report.skipped) lines.push(`${skip.app}/${skip.id}: not measured: ${skip.why}`)
  for (const failure of report.failed) lines.push(`${failure.app}/${failure.id}: failed: ${failure.why}`)
  return `${lines.join('\n')}\n`
}

/** `sigma fidelity`: every screen state of each React Native app of the hub (or one app, or some states) measured. */
export async function runFidelity(options: { hub: string; app: string | null; states: readonly string[]; log: (line: string) => void }): Promise<FidelityReport> {
  const hub = readHub(options.hub)
  const apps = (options.app === null ? hub.apps : [hubApp(hub, options.app)]).filter((app) => app.kind === 'react-native')
  const playwright = await loadPlaywright({ log: options.log })
  if (installedChromium(playwright) === null) throw new Error("Playwright's Chromium is not installed: run sigma install-browser first")
  const states: StateFidelity[] = []
  const skipped: FidelitySkip[] = []
  const failed: FidelitySkip[] = []
  for (const app of apps) {
    const measured = await measureApp(app, path.join(hub.design, app.name), { playwright, only: options.states })
    states.push(...measured.states)
    skipped.push(...measured.skipped)
    failed.push(...measured.failed)
  }
  return { states, skipped, failed }
}
