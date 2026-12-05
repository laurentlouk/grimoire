import type { Box, CollectedTree, TreeNode } from './types.ts'

/**
 * Host elements that only lay out, scroll or wrap their children: they draw
 * nothing of their own, so their size says nothing about what the story shows.
 */
const STRUCTURAL = new Set([
  'KeyboardControllerView',
  'RCTScrollView',
  'RCTScrollContentView',
  'RCTVirtualText',
  'RNCSafeAreaView',
  'RNCSafeAreaProvider',
  'RNCMaskedView',
  'ModalHostView',
  'AndroidHorizontalScrollView',
  'AndroidHorizontalScrollContentView',
  'AndroidSwipeRefreshLayout',
  'PullToRefreshView',
  'RNGestureHandlerRootView',
  'RNGestureHandlerButton',
  'DebuggingOverlay',
  // An svg draws through its shapes, below.
  'RNSVGSvgView',
  'RNSVGSvgViewAndroid',
  'RNSVGDefs',
  'RNSVGGroup',
  'RNSVGClipPath',
  'RNSVGLinearGradient',
  'RNSVGRadialGradient',
  'RNSVGFilter',
  'RNSVGFeGaussianBlur',
])

const SVG_SHAPES = new Set(['RNSVGPath', 'RNSVGRect', 'RNSVGCircle', 'RNSVGEllipse'])

const isVisibleOn = (box: Box | null, frame: Box): box is Box =>
  box !== null &&
  box.width > 0 &&
  box.height > 0 &&
  box.x < frame.x + frame.width &&
  box.y < frame.y + frame.height &&
  box.x + box.width > frame.x &&
  box.y + box.height > frame.y

const paints = (style: Record<string, unknown>): boolean => {
  const background = style.backgroundColor
  return (
    (background !== undefined && background !== 'transparent') ||
    (typeof style.borderWidth === 'number' && style.borderWidth > 0) ||
    Object.entries(style).some(([key, value]) => (key.startsWith('shadow') || key === 'elevation') && Boolean(value))
  )
}

/** Not drawn at all: `display: none`, or clipped by an ancestor with no area. */
const isHidden = (node: TreeNode): boolean =>
  node.style.display === 'none' || (node.style.overflow === 'hidden' && node.box !== null && (node.box.width <= 0 || node.box.height <= 0))

const drawsSomething = (node: TreeNode, frame: Box): boolean => {
  if (node.type === 'RCTText') {
    return isVisibleOn(node.box, frame) && (node.text ?? '').trim() !== ''
  }
  if (SVG_SHAPES.has(node.type)) return true
  if (node.type === 'RCTView') {
    // A painted view as big as the whole story area is the story's backdrop
    // (the capture's own wrapper, a black container), not something it shows.
    return isVisibleOn(node.box, frame) && paints(node.style) && !(node.box.width >= frame.width && node.box.height >= frame.height)
  }
  if (STRUCTURAL.has(node.type)) return false
  return isVisibleOn(node.box, frame)
}

/** Every node under `node` that draws something, in tree order; hidden subtrees are skipped. */
const paintedBelow = (node: TreeNode, frame: Box): TreeNode[] =>
  node.children.flatMap((child) => (isHidden(child) ? [] : [...(drawsSomething(child, frame) ? [child] : []), ...paintedBelow(child, frame)]))

/**
 * The nodes that draw something the user could see: text, an image, a shape,
 * an input, a view that paints (a fill, a border, a shadow) and is smaller
 * than the story area. The wrappers the capture puts around every story,
 * views clipped to nothing, and elements laid out off the screen are not
 * among them.
 */
export const paintedNodes = (tree: CollectedTree): TreeNode[] => (tree.root.box === null ? [] : paintedBelow(tree.root, storyArea(tree)))

/**
 * Where the story is shown, in points: the root's box less its padding (a
 * component story is padded into the safe area), the whole window when the
 * root was not measured.
 */
export const storyArea = (tree: CollectedTree): Box =>
  tree.root.box === null ? { x: 0, y: 0, width: tree.window.width, height: tree.window.height } : contentBox(tree.root.box, tree.root.style)

const points = (value: unknown): number => (typeof value === 'number' ? value : 0)

/**
 * The story area: the root's box less its padding. A component story is kept
 * inside the safe area by padding the root, and the wrappers then fill only
 * what is left of it.
 */
const contentBox = (box: Box, style: Record<string, unknown>): Box => {
  const side = (own: string, axis: string) => points(style[own] ?? style[axis] ?? style.padding)
  const top = side('paddingTop', 'paddingVertical')
  const bottom = side('paddingBottom', 'paddingVertical')
  const left = side('paddingLeft', 'paddingHorizontal')
  const right = side('paddingRight', 'paddingHorizontal')
  return {
    x: box.x + left,
    y: box.y + top,
    width: Math.max(0, box.width - left - right),
    height: Math.max(0, box.height - top - bottom),
  }
}

/**
 * Whether the story draws anything the user could see: see `paintedNodes`. A
 * hidden sheet, an empty list or a closed modal leaves only wrappers.
 */
export const hasVisibleContent = (tree: CollectedTree): boolean => paintedNodes(tree).length > 0
