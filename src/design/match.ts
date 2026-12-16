// ═════════════════════════════════════════════════════════════════
//  design · match: is each built screen the one that was drawn?
// ═════════════════════════════════════════════════════════════════
//
//  `design.mjs match <folder> <out> (--hub <hub> | --shots <dir>) [--render <dir>]`
//  (docs/specs/2026-12-16-factory-done-design.md, D3 to D6). Each new or changed artboard's picture
//  (render.ts) is compared, at one pixel per point, with the app's own picture of its state: the hub's
//  last Sigma capture, or `<shots>/<Name>.png`, taken any other way at the artboard's size.
//    - A pixel differs when its colour is outside the range its neighbours have in the other picture,
//      both ways. Two engines never draw a letter the same: its edge moves by part of a point.
//    - Differing pixels that touch are one region. A screen differs from REGION_LIMIT of them on.
//  Left out: the rows the device draws (the status bar, the home indicator), as the capture's safe area
//  view says or `--insets` gives them, and the artboard's `ignore` boxes (design.json).
//  Each board gets one verdict, in `<out>/match.json`:
//    match         nothing differs
//    differs       the regions, in points, and `<out>/<Name>.match.png`: designed, built, what differs
//    size          the capture is another device size: draw the artboard at that size
//    not-drawn     the artboard has no picture, and why
//    not-captured  the app has no picture of it, and why
//  A colour off by 16 of 255 or less is not seen: a simulator and Chrome round that far apart.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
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
/** How far a pixel's neighbours reach, in points. */
export const MATCH_REACH = 1
/**
 * The differing pixels that make a region a difference. Measured on two screens drawn by Chrome and
 * photographed on a phone: the engines' own difference reaches 35, the smallest change tried 43.
 */
export const REGION_LIMIT = 40
/** The regions listed for one board, the largest first. */
const REGIONS_SHOWN = 20
/** Differing pixels closer than this are one region, in points. */
const MATCH_CELL = 4

export const MATCH_FILE = 'match.json'

export type Insets = { top: number; right: number; bottom: number; left: number }
export type MatchBox = { x: number; y: number; w: number; h: number }
export type MatchRegion = MatchBox & { pixels: number }
export type MatchVerdict = 'match' | 'differs' | 'size' | 'not-drawn' | 'not-captured'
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

/** A picture at one pixel per point: each point the mean of the pixels it covers. */
export function toPoints(picture: Raster, width: number, height: number): Raster {
  if (picture.width === width && picture.height === height) return picture
  const rgba = new Uint8Array(width * height * 4)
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
    }
  }
  return { width, height, rgba }
}

/** Is the pixel of `one` inside the range its neighbours have in `other`? */
function inRange(one: Raster, other: Raster, x: number, y: number): boolean {
  const { width, height } = one
  const at = (y * width + x) * 4
  for (let channel = 0; channel < 3; channel++) {
    let low = 255
    let high = 0
    for (let ny = Math.max(0, y - MATCH_REACH); ny <= Math.min(height - 1, y + MATCH_REACH); ny++) {
      for (let nx = Math.max(0, x - MATCH_REACH); nx <= Math.min(width - 1, x + MATCH_REACH); nx++) {
        const value = other.rgba[(ny * width + nx) * 4 + channel] as number
        if (value < low) low = value
        if (value > high) high = value
      }
    }
    const value = one.rgba[at + channel] as number
    if (value < low - MATCH_TOLERANCE || value > high + MATCH_TOLERANCE) return false
  }
  return true
}

/** The pixels that differ between two pictures of one size, outside `leftOut`, and their regions, the largest first. */
export function comparePictures(designed: Raster, built: Raster, leftOut: readonly MatchBox[] = []): { differs: Uint8Array; regions: MatchRegion[] } {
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
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x
      if (out[at] === 1 || (inRange(designed, built, x, y) && inRange(built, designed, x, y))) continue
      differs[at] = 1
      const cell = Math.floor(y / MATCH_CELL) * columns + Math.floor(x / MATCH_CELL)
      cells[cell] = (cells[cell] as number) + 1
    }
  }
  const regions: MatchRegion[] = []
  const seen = new Uint8Array(cells.length)
  for (let start = 0; start < cells.length; start++) {
    if (cells[start] === 0 || seen[start] === 1) continue
    seen[start] = 1
    const stack = [start]
    let [left, top, right, bottom, pixels] = [columns, rows, 0, 0, 0]
    while (stack.length > 0) {
      const cell = stack.pop() as number
      const cx = cell % columns
      const cy = (cell - cx) / columns
      pixels += cells[cell] as number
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
    regions.push({ x, y, w: Math.min(width, right * MATCH_CELL) - x, h: Math.min(height, bottom * MATCH_CELL) - y, pixels })
  }
  return { differs, regions: regions.sort((a, b) => b.pixels - a.pixels || a.y - b.y || a.x - b.x) }
}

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

