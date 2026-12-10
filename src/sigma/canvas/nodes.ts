// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · a captured tree drawn as elements, cut where a component starts
// ════════════════════════════════════════════════════════════════════════════
//
//  Each host element of a tree becomes a drawn node (style.ts). A node where catalog components
//  start is marked with those components, outermost first: each catalog owner its parent's owner
//  chain does not hold yet. So a ToggleTabs drawn with its Pills is a ToggleTabs holding Pills, each
//  imported from the Design System inside the other (spec D2: components are imported, never
//  copied; markup.ts writes them).
//  What a device draws natively is drawn from what the capture kept of it: an svg as inline `<svg>`
//  (svg.ts), a text input as its value (dots when secure), else its hint in the hint's colour, a
//  masked view whose mask is text over a paint as that text filled with the paint. A placeholder is
//  left only for a host with nothing to draw, and it never lays its label under another's text.
//  Where a native host insets what it holds by more than its style says (a safe area view pads by the
//  status bar and the home indicator), the inset its children were measured at is drawn as padding.

import type { ComponentEntry } from '../catalog/types.ts'
import type { TreeNode } from '../types.ts'
import { OUTER_PROPERTIES, camelCss, cssOfStyle, fitOf, gradientCss, isNativeOnly, isTextHost, nativeLabel, pinnedCss, textBaselineCss, textFontCss, textLinesOf, transformKind, type TextLines, type CanvasFontFace, type CssDeclaration, type DrawnNode } from './style.ts'
import { isSvgRoot, svgCssImage, svgDrawable, svgMarkup } from './svg.ts'

/** A drawn node, with the catalog components that start at it (ids, outermost first). */
export type PlacedNode = Omit<DrawnNode, 'children'> & { children?: PlacedNode[]; instances?: string[]; measured?: { width: number; height: number } }

/** A bundled image as the system holds it. */
export type SystemAsset = { src: string; width: number; height: number }

export type DrawContext = {
  /** The device the tree was captured on: how it draws a gradient. */
  platform?: 'ios' | 'android'
  fonts: readonly CanvasFontFace[]
  /** The catalog component an owner name stands for (`Memo(Pill)` → Pill's entry), or null. */
  componentNamed: (owner: string) => ComponentEntry | null
  /** The design-system name of a catalog component, by id. */
  designName: (componentId: string) => string
  /** A bundled image the app holds, by its folder and file name; else why it is not drawn (the folders looked in). */
  asset: (asset: { file: string; dir?: string }) => SystemAsset | string
  /** An asset CDN image, by address: its copy's path in the system, null when it is not copied. */
  image: (address: string) => string | null
  /** Notes on the tree, collected as it is drawn (`Pill: size set by code (width 187.5)`). */
  notes: string[]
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

/** What a tree's drawing reads beside each node: the measured boxes of its text. */
type DrawScope = {
  texts: { x: number; y: number; width: number; height: number }[]
  /** The nodes scaled or turned, or inside one: their boxes are measured warped, so they place nothing. */
  warped: ReadonlySet<TreeNode>
}

/** Every node of a tree. */
const dcNodes = (node: TreeNode): TreeNode[] => [node, ...node.children.flatMap(dcNodes)]

/** Whether two boxes share some area. */
const dcOverlaps = (a: NonNullable<TreeNode['box']>, b: NonNullable<TreeNode['box']>): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/**
 * A native-only host: a placeholder of its measured size, placed as its style places it. It says
 * what it stands for, unless that label would lie under another element's text: then it is a bare
 * outline, and its type stays in `data-native`.
 */
const dcPlaceholder = (node: TreeNode, context: DrawContext, scope: DrawScope): PlacedNode => {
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
  ]
  const box = node.box
  const underText = box !== null && scope.texts.some((text) => dcOverlaps(box, text))
  if (underText) return { css, native: node.type }
  css.push(['background-color', '#f2f2f2'], ['color', '#555555'], ['font-family', 'system-ui, sans-serif'], ['font-size', '11px'])
  return { css, text: `${nativeLabel(node.type)} · native`, native: node.type }
}

/** The hint colour of a text input that names none: the system's placeholder grey. */
const DC_HINT_INK = 'rgba(60, 60, 67, 0.3)'

/** Whether a host is a text input (`RCTSinglelineTextInputView`, `AndroidTextInput`, …). */
const dcIsTextInput = (node: TreeNode): boolean => node.input !== undefined || /TextInput/.test(node.type)

