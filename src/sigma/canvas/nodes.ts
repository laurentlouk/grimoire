// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · a captured tree drawn as elements, cut where a component starts
// ════════════════════════════════════════════════════════════════════════════
//
//  Each host element of a tree becomes a drawn node (style.ts). A node where a catalog component
//  starts is marked as that component's instance: the outermost catalog component in its owner
//  chain, so a ToggleTabs drawn with its Pills is one ToggleTabs. A screen's artboard imports the
//  instance from the Design System (spec D2: components are imported, never copied); the system
//  draws a component's stories from the instances its own stories show.

import type { ComponentEntry } from '../catalog/types.ts'
import type { TreeNode } from '../types.ts'
import { OUTER_PROPERTIES, camelCss, cssOfStyle, fitOf, gradientCss, isNativeOnly, isTextHost, nativeLabel, type CanvasFontFace, type CssDeclaration, type DrawnNode } from './style.ts'

/** A drawn node, with where a catalog component starts. */
export type PlacedNode = Omit<DrawnNode, 'children'> & { children?: PlacedNode[]; instance?: { component: string }; measured?: { width: number; height: number } }

/** A bundled image as the system holds it. */
export type SystemAsset = { src: string; width: number; height: number }

export type DrawContext = {
  fonts: readonly CanvasFontFace[]
  /** The catalog component an owner name stands for (`Memo(Pill)` → Pill's entry), or null. */
  componentNamed: (owner: string) => ComponentEntry | null
  /** The design-system name of a catalog component, by id. */
  designName: (componentId: string) => string
  /** A bundled image the app holds, by its file name; null when it holds none. */
  asset: (file: string) => SystemAsset | null
  /** Notes on the tree, collected as it is drawn (`Pill: size set by code (width 187.5)`). */
  notes: string[]
}

/** The owner chain up to its outermost catalog component, and that component; null when no owner is one. */
const dcOutermost = (owners: readonly string[], context: DrawContext): { key: string; component: ComponentEntry } | null => {
  for (let index = 0; index < owners.length; index++) {
    const component = context.componentNamed(owners[index] as string)
    if (component !== null) return { key: owners.slice(0, index + 1).join('\u0001'), component }
  }
  return null
}

/** The innermost catalog component of an owner chain: the one whose source drew the element. */
const dcInnermost = (owners: readonly string[], context: DrawContext): ComponentEntry | null => {
  for (let index = owners.length - 1; index >= 0; index--) {
    const component = context.componentNamed(owners[index] as string)
    if (component !== null) return component
  }
  return null
}

/** Sizes given as numbers its component's source never writes: set by code at run time. */
const dcSizeSetByCode = (node: TreeNode, context: DrawContext): string | null => {
  if (node.className !== null) return null
  const component = dcInnermost(node.owners, context)
  if (component === null) return null
  const written = new Set(component.tokens.styles.map((entry) => `${entry.property}\0${entry.value}`))
  const computed = ['width', 'height'].filter((key) => typeof node.style[key] === 'number' && !written.has(`${key}\0${String(node.style[key])}`))
  if (computed.length === 0) return null
  const sizes = computed.map((key) => `${key} ${String(node.style[key])}`).join(', ')
  context.notes.push(`${context.designName(component.id)}: size set by code (${sizes})`)
  return 'size set by code'
}

/** A native-only host: a labelled placeholder of its measured size, placed as its style places it. */
const dcPlaceholder = (node: TreeNode, context: DrawContext): PlacedNode => {
  const placed = cssOfStyle(node.style, false, context.fonts).filter(([property]) => OUTER_PROPERTIES.has(property) && !['width', 'height'].includes(property))
  const width = node.box?.width ?? (typeof node.style['width'] === 'number' ? node.style['width'] : 44)
  const height = node.box?.height ?? (typeof node.style['height'] === 'number' ? node.style['height'] : 44)
  if (node.box === null) context.notes.push(`${node.type}: not measured, drawn at ${width} × ${height}`)
  const css: CssDeclaration[] = [
    ['display', 'flex'],
    ['align-items', 'center'],
    ['justify-content', 'center'],
    ...placed,
    ['box-sizing', 'border-box'],
    ['width', `${width}px`],
    ['height', `${height}px`],
    ['overflow', 'hidden'],
    ['border', '1px dashed #8a8a8a'],
    ['background-color', '#f2f2f2'],
    ['color', '#555555'],
    ['font-family', 'system-ui, sans-serif'],
    ['font-size', '11px'],
  ]
  return { css, text: `${nativeLabel(node.type)} · native`, native: node.type }
}

