// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · `sigma compare-artboard`: one drawn frame against the device's screenshot
// ════════════════════════════════════════════════════════════════════════════
//
//  The model pass's loop closes here (issue #283). For one captured state of an app's canvas, a
//  screen (its artboard) or a component's story (its preview in the system):
//    1. its frame is drawn offline in headless Chromium at the device's size and density, with
//       grimoire's own runtime (src/design/runtime.ts) as the `./support.js` the viewer serves: the
//       helmet's styles to the head, holes, `<sc-if>`, `<sc-for>` and `<dc-import>` drawn as a
//       designer writes them; every address outside the app's design folder refused, a file
//       elsewhere on the machine as much as the network. An `<x-import>` is refused: a frame the
//       model draws holds its elements, so the text and element checks can read them;
//    2. the screenshot the capture took of the state is read: the one the capture folder holds,
//       else the one its brief names. A component's is cut to the box its story shows it in. It is
//       only read, never kept;
//    3. the two are compared pixel by pixel over the screenshot, less the rows of the status bar and
//       the home indicator: the capture's insets, from a safe area view covering the window, or
//       given with `--insets`. A pixel differs when a channel differs by more than
//       `ARTBOARD_TOLERANCE`; a pixel the drawing does not cover differs;
//    4. every text of the captured tree is looked for as live, visible text in the drawing, in the
//       tree's order, and roughly where the capture measured it (`ARTBOARD_TEXT_SLACK`); one in place
//       in another colour than the tree's is named;
//    5. each element that paints (a fill, an image, an asset, a gradient) is looked at in its own
//       box: past `ARTBOARD_ELEMENT_LIMIT` of it differing, a pixel counting only when the drawing
//       holds its colour nowhere within `ARTBOARD_ELEMENT_SLACK`, it is missing or wrong. The glyphs of a
//       text in place, and a picture slot the system holds no file for, count in neither this nor
//       the regions: they are what a drawing cannot match pixel for pixel;
//    6. it prints the share of differing pixels against `ARTBOARD_TARGET`, each text missing or out
//       of place by its reference, each element past its limit, a line when the share alone fails
//       (`shareOnly`), each region past
//       `ARTBOARD_REGION_LIMIT`, the differing regions in points, and writes an overlay for the model
//       to look at: the screenshot faded, the differing pixels in magenta, the rows left out tinted.
//       The overlay is in the brief's folder, replaced on the next run, and deleted by `sigma init
//       --cleanup`.
//  It passes when no frame is still to draw, the share is under the target, every text is in place,
//  no element and no region is past its limit: exit 0, else 1.

import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { installedChromium, loadPlaywright, type PlaywrightApi } from '../deps.ts'
import { readCaptureManifest, readTreeOf } from '../generator/site.ts'
import { hubApp, readHub } from '../hub.ts'
import { parseCssColor } from '../css-color.ts'
import { decodePng, encodePng, type Raster } from '../png.ts'
import { elementRefs } from '../refs.ts'
import type { Box, ManifestStory, Platform, TreeNode, WindowMetrics } from '../types.ts'
import { capturedAt } from '../views.ts'
import { overlayFileOf, readBrief, readBriefTree, type BriefLine } from './brief.ts'
import { artboardOfState, frameToDraw } from './frames.ts'
import { screenshotsOf } from './input.ts'
import { safeAreaInsetsOf, type LeftOut } from './insets.ts'
import { designDirOf, readCanvasRecord } from './record.ts'
import { heldOnView } from './view-folder.ts'
import { DESIGN_RUNTIME } from '../../design/runtime.ts'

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
 * drawing leaves out (a button, an image) is one region of solid difference, where glyph edges are
 * thin. The glyphs of each text the check finds in place grow no region: a paragraph's lines touch,
 * and their edges would merge into one region as large as the paragraph. Measured on the fixtures
 * (model-canvas.test.mjs), the largest region, in pt², drawn by CoreText then by Chromium:
 * - the sign-in screen drawn as captured: 161, then 0;
 * - a line moved: 271, then 270; a word changed: 616, then 616;
 * - every element nudged by 1 pt: 715, then 652; by 2 pt: 935, then 890;
 * - the button left out: 17,450, then 17,449;
 * - a dense paragraph (14 lines of 15 pt type, 18 pt apart) drawn as captured: 0; without its
 *   glyphs set aside, its largest region is 432 (the heading), each line 328 to 336.
 * So 2,000 pt²: over what text moved by a point or two draws, far under a button's block.
 */
export const ARTBOARD_REGION_LIMIT = 2000

/**
 * The share of an element's own box that may differ, for an element that paints (a fill, an image,
 * an asset, a gradient): an icon left out is a small block, under the region limit and lost in the
 * share, but most of its own box differs. A pixel counts only when the drawing holds its colour
 * nowhere within `ARTBOARD_ELEMENT_SLACK`. Measured on the fixtures (model-canvas.test.mjs), the
 * largest share of an element's box that differs, by CoreText then by Chromium:
 * - the sign-in screen drawn as captured: 0.09%, then 0;
 * - a line moved, a word changed, every element nudged: at most 0.37%, then at most 0.33%;
 * - a 1 pt hairline and a 2 pt divider drawn 0.5 or 1 pt off: under the limit (their own boxes
 *   counted pixel for pixel would differ by a third to all of it);
 * - the button left out: 98.12% of its box, both;
 * - five 24 × 24 icons left out: over 90% of each box, where each is 576 pt² and the five together
 *   about 0.88% of the frame, under the region limit and the share target;
 * - the hairline and the divider left out: over 90% of each box, both under every other check;
 * - a hairline left out on a divider of the same grey, touching it: over 90% of its box.
 * So 25%: far over what a faithful drawing leaves, far under an element left out.
 */
export const ARTBOARD_ELEMENT_LIMIT = 0.25

/** The smallest box, in square points, the element check looks at: under it, a pixel or two is all its box holds. */
export const ARTBOARD_ELEMENT_MIN = 16

/**
 * How far, in points, the element check looks for a differing pixel's colour in the drawing. A pixel
 * of the screenshot whose colour the drawing holds this near is drawn, a little off; one it does not
 * is missing or wrong. So a hairline or a divider drawn half a point or a point off passes, where
 * its own box would differ by half or all of it, and one left out still fails: its colour is
 * nowhere near. Only a pixel of the element itself or of its background (an element whose box holds
 * it) explains one: a neighbour or a child of the same colour never does, so a hairline left out on
 * a divider of its grey still fails. Measured on the fixtures, that rule moved no share by more
 * than 0.03 percentage points (see `ARTBOARD_ELEMENT_LIMIT`).
 */
