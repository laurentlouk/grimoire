import type { Box, CollectedTree, TreeNode } from '../types.ts'
import { paintedNodes, storyArea } from '../visible-content.ts'
import type { Crop } from './types.ts'

/** Space kept around the component, so shadows and glows are not cut off. */
const MARGIN = 8
/** A component this large (of the story area) is a screen: it keeps the whole story area. */
const FULL_SCREEN_RATIO = 0.5
/** A see-through or blurred node this large (of the window's area) is a backdrop. */
const SCRIM_RATIO = 0.9

const isOwnedBy = (node: TreeNode, names: string[]): boolean => node.owners.some((owner) => names.some((name) => owner === name || owner.endsWith(`(${name})`)))

/** The alpha of an `rgba(r, g, b, a)` colour, 1 for anything else. */
const alphaOf = (color: unknown): number => {
  const match = typeof color === 'string' ? /^rgba\(.*,\s*([0-9.]+)\s*\)$/.exec(color) : null
  return match ? Number(match[1]) : 1
}

/**
 * A backdrop behind a sheet or a modal: a blur or a see-through fill that
 * covers (nearly) the whole window. It dims the screen rather than being part
 * of the component, so it does not set the crop.
 */
const isScrim = (node: TreeNode, window: Box): boolean => {
  const box = node.box
  if (!box || box.width * box.height < SCRIM_RATIO * window.width * window.height) return false
  return node.type.includes('Blur') || alphaOf(node.style.backgroundColor) < 1
}

export const union = (boxes: Box[]): Box => {
  const left = Math.min(...boxes.map((b) => b.x))
  const top = Math.min(...boxes.map((b) => b.y))
  const right = Math.max(...boxes.map((b) => b.x + b.width))
  const bottom = Math.max(...boxes.map((b) => b.y + b.height))
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/**
 * The part of the screenshot that shows the component, in points: the union
 * of the boxes of what it paints (the nodes whose owner chain holds one of
 * `names`; everything painted when none does), with a margin, on the pixel
 * grid, clamped to the story area (the window, or the safe area a component
 * story is padded into). A backdrop behind a sheet or modal is not part of
 * the component. A component that covers half the window or more,
 * or one that paints nothing, keeps the whole story area.
 */
export const cropOf = (tree: CollectedTree, names: string[]): Crop => {
  const { scale } = tree.window
  // The story area: the window, or the safe area a component story is padded into.
  const frame = storyArea(tree)
  const whole: Crop = { ...frame, scale }
  const painted = paintedNodes(tree).filter((node) => !isScrim(node, frame))
  const mine = painted.filter((node) => isOwnedBy(node, names))
  const boxes = (mine.length > 0 ? mine : painted).flatMap((node) => (node.box ? [node.box] : []))
  if (boxes.length === 0) return whole

  return cropAround(union(boxes), frame, scale)
}

/**
 * The crop around `area` (points), in `frame` (the story area): with a margin, on the pixel grid,
 * clamped to the frame; the whole frame when the area covers half of it or more.
 */
export const cropAround = (area: Box, frame: Box, scale: number): Crop => {
  const whole: Crop = { ...frame, scale }
  const frameRight = frame.x + frame.width
  const frameBottom = frame.y + frame.height
  const left = Math.max(frame.x, area.x)
  const top = Math.max(frame.y, area.y)
  const right = Math.min(frameRight, area.x + area.width)
  const bottom = Math.min(frameBottom, area.y + area.height)
  if ((right - left) * (bottom - top) >= FULL_SCREEN_RATIO * frame.width * frame.height) return whole

  const snapDown = (v: number) => Math.floor(v * scale + 1e-6) / scale
  const snapUp = (v: number) => Math.ceil(v * scale - 1e-6) / scale
  const x = snapDown(Math.max(frame.x, left - MARGIN))
  const y = snapDown(Math.max(frame.y, top - MARGIN))
  return {
    x,
    y,
    width: snapUp(Math.min(frameRight, right + MARGIN)) - x,
    height: snapUp(Math.min(frameBottom, bottom + MARGIN)) - y,
    scale,
  }
}

/** The crop's rectangle in screenshot pixels. */
export const cropPixels = (crop: Crop, image?: { width: number; height: number }): Box => {
  const x = Math.round(crop.x * crop.scale)
  const y = Math.round(crop.y * crop.scale)
  const width = Math.round(crop.width * crop.scale)
  const height = Math.round(crop.height * crop.scale)
  if (image === undefined) return { x, y, width, height }
  // CSS pixels times a fractional scale can round one row or column past the screenshot's edge.
  const left = Math.min(Math.max(x, 0), image.width)
  const top = Math.min(Math.max(y, 0), image.height)
  return { x: left, y: top, width: Math.min(width, image.width - left), height: Math.min(height, image.height - top) }
}

/** Where the crop of a screenshot lives under `site/`: content addressed. */
export const cropFileName = (imageHash: string, crop: Crop): string => {
  const px = cropPixels(crop)
  return `crops/${imageHash}-${px.x}x${px.y}x${px.width}x${px.height}.png`
}