/** What a capture says of one state beside its picture: its pixels per point, its insets, and when it was taken. */
function captureOf(hub: string, app: string, platform: string, state: string): { scale: number | null; insets: Insets | null; at: string | null } {
  const none = { scale: null, insets: null, at: null }
  const dirs = captureDirsOf(hub)
  const dir = typeof dirs === 'string' ? undefined : dirs.get(app)
  if (dir === undefined) return none
  const manifest = join(dir, 'manifest.json')
  try {
    const at = statSync(manifest).mtime.toISOString()
    const raw: unknown = JSON.parse(readFileSync(manifest, 'utf8'))
    const stories = isRecord(raw) && Array.isArray(raw['stories']) ? raw['stories'] : []
    const story = stories.find((entry) => isRecord(entry) && entry['id'] === state && entry['platform'] === platform)
    const treeFile = isRecord(story) && typeof story['tree'] === 'string' ? join(dir, story['tree']) : null
    if (treeFile === null || !existsSync(treeFile)) return { ...none, at }
    const tree: unknown = JSON.parse(readFileSync(treeFile, 'utf8'))
    if (!isCollectedTree(tree)) return { ...none, at }
    return { scale: tree.window.scale, insets: platform === 'web' ? null : safeAreaInsetsOf(tree), at }
  } catch {
    return none
  }
}

const NAMES_STATE = `name each one's state in ${SIDECAR_FILE}`

/** One board's verdict, and its picture when it differs. */
function matchBoard(board: Pair, ignored: IgnoreBox[], twin: string | null, options: { hub: string | null; shots: string | null; insets: Insets | null; out: string }): BoardMatch {
  const { hub, shots, out } = options
  const shot = shots === null ? null : join(shots, `${basename(board.file, '.dc.html')}.png`)
  const built: BoardMatch['built'] = { app: board.built?.app ?? null, platform: board.built?.platform ?? null, state: board.built?.state ?? null, image: board.built?.image ?? null, size: null, at: null }
  if (shot !== null) built.image = existsSync(shot) ? shot : null
  const base = { file: board.file, title: board.title, role: board.role, state: board.state, route: board.route, designed: { png: board.designed.png, size: board.designed.size }, built, regions: [], more: 0, picture: null, ignored, insets: null }
  const say = (verdict: MatchVerdict, why: string): BoardMatch => ({ ...base, verdict, why })
  if (board.designed.png === null) return say('not-drawn', board.designed.cause?.text ?? 'it has no picture: run design.mjs render')
  if (shot === null && twin !== null) return say('not-captured', `${twin} stands for the same state: ${NAMES_STATE}`)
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
  const captured = hub === null || built.app === null || built.platform === null || built.state === null || shot !== null
    ? { scale: null, insets: null, at: statSync(built.image).mtime.toISOString() }
    : captureOf(hub, built.app, built.platform, built.state)
  built.at = captured.at
  const { width, height } = designed
  const scale = captured.scale ?? photo.width / width
  const size = { width: Math.round(photo.width / scale), height: Math.round(photo.height / scale) }
  built.size = size
  if (size.width !== width || Math.abs(size.height - height) > 1) return say('size', `drawn at ${width}×${height}, captured at ${size.width}×${size.height}: draw the artboard at the captured size`)
  const insets = options.insets ?? captured.insets
  const leftOut: MatchBox[] = insets === null ? [] : [
    { x: 0, y: 0, w: width, h: insets.top },
    { x: 0, y: height - insets.bottom, w: width, h: insets.bottom },
    { x: 0, y: 0, w: insets.left, h: height },
    { x: width - insets.right, y: 0, w: insets.right, h: height },
  ].filter((box) => box.w > 0 && box.h > 0)
  const points = toPoints(photo, width, height)
  const { differs, regions } = comparePictures(designed, points, [...leftOut, ...ignored])
  const past = regions.filter((region) => region.pixels >= REGION_LIMIT)
  if (past.length === 0) return { ...base, verdict: 'match', why: null, insets }
  const picture = join(out, `${board.file.replace(/\.dc\.html$/, '')}.match.png`)
  mkdirSync(dirname(picture), { recursive: true })
  writeFileSync(picture, encodePng(matchPicture(designed, points, differs, past)))
  const noInsets = insets === null && built.platform !== 'web' ? '; nothing says where the status bar is: give --insets <top>,<bottom> when it is what differs' : ''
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
    const result: MatchResult = {
      schema: 1,
      folder,
      design: designHash(folder),
      at: new Date().toISOString(),
      boards: compared.map((board) => {
        const state = stateOf(board)
        const twin = state === null ? null : (compared.find((other) => other !== board && stateOf(other) === state)?.file ?? null)
        const entry = matchBoard(board, sidecar.boards[board.file]?.ignore ?? [], twin, { hub, shots, insets: options.insets ?? null, out })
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