export const ARTBOARD_ELEMENT_SLACK = 1

/** The opacity, the element's own times each ancestor's, at or under which a text is faded out: in a drawing no one sees it. */
export const ARTBOARD_FAINT = 0.05

/**
 * The share of a text's own box that may differ for a text the tree fades out and the drawing does
 * not hold in place: at or under it the screenshot shows no such text there, so it is not looked for.
 * The tree alone cannot say so: an animation may have shown the text after its style was read. The
 * share is the element check's (a differing pixel whose colour is nowhere near in the drawing).
 * Measured on 77 frames of a React Native app: 69 texts the app keeps at opacity 0 to size a box, left
 * out or drawn faded, differ by 1.82% at most; three that show, left out on purpose, by 2.38% at least.
 */
export const ARTBOARD_FADED_LIMIT = 0.02

/**
 * How far, per channel of 255, a colour the drawing states may be from the tree's, a fill or a text:
 * both are read as values, never from pixels, so only rounding is left. Measured on an app's 1,096
 * drawings: no one of 7,689 texts is past it, and 3 of 10,314 fills are, wrong by 92.
 */
export const ARTBOARD_COLOUR_TOLERANCE = 2

/** A text of the captured tree the drawing does not hold in place: its reference, its text, its box in the frame, and where it was drawn when it was. */
export type TextFinding = { ref: string; text: string; box: Box; drawn?: Box }

/** An element that paints, past its limit: its reference, what it paints, its box in the frame, the share of its box that differs. */
export type ElementFinding = { ref: string; paints: Paint; box: Box; share: number }

/** What an element paints, so a missing one shows: its background, a CDN image, the app's own image, a gradient. */
export type Paint = 'fill' | 'image' | 'asset' | 'gradient'

export type ArtboardCompare = {
  app: string
  state: string
  kind: 'screen' | 'component'
  /** The platform the canvas draws: on the web, a page has no status bar or home indicator. */
  platform: Platform
  artboard: string
  screenshot: string
  overlay: string
  /** The device's pixels per point. */
  scale: number
  /** The frame's box in the window the state was captured in, points: a screen's is the window. */
  frame: Box
  sizes: { drawn: { width: number; height: number }; shot: { width: number; height: number } }
  leftOut: LeftOut | null
  /** On a device view: the box its status is drawn in, left out too. */
  statusBar?: Box
  compared: number
  differing: number
  share: number
  target: number
  /** Whether the share is under the target, with a frame drawn: a frame still to draw is never under. */
  under: boolean
  /** Whether the frame is still the one Sigma wrote to draw. */
  toDraw: boolean
  /** The tree's texts looked for, those it fades out and the screenshot does not show (`unseen`, not looked for), those missing (or out of the tree's order), those out of place, and those in place in another colour. */
  texts: { checked: number; unseen: TextFinding[]; missing: TextFinding[]; misplaced: TextFinding[]; recoloured: ColourFinding[] }
  /** The elements that paint looked at in their own box, those past `ARTBOARD_ELEMENT_LIMIT`, the one with most of its box differing, and those drawn with another fill than the tree's. */
  elements: { checked: number; over: ElementFinding[]; limit: number; largest: ElementFinding | null; recoloured: FillFinding[] }
  /** The differing regions, in points, the largest first: at most 12. */
  regions: Box[]
  /** The differing pixels of the largest region, in square points: 0 when none differs. */
  largestRegion: number
  /** The regions past the limit, each with its differing pixels in square points. */
  regionsOver: { box: Box; area: number }[]
  regionLimit: number
  /** Whether the frame passes: drawn, under the target, every text in place, each colour the tree's, no element and no region past its limit. */
  passes: boolean
  /**
   * Whether the share is all that fails: a frame drawn, every text in place, no element and no
   * region past its limit, the share over. Dense text does this however it is drawn: the browser and
   * the device space the same type apart along a line. It still fails; redrawing will not help.
   */
  shareOnly: boolean
}

/** A differing region: its box in points, and its differing pixels in square points. */
export type ArtboardRegion = { box: Box; area: number }

/** What the comparison of two pictures finds, and the overlay it paints. */
export type ArtboardDiff = { compared: number; differing: number; regions: ArtboardRegion[]; overlay: Raster; elements: ElementShare[]; shown: string[] }

/** An element that paints, as the diff reads it: its box in the frame's points. */
export type PaintedElement = { ref: string; paints: Paint; box: Box }

/** An element the diff looked at: its share of differing pixels, over the pixels of its box it counts. */
export type ElementShare = PaintedElement & { share: number }

/**
 * Connected cells of 4 points that hold a differing pixel, as regions in points, the most differing
 * first, at most `limit`. Cells that touch merge: two shapes whose edges differ make one region when
 * their cells touch. That is left as it is: a region says where to look, and its area how much
 * differs there. The glyphs of texts in place are not in `marks`, so a paragraph does not merge.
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

/** Whether a pixel at (x, y), in device pixels, is inside one of `boxes`, in points. */
const insideBoxes = (boxes: readonly Box[], scale: number) => {
  const pixels = boxes.map((box) => ({ x0: Math.floor(box.x * scale), y0: Math.floor(box.y * scale), x1: Math.ceil((box.x + box.width) * scale), y1: Math.ceil((box.y + box.height) * scale) }))
  return (x: number, y: number): boolean => pixels.some((box) => x >= box.x0 && x < box.x1 && y >= box.y0 && y < box.y1)
}

/**
 * `drawn` against `shot` (the screenshot), over the screenshot less the rows and columns `leftOut`
 * names: the pixels compared, those that differ, their regions in points, the share of each
 * element's box that differs, and the overlay. A differing pixel inside `quiet` (the glyphs of a
 * text in place) or `slots` (a picture the system holds no file for) counts in the share, never in a
 * region nor an element. `shown`: the
 * texts of `faded` the screenshot shows where the drawing does not (`ARTBOARD_FADED_LIMIT`), or whose
 * box it cannot measure. `without`: a box the device draws its status in, on a device view, left out
 * like those rows.
 */
