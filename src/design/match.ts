// ═════════════════════════════════════════════════════════════════
//  design · match: is each built screen the one that was drawn?
// ═════════════════════════════════════════════════════════════════
//
//  `design.mjs match <folder> <out> (--hub <hub> | --shots <dir>) [--render <dir>]`
//  (docs/specs/2026-12-16-factory-done-design.md, D3 to D6). Each new or changed artboard's picture
//  (render.ts) is compared, at one pixel per point, with the app's own picture of its state: the hub's
//  last Sigma capture, or `<shots>/<Name>.png` (an artboard in a folder: `<shots>/<folder>/<Name>.png`),
//  taken any other way at the artboard's size.
//    - A pixel differs when its colour is outside the range its neighbours have in the other picture,
//      both ways. Two engines never draw a letter the same: its edge moves by part of a point.
//      A built point has the colours of every phone pixel that touches it, so a hairline keeps its own.
//    - Where both pictures are one plain colour, nothing moves: the two colours are the same, or differ.
//    - The straight edge of a shape differs when it is a point away: nothing the phone drew in that point
//      has the drawn colour. A phone rounds to its pixels and Chrome to a whole point, which is less.
//    - Differing pixels that touch are one region. A screen differs from REGION_LIMIT of them on, from
//      one solid square of SOLID_LIMIT points (a dot that is missing), or from EDGE_LIMIT of an edge.
//  Left out: the rows the device draws (the status bar, the home indicator), as the safe area views of
//  the app's captures say or `--insets` gives them, and the artboard's `ignore` boxes (design.json).
//  A safe area view says where its content starts and ends, which is the device's rows only when the
//  content fills it. So each edge is the one most captures of that screen size agree on, and never more
//  than a device draws. An edge nobody says is compared whole.
//  Each board gets one verdict, in `<out>/match.json`:
//    match         nothing differs
//    differs       the regions, in points, and `<out>/<Name>.match.png`: designed, built, what differs
//    size          the capture is another device size: draw the artboard at that size
//    not-drawn     the artboard has no picture, and why
//    not-captured  the app has no picture of it, and why
//    broken        the app has that state, and its capture failed: the error it gave
//  Not seen: a faint colour on a thin mark or on text (16 of 255 or less), a line of one point that is one
//  point away, and a mark smaller than the limits, such as a round dot of 4 points, or a word one letter
//  away from the drawn one. The design review reads the words.
//  Each board's `built.at` is when that state was captured, not when the board was last written.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { decodePng, encodePng } from '../sigma/png.ts'
import type { Raster } from '../sigma/png.ts'
import { safeAreaInsetsOf } from '../sigma/canvas/insets.ts'
import type { CollectedTree } from '../sigma/types.ts'
import { CHANGES_DIR } from './changes-dir.ts'
import { SIDECAR_FILE, isRecord, listFiles, sha256 } from './canvas.ts'
import type { IgnoreBox, Role, Sidecar } from './canvas.ts'
import { captureDirsOf } from './hub.ts'
import { DesignError } from './pack.ts'
import { pairDesign } from './pair.ts'
import type { Pair } from './pair.ts'
import { renderDesign } from './render.ts'

/** A channel inside its neighbours' range, give or take this, of 255, is the same. */
export const MATCH_TOLERANCE = 16
/** The same where both pictures are one plain colour, FLAT_REACH points around: the two screens below differ by 0 there. */
export const FLAT_TOLERANCE = 3
const FLAT_REACH = 2
/** How far one plain colour goes, of 255. A soft shadow goes further, and two engines draw it apart. */
const FLAT_SPREAD = 1
/** How far a pixel's neighbours reach, in points. */
export const MATCH_REACH = 1
/**
 * The differing pixels that make a region a difference. Measured on two screens drawn by Chrome and
 * photographed on a phone: the engines' own difference reaches 23, the smallest change tried 41.
 */
export const REGION_LIMIT = 32
/** The side of a square of differing pixels that makes a difference by itself. The same two screens: the engines' own reach 1. */
export const SOLID_LIMIT = 4
/**
 * The length of a shape's straight edge that is out of place, and the share of its contrast from which it
 * is. `EDGE_STEP`: the share of that contrast the colour keeps past the edge, in both pictures. A thin line
 * has none, and is no edge: the engines may round it into the next point.
 */
