// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · a captured tree drawn as elements, cut where a component starts
// ════════════════════════════════════════════════════════════════════════════
//
//  Each host element of a tree becomes a drawn node (style.ts). A node where catalog components
//  start is marked with those components, outermost first: each catalog owner its parent's owner
//  chain does not hold yet. So a ToggleTabs drawn with its Pills is a ToggleTabs holding Pills, each
//  imported from the Design System inside the other (spec D2: components are imported, never
//  copied; markup.ts writes them).

import type { ComponentEntry } from '../catalog/types.ts'
import type { TreeNode } from '../types.ts'
import { OUTER_PROPERTIES, camelCss, cssOfStyle, fitOf, gradientCss, isNativeOnly, isTextHost, nativeLabel, type CanvasFontFace, type CssDeclaration, type DrawnNode } from './style.ts'

/** A drawn node, with the catalog components that start at it (ids, outermost first), and the reference of the element it draws (refs.ts). */
export type PlacedNode = Omit<DrawnNode, 'children'> & { children?: PlacedNode[]; instances?: string[]; measured?: { width: number; height: number }; ref?: string }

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
  /** An asset CDN image, by address: its copy's path in the system, null when it is not copied. */
  image: (address: string) => string | null
  /** Notes on the tree, collected as it is drawn (`Pill: size set by code (width 187.5)`). */
  notes: string[]
  /** The `sigma://` reference of an element of the tree being drawn (refs.ts), carried by what draws it. */
  refOf?: (node: TreeNode) => string | undefined
}

/** Each catalog component of an owner chain, outermost first, keyed by the chain up to it. */
const dcCatalogChain = (owners: readonly string[], context: DrawContext): { key: string; component: ComponentEntry }[] => {
  const chain: { key: string; component: ComponentEntry }[] = []
  for (let index = 0; index < owners.length; index++) {
    const component = context.componentNamed(owners[index] as string)
    if (component !== null) chain.push({ key: owners.slice(0, index + 1).join('\u0001'), component })
  }
  return chain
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

/** What a picture slot says: the address's file name (`a.png`), at most 40 characters. */
const dcImageLabel = (address: string): string => {
  const name = (address.split(/[?#]/)[0] ?? '').split('/').filter((part) => part !== '').pop() ?? 'image'
  return name.length > 40 ? `${name.slice(0, 39)}…` : name
}

/** Draws `node` and what it holds; `parentKeys` are the catalog components its parent is inside. */
export function drawTree(node: TreeNode, context: DrawContext, parentKeys: ReadonlySet<string> = new Set()): PlacedNode {
  const chain = dcCatalogChain(node.owners, context)
  const keys = new Set(chain.map((entry) => entry.key))
  const started = chain.filter((entry) => !parentKeys.has(entry.key)).map((entry) => entry.component.id)
  let drawn: PlacedNode
  if (isNativeOnly(node.type)) drawn = dcPlaceholder(node, context)
  else if (isTextHost(node)) drawn = { css: cssOfStyle(node.style, true, context.fonts), text: node.text ?? '' }
  else {
    const css = cssOfStyle(node.style, false, context.fonts)
    const fill = (node.gradients ?? []).find((gradient) => gradient.paint === 'fill')
    if (fill !== undefined) css.push(['background-image', gradientCss(fill)])
    drawn = { css, children: node.children.map((child) => drawTree(child, context, keys)) }
  }
  if (node.images !== undefined && node.images.length > 0 && drawn.native === undefined) drawn.images = node.images.map((address) => ({ src: context.image(address), fit: fitOf(node.style['resizeMode']), label: dcImageLabel(address) }))
  if (node.asset !== undefined && drawn.native === undefined) {
    const held = context.asset(node.asset.file)
    if (held === null) context.notes.push(`${node.asset.file}: a bundled image the app does not hold: left out`)
    else drawn.asset = { ...held, repeat: node.asset.resizeMode === 'repeat', fit: fitOf(node.asset.resizeMode) }
  }
  const note = drawn.native === undefined ? dcSizeSetByCode(node, context) : null
  if (note !== null) drawn.note = note
  if (started.length > 0) drawn.instances = started
  if (node.box !== null) drawn.measured = { width: node.box.width, height: node.box.height }
  const ref = context.refOf?.(node)
  if (ref !== undefined) drawn.ref = ref
  return drawn
}

/** The topmost nodes where an instance of `componentId` starts, in document order, each with where in its `instances`. */
export function instancesOf(root: PlacedNode, componentId: string): { node: PlacedNode; at: number }[] {
  const at = root.instances?.indexOf(componentId) ?? -1
  if (at >= 0) return [{ node: root, at }]
  return (root.children ?? []).flatMap((child) => instancesOf(child, componentId))
}

/**
 * What a component draws itself in one instance, as its bundle takes it: its own boxes as React
 * style objects (`s`), a bundled image painted on one (`a`), a note (`z`), the reference of the
 * element the box draws (`r`), and in `c` the places the instance's content goes, a number each:
 * how many of its children elements go there.
 */
export type FrameNode = { s: Record<string, string>; c?: FrameItem[]; a?: { src: string; size: string; repeat: boolean }; z?: string; r?: string }

/** A frame with no reference: what a component draws mounted with no frame names no state. */
export const frameWithoutRefs = (items: readonly FrameItem[]): FrameItem[] =>
  items.map((item) => {
    if (typeof item === 'number') return item
    const copy: FrameNode = { s: item.s }
    if (item.a !== undefined) copy.a = item.a
    if (item.z !== undefined) copy.z = item.z
    if (item.c !== undefined) copy.c = frameWithoutRefs(item.c)
    return copy
  })
export type FrameItem = FrameNode | number

/** A node's declarations as a React style object; `drop` left out, `add` after. */
export function styleObject(css: readonly CssDeclaration[], drop: ReadonlySet<string> = new Set(), add: readonly CssDeclaration[] = []): Record<string, string> {
  const style: Record<string, string> = {}
  for (const [property, value] of [...css.filter(([property]) => !drop.has(property)), ...add]) style[camelCss(property)] = value
  return style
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