export function diffArtboard(input: { drawn: Raster; shot: Raster; scale: number; leftOut: LeftOut | null; tolerance?: number; quiet?: readonly Box[]; slots?: readonly Box[]; elements?: readonly PaintedElement[]; faded?: readonly { ref: string; box: Box }[]; without?: Box }): ArtboardDiff {
  const { drawn, shot, scale, leftOut } = input
  const quiet = insideBoxes(input.quiet ?? [], scale)
  const slot = insideBoxes(input.slots ?? [], scale)
  const without = insideBoxes(input.without === undefined ? [] : [input.without], scale)
  const tolerance = input.tolerance ?? ARTBOARD_TOLERANCE
  const { width, height } = shot
  const top = leftOut === null ? 0 : Math.min(height, Math.ceil(leftOut.top * scale))
  const bottom = leftOut === null ? height : Math.max(top, height - Math.ceil(leftOut.bottom * scale))
  const left = leftOut === null ? 0 : Math.min(width, Math.ceil(leftOut.left * scale))
  const right = leftOut === null ? width : Math.max(left, width - Math.ceil(leftOut.right * scale))
  // The differing pixels that grow regions and count against an element, and the pixels that count at all.
  const marks = new Uint8Array(width * height)
  const counted = new Uint8Array(width * height)
  // The same for a faded text, which another text in place may cover: the glyphs' pixels too.
  const fadedMarks = new Uint8Array(width * height)
  const fadedCounted = new Uint8Array(width * height)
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
      if (y < top || y >= bottom || x < left || x >= right || without(x, y)) {
        // Left out: the screenshot, tinted.
        overlay[at] = Math.round(r * 0.5 + 120 * 0.5)
        overlay[at + 1] = Math.round(g * 0.5 + 140 * 0.5)
        overlay[at + 2] = Math.round(b * 0.5 + 170 * 0.5)
        continue
      }
      compared += 1
      const read = !slot(x, y)
      const loud = read && !quiet(x, y)
      if (read) fadedCounted[y * width + x] = 1
      if (loud) counted[y * width + x] = 1
      let differs = x >= drawn.width || y >= drawn.height
      if (!differs) {
        const d = (y * drawn.width + x) * 4
        differs = Math.abs((drawn.rgba[d] ?? 0) - r) > tolerance || Math.abs((drawn.rgba[d + 1] ?? 0) - g) > tolerance || Math.abs((drawn.rgba[d + 2] ?? 0) - b) > tolerance
      }
      if (differs) {
        differing += 1
        if (read) fadedMarks[y * width + x] = 1
        if (loud) marks[y * width + x] = 1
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
  const reach = Math.max(1, Math.round(ARTBOARD_ELEMENT_SLACK * scale))
  const pictures = { drawn, shot, scale, reach, tolerance }
  return {
    compared,
    differing,
    regions: acRegions(marks, width, height, scale),
    overlay: { width, height, rgba: overlay },
    elements: acElementShares(input.elements ?? [], { marks, counted, ...pictures }),
    // Each on its own: a faded text is no element of the drawing. One with no share (in the rows left
    // out, on a slot, too small) cannot be told unseen, so it counts as shown.
    shown: (input.faded ?? []).filter(({ ref, box }) => (acElementShares([{ ref, paints: 'fill', box }], { marks: fadedMarks, counted: fadedCounted, ...pictures })[0]?.share ?? 1) > ARTBOARD_FADED_LIMIT).map(({ ref }) => ref),
  }
}

/** A box in points as device pixels, cut to `width` × `height`. */
const acPixels = (box: Box, scale: number, width: number, height: number): { x0: number; y0: number; x1: number; y1: number } => ({
  x0: Math.max(0, Math.round(box.x * scale)),
  y0: Math.max(0, Math.round(box.y * scale)),
  x1: Math.min(width, Math.round((box.x + box.width) * scale)),
  y1: Math.min(height, Math.round((box.y + box.height) * scale)),
})

/** Sums over a mask, so the sum over any box is four reads. */
function acIntegral(mask: Uint8Array, width: number, height: number): (x0: number, y0: number, x1: number, y1: number) => number {
  const sums = new Float64Array((width + 1) * (height + 1))
  for (let y = 0; y < height; y++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      row += mask[y * width + x] ?? 0
      sums[(y + 1) * (width + 1) + x + 1] = (sums[y * (width + 1) + x + 1] ?? 0) + row
    }
  }
  return (x0, y0, x1, y1) => (sums[y1 * (width + 1) + x1] ?? 0) - (sums[y0 * (width + 1) + x1] ?? 0) - (sums[y1 * (width + 1) + x0] ?? 0) + (sums[y0 * (width + 1) + x0] ?? 0)
}

/** Whether box `a` holds box `b` whole. */
const acHolds = (a: Box, b: Box): boolean => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height

/**
 * Each element's share of its box's counted pixels that differ and are not explained, over those
 * pixels; one with fewer than `ARTBOARD_ELEMENT_MIN` pt² of them is not looked at. A differing pixel
 * is explained when the drawing holds its screenshot colour within `reach` pixels, at a pixel of this
 * element or of its background: never inside another element's box that does not hold this one (a
 * neighbour, a child), whose colour says nothing of this one's.
 */
function acElementShares(elements: readonly PaintedElement[], input: { marks: Uint8Array; counted: Uint8Array; drawn: Raster; shot: Raster; scale: number; reach: number; tolerance: number }): ElementShare[] {
  if (elements.length === 0) return []
  const { marks, counted, drawn, shot, scale, reach, tolerance } = input
  const { width, height } = shot
  const count = acIntegral(counted, width, height)
  const shares: ElementShare[] = []
  for (const element of elements) {
    const { x0, y0, x1, y1 } = acPixels(element.box, scale, width, height)
    if (x1 <= x0 || y1 <= y0) continue
    const pixels = count(x0, y0, x1, y1)
    if (pixels < ARTBOARD_ELEMENT_MIN * scale * scale) continue
    // The pixels within reach that are another element's: a neighbour or a child, never an ancestor.
    const gx0 = Math.max(0, x0 - reach)
    const gy0 = Math.max(0, y0 - reach)
    const gx1 = Math.min(width, x1 + reach)
    const gy1 = Math.min(height, y1 + reach)
    const gw = gx1 - gx0
    const foreign = new Uint8Array(gw * (gy1 - gy0))
    for (const other of elements) {
      if (other === element || acHolds(other.box, element.box)) continue
      const o = acPixels(other.box, scale, width, height)
      for (let y = Math.max(o.y0, gy0); y < Math.min(o.y1, gy1); y++) for (let x = Math.max(o.x0, gx0); x < Math.min(o.x1, gx1); x++) foreign[(y - gy0) * gw + (x - gx0)] = 1
    }
    let unexplained = 0
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if (marks[y * width + x] !== 1) continue
        const at = (y * width + x) * 4
        const r = shot.rgba[at] ?? 0
        const g = shot.rgba[at + 1] ?? 0
        const b = shot.rgba[at + 2] ?? 0
        let found = false
        for (let yy = Math.max(gy0, y - reach); yy <= Math.min(gy1 - 1, y + reach, drawn.height - 1) && !found; yy++) {
          for (let xx = Math.max(gx0, x - reach); xx <= Math.min(gx1 - 1, x + reach, drawn.width - 1); xx++) {
            if (foreign[(yy - gy0) * gw + (xx - gx0)] === 1) continue
            const d = (yy * drawn.width + xx) * 4
            if (Math.abs((drawn.rgba[d] ?? 0) - r) <= tolerance && Math.abs((drawn.rgba[d + 1] ?? 0) - g) <= tolerance && Math.abs((drawn.rgba[d + 2] ?? 0) - b) <= tolerance) {
              found = true
              break
            }
          }
        }
        if (!found) unexplained += 1
      }
    }
    shares.push({ ...element, share: Math.round((unexplained / pixels) * 1e4) / 1e4 })
  }
  return shares
}