export const EDGE_LIMIT = 24
const EDGE_SHARE = 0.6
const EDGE_STEP = 0.75
/** The least contrast of an edge, of 255. */
const EDGE_CONTRAST = 8
/** The regions listed for one board, the largest first. */
const REGIONS_SHOWN = 20
/** Differing pixels closer than this are one region, in points. */
const MATCH_CELL = 4

export const MATCH_FILE = 'match.json'

export type Insets = { top: number; right: number; bottom: number; left: number }
export type MatchBox = { x: number; y: number; w: number; h: number }
/** `solid`: the side of the largest square in it whose every pixel differs. `edge`: the longest edge in it that is out of place. */
export type MatchRegion = MatchBox & { pixels: number; solid: number; edge: number }
export type MatchVerdict = 'match' | 'differs' | 'size' | 'not-drawn' | 'not-captured' | 'broken'
export type BoardMatch = {
  file: string
  title: string | null
  role: Role
  state: string | null
  route: string | null
  verdict: MatchVerdict
  why: string | null
  designed: { png: string | null; size: { width: number; height: number } | null }
  built: { app: string | null; platform: string | null; state: string | null; image: string | null; size: { width: number; height: number } | null; at: string | null }
  regions: MatchRegion[]
  /** The regions past REGIONS_SHOWN. */
  more: number
  picture: string | null
  ignored: IgnoreBox[]
  insets: Insets | null
}
export type MatchResult = { schema: 1; folder: string; design: string; at: string; boards: BoardMatch[] }

/** A picture at one pixel per point. `low` and `high`: the range of the pixels that touch each point, channel by channel. */
export type Points = Raster & { low: Uint8Array; high: Uint8Array }

/** A picture at one pixel per point: each point the mean of the pixels it covers, with the range of those that touch it. */
export function toPoints(picture: Raster, width: number, height: number): Points {
  if (picture.width === width && picture.height === height) return { ...picture, low: picture.rgba, high: picture.rgba }
  const rgba = new Uint8Array(width * height * 4)
  const low = new Uint8Array(width * height * 4).fill(255)
  const high = new Uint8Array(width * height * 4)
  const across = picture.width / width
  const down = picture.height / height
  for (let y = 0; y < height; y++) {
    const top = Math.min(picture.height - 1, Math.floor(y * down))
    const bottom = Math.min(picture.height, Math.max(top + 1, Math.floor((y + 1) * down)))
    for (let x = 0; x < width; x++) {
      const left = Math.min(picture.width - 1, Math.floor(x * across))
      const right = Math.min(picture.width, Math.max(left + 1, Math.floor((x + 1) * across)))
      let red = 0
      let green = 0
      let blue = 0
      for (let py = top; py < bottom; py++) {
        for (let px = left; px < right; px++) {
          const at = (py * picture.width + px) * 4
          red += picture.rgba[at] as number
          green += picture.rgba[at + 1] as number
          blue += picture.rgba[at + 2] as number
        }
      }
      const count = (bottom - top) * (right - left)
      const to = (y * width + x) * 4
      rgba[to] = Math.round(red / count)
      rgba[to + 1] = Math.round(green / count)
      rgba[to + 2] = Math.round(blue / count)
      rgba[to + 3] = 255
      for (let py = top; py < Math.min(picture.height, Math.ceil((y + 1) * down - 1e-6)); py++) {
        for (let px = left; px < Math.min(picture.width, Math.ceil((x + 1) * across - 1e-6)); px++) {
          for (let channel = 0; channel < 3; channel++) {
            const value = picture.rgba[(py * picture.width + px) * 4 + channel] as number
            if (value < (low[to + channel] as number)) low[to + channel] = value
            if (value > (high[to + channel] as number)) high[to + channel] = value
          }
        }
      }
    }
  }
  return { width, height, rgba, low, high }
}

const rangeOf = (picture: Raster | Points): { low: Uint8Array; high: Uint8Array } => ('low' in picture ? picture : { low: picture.rgba, high: picture.rgba })