/**
 * A text input: its box and its value, set in its font; a secure entry as its dots (the capture
 * keeps their number; a value an older capture kept is never drawn); with no value, its hint in the
 * hint's colour. A one-line input centres its line, as the device does.
 */
const dcTextInput = (node: TreeNode, context: DrawContext): PlacedNode => {
  const input = node.input ?? {}
  const held = input.value ?? input.defaultValue ?? ''
  const value = input.secureTextEntry === true ? '•'.repeat(input.length ?? [...held].length) : held
  const multiline = input.multiline === true || /Multiline/.test(node.type)
  const css = cssOfStyle(node.style, false, context.fonts)
  css.push(...(typeof node.style['fontSize'] === 'number' ? [] : [['font-size', '14px'] as CssDeclaration]), ...textFontCss(node.style, context.fonts))
  if (!multiline) css.push(['justify-content', 'center'])
  css.push(['white-space', multiline ? 'pre-wrap' : 'pre'], ['overflow', 'hidden'])
  if (value !== '') return { css, text: value }
  if (input.placeholder === undefined || input.placeholder === '') return { css }
  return { css: dcSet(css, 'color', input.placeholderTextColor ?? DC_HINT_INK), text: input.placeholder }
}

/** The element a masked view masks with: the one the capture marked, else its first (react-native-masked-view puts it first). */
const dcMaskOf = (node: TreeNode): TreeNode | undefined => node.children.find((child) => child.role === 'mask') ?? node.children[0]

/** The one text a mask is: its only node with text, when it is a text element. */
const dcMaskText = (mask: TreeNode): TreeNode | null => {
  const texts = dcNodes(mask).filter((at) => at.text !== null)
  const [only] = texts
  return texts.length === 1 && only !== undefined && isTextHost(only) ? only : null
}

/** What a masked view's content paints over its box: a gradient, a bundled image or an svg drawing; null when it is none of these. */
const dcPaintOf = (content: readonly TreeNode[], box: { width: number; height: number }, context: DrawContext): { image: string } | { asset: NonNullable<DrawnNode['asset']> } | null => {
  for (const node of content.flatMap(dcNodes)) {
    const fill = (node.gradients ?? []).find((gradient) => gradient.paint === 'fill')
    if (fill !== undefined && !isSvgRoot(node.type)) return { image: gradientCss(fill, context.platform ?? null) }
    if (isSvgRoot(node.type) && svgDrawable(node)) return { image: svgCssImage(svgMarkup(node, box.width, box.height)) }
    if (node.asset !== undefined) {
      const held = context.asset(node.asset)
      if (typeof held !== 'string') return { asset: { ...held, repeat: node.asset.resizeMode === 'repeat', fit: fitOf(node.asset.resizeMode) } }
    }
  }
  return null
}

/** Declarations of `css` with `property` set to `value` (replaced where it is, else added). */
const dcSet = (css: readonly CssDeclaration[], property: string, value: string): CssDeclaration[] =>
  css.some(([name]) => name === property) ? css.map(([name, old]): CssDeclaration => [name, name === property ? value : old]) : [...css, [property, value]]

/**
 * A masked view. A mask that is text over a paint: the text filled with the paint (`background-clip:
 * text`), the text placed as the mask places it. A mask that is an svg drawing: the content drawn,
 * masked by the drawing (`mask-image`). Any other mask: the content drawn unmasked, clipped to the
 * view's box, and noted.
 */