/**
 * A run of live, visible text the drawing holds, in the frame's points. `glued`: it follows the run
 * before it in the same line of the same block with no space between (`Hel<b>lo</b>`).
 */
export type DrawnText = { text: string; x: number; y: number; width: number; height: number; glued?: boolean; color?: string }

/** A text of the captured tree: its reference, its text, its box in the frame's points, its colour (0xRRGGBBAA) when the tree gives one, and whether the tree fades it out. */
export type ExpectedText = { ref: string; text: string; box: Box; color?: number; faded?: boolean }

/** A text in place drawn in another colour than the tree's: both as `#rrggbb`, `#rrggbbaa` when not opaque. */
export type ColourFinding = { ref: string; text: string; box: Box; color: string; drawnColor: string }

/** An element drawn with another fill than the tree's: both colours as `#rrggbb`, `#rrggbbaa` when not opaque. */
export type FillFinding = { ref: string; box: Box; color: string; drawnColor: string }

/** A colour as `#rrggbb`, or `#rrggbbaa` when not opaque. */
const acHex = (color: number): string => {
  const hex = (color >>> 0).toString(16).padStart(8, '0')
  return hex.endsWith('ff') ? `#${hex.slice(0, 6)}` : `#${hex}`
}

/** Whether two colours are within `tolerance` on every channel, alpha too. */
const acSameColour = (a: number, b: number, tolerance: number): boolean => [24, 16, 8, 0].every((shift) => Math.abs(((a >>> shift) & 0xff) - ((b >>> shift) & 0xff)) <= tolerance)

const acWords = (text: string): string => text.replace(/\s+/g, ' ').trim()

/**
 * Each expected text looked for in the drawing's live text, in order: as whole words, from where the
 * last one was found. Missing when the drawing does not hold it there (left out, cut, or out of
 * order); misplaced when the centre of its drawn glyphs is outside its captured box grown by `slack`.
 */
export function checkTexts(expected: readonly ExpectedText[], drawn: readonly DrawnText[], slack = ARTBOARD_TEXT_SLACK): { missing: TextFinding[]; misplaced: TextFinding[]; placed: (ExpectedText & { drawn: Box })[]; recoloured: ColourFinding[] } {
  const runs = drawn.map((run) => ({ ...run, words: acWords(run.text) })).filter((run) => run.words !== '')
  const spans: { start: number; end: number; run: (typeof runs)[number] }[] = []
  let stream = ''
  for (const run of runs) {
    if (stream !== '' && run.glued !== true) stream += ' '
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
  const placed: (ExpectedText & { drawn: Box })[] = []
  const recoloured: ColourFinding[] = []
  let cursor = 0
  for (const entry of expected) {
    const words = acWords(entry.text)
    if (words === '') continue
    const at = findFrom(words, cursor)
    if (at < 0) {
      missing.push({ ref: entry.ref, text: entry.text, box: entry.box })
      continue
    }
    const end = at + words.length
    const covering = spans.filter((span) => span.start < end && span.end > at).map((span) => span.run)
    const x0 = Math.min(...covering.map((run) => run.x))
    const y0 = Math.min(...covering.map((run) => run.y))
    const x1 = Math.max(...covering.map((run) => run.x + run.width))
    const y1 = Math.max(...covering.map((run) => run.y + run.height))
    const cx = (x0 + x1) / 2
    const cy = (y0 + y1) / 2
    const { box } = entry
    if (cx < box.x - slack || cx > box.x + box.width + slack || cy < box.y - slack || cy > box.y + box.height + slack) {
      misplaced.push({ ref: entry.ref, text: entry.text, box, drawn: { x: acRound(x0), y: acRound(y0), width: acRound(x1 - x0), height: acRound(y1 - y0) } })
      // A faded text out of its box found another's words (the next box's, the same): they stay that one's.
      if (entry.faded !== true) cursor = end
      continue
    }
    cursor = end
    placed.push({ ...entry, drawn: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } })
    // In place, in the tree's colour: one of its runs is (a nested run may have its own), unless none could be read.
    const colours = covering.map((run) => (run.color === undefined ? null : parseCssColor(run.color)))
    const { color } = entry
    if (color !== undefined && colours.length > 0 && colours.every((drawnColour) => drawnColour !== null) && !colours.some((drawnColour) => acSameColour(drawnColour as number, color, ARTBOARD_COLOUR_TOLERANCE))) {
      recoloured.push({ ref: entry.ref, text: entry.text, box, color: acHex(color), drawnColor: acHex(colours[0] as number) })
    }
  }
  return { missing, misplaced, placed, recoloured }
}

/**
 * A node of the captured tree, or one rebuilt from a brief's lines: what the text and element checks
 * read. `paints`: what it draws that shows when it is left out; `slot`: a picture the system holds no
 * file for, which the drawing shows as a labelled box; `fill`: its background, when that is all it
 * paints; `opacity`: its own, 1 when its style gives none.
 */
type TextNode = { type: string; text: string | null; box: Box | null; ref: string; paints: Paint | null; fill: number | null; slot: boolean; color: number | null; opacity: number; children: TextNode[] }

/** A node's text colour, from its style: 0xRRGGBBAA, null when it gives none this reads. */
const textColourOf = (style: Record<string, unknown> | undefined): number | null => (typeof style?.color === 'string' ? parseCssColor(style.color) : null)

/** A node's own opacity, from its style: 1 when it gives none. */
const acOpacityOf = (style: Record<string, unknown> | undefined): number => (typeof style?.opacity === 'number' ? style.opacity : 1)