/** Is the pixel of `one` inside the range its neighbours have in `other`? */
function inRange(one: Raster, other: Raster | Points, x: number, y: number): boolean {
  const { width, height } = one
  const range = rangeOf(other)
  const at = (y * width + x) * 4
  for (let channel = 0; channel < 3; channel++) {
    let low = 255
    let high = 0
    for (let ny = Math.max(0, y - MATCH_REACH); ny <= Math.min(height - 1, y + MATCH_REACH); ny++) {
      for (let nx = Math.max(0, x - MATCH_REACH); nx <= Math.min(width - 1, x + MATCH_REACH); nx++) {
        const place = (ny * width + nx) * 4 + channel
        low = Math.min(low, range.low[place] as number)
        high = Math.max(high, range.high[place] as number)
      }
    }
    const value = one.rgba[at + channel] as number
    if (value < low - MATCH_TOLERANCE || value > high + MATCH_TOLERANCE) return false
  }
  return true
}

/** Where a picture is one plain colour around each pixel. */
function flatOf({ width, height, rgba }: Raster): Uint8Array {
  const flat = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let plain = true
      for (let channel = 0; channel < 3 && plain; channel++) {
        let low = 255
        let high = 0
        for (let ny = Math.max(0, y - FLAT_REACH); ny <= Math.min(height - 1, y + FLAT_REACH); ny++) {
          for (let nx = Math.max(0, x - FLAT_REACH); nx <= Math.min(width - 1, x + FLAT_REACH); nx++) {
            const value = rgba[(ny * width + nx) * 4 + channel] as number
            if (value < low) low = value
            if (value > high) high = value
          }
        }
        plain = high - low <= FLAT_SPREAD
      }
      if (plain) flat[y * width + x] = 1
    }
  }
  return flat
}

/** The largest gap of a channel between pixel `at` of `one` and pixel `to` of `other`. */
function gapOf(one: Raster, at: number, other: Raster, to: number): number {
  let gap = 0
  for (let channel = 0; channel < 3; channel++) gap = Math.max(gap, Math.abs((one.rgba[at * 4 + channel] as number) - (other.rgba[to * 4 + channel] as number)))
  return gap
}

/** How far the colour of `at` in `one` is from every pixel that touches that point in `other`. */
function awayFrom(one: Raster, other: Raster | Points, at: number): number {
  const { low, high } = rangeOf(other)
  let gap = 0
  for (let channel = 0; channel < 3; channel++) {
    const value = one.rgba[at * 4 + channel] as number
    gap = Math.max(gap, (low[at * 4 + channel] as number) - value, value - (high[at * 4 + channel] as number))
  }
  return gap
}

/** The length of the misplaced straight edge each pixel is on, 0 for none: along the rows, then the columns. */
function edgesOf(designed: Raster, built: Raster | Points, out: Uint8Array): Uint16Array {
  const { width, height } = designed
  const contrastOf = (picture: Raster, at: number, side: number): number => Math.max(gapOf(picture, at - side, picture, at + side), gapOf(picture, at, picture, at - side), gapOf(picture, at, picture, at + side))
  const edges = new Uint16Array(width * height)
  for (const [along, across, step, side] of [[width, height, 1, width], [height, width, width, 1]] as const) {
    for (let line = 1; line < across - 1; line++) {
      let run = 0
      for (let place = 0; place <= along; place++) {
        const at = line * side + place * step
        let apart = false
        if (place < along && out[at] === 0 && out[at - side] === 0 && out[at + side] === 0) {
          const contrast = Math.max(contrastOf(designed, at, side), contrastOf(built, at, side))
          apart = contrast >= EDGE_CONTRAST && awayFrom(designed, built, at) >= contrast * EDGE_SHARE && [designed, built].every((picture) => gapOf(picture, at - side, picture, at + side) >= contrast * EDGE_STEP)
        }
        if (apart) {
          run++
          continue
        }
        if (run >= EDGE_LIMIT) for (let back = 1; back <= run; back++) edges[at - back * step] = Math.max(edges[at - back * step] as number, run)
        run = 0
      }
    }
  }
  return edges
}