const dcMaskedView = (node: TreeNode, context: DrawContext, parentKeys: ReadonlySet<string>, scope: DrawScope): PlacedNode => {
  const css = cssOfStyle(node.style, false, context.fonts)
  const mask = dcMaskOf(node)
  const content = node.children.filter((child) => child !== mask)
  const box = node.box ?? { width: Number(node.style['width']) || 0, height: Number(node.style['height']) || 0 }
  const text = mask === undefined ? null : dcMaskText(mask)
  const paint = text === null ? null : dcPaintOf(content, box, context)
  if (mask !== undefined && paint !== null) {
    const clipped: CssDeclaration[] = [...css, ['background-clip', 'text'], ['-webkit-background-clip', 'text'], ['-webkit-text-fill-color', 'transparent']]
    if ('image' in paint) return { css: [...clipped, ['background-image', paint.image], ['background-size', '100% 100%'], ['background-repeat', 'no-repeat']], children: [dcDraw(mask, context, parentKeys, scope)] }
    return { css: clipped, asset: paint.asset, children: [dcDraw(mask, context, parentKeys, scope)] }
  }
  const svgMask = mask === undefined ? undefined : dcNodes(mask).find((at) => isSvgRoot(at.type) && svgDrawable(at))
  if (svgMask !== undefined) {
    const image = svgCssImage(svgMarkup(svgMask, box.width, box.height))
    return { css: [...css, ['mask-image', image], ['-webkit-mask-image', image], ['mask-size', '100% 100%'], ['-webkit-mask-size', '100% 100%'], ['mask-repeat', 'no-repeat'], ['-webkit-mask-repeat', 'no-repeat']], children: content.map((child) => dcDraw(child, context, parentKeys, scope)) }
  }
  context.notes.push(`${node.type}: masked by ${mask === undefined ? 'nothing' : `a ${mask.type}`} that is neither text over a paint nor an svg drawing: drawn unmasked`)
  return { css: dcSet(css, 'overflow', 'hidden'), children: content.map((child) => dcDraw(child, context, parentKeys, scope)) }
}

/** An svg root drawn as inline `<svg>`, of its measured size, placed as its style places it. */
const dcSvg = (node: TreeNode, context: DrawContext): PlacedNode => {
  const width = node.box?.width ?? (typeof node.style['width'] === 'number' ? node.style['width'] : 0)
  const height = node.box?.height ?? (typeof node.style['height'] === 'number' ? node.style['height'] : 0)
  const kept = new Set(['display', 'position', 'box-sizing', 'opacity', 'transform'])
  const css = cssOfStyle(node.style, false, context.fonts).filter(([property]) => (OUTER_PROPERTIES.has(property) || kept.has(property)) && !['width', 'height', 'min-width', 'max-width', 'min-height', 'max-height', 'flex-grow', 'flex-shrink', 'flex-basis', 'aspect-ratio'].includes(property))
  return { css: [...css, ['flex-shrink', '0'], ['width', `${width}px`], ['height', `${height}px`]], svg: svgMarkup(node, width, height) }
}