/** Draws `node` and what it holds; `parentKey` is the owner chain of the component its parent belongs to. */
export function drawTree(node: TreeNode, context: DrawContext, parentKey: string | null = null): PlacedNode {
  const outermost = dcOutermost(node.owners, context)
  const key = outermost?.key ?? null
  const instance = outermost !== null && key !== parentKey ? { component: outermost.component.id } : null
  let drawn: PlacedNode
  if (isNativeOnly(node.type)) drawn = dcPlaceholder(node, context)
  else if (isTextHost(node)) drawn = { css: cssOfStyle(node.style, true, context.fonts), text: node.text ?? '' }
  else {
    const css = cssOfStyle(node.style, false, context.fonts)
    const fill = (node.gradients ?? []).find((gradient) => gradient.paint === 'fill')
    if (fill !== undefined) css.push(['background-image', gradientCss(fill)])
    drawn = { css, children: node.children.map((child) => drawTree(child, context, key)) }
  }
  if (node.images !== undefined && node.images.length > 0 && drawn.native === undefined) drawn.images = node.images.map((src) => ({ src, fit: fitOf(node.style['resizeMode']) }))
  if (node.asset !== undefined && drawn.native === undefined) {
    const held = context.asset(node.asset.file)
    if (held === null) context.notes.push(`${node.asset.file}: a bundled image the app does not hold: left out`)
    else drawn.asset = { ...held, repeat: node.asset.resizeMode === 'repeat', fit: fitOf(node.asset.resizeMode) }
  }
  const note = drawn.native === undefined ? dcSizeSetByCode(node, context) : null
  if (note !== null) drawn.note = note
  if (instance !== null) drawn.instance = instance
  if (node.box !== null) drawn.measured = { width: node.box.width, height: node.box.height }
  return drawn
}

/** The topmost nodes that start an instance of `componentId`, in document order. */
export function instancesOf(root: PlacedNode, componentId: string): PlacedNode[] {
  if (root.instance?.component === componentId) return [root]
  return (root.children ?? []).flatMap((child) => instancesOf(child, componentId))
}

/** A drawn node as the system's bundle holds it: short keys, React style objects. */
export type BundleNode = {
  s: Record<string, string>
  x?: string
  c?: BundleNode[]
  i?: { src: string; fit: string }[]
  a?: { src: string; size: string; repeat: boolean }
  n?: string
  z?: string
}

/** `node` as the bundle holds it; `root` declarations are left out of the top node (an imported instance's wrapper carries them). */
export function bundleNode(node: PlacedNode, drop: ReadonlySet<string> = new Set(), add: readonly CssDeclaration[] = []): BundleNode {
  const style: Record<string, string> = {}
  for (const [property, value] of [...node.css.filter(([property]) => !drop.has(property)), ...add]) style[camelCss(property)] = value
  return {
    s: style,
    ...(node.text === undefined ? {} : { x: node.text }),
    ...(node.children === undefined || node.children.length === 0 ? {} : { c: node.children.map((child) => bundleNode(child)) }),
    ...(node.images === undefined ? {} : { i: node.images }),
    ...(node.asset === undefined ? {} : { a: { src: node.asset.src, size: assetSize(node.asset), repeat: node.asset.repeat } }),
    ...(node.native === undefined ? {} : { n: node.native }),
    ...(node.note === undefined ? {} : { z: node.note }),
  }
}

/** A bundled image's CSS `background-size`: one tile when it repeats, else as its resize mode fits it. */
export const assetSize = (asset: NonNullable<DrawnNode['asset']>): string =>
  asset.repeat ? `${asset.width}px ${asset.height}px` : asset.fit === 'fill' ? '100% 100%' : asset.fit === 'none' ? 'auto' : asset.fit

/** JSON safe inside a `<script>`: no `<` (so no `</script` or `<!--`), no line separators. */
export const scriptJson = (value: unknown): string =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')

/** Text safe as HTML content or a double-quoted attribute. */
export const canvasEscape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