/** The pixels that differ between two pictures of one size, outside `leftOut`, and their regions, the largest first. */
export function comparePictures(designed: Raster, built: Raster | Points, leftOut: readonly MatchBox[] = []): { differs: Uint8Array; regions: MatchRegion[] } {
  const { width, height } = designed
  if (built.width !== width || built.height !== height) throw new DesignError(`two pictures of one size are compared, not ${width}×${height} and ${built.width}×${built.height}`, 2)
  const out = new Uint8Array(width * height)
  for (const box of leftOut) {
    for (let y = Math.max(0, Math.floor(box.y)); y < Math.min(height, Math.ceil(box.y + box.h)); y++) {
      for (let x = Math.max(0, Math.floor(box.x)); x < Math.min(width, Math.ceil(box.x + box.w)); x++) out[y * width + x] = 1
    }
  }
  const differs = new Uint8Array(width * height)
  const columns = Math.ceil(width / MATCH_CELL)
  const rows = Math.ceil(height / MATCH_CELL)
  const cells = new Uint32Array(columns * rows)
  const solids = new Uint16Array(columns * rows)
  const lengths = new Uint16Array(columns * rows)
  const [flatDesigned, flatBuilt] = [flatOf(designed), flatOf(built)]
  const edges = edgesOf(designed, built, out)
  const square = new Uint16Array(width * height) // the side of the solid square each pixel closes
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x
      if (out[at] === 1) continue
      const plain = flatDesigned[at] === 1 && flatBuilt[at] === 1
      const same = edges[at] === 0 && (plain ? gapOf(designed, at, built, at) <= FLAT_TOLERANCE : inRange(designed, built, x, y) && inRange(built, designed, x, y))
      if (same) continue
      differs[at] = 1
      const cell = Math.floor(y / MATCH_CELL) * columns + Math.floor(x / MATCH_CELL)
      cells[cell] = (cells[cell] as number) + 1
      square[at] = x === 0 || y === 0 ? 1 : 1 + Math.min(square[at - 1] as number, square[at - width] as number, square[at - width - 1] as number)
      solids[cell] = Math.max(solids[cell] as number, square[at] as number)
      lengths[cell] = Math.max(lengths[cell] as number, edges[at] as number)
    }
  }
  const regions: MatchRegion[] = []
  const seen = new Uint8Array(cells.length)
  for (let start = 0; start < cells.length; start++) {
    if (cells[start] === 0 || seen[start] === 1) continue
    seen[start] = 1
    const stack = [start]
    let [left, top, right, bottom, pixels, solid, edge] = [columns, rows, 0, 0, 0, 0, 0]
    while (stack.length > 0) {
      const cell = stack.pop() as number
      const cx = cell % columns
      const cy = (cell - cx) / columns
      pixels += cells[cell] as number
      solid = Math.max(solid, solids[cell] as number)
      edge = Math.max(edge, lengths[cell] as number)
      left = Math.min(left, cx)
      top = Math.min(top, cy)
      right = Math.max(right, cx + 1)
      bottom = Math.max(bottom, cy + 1)
      for (let ny = Math.max(0, cy - 1); ny <= Math.min(rows - 1, cy + 1); ny++) {
        for (let nx = Math.max(0, cx - 1); nx <= Math.min(columns - 1, cx + 1); nx++) {
          const next = ny * columns + nx
          if (cells[next] === 0 || seen[next] === 1) continue
          seen[next] = 1
          stack.push(next)
        }
      }
    }
    const x = left * MATCH_CELL
    const y = top * MATCH_CELL
    regions.push({ x, y, w: Math.min(width, right * MATCH_CELL) - x, h: Math.min(height, bottom * MATCH_CELL) - y, pixels, solid, edge })
  }
  return { differs, regions: regions.sort((a, b) => b.pixels - a.pixels || a.y - b.y || a.x - b.x) }
}

/** Is a region more than what two engines draw apart? */
export const isPast = (region: MatchRegion): boolean => region.pixels >= REGION_LIMIT || region.solid >= SOLID_LIMIT || region.edge >= EDGE_LIMIT