/** What a picture slot says: the address's file name (`a.png`), at most 40 characters. */
const dcImageLabel = (address: string): string => {
  const name = (address.split(/[?#]/)[0] ?? '').split('/').filter((part) => part !== '').pop() ?? 'image'
  return name.length > 40 ? `${name.slice(0, 39)}…` : name
}

/** A style length in points, the first of `keys` that is set; null when it is not a number (a percentage, `auto`). */
const dcLength = (style: Record<string, unknown>, keys: readonly string[]): number | null => {
  for (const key of keys) {
    const value = style[key]
    if (value === undefined) continue
    return typeof value === 'number' && Number.isFinite(value) ? value : null
  }
  return 0
}

/** A box the capture could not measure: nothing, where what it holds has a size. */
const dcUnmeasured = (node: TreeNode): boolean =>
  node.box !== null && node.box.width === 0 && node.box.height === 0 && node.children.some((child) => child.box !== null && child.box.width > 0 && child.box.height > 0)

type DcEdge = 'top' | 'right' | 'bottom' | 'left'

/** The style keys that set an edge's padding, border and margin, the most precise first. */
const DC_EDGE_KEYS: Record<DcEdge, { padding: string[]; border: string[]; margin: string[] }> = {
  top: { padding: ['paddingTop', 'paddingVertical', 'padding'], border: ['borderTopWidth', 'borderWidth'], margin: ['marginTop', 'marginVertical', 'margin'] },
  bottom: { padding: ['paddingBottom', 'paddingVertical', 'padding'], border: ['borderBottomWidth', 'borderWidth'], margin: ['marginBottom', 'marginVertical', 'margin'] },
  left: { padding: ['paddingLeft', 'paddingStart', 'paddingHorizontal', 'padding'], border: ['borderLeftWidth', 'borderWidth'], margin: ['marginLeft', 'marginStart', 'marginHorizontal', 'margin'] },
  right: { padding: ['paddingRight', 'paddingEnd', 'paddingHorizontal', 'padding'], border: ['borderRightWidth', 'borderWidth'], margin: ['marginRight', 'marginEnd', 'marginHorizontal', 'margin'] },
}

/**
 * Where the flow put a child: its measured box less the offset `top`, `left`, `bottom` or `right`
 * moves it by when it is placed relatively. Null when it has no box or an offset is not in points.
 */
const dcFlowBox = (child: TreeNode): { x: number; y: number; width: number; height: number } | null => {
  const box = child.box
  if (box === null) return null
  if (child.style['position'] === 'absolute') return box
  const offset = (from: string, against: string): number | null => {
    const first = child.style[from]
    if (first !== undefined) return typeof first === 'number' ? first : null
    const second = child.style[against]
    if (second !== undefined) return typeof second === 'number' ? -second : null
    return 0
  }
  const [down, right] = [offset('top', 'bottom'), offset('left', 'right')]
  return down === null || right === null ? null : { x: box.x - right, y: box.y - down, width: box.width, height: box.height }
}

/** How far a child's measured edge sits inside its parent's. */
const dcGap = (parent: { x: number; y: number; width: number; height: number }, child: { x: number; y: number; width: number; height: number }, edge: DcEdge): number =>
  edge === 'top' ? child.y - parent.y : edge === 'left' ? child.x - parent.x : edge === 'bottom' ? parent.y + parent.height - (child.y + child.height) : parent.x + parent.width - (child.x + child.width)

/**
 * The padding a native host adds to what its style says, read off where its children in the flow
 * were measured: e.g. a safe area view's insets. Only on an edge the flow puts a child against: the
 * main axis's start when it is start-justified or spaced between, its end when end-justified or spaced
 * between, the cross axis's start when the child is stretched or start-aligned.
 */
const dcNativeInset = (node: TreeNode): CssDeclaration[] => {
  const style = node.style
  const box = node.box
  if (box === null || box.width === 0 || box.height === 0 || dcUnmeasured(node)) return []
  const direction = style['flexDirection'] ?? 'column'
  if (direction !== 'column' && direction !== 'row') return []
  const flow = node.children.filter((entry) => entry.style['position'] !== 'absolute' && entry.style['display'] !== 'none')
  if (flow.length === 0 || flow.some((entry) => dcFlowBox(entry) === null || transformKind(entry.style['transform']) !== 'none' || dcUnmeasured(entry))) return []
  const first = flow[0] as TreeNode
  const last = flow[flow.length - 1] as TreeNode
  const justify = style['justifyContent'] ?? 'flex-start'
  const [start, end, crossStart]: DcEdge[] = direction === 'column' ? ['top', 'bottom', 'left'] : ['left', 'right', 'top']
  const align = first.style['alignSelf'] ?? style['alignItems'] ?? 'stretch'
  const edges: [DcEdge, TreeNode][] = []
  if (['flex-start', 'start', 'space-between'].includes(justify as string)) edges.push([start as DcEdge, first])
  if (['flex-end', 'end', 'space-between'].includes(justify as string)) edges.push([end as DcEdge, last])
  if (['auto', 'stretch', 'flex-start', 'start'].includes(align as string)) edges.push([crossStart as DcEdge, first])
  const out: CssDeclaration[] = []
  for (const [edge, child] of edges) {
    const keys = DC_EDGE_KEYS[edge]
    const styled = [dcLength(style, keys.padding), dcLength(style, keys.border), dcLength(child.style, keys.margin)]
    if (styled.some((value) => value === null)) continue
    const [pad, line, margin] = styled as [number, number, number]
    const extra = dcGap(box, dcFlowBox(child) as NonNullable<TreeNode['box']>, edge) - (pad + line + margin)
    if (extra > 0.5) out.push([`padding-${edge}`, `${Math.round((pad + extra) * 1000) / 1000}px`])
  }
  return out
}

/** A drawn length: points to three decimals. */
const dcPoints = (value: number): string => `${Math.round(value * 1000) / 1000}px`

/**
 * Where the flow would put each child of `node` against where the device measured it, the parent's
 * padding as drawn (`inset` added): a child in the flow off by more than half a point on an edge the
 * flow starts it from gets the margin that puts it there; one placed absolutely, its top and left.
 * So the drawing keeps its flow and lands where the device drew, where Yoga and the browser part.
 */
const dcPlacements = (node: TreeNode, inset: readonly CssDeclaration[], scope: DrawScope): Map<TreeNode, CssDeclaration[]> => {
  const placed = new Map<TreeNode, CssDeclaration[]>()
  const style = node.style
  const box = node.box
  if (box === null || box.width === 0 || box.height === 0 || dcUnmeasured(node) || scope.warped.has(node)) return placed
  const padding = (edge: DcEdge): number | null => {
    const drawn = inset.find(([property]) => property === `padding-${edge}`)
    return drawn !== undefined ? Number.parseFloat(drawn[1]) : dcLength(style, DC_EDGE_KEYS[edge].padding)
  }
  const inner = (edge: DcEdge): number | null => {
    const [pad, line] = [padding(edge), dcLength(style, DC_EDGE_KEYS[edge].border)]
    return pad === null || line === null ? null : pad + line
  }
  // A child moved by its own transform is measured where it was moved to, not where the flow puts it.
  const usable = (child: TreeNode): boolean => dcFlowBox(child) !== null && !dcUnmeasured(child) && transformKind(child.style['transform']) === 'none' && child.style['display'] !== 'none'
  // Placed absolutely: on each axis where the style's offsets put it elsewhere than it was measured,
  // its offset from the start of the parent's padding box.
  for (const child of node.children) {
    if (child.style['position'] !== 'absolute' || !usable(child)) continue
    const at = child.box as NonNullable<TreeNode['box']>
    const declarations: CssDeclaration[] = []
    for (const [from, to, size, whole] of [
      ['top', 'bottom', at.height, box.height],
      ['left', 'right', at.width, box.width],
    ] as const) {
      const [lineFrom, lineTo, marginFrom, marginTo] = [dcLength(style, DC_EDGE_KEYS[from].border), dcLength(style, DC_EDGE_KEYS[to].border), dcLength(child.style, DC_EDGE_KEYS[from].margin), dcLength(child.style, DC_EDGE_KEYS[to].margin)]
      if (lineFrom === null || lineTo === null || marginFrom === null || marginTo === null) continue
      const measured = dcGap(box, at, from) - lineFrom - marginFrom
      const [given, against] = [child.style[from], child.style[to]]
      const pad = padding(from)
      const drawn =
        typeof given === 'number' ? given
        : given !== undefined ? null
        : typeof against === 'number' ? whole - lineFrom - lineTo - against - marginTo - size - marginFrom
        : against !== undefined ? null
        : pad
      if (drawn !== null && Math.abs(drawn - measured) <= 0.5) continue
      declarations.push([from, dcPoints(measured)], [to, 'auto'])
    }
    if (declarations.length > 0) placed.set(child, declarations)
  }
  const direction = style['flexDirection'] ?? 'column'
  if (direction !== 'column' && direction !== 'row') return placed
  const flow = node.children.filter((child) => child.style['position'] !== 'absolute' && child.style['display'] !== 'none')
  if (flow.some((child) => !usable(child))) return placed
  const [start, end, crossStart]: DcEdge[] = direction === 'column' ? ['top', 'bottom', 'left'] : ['left', 'right', 'top']
  const add = (child: TreeNode, declaration: CssDeclaration): void => {
    placed.set(child, [...(placed.get(child) ?? []), declaration])
  }
  // The cross axis: each child the flow starts at the parent's padding.
  const crossInner = inner(crossStart as DcEdge)
  for (const child of flow) {
    const align = child.style['alignSelf'] ?? style['alignItems'] ?? 'stretch'
    if (crossInner === null || !['auto', 'stretch', 'flex-start', 'start'].includes(align as string)) continue
    const margin = dcLength(child.style, DC_EDGE_KEYS[crossStart as DcEdge].margin)
    if (margin === null) continue
    const measured = dcGap(box, dcFlowBox(child) as NonNullable<TreeNode['box']>, crossStart as DcEdge) - crossInner
    if (Math.abs(measured - margin) > 0.5) add(child, [`margin-${crossStart}`, dcPoints(measured)])
  }
  // The main axis, start-justified and on one line: each child after the first from the one before.
  const justify = style['justifyContent'] ?? 'flex-start'
  const gap = dcLength(style, [direction === 'column' ? 'rowGap' : 'columnGap', 'gap'])
  if (!['flex-start', 'start'].includes(justify as string) || (style['flexWrap'] !== undefined && style['flexWrap'] !== 'nowrap') || gap === null) return placed
  for (let index = 1; index < flow.length; index++) {
    const [before, child] = [flow[index - 1] as TreeNode, flow[index] as TreeNode]
    const [after, margin] = [dcLength(before.style, DC_EDGE_KEYS[end as DcEdge].margin), dcLength(child.style, DC_EDGE_KEYS[start as DcEdge].margin)]
    if (after === null || margin === null) continue
    const [was, is] = [dcFlowBox(before) as NonNullable<TreeNode['box']>, dcFlowBox(child) as NonNullable<TreeNode['box']>]
    const space = direction === 'column' ? is.y - (was.y + was.height) : is.x - (was.x + was.width)
    const measured = space - after - gap
    if (Math.abs(measured - margin) > 0.5) add(child, [`margin-${start}`, dcPoints(measured)])
  }
  return placed
}

/** Draws `node` and what it holds; `parentKeys` are the catalog components its parent is inside. */
export function drawTree(node: TreeNode, context: DrawContext, parentKeys: ReadonlySet<string> = new Set()): PlacedNode {
  const texts = dcNodes(node).flatMap((at) => (at.text !== null && at.box !== null && isTextHost(at) && !isSvgRoot(at.type) ? [at.box] : []))
  const warped = new Set<TreeNode>()
  const mark = (at: TreeNode, inside: boolean): void => {
    const now = inside || transformKind(at.style['transform']) === 'warp'
    if (now) warped.add(at)
    for (const child of at.children) mark(child, now)
  }
  mark(node, false)
  return dcDraw(node, context, parentKeys, { texts, warped })
}

function dcDraw(node: TreeNode, context: DrawContext, parentKeys: ReadonlySet<string>, scope: DrawScope): PlacedNode {
  const chain = dcCatalogChain(node.owners, context)
  const keys = new Set(chain.map((entry) => entry.key))
  const started = chain.filter((entry) => !parentKeys.has(entry.key)).map((entry) => entry.component.id)
  let drawn: PlacedNode
  // A text element: how many lines the device set it on; it is pinned so as never to clip them.
  let lines: TextLines | null = null
  if (isSvgRoot(node.type) && svgDrawable(node)) drawn = dcSvg(node, context)
  else if (isNativeOnly(node.type)) drawn = dcPlaceholder(node, context, scope)
  else if (dcIsTextInput(node)) drawn = dcTextInput(node, context)
  else if (/MaskedView/.test(node.type) && node.children.length > 0) drawn = dcMaskedView(node, context, keys, scope)
  else if (isTextHost(node)) {
    const baseline = textBaselineCss(node.style, context.fonts, context.platform ?? null)
    drawn = { css: [...cssOfStyle(node.style, true, context.fonts).filter(([property]) => baseline.length === 0 || property !== 'padding-top'), ...baseline], text: node.text ?? '' }
    lines = textLinesOf(node, context.fonts)
  }
  else {
    const css = cssOfStyle(node.style, false, context.fonts)
    const fill = (node.gradients ?? []).find((gradient) => gradient.paint === 'fill')
    if (fill !== undefined) css.push(['background-image', gradientCss(fill, context.platform ?? null)])
    const inset = scope.warped.has(node) ? [] : dcNativeInset(node)
    const placements = dcPlacements(node, inset, scope)
    const children = node.children.map((child) => {
      const at = dcDraw(child, context, keys, scope)
      const place = placements.get(child)
      return place === undefined ? at : { ...at, css: [...at.css.filter(([property]) => !place.some(([set]) => set === property)), ...place] }
    })
    drawn = { css: [...css.filter(([property]) => !inset.some(([edge]) => edge === property)), ...inset], children }
  }
  if (node.images !== undefined && node.images.length > 0 && drawn.native === undefined) drawn.images = node.images.map((address) => ({ src: context.image(address), fit: fitOf(node.style['resizeMode']), label: dcImageLabel(address) }))
  if (node.asset !== undefined && drawn.native === undefined && drawn.asset === undefined) {
    const held = context.asset(node.asset)
    if (typeof held === 'string') context.notes.push(`${node.asset.file}: ${held}: left out`)
    else drawn.asset = { ...held, repeat: node.asset.resizeMode === 'repeat', fit: fitOf(node.asset.resizeMode) }
  }
  if (drawn.native === undefined && drawn.svg === undefined) drawn.css = pinnedCss(drawn.css, dcUnmeasured(node) ? null : node.box, node.style, lines)
  const note = drawn.native === undefined ? dcSizeSetByCode(node, context) : null
  if (note !== null) drawn.note = note
  if (started.length > 0) drawn.instances = started
  if (node.box !== null) drawn.measured = { width: node.box.width, height: node.box.height }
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
 * style objects (`s`), a bundled image painted on one (`a`), a note (`z`), and in `c` the places
 * the instance's content goes, a number each: how many of its children elements go there.
 */
export type FrameNode = { s: Record<string, string>; c?: FrameItem[]; a?: { src: string; size: string; repeat: boolean }; z?: string }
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
