// ════════════════════════════════════════════════════════════════════════════
//  sigma · measured boxes checked against the screenshot
// ════════════════════════════════════════════════════════════════════════════

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { decodePng, type Raster } from '../png.ts'
import type { Box, CollectedTree, Manifest, TreeNode } from '../types.ts'

export type Edges = { left: number; top: number; right: number; bottom: number }

export type EdgeValues = { left: number | null; top: number | null; right: number | null; bottom: number | null }

export type AlignmentRow = {
  testID: string | null
  /** The measured box, in screenshot pixels (points times the density). */
  expected: Edges
  /**
   * Where each edge of the element's background colour really is. An edge is null when the
   * colour never shows along it within the search margin, e.g. a child or an overlay covers
   * that whole side.
   */
  actual: EdgeValues | null
  /** actual minus expected, per edge (null where the edge is hidden). */
  offset: EdgeValues | null
  /** Largest absolute per-edge offset, in pixels; null when no edge is found. */
  maxOffset: number | null
}

/**
 * How far either side of the measured edge to look, in pixels (4 points at 3x). Wider would let
 * a child covering one side of an element pass for an element that is merely misaligned.
 */
const SEARCH_MARGIN_PX = 12
const COLOR_TOLERANCE = 3
/** Share of the edge's length that must show the colour to count as the edge. */
const EDGE_COVERAGE = 0.3
/** Corners are rounded: leave this share of each end of an edge out. */
const CORNER_TRIM = 0.15

type Rgb = [number, number, number]

const parseOpaqueHex = (value: unknown): Rgb | null => {
  if (typeof value !== 'string') return null
  const hex = /^#([0-9a-f]{6})(ff)?$/i.exec(value)?.[1]
  if (!hex) return null
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)]
}

const toPixels = (box: Box, scale: number): Edges => ({
  left: Math.round(box.x * scale),
  top: Math.round(box.y * scale),
  right: Math.round((box.x + box.width) * scale),
  bottom: Math.round((box.y + box.height) * scale),
})

const edgeOffset = (actual: number | null, expected: number): number | null => (actual === null ? null : actual - expected)

const colorAt = (raster: Raster, [r, g, b]: Rgb, x: number, y: number): boolean => {
  if (x < 0 || y < 0 || x >= raster.width || y >= raster.height) return false
  const i = (y * raster.width + x) * 4
  return (
    Math.abs((raster.rgba[i] as number) - r) <= COLOR_TOLERANCE &&
    Math.abs((raster.rgba[i + 1] as number) - g) <= COLOR_TOLERANCE &&
    Math.abs((raster.rgba[i + 2] as number) - b) <= COLOR_TOLERANCE
  )
}

/** First position along `candidates` where the colour covers enough of the line `isColor(position, i)` for i in 0..length-1; null if it never does. */
const firstCoveredLine = (candidates: number[], length: number, isColor: (position: number, i: number) => boolean): number | null => {
  const needed = Math.max(1, Math.ceil(length * EDGE_COVERAGE))
  for (const position of candidates) {
    let count = 0
    for (let i = 0; i < length; i++) if (isColor(position, i)) count++
    if (count >= needed) return position
  }
  return null
}

const stepsFrom = (from: number, to: number): number[] =>
  from <= to ? Array.from({ length: to - from + 1 }, (_, k) => from + k) : Array.from({ length: from - to + 1 }, (_, k) => from - k)