/** Designed, built, and the built one faded with what differs in magenta and each region framed: one picture to look at. */
export function matchPicture(designed: Raster, built: Raster, differs: Uint8Array, regions: readonly MatchBox[]): Raster {
  const { width, height } = designed
  const gap = 12
  const full = width * 3 + gap * 2
  const rgba = new Uint8Array(full * height * 4).fill(255)
  const paint = (x: number, y: number, red: number, green: number, blue: number): void => {
    const to = (y * full + x) * 4
    rgba[to] = red
    rgba[to + 1] = green
    rgba[to + 2] = blue
  }
  const faded = (value: number): number => Math.round(255 - (255 - value) * 0.3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      const [dr, dg, db] = [designed.rgba[at] as number, designed.rgba[at + 1] as number, designed.rgba[at + 2] as number]
      const [br, bg, bb] = [built.rgba[at] as number, built.rgba[at + 1] as number, built.rgba[at + 2] as number]
      paint(x, y, dr, dg, db)
      paint(width + gap + x, y, br, bg, bb)
      if (differs[y * width + x] === 1) paint((width + gap) * 2 + x, y, 255, 0, 160)
      else paint((width + gap) * 2 + x, y, faded(br), faded(bg), faded(bb))
    }
  }
  const third = (width + gap) * 2
  for (const region of regions) {
    const right = Math.min(width - 1, region.x + region.w)
    const bottom = Math.min(height - 1, region.y + region.h)
    for (let x = region.x; x <= right; x++) for (const y of [region.y, bottom]) paint(third + x, y, 220, 0, 0)
    for (let y = region.y; y <= bottom; y++) for (const x of [region.x, right]) paint(third + x, y, 220, 0, 0)
  }
  return { width: full, height, rgba }
}

/** The design as it stands: one hash of every file of the folder but the changes canvas. A comparison of another one is stale. */
export function designHash(folderArg: string): string {
  const folder = resolve(folderArg)
  return sha256(listFiles(folder, new Set([CHANGES_DIR])).sort().map((file) => `${file}\0${sha256(readFileSync(join(folder, file)))}\n`).join(''))
}

const isCollectedTree = (value: unknown): value is CollectedTree => isRecord(value) && isRecord(value['window']) && typeof value['window']['width'] === 'number' && typeof value['window']['scale'] === 'number' && isRecord(value['root'])

type Edge = keyof Insets
const EDGES: readonly Edge[] = ['top', 'right', 'bottom', 'left']
/** The most a device draws over an app, in points: past it, what a safe area view says is where its content sits. */
const DEVICE_MOST: Record<'upright' | 'sideways', Insets> = { upright: { top: 72, right: 0, bottom: 48, left: 0 }, sideways: { top: 72, right: 72, bottom: 48, left: 72 } }

/**
 * The rows and columns a device draws, from the trees captured on it at one screen size: for each edge, the
 * distance most of their safe area views hold their content at, the smallest of those that tie. One of 0
 * says nothing: a view may leave an edge to its parent. Null when no tree says any.
 */
export function deviceInsets(trees: readonly CollectedTree[], size: { width: number; height: number }): Insets | null {
  const most = DEVICE_MOST[size.width > size.height ? 'sideways' : 'upright']
  const said = trees.filter((tree) => tree.window.width === size.width && tree.window.height === size.height).map(safeAreaInsetsOf)
  const insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 }
  for (const edge of EDGES) {
    const times = new Map<number, number>()
    for (const one of said) if (one !== null && one[edge] > 0 && one[edge] <= most[edge]) times.set(one[edge], (times.get(one[edge]) ?? 0) + 1)
    insets[edge] = [...times].sort(([a, n], [b, m]) => m - n || a - b)[0]?.[0] ?? 0
  }
  return EDGES.some((edge) => insets[edge] > 0) ? insets : null
}

/** One app's capture on one platform: its states' trees, and when each was taken. */
type Captured = { trees: Map<string, CollectedTree>; at: Map<string, string> }
const NOTHING: Captured = { trees: new Map(), at: new Map() }