/** What a node paints: a CDN image, the app's own image, a gradient, else a background with some alpha, with its colour. */
function paintOf(node: { style: Record<string, unknown>; images?: readonly unknown[]; asset?: unknown; gradients?: readonly unknown[] }): { paints: Paint | null; fill: number | null } {
  if ((node.images?.length ?? 0) > 0) return { paints: 'image', fill: null }
  if (node.asset !== undefined && node.asset !== null) return { paints: 'asset', fill: null }
  if ((node.gradients?.length ?? 0) > 0) return { paints: 'gradient', fill: null }
  const fill = node.style.backgroundColor
  const color = typeof fill === 'string' ? parseCssColor(fill) : null
  return color !== null && (color & 0xff) > 0 ? { paints: 'fill', fill: color } : { paints: null, fill: null }
}

/** A brief's tree lines as nodes: each line's children are the lines after it one deeper. */
function nodesOfLines(lines: readonly BriefLine[]): TextNode | null {
  const stack: { depth: number; node: TextNode }[] = []
  let root: TextNode | null = null
  for (const line of lines) {
    const slot = (line.images ?? []).some((image) => image.file === null) || line.asset?.file === null
    const node: TextNode = { type: line.type, text: line.text ?? null, box: line.box === undefined ? null : { x: line.box[0], y: line.box[1], width: line.box[2], height: line.box[3] }, ref: line.ref, ...paintOf({ style: line.style ?? {}, images: line.images, asset: line.asset, gradients: line.gradients }), slot, color: textColourOf(line.style), opacity: acOpacityOf(line.style), children: [] }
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
 * words and a measured box whose centre is in the frame, its box moved into the frame's points. On
 * the web (`web`) an element's text is its own text nodes only, so every element with text is one,
 * and the elements inside it hold their own (spec W9): a paragraph and the link in it are two.
 *
 * A text under an opacity of `ARTBOARD_FAINT` or less, its own times each ancestor's, is `faded`: the
 * hidden back of a card that flips, an invisible copy that sizes a box. Whether the screenshot shows
 * it is the comparison's to say (`ARTBOARD_FADED_LIMIT`).
 */
export function expectedTextsOf(root: TextNode, frame: Box, web = false): ExpectedText[] {
  const found: ExpectedText[] = []
  const visit = (node: TextNode, above: number): void => {
    const opacity = above * node.opacity
    if (node.text !== null && (web || /Text$/.test(node.type) || node.children.length === 0)) {
      const { box } = node
      if (box !== null && box.width > 0 && box.height > 0 && acWords(node.text) !== '') {
        const cx = box.x + box.width / 2
        const cy = box.y + box.height / 2
        if (cx >= frame.x && cx <= frame.x + frame.width && cy >= frame.y && cy <= frame.y + frame.height) found.push({ ref: node.ref, text: node.text, box: { x: acRound(box.x - frame.x), y: acRound(box.y - frame.y), width: box.width, height: box.height }, ...(node.color === null ? {} : { color: node.color }), ...(opacity <= ARTBOARD_FAINT ? { faded: true } : {}) })
      }
      // A nested text is part of its paragraph, but on the web.
      if (!web) return
    }
    for (const child of node.children) visit(child, opacity)
  }
  visit(root, 1)
  return found
}

/** A box in the window's points moved into the frame's, or null when its centre is outside the frame. */
function inFrame(box: Box | null, frame: Box): Box | null {
  if (box === null || box.width <= 0 || box.height <= 0) return null
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  if (cx < frame.x || cx > frame.x + frame.width || cy < frame.y || cy > frame.y + frame.height) return null
  return { x: acRound(box.x - frame.x), y: acRound(box.y - frame.y), width: box.width, height: box.height }
}

/** The elements of a tree that paint, and the picture slots, in the frame's points. */
export function paintedOf(root: TextNode, frame: Box): { elements: PaintedElement[]; slots: Box[] } {
  const elements: PaintedElement[] = []
  const slots: Box[] = []
  const visit = (node: TextNode): void => {
    const box = inFrame(node.box, frame)
    if (box !== null && node.slot) slots.push(box)
    else if (box !== null && node.paints !== null) elements.push({ ref: node.ref, paints: node.paints, box })
    node.children.forEach(visit)
  }
  visit(root)
  return { elements, slots }
}

/**
 * The elements of a tree with a fill the drawing states in another colour: near-white on white is
 * under the pixels' tolerance, so it is read as a value. An element the drawing gives no fill of its
 * own (another draws it) is the pixels' to check.
 */
function recolouredFills(root: TextNode, frame: Box, fills: Readonly<Record<string, string>>): FillFinding[] {
  const found: FillFinding[] = []
  const visit = (node: TextNode): void => {
    const box = inFrame(node.box, frame)
    const drawn = parseCssColor(fills[node.ref] ?? '')
    if (box !== null && !node.slot && node.fill !== null && drawn !== null && (drawn & 0xff) > 0 && !acSameColour(drawn, node.fill, ARTBOARD_COLOUR_TOLERANCE)) found.push({ ref: node.ref, box, color: acHex(node.fill), drawnColor: acHex(drawn) })
    node.children.forEach(visit)
  }
  visit(root)
  return found
}

/**
 * Reads an artboard the runtime drew, in its own page: its verdict, an `<x-import>` refused. An
 * artboard whose own `support.js` sits beside it was not drawn by grimoire's runtime: the helmet's
 * styles go to the head and the holes are filled from its script's values here. Then it waits for
 * the fonts and the pictures, and resolves to the box of the frame of `state` (`data-sigma-state`),
 * else of the page's first element, and the runs of live text inside it, in document order, in the
 * frame's points. A component's preview has no `<x-dc>`: it is drawn as it is.
 */
export const ARTBOARD_SCRIPT = (state: string): string => `(async () => {
  const dc = document.querySelector('x-dc')
  const root = dc || document.body
  const ran = window.__dcRender || null
  if (root.querySelector('x-import') || (ran && ran.used && ran.used['x-import'])) throw new Error('an x-import cannot be drawn offline: write its elements in the artboard')
  if (ran && !ran.ok) throw new Error('the artboard cannot be drawn: ' + ran.error)
  if (dc && !(ran && ran.root)) {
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
  // A text no one sees is not drawn: hidden, transparent, or faded out by its element or an ancestor.
  const alphaOf = (color) => {
    const parts = (/\(([^)]*)\)/.exec(color) || [])[1]
    if (color === 'transparent') return 0
    if (!parts) return 1
    // The alpha is after a slash (\`color(srgb 0 0 0 / 0.5)\`, \`rgb(0 0 0 / 50%)\`), or the fourth of four comma-separated values (\`rgba(0, 0, 0, 0.5)\`).
    const slash = parts.split('/')
    const commas = parts.split(',')
    const alpha = slash.length === 2 ? slash[1].trim() : commas.length === 4 ? commas[3].trim() : null
    return alpha === null ? 1 : Number.parseFloat(alpha) / (alpha.endsWith('%') ? 100 : 1)
  }
  const visible = (element) => {
    const style = getComputedStyle(element)
    if (style.visibility !== 'visible' || alphaOf(style.color) <= ${ARTBOARD_FAINT} || alphaOf(style.webkitTextFillColor || style.color) <= ${ARTBOARD_FAINT}) return false
    let opacity = 1
    for (let at = element; at; at = at.parentElement) {
      opacity *= Number.parseFloat(getComputedStyle(at).opacity)
      if (at === frame) break
    }
    return opacity > ${ARTBOARD_FAINT}
  }
  // The block a text sits in: its nearest ancestor that is not inline.
  const blockOf = (element) => {
    let at = element
    while (at && at !== frame && getComputedStyle(at).display === 'inline') at = at.parentElement
    return at
  }
  const texts = []
  let last = null
  let spaced = false
  const walker = document.createTreeWalker(frame, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeValue.trim() === '') {
      spaced = true
      continue
    }
    const range = document.createRange()
    range.selectNodeContents(node)
    const at = range.getBoundingClientRect()
    if (at.width === 0 || at.height === 0 || !visible(node.parentElement)) {
      spaced = true
      continue
    }
    const glued = last !== null && !spaced && !/^\\s/.test(node.nodeValue) && !/\\s$/.test(last.nodeValue) && blockOf(node.parentElement) === blockOf(last.parentElement)
    texts.push({ text: node.nodeValue, x: at.x - box.x, y: at.y - box.y, width: at.width, height: at.height, color: getComputedStyle(node.parentElement).color, ...(glued ? { glued: true } : {}) })
    last = node
    spaced = false
  }
  const boxes = {}
  const fills = {}
  for (const element of [frame, ...frame.querySelectorAll('[data-sigma-ref]')]) {
    const ref = element.getAttribute('data-sigma-ref')
    if (ref === null || ref in boxes) continue
    const at = element.getBoundingClientRect()
    boxes[ref] = { x: at.x - box.x, y: at.y - box.y, width: at.width, height: at.height }
    const style = getComputedStyle(element)
    if (style.backgroundImage === 'none') fills[ref] = style.backgroundColor
  }
  return { box: { x: box.x + window.scrollX, y: box.y + window.scrollY, width: box.width, height: box.height }, texts, boxes, fills, sockets: window.__sigmaSockets || [] }
})()`

/**
 * Run in the page before its own scripts: a socket or an event stream it opens is refused and
 * named, as a canvas refuses the network (the route sees only fetched addresses).
 */
const NO_SOCKETS = `(() => {
  const opened = []
  Object.defineProperty(window, '__sigmaSockets', { value: opened })
  for (const name of ['WebSocket', 'EventSource']) {
    if (!(name in window)) continue
    window[name] = function (url) {
      opened.push(String(url))
      throw new DOMException('the network is blocked', 'SecurityError')
    }
  }
})()`

/** A frame drawn offline: its picture at the device's density, its runs of live text, and the box and the fill of each element that carries a reference. */
export type ArtboardDrawing = { png: Buffer; texts: DrawnText[]; boxes?: Record<string, Box>; fills?: Record<string, string> }

/**
 * Draws the frame of `state` of an artboard at the window's size and density, offline: an address
 * that is not a file under `root` (the app's design folder), nor data, fails it.
 */
export type ArtboardRender = (file: string, state: string, window: WindowMetrics, root: string) => Promise<ArtboardDrawing>

/** The offline render, in Sigma's Chromium, else the machine's Chrome: a browser of its own for each frame. */
export const playwrightRender = (log: (line: string) => void): ArtboardRender => async (file, state, window, root) => {
  const drawer = artboardDrawer(log)
  try {
    return await drawer.render(file, state, window, root)
  } finally {
    await drawer.close()
  }
}

/** A render that keeps its browser from one frame to the next, opened at the first; `close` when done. */
export type ArtboardDrawer = { render: ArtboardRender; close: () => Promise<void> }

/** The offline render for many frames, in one browser. */
export function artboardDrawer(log: (line: string) => void): ArtboardDrawer {
  const open = async () => {
    const playwright: PlaywrightApi = await loadPlaywright({ log })
    const args = ['--allow-file-access-from-files', '--font-render-hinting=none', '--disable-lcd-text']
    try {
      return await playwright.chromium.launch({ headless: true, args, ...(installedChromium(playwright) === null ? { channel: 'chrome' } : {}) })
    } catch (error) {
      throw new Error(`no Chromium to draw the artboard in: run sigma install-browser, or install Google Chrome (${error instanceof Error ? error.message.split('\n')[0] : String(error)})`)
    }
  }
  let opened: ReturnType<typeof open> | null = null
  const render: ArtboardRender = async (file, state, window, root) => {
    opened ??= open()
    const browser = await opened
    // Each side as the disk resolves it: a link inside the folder to a file outside it is outside.
    const real = (file: string): string => {
      try {
        return realpathSync(file)
      } catch {
        return path.resolve(file)
      }
    }
    const inside = real(root) + path.sep
    // The Claude Design viewer serves `./support.js` beside every artboard; Sigma writes none, so the
    // compare serves grimoire's own runtime there, as `design.mjs render` does, never a failed load.
    const provided = path.join(path.dirname(path.resolve(file)), 'support.js')
    const context = await browser.newContext({ viewport: { width: Math.ceil(window.width), height: Math.ceil(window.height) }, deviceScaleFactor: window.scale, reducedMotion: 'reduce', colorScheme: 'light', serviceWorkers: 'block' })
    try {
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
          if (at === provided && !existsSync(at)) return route.fulfill({ status: 200, contentType: 'text/javascript', body: DESIGN_RUNTIME })
          if (real(at).startsWith(inside)) return route.continue()
          outside.push(url)
          return route.abort()
        }
        reached.push(url)
        return route.abort()
      })
      await context.addInitScript({ content: NO_SOCKETS })
      const page = await context.newPage()
      await page.goto(pathToFileURL(file).href, { waitUntil: 'load', timeout: 30_000 })
      const drawn = await page.evaluate<{ box: Box; texts: DrawnText[]; boxes: Record<string, Box>; fills: Record<string, string>; sockets: string[] }>(ARTBOARD_SCRIPT(state))
      reached.push(...drawn.sockets)
      if (reached.length > 0) throw new Error(`the artboard reached the network, which a canvas blocks: ${[...new Set(reached)].join(', ')}`)
      if (outside.length > 0) throw new Error(`the artboard read a file outside the app's design folder, which a canvas cannot: ${[...new Set(outside)].join(', ')}`)
      const png = await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide', scale: 'device', type: 'png', clip: drawn.box })
      return { png, texts: drawn.texts, boxes: drawn.boxes, fills: drawn.fills }
    } finally {
      await context.close()
    }
  }
  return {
    render,
    close: async () => {
      const browser = await (opened ?? Promise.resolve(null)).catch(() => null)
      await browser?.close()
    },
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

/**
 * A captured tree as the text and element checks read it, each element with its reference. An
 * image is a picture slot when the brief's line for it says the system holds no file for it.
 */
function acTextTree(node: TreeNode, refs: ReadonlyMap<TreeNode, string>, slots: ReadonlySet<string>): TextNode {
  const ref = refs.get(node) ?? ''
  return { type: node.type, text: node.text, box: node.box, ref, ...paintOf(node), slot: slots.has(ref), color: textColourOf(node.style), opacity: acOpacityOf(node.style), children: node.children.map((child) => acTextTree(child, refs, slots)) }
}

/** A captured tree as the checks read it. `slot`: whether the system holds no file for an image the element draws. */
export function checkedTreeOf(root: TreeNode, refs: ReadonlyMap<TreeNode, string>, slot: (node: TreeNode) => boolean): TextNode {
  const slots = new Set<string>()
  const visit = (node: TreeNode): void => {
    if (slot(node)) slots.add(refs.get(node) ?? '')
    node.children.forEach(visit)
  }
  visit(root)
  return acTextTree(root, refs, slots)
}

/** What a drawn frame is held against: its tree, the box it shows of it, and the whole screenshot's PNG. */
export type DrawingCheck = { kind: 'screen' | 'component'; platform: Platform; root: TextNode | null; frame: Box; scale: number; screenshot: Buffer; leftOut: LeftOut | null; statusBar: Box | null }

/** A drawn frame held against its screenshot and its tree: the texts, the elements that paint, the regions and the share. */
export function checkDrawing(drawing: ArtboardDrawing, against: DrawingCheck) {
  const { kind, platform, root, frame, scale, leftOut, statusBar } = against
  const drawn = decodePng(drawing.png)
  const whole = decodePng(against.screenshot)
  const shot = kind === 'component' ? acCrop(whole, frame, scale) : whole
  const expected = root === null ? [] : expectedTextsOf(root, frame, platform === 'web')
  const checked = checkTexts(expected, drawing.texts)
  const painted = root === null ? { elements: [], slots: [] } : paintedOf(root, frame)
  // A text in place is glyph edges, a picture slot a labelled box: neither grows a region nor counts
  // against an element. Where the text's element paints or holds others (a button on the web, whose
  // words are its own), only the words are set aside: its box would hide its fill and its icon.
  const paints = new Set(painted.elements.map((element) => element.ref))
  const quiet = checked.placed.map((entry) => {
    const { x, y, width, height } = platform === 'web' || paints.has(entry.ref) ? entry.drawn : entry.box
    return { x: x - 1, y: y - 1, width: width + 2, height: height + 2 }
  })
  // A text the tree fades out, not in place in the drawing: looked for only when the screenshot shows it.
  const fadedRefs = new Set(expected.filter((entry) => entry.faded === true).map((entry) => entry.ref))
  const faded = [...checked.missing, ...checked.misplaced].filter((finding) => fadedRefs.has(finding.ref))
  // Where the same words are in place in the same box, the faded one is the copy that sizes it.
  const isCopy = ({ text, box }: TextFinding): boolean => checked.placed.some((entry) => acWords(entry.text) === acWords(text) && acHolds({ x: entry.box.x - 1, y: entry.box.y - 1, width: entry.box.width + 2, height: entry.box.height + 2 }, box))
  const diff = diffArtboard({ drawn, shot, scale, leftOut, quiet, slots: painted.slots, elements: painted.elements, faded: faded.filter((finding) => !isCopy(finding)), ...(statusBar === null ? {} : { without: statusBar }) })
  const unseen = faded.filter((finding) => !diff.shown.includes(finding.ref)).map(({ ref, text, box }) => ({ ref, text, box }))
  const isUnseen = (finding: TextFinding): boolean => unseen.some((entry) => entry.ref === finding.ref)
  const texts = { checked: expected.length - unseen.length, unseen, missing: checked.missing.filter((finding) => !isUnseen(finding)), misplaced: checked.misplaced.filter((finding) => !isUnseen(finding)), recoloured: checked.recoloured }
  // Those past the limit in the tree's order; the largest, first on equal shares.
  const findings = diff.elements.map(({ ref, paints, box, share: part }) => ({ ref, paints, box, share: part }))
  return {
    diff,
    sizes: { drawn: { width: drawn.width, height: drawn.height }, shot: { width: shot.width, height: shot.height } },
    texts,
    share: diff.compared === 0 ? 1 : diff.differing / diff.compared,
    fills: root === null ? [] : recolouredFills(root, frame, drawing.fills ?? {}),
    elementsOver: findings.filter((element) => element.share > ARTBOARD_ELEMENT_LIMIT),
    largest: [...findings].sort((a, b) => b.share - a.share)[0] ?? null,
    regionsOver: diff.regions.filter((region) => region.area > ARTBOARD_REGION_LIMIT),
  }
}

/** The states an app's capture folder holds; none when it was never captured. */
const capturedIn = (dir: string): ManifestStory[] => (existsSync(path.join(dir, 'manifest.json')) ? readCaptureManifest(dir).stories : [])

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
  // A device view's state is its view's capture of its screen (views.ts).
  const at = capturedAt(app, options.state)
  const story = (at.view === null ? capturedIn(at.dir) : heldOnView(at.view).map((held) => held.story)).find((candidate) => candidate.id === at.story && candidate.platform === record.platform && candidate.status === 'captured')
  const brief = readBrief(app.captureDir, options.state)
  const tree = story === undefined ? null : readTreeOf(at.dir)(story)
  const window = tree?.window ?? (brief === null ? null : { width: brief.frame.width, height: brief.frame.height, scale: brief.frame.scale, fontScale: 1 })
  if (window === null) throw new Error(`the capture folder holds no tree of ${options.state}, and no brief names its frame: capture it first`)
  // A screen's frame is its window; a component's, the box its story shows it in, which its brief names.
  if (entry.kind === 'component' && brief === null) throw new Error(`${options.state} is a component's story, compared in the box its brief names, and it has no brief: run sigma init again, or capture the state`)
  const frame: Box = entry.kind === 'component' && brief !== null ? { x: brief.frame.x, y: brief.frame.y, width: brief.frame.width, height: brief.frame.height } : { x: 0, y: 0, width: window.width, height: window.height }
  const screenshot = (story === undefined ? undefined : screenshotsOf(at.dir, [story]).get(at.story)) ?? (brief?.screenshot !== null && brief?.screenshot !== undefined && existsSync(brief.screenshot) ? brief.screenshot : null)
  if (screenshot === null) throw new Error(`no screenshot of ${options.state} in the capture folder: sigma init --cleanup deleted it, a capture on another branch did, or it was never captured. Capture the state again to compare it`)
  // A web page has no status bar or home indicator: nothing is left out unless --insets says so (spec W6).
  const leftOut = entry.kind === 'component' ? null : (options.insets ?? (record.platform === 'web' ? null : tree === null ? (brief?.leftOut ?? null) : safeAreaInsetsOf(tree)))
  const overlay = overlayFileOf(app.captureDir, options.state)
  // The last run's overlay goes first: what is left is this run's, or nothing.
  rmSync(overlay, { force: true })
  const html = readFileSync(artboard, 'utf8')
  const drawing = await options.render(artboard, options.state, window, design)
  const briefLines = brief === null ? null : readBriefTree(brief)
  const slotRefs = new Set((briefLines ?? []).filter((line) => (line.images ?? []).some((image) => image.file === null) || line.asset?.file === null).map((line) => line.ref))
  const textRoot = tree !== null ? acTextTree(tree.root, elementRefs(app.name, record.platform, options.state, tree), slotRefs) : briefLines === null ? null : nodesOfLines(briefLines)
  const statusBar = at.view?.statusBar ?? null
  const { diff, sizes, texts, share, fills, elementsOver, largest, regionsOver } = checkDrawing(drawing, { kind: entry.kind, platform: record.platform, root: textRoot, frame, scale: window.scale, screenshot: readFileSync(screenshot), leftOut, statusBar })
  mkdirSync(path.dirname(overlay), { recursive: true })
  writeFileSync(overlay, encodePng(diff.overlay))
  const toDraw = frameToDraw(html, options.state)
  const under = !toDraw && share <= ARTBOARD_TARGET
  // All the checks but the share's.
  const held = texts.missing.length === 0 && texts.misplaced.length === 0 && texts.recoloured.length === 0 && fills.length === 0 && elementsOver.length === 0 && regionsOver.length === 0
  return {
    app: app.name,
    state: options.state,
    kind: entry.kind,
    platform: record.platform,
    artboard,
    screenshot,
    overlay,
    scale: window.scale,
    frame,
    sizes,
    leftOut,
    ...(statusBar === null ? {} : { statusBar }),
    compared: diff.compared,
    differing: diff.differing,
    share: Math.round(share * 1e6) / 1e6,
    target: ARTBOARD_TARGET,
    under,
    toDraw,
    texts,
    elements: { checked: diff.elements.length, over: elementsOver, limit: ARTBOARD_ELEMENT_LIMIT, largest, recoloured: fills },
    regions: diff.regions.map((region) => region.box),
    largestRegion: diff.regions[0]?.area ?? 0,
    regionsOver,
    regionLimit: ARTBOARD_REGION_LIMIT,
    passes: under && held,
    shareOnly: !toDraw && !under && held,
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
  lines.push(`  texts: ${placed} of ${texts.checked} in place${texts.recoloured.length > 0 ? `, ${texts.recoloured.length} in another colour` : ''}`)
  if (texts.unseen.length > 0) lines.push(`  not looked for, faded out in the app and not in the screenshot: ${texts.unseen.map((finding) => JSON.stringify(finding.text)).join(', ')}`)
  for (const finding of texts.missing) lines.push(`  missing text ${JSON.stringify(finding.text)} (${finding.ref}), captured at ${acBox(finding.box)}: not drawn, or not in the tree's order`)
  for (const finding of texts.misplaced) lines.push(`  misplaced text ${JSON.stringify(finding.text)} (${finding.ref}), captured at ${acBox(finding.box)}, drawn at ${finding.drawn === undefined ? 'nowhere' : acBox(finding.drawn)}`)
  for (const finding of texts.recoloured) lines.push(`  text ${JSON.stringify(finding.text)} (${finding.ref}) drawn in ${finding.drawnColor}, captured in ${finding.color}`)
  const { elements } = result
  lines.push(`  elements that paint: ${elements.checked - elements.over.length} of ${elements.checked} under ${acPercent(elements.limit)} of their box differing`)
  for (const finding of elements.over) lines.push(`  element ${finding.ref} (${finding.paints}) at ${acBox(finding.box)}: ${acPercent(finding.share)} of its box differs: missing, or not drawn as captured`)
  for (const finding of elements.recoloured) lines.push(`  element ${finding.ref} filled with ${finding.drawnColor}, captured in ${finding.color}`)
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
          ? result.platform === 'web'
            ? 'nothing left out: a web page has no status bar or home indicator'
            : result.statusBar !== undefined
              ? "left out: the view's status bar"
              : 'nothing left out: no safe area view says where the status bar and the home indicator are (give --insets)'
          : `left out: ${leftOut.top} pt at the top, ${leftOut.bottom} pt at the bottom${leftOut.left + leftOut.right > 0 ? `, ${leftOut.left} pt left, ${leftOut.right} pt right` : ''} (${leftOut.from === 'given' ? 'given' : "a safe area view's insets"})${result.statusBar === undefined ? '' : ", and the view's status bar"}`
    }`,
  )
  const { drawn, shot } = result.sizes
  if (drawn.width !== shot.width || drawn.height !== shot.height) lines.push(`  size: drawn ${drawn.width} × ${drawn.height} px, screenshot ${shot.width} × ${shot.height} px: what the drawing does not cover differs`)
  lines.push(result.regions.length === 0 ? '  regions: none' : `  regions, in points, the most differing first: ${result.regions.map(acBox).join('; ')}`)
  lines.push(`  overlay: ${result.overlay}`)
  if (result.shareOnly) lines.push("  only the share fails: probably glyph drift, unless a text's colour, weight or size or a border is wrong; check those, then stop")
  lines.push(`  ${result.passes ? 'passes' : 'fails'}`)
  return `${lines.join('\n')}\n`
}