const findEdges = (raster: Raster, color: Rgb, box: Edges): EdgeValues | null => {
  const height = box.bottom - box.top
  const width = box.right - box.left
  const y0 = box.top + Math.floor(height * CORNER_TRIM)
  const x0 = box.left + Math.floor(width * CORNER_TRIM)
  const spanH = Math.max(1, Math.round(height * (1 - 2 * CORNER_TRIM)))
  const spanW = Math.max(1, Math.round(width * (1 - 2 * CORNER_TRIM)))
  const m = SEARCH_MARGIN_PX

  const left = firstCoveredLine(stepsFrom(box.left - m, box.left + m), spanH, (x, i) => colorAt(raster, color, x, y0 + i))
  const right = firstCoveredLine(stepsFrom(box.right + m, box.right - m), spanH, (x, i) => colorAt(raster, color, x - 1, y0 + i))
  const top = firstCoveredLine(stepsFrom(box.top - m, box.top + m), spanW, (y, i) => colorAt(raster, color, x0 + i, y))
  const bottom = firstCoveredLine(stepsFrom(box.bottom + m, box.bottom - m), spanW, (y, i) => colorAt(raster, color, x0 + i, y - 1))

  if (left === null && right === null && top === null && bottom === null) return null
  return { left, top, right, bottom }
}

/**
 * Checks the measured boxes against the screenshot. For every element with an opaque hex
 * `backgroundColor`, finds on each side the first line of pixels (near the measured edge) where
 * that colour shows along the edge, and reports how far the measured edge is from it. Elements
 * without a plain colour or a box are skipped.
 */
export const alignmentReport = (png: Buffer, tree: CollectedTree): AlignmentRow[] => {
  const raster = decodePng(png)
  const rows: AlignmentRow[] = []
  const visit = (node: TreeNode): void => {
    const color = parseOpaqueHex(node.style['backgroundColor'])
    if (color && node.box) {
      const expected = toPixels(node.box, tree.window.scale)
      const actual = findEdges(raster, color, expected)
      const offset = actual && {
        left: edgeOffset(actual.left, expected.left),
        top: edgeOffset(actual.top, expected.top),
        right: edgeOffset(actual.right, expected.right),
        bottom: edgeOffset(actual.bottom, expected.bottom),
      }
      const found = offset ? [offset.left, offset.top, offset.right, offset.bottom].filter((value): value is number => value !== null) : []
      rows.push({ testID: node.testID, expected, actual, offset, maxOffset: found.length > 0 ? Math.max(...found.map((v) => Math.abs(v))) : null })
    }
    node.children.forEach(visit)
  }
  visit(tree.root)
  return rows
}

/**
 * How far each measured box is from where its background colour really is in the screenshot
 * (pixels), for the captured stories of `platform` whose id matches `pattern`, in a capture
 * folder: a line per story, a line per element more than 2 pixels off, and the worst offset.
 */
export const alignmentLines = (captureDir: string, platform: string, pattern: RegExp): string[] => {
  const manifest = JSON.parse(readFileSync(path.join(captureDir, 'manifest.json'), 'utf8')) as Manifest
  const lines: string[] = []
  let worst = 0
  for (const entry of manifest.stories) {
    if (entry.platform !== platform || entry.status !== 'captured' || !pattern.test(entry.id) || !entry.image || !entry.tree) continue
    const picture = path.join(captureDir, 'images', `${entry.image.hash}.png`)
    if (!existsSync(picture)) {
      lines.push(`${entry.platform} ${entry.id}: no picture kept, nothing to align`)
      continue
    }
    const tree = JSON.parse(readFileSync(path.join(captureDir, entry.tree), 'utf8')) as CollectedTree
    const png = readFileSync(picture)
    const rows = alignmentReport(png, tree).filter((row) => row.maxOffset !== null)
    const max = Math.max(0, ...rows.map((row) => row.maxOffset as number))
    worst = Math.max(worst, max)
    lines.push(`${entry.platform} ${entry.id}: ${rows.length} elements located, max offset ${max}px (${entry.image.width}x${entry.image.height}px, scale ${tree.window.scale})`)
    for (const row of rows.filter((r) => (r.maxOffset ?? 0) > 2)) lines.push(`  ${row.testID ?? '(no testID)'}: offset ${JSON.stringify(row.offset)}`)
  }
  lines.push(`worst offset over all: ${worst}px`)
  return lines
}