/** Reads a capture folder's states of one platform. A state's tree is written each time it is captured, and by nothing else. */
function readCaptured(dir: string | undefined, platform: string): Captured {
  if (dir === undefined) return NOTHING
  let stories: unknown
  try {
    const raw: unknown = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
    stories = isRecord(raw) ? raw['stories'] : null
  } catch {
    return NOTHING
  }
  const captured: Captured = { trees: new Map(), at: new Map() }
  for (const story of Array.isArray(stories) ? stories : []) {
    if (!isRecord(story) || story['platform'] !== platform || typeof story['id'] !== 'string' || typeof story['tree'] !== 'string') continue
    const file = join(dir, story['tree'])
    try {
      const tree: unknown = JSON.parse(readFileSync(file, 'utf8'))
      captured.at.set(story['id'], statSync(file).mtime.toISOString())
      if (isCollectedTree(tree)) captured.trees.set(story['id'], tree)
    } catch {
      // a state with no tree to read has no date, and no insets to give
    }
  }
  return captured
}

/** The pixels a point can have: what iPhones, iPads and Android's densities come to. */
const DENSITIES = [1, 1.5, 2, 2.5, 2.625, 2.75, 2.8125, 3, 3.5, 4]

const NAMES_STATE = `name each one's state in ${SIDECAR_FILE}`

/** One board's verdict, and its picture when it differs. */
function matchBoard(board: Pair, ignored: IgnoreBox[], twin: string | null, options: { captured: (app: string, platform: string) => Captured; shots: string | null; insets: Insets | null; picture: string }): BoardMatch {
  const { shots, picture } = options
  const shot = shots === null ? null : join(shots, board.file.replace(/\.dc\.html$/, '.png'))
  const built: BoardMatch['built'] = { app: board.built?.app ?? null, platform: board.built?.platform ?? null, state: board.built?.state ?? null, image: board.built?.image ?? null, size: null, at: null }
  if (shot !== null) built.image = existsSync(shot) ? shot : null
  const base = { file: board.file, title: board.title, role: board.role, state: board.state, route: board.route, designed: { png: board.designed.png, size: board.designed.size }, built, regions: [], more: 0, picture: null, ignored, insets: null }
  const say = (verdict: MatchVerdict, why: string): BoardMatch => ({ ...base, verdict, why })
  if (board.designed.png === null) return say('not-drawn', board.designed.cause?.text ?? 'it has no picture: run design.mjs render')
  if (shot === null && twin !== null) return say('not-captured', `${twin} stands for the same state: ${NAMES_STATE}`)
  if (built.image === null && board.built?.failed === true && shot === null) return say('broken', board.built.missing ?? 'its capture failed')
  if (built.image === null) return say('not-captured', shot === null ? (board.built?.missing ?? 'the capture holds no picture of it') : `${shot}: no such picture`)
  let designed: Raster
  let photo: Raster
  try {
    designed = decodePng(readFileSync(board.designed.png))
  } catch (error) {
    return say('not-drawn', (error as Error).message)
  }
  try {
    photo = decodePng(readFileSync(built.image))
  } catch (error) {
    return say('not-captured', (error as Error).message)
  }
  const { width, height } = designed
  const of = built.app === null || built.platform === null || built.state === null || shot !== null ? null : options.captured(built.app, built.platform)
  const tree = of?.trees.get(built.state ?? '')
  built.at = of === null ? statSync(built.image).mtime.toISOString() : (of.at.get(built.state ?? '') ?? null)
  const scale = tree?.window.scale ?? photo.width / width
  const size = { width: Math.round(photo.width / scale), height: Math.round(photo.height / scale) }
  built.size = size
  if (shot !== null && !DENSITIES.some((density) => Math.abs(scale / density - 1) < 0.005)) return say('size', `drawn ${width} points wide, and ${shot} is ${photo.width} pixels wide: no phone has ${Math.round(scale * 100) / 100} pixels per point. Take it on the phone the artboard is drawn for, at its full size`)
  if (size.width !== width || Math.abs(size.height - height) > 1) return say('size', `drawn at ${width}×${height}, captured at ${size.width}×${size.height}: draw the artboard at the captured size`)
  const insets = options.insets ?? (of === null || tree === undefined || built.platform === 'web' ? null : deviceInsets([...of.trees.values()], tree.window))
  const leftOut: MatchBox[] = insets === null ? [] : [
    { x: 0, y: 0, w: width, h: insets.top },
    { x: 0, y: height - insets.bottom, w: width, h: insets.bottom },
    { x: 0, y: 0, w: insets.left, h: height },
    { x: width - insets.right, y: 0, w: insets.right, h: height },
  ].filter((box) => box.w > 0 && box.h > 0)
  const points = toPoints(photo, width, height)
  const { differs, regions } = comparePictures(designed, points, [...leftOut, ...ignored])
  const past = regions.filter(isPast)
  if (past.length === 0) return { ...base, verdict: 'match', why: null, insets }
  mkdirSync(dirname(picture), { recursive: true })
  writeFileSync(picture, encodePng(matchPicture(designed, points, differs, past)))
  const unsaid = built.platform === 'web' || options.insets !== null ? [] : [...((insets?.top ?? 0) > 0 ? [] : ['the status bar']), ...((insets?.bottom ?? 0) > 0 ? [] : ['the home indicator'])]
  const noInsets = unsaid.length === 0 ? '' : `; nothing says where ${unsaid.join(' or ')} is: give --insets <top>,<bottom> when it is what differs`
  return { ...base, verdict: 'differs', why: `${past.length} region${past.length === 1 ? '' : 's'} differ${past.length === 1 ? 's' : ''}${noInsets}`, regions: past.slice(0, REGIONS_SHOWN), more: Math.max(0, past.length - REGIONS_SHOWN), picture, insets }
}

/** Compares every new or changed artboard of `folder` with what was built, and writes `<out>/match.json`. */
export async function matchDesign(folderArg: string, outArg: string, options: { hub?: string | null; shots?: string | null; render?: string | null; insets?: Insets | null; log?: (line: string) => void }): Promise<MatchResult> {
  const folder = resolve(folderArg)
  const out = resolve(outArg)
  const hub = options.hub === undefined || options.hub === null ? null : resolve(options.hub)
  const shots = options.shots === undefined || options.shots === null ? null : resolve(options.shots)
  if ((hub === null) === (shots === null)) throw new DesignError('match needs --hub <hub> or --shots <dir>, one of them', 2)
  // an earlier answer is never read as this one's
  rmSync(join(out, MATCH_FILE), { force: true })
  const drawn = options.render === undefined || options.render === null ? null : resolve(options.render)
  const own = drawn === null ? mkdtempSync(join(tmpdir(), 'grimoire-design-match-')) : null
  try {
    if (own !== null) await renderDesign(folder, own, options.log === undefined ? {} : { log: options.log })
    const { boards } = pairDesign(folder, { hub, render: drawn ?? own })
    const sidecar = JSON.parse(readFileSync(join(folder, SIDECAR_FILE), 'utf8')) as Sidecar
    const compared = boards.filter((board) => board.role !== 'today')
    const stateOf = (board: Pair): string | null => (board.built === null || board.built.state === null ? null : `${board.built.app}/${board.built.platform}/${board.built.state}`)
    mkdirSync(out, { recursive: true })
    const dirs = hub === null ? null : captureDirsOf(hub)
    const read = new Map<string, Captured>()
    const captured = (app: string, platform: string): Captured => {
      const key = `${platform}/${app}`
      const known = read.get(key) ?? readCaptured(dirs instanceof Map ? dirs.get(app) : undefined, platform)
      read.set(key, known)
      return known
    }
    const result: MatchResult = {
      schema: 1,
      folder,
      design: designHash(folder),
      at: new Date().toISOString(),
      boards: compared.map((board) => {
        const state = stateOf(board)
        const twin = state === null ? null : (compared.find((other) => other !== board && stateOf(other) === state)?.file ?? null)
        const picture = join(out, `${board.file.replace(/\.dc\.html$/, '')}.match.png`)
        rmSync(picture, { force: true }) // an earlier comparison's, of a board that may match now
        const entry = matchBoard(board, sidecar.boards[board.file]?.ignore ?? [], twin, { captured, shots, insets: options.insets ?? null, picture })
        // a picture drawn into a folder that goes away is not named
        return own === null ? entry : { ...entry, designed: { ...entry.designed, png: null } }
      }),
    }
    writeFileSync(join(out, `${MATCH_FILE}.part`), `${JSON.stringify(result, null, 2)}\n`)
    renameSync(join(out, `${MATCH_FILE}.part`), join(out, MATCH_FILE))
    return result
  } finally {
    if (own !== null) rmSync(own, { recursive: true, force: true })
  }
}
