// ════════════════════════════════════════════════════════════════════════════
//  sigma · web · what the collector read, as the tree contract the board reads
// ════════════════════════════════════════════════════════════════════════════
//
//  The board, the catalog and the token inventory read one tree contract (types.ts), the React
//  Native collector's. A web element is mapped to it here:
//    • its computed styles to React Native's keys (`backgroundColor`, `paddingTop`, `borderRadius`):
//      four equal sides as one key, a browser default left out, lengths as numbers of CSS pixels,
//      colours as the browser wrote them;
//    • its text colour and type (`color`, `fontFamily`, `fontSize`…) only when it holds text of its
//      own: a browser computes them on every element, and counted everywhere they would say nothing;
//    • its background's gradients as svg-like geometry in its box, and its images (an `<img>`'s
//      source, a background's `url()`), an address on the app's own server as a path, so a capture
//      does not depend on the port;
//    • its owners: the app's own components, when it names them, each with its instance key.

import { createHash } from 'node:crypto'
import type { CollectedGradient, GradientStop, SvgMarks, TreeNode } from '../../types.ts'
import type { RawWebNode } from './collector.ts'

export type WebTreeOptions = {
  /** The component names the app declares; null keeps every owner (the framework's included). */
  ownComponents: ReadonlySet<string> | null
  /** The app's origin (`http://localhost:4123`): its addresses are kept as paths. */
  origin: string
}

/** `16px` → 16; null for anything that is not a length in pixels (`normal`, `auto`, `50%`). */
const pixels = (text: string | undefined): number | null => {
  const match = /^(-?[0-9.e+]+)px$/.exec((text ?? '').trim())
  if (!match) return null
  const value = Number(match[1])
  return Number.isFinite(value) ? value : null
}

/** What Tailwind writes as `rounded-full` (`calc(infinity * 1px)`), held to the 9999 the React Native side uses. */
const FULL_RADIUS = 9999

/** The items of a CSS value at the top level, split at its commas, or at `separator`: one inside parentheses is kept. */
const topLevelItems = (text: string, separator = ','): string[] => {
  const items: string[] = []
  let depth = 0
  let current = ''
  for (const char of text) {
    if (char === '(') depth += 1
    if (char === ')') depth -= 1
    if (char === separator && depth === 0) {
      if (separator === ',' || current !== '') items.push(current.trim())
      current = ''
    } else current += char
  }
  if (current.trim() !== '') items.push(current.trim())
  return items
}

/** A corner's radius: its pixels, else as CSS writes it (`50%`, an ellipse's `40px 20px`); null for none. */
const radiusOf = (text: string): number | string | null => {
  const radius = pixels(text)
  if (radius !== null) return radius === 0 ? null : Math.min(radius, FULL_RADIUS)
  const value = text.trim()
  return value === '' || /^(?:0(?:px|%)?\s*)+$/.test(value) ? null : value
}

const isTransparent = (color: string | undefined): boolean => {
  const value = (color ?? '').replace(/\s+/g, '')
  return value === 'transparent' || value === 'rgba(0,0,0,0)' || /\/0\)$/.test(value)
}

/**
 * The four sides of one property, as React Native writes them: one key when they are equal, else
 * each side that is set. `keyOf(side)` names a side's key, `sideless` the key for all four.
 */
const setSides = <T>(style: Record<string, unknown>, sideless: string, keyOf: (side: string) => string, values: [string, T | null][]): void => {
  const set = values.filter((entry): entry is [string, T] => entry[1] !== null)
  if (set.length === 4 && set.every(([, value]) => value === set[0]?.[1])) {
    style[sideless] = set[0]?.[1]
    return
  }
  for (const [side, value] of set) style[keyOf(side)] = value
}

const SIDES = ['Top', 'Right', 'Bottom', 'Left'] as const
const CORNERS = [
  ['TopLeft', 'top-left'],
  ['TopRight', 'top-right'],
  ['BottomRight', 'bottom-right'],
  ['BottomLeft', 'bottom-left'],
] as const

/** The first family of a font stack, unquoted. */
const firstFamily = (stack: string): string | null => {
  const first = stack.split(',')[0]?.trim().replace(/^["']|["']$/g, '') ?? ''
  return first === '' ? null : first
}

/** The computed styles kept as the browser writes them: the property, its key in the tree, and the value that paints nothing. */
const WEB_PAINTS: readonly [string, string, string][] = [
  ['box-shadow', 'boxShadow', 'none'],
  ['text-decoration-line', 'textDecorationLine', 'none'],
  ['rotate', 'rotate', 'none'],
  ['scale', 'scale', 'none'],
  ['filter', 'filter', 'none'],
  ['backdrop-filter', 'backdropFilter', 'none'],
  ['mix-blend-mode', 'mixBlendMode', 'normal'],
  ['clip-path', 'clipPath', 'none'],
  ['object-fit', 'objectFit', 'fill'],
]

/** The style of an element, React Native's keys, defaults left out. */
const styleOf = (css: Record<string, string>, hasText: boolean): Record<string, unknown> => {
  const style: Record<string, unknown> = {}
  const css$ = (name: string): string => css[name] ?? ''
  if (!isTransparent(css$('background-color'))) style['backgroundColor'] = css$('background-color')

  const widths = SIDES.map((side): [string, number | null] => {
    const lower = side.toLowerCase()
    const width = css$(`border-${lower}-style`) === 'none' || css$(`border-${lower}-style`) === 'hidden' ? null : pixels(css$(`border-${lower}-width`))
    return [side, width === 0 ? null : width]
  })
  setSides(style, 'borderWidth', (side) => `border${side}Width`, widths)
  const colors = widths.map(([side, width]): [string, string | null] => [side, width === null ? null : css$(`border-${side.toLowerCase()}-color`)])
  setSides(style, 'borderColor', (side) => `border${side}Color`, colors)

  // A border is solid unless it says otherwise, as React Native's is.
  setSides(style, 'borderStyle', (side) => `border${side}Style`, widths.map(([side, width]): [string, string | null] => [side, width === null || ['', 'solid'].includes(css$(`border-${side.toLowerCase()}-style`)) ? null : css$(`border-${side.toLowerCase()}-style`)]))

  const radii = CORNERS.map(([corner, name]): [string, number | string | null] => [corner, radiusOf(css$(`border-${name}-radius`))])
  setSides(style, 'borderRadius', (corner) => `border${corner}Radius`, radii)
  // Four equal ellipses in one value: `border-radius` writes the second axis after a slash.
  if (typeof style['borderRadius'] === 'string') style['borderRadius'] = topLevelItems(style['borderRadius'], ' ').join(' / ')

  for (const box of ['padding', 'margin']) {
    const values = SIDES.map((side): [string, number | null] => {
      const value = pixels(css$(`${box}-${side.toLowerCase()}`))
      return [side, value === 0 ? null : value]
    })
    setSides(style, box, (side) => `${box}${side}`, values)
  }

  const rowGap = pixels(css$('row-gap'))
  const columnGap = pixels(css$('column-gap'))
  if (rowGap !== null && rowGap !== 0 && rowGap === columnGap) style['gap'] = rowGap
  else {
    if (rowGap !== null && rowGap !== 0) style['rowGap'] = rowGap
    if (columnGap !== null && columnGap !== 0) style['columnGap'] = columnGap
  }

  if (hasText) {
    style['color'] = css$('color')
    const family = firstFamily(css$('font-family'))
    if (family !== null) style['fontFamily'] = family
    const size = pixels(css$('font-size'))
    if (size !== null) style['fontSize'] = size
    style['fontWeight'] = css$('font-weight') || '400'
    if (css$('font-style') === 'italic' || css$('font-style').startsWith('oblique')) style['fontStyle'] = 'italic'
    const lineHeight = pixels(css$('line-height'))
    if (lineHeight !== null) style['lineHeight'] = lineHeight
    const letterSpacing = pixels(css$('letter-spacing'))
    if (letterSpacing !== null && letterSpacing !== 0) style['letterSpacing'] = letterSpacing
    // How the page smooths its type (macOS draws it heavier without antialiased): the browser's default left out.
    const smoothing = css$('-webkit-font-smoothing')
    if (smoothing !== '' && smoothing !== 'auto') style['fontSmoothing'] = smoothing
    if (!['', 'start', 'left', '-webkit-auto'].includes(css$('text-align'))) style['textAlign'] = css$('text-align')
    if (!['', 'none'].includes(css$('text-transform'))) style['textTransform'] = css$('text-transform')
    if (!['', 'none'].includes(css$('text-shadow'))) style['textShadow'] = css$('text-shadow')
  }

  const opacity = Number(css$('opacity'))
  if (css$('opacity') !== '' && Number.isFinite(opacity) && opacity !== 1) style['opacity'] = opacity
  if (['hidden', 'clip'].includes(css$('overflow-x')) && ['hidden', 'clip'].includes(css$('overflow-y'))) style['overflow'] = 'hidden'
  if (css$('visibility') === 'hidden' || css$('visibility') === 'collapse') style['visibility'] = 'hidden'
  // What else a page paints with, by its key here: a change of one alone is a change of the drawing.
  for (const [property, key, none] of WEB_PAINTS) if (!['', none].includes(css$(property))) style[key] = css$(property)
  // Moved and nothing else, an element's box says it.
  const transform = css$('transform')
  if (!['', 'none'].includes(transform) && !/^matrix\(1, 0, 0, 1, [^)]*\)$/.test(transform)) style['transform'] = transform
  if (!['', 'none', 'auto'].includes(css$('background-size')) && css$('background-image').includes('url(')) style['backgroundSize'] = css$('background-size')
  return style
}

/** The function call an item is: its name and its arguments; null for a keyword. */
const callOf = (item: string): { name: string; body: string } | null => {
  const match = /^([a-z-]+)\(([\s\S]*)\)$/i.exec(item.trim())
  return match ? { name: (match[1] ?? '').toLowerCase(), body: match[2] ?? '' } : null
}

/** Four decimals at most, as an svg attribute. */
const attribute = (value: number): string => String(Math.round(value * 10000) / 10000).replace(/^-0$/, '0')

const SIDE_ANGLES: Record<string, number> = {
  top: 0,
  'top right': 45,
  right: 90,
  'bottom right': 135,
  bottom: 180,
  'bottom left': 225,
  left: 270,
  'top left': 315,
}

/** A linear gradient's direction (CSS: `0deg` points up, clockwise) as its end points in a unit box. */
const linearGeometry = (degrees: number): { x1: string; y1: string; x2: string; y2: string } => {
  const radians = (degrees * Math.PI) / 180
  const [dx, dy] = [Math.sin(radians), -Math.cos(radians)]
  const half = (Math.abs(dx) + Math.abs(dy)) / 2
  return { x1: attribute(0.5 - dx * half), y1: attribute(0.5 - dy * half), x2: attribute(0.5 + dx * half), y2: attribute(0.5 + dy * half) }
}

/** The stops of a gradient, offsets from 0 to 1; a stop without one sits evenly between its neighbours. */
const stopsOf = (items: string[]): GradientStop[] => {
  const parsed = items.map((item) => {
    const match = /^(.*?\))\s*(-?[0-9.]+%)?\s*$/.exec(item) ?? /^(\S+)\s*(-?[0-9.]+%)?\s*$/.exec(item)
    const color = (match?.[1] ?? item).trim()
    const position = match?.[2] === undefined ? null : Number(match[2].slice(0, -1)) / 100
    return { color, position }
  })
  const offsets: (number | null)[] = parsed.map((stop) => stop.position)
  if (offsets.length > 0 && offsets[0] === null) offsets[0] = 0
  if (offsets.length > 1 && offsets[offsets.length - 1] === null) offsets[offsets.length - 1] = 1
  for (let index = 0; index < offsets.length; index++) {
    if (offsets[index] !== null) continue
    const before = index - 1
    let after = index + 1
    while (offsets[after] === null) after += 1
    const from = offsets[before] as number
    const to = offsets[after] as number
    for (let filled = index; filled < after; filled++) offsets[filled] = from + ((to - from) * (filled - before)) / (after - before)
  }
  return parsed.map((stop, index) => ({ offset: Math.round((offsets[index] as number) * 10000) / 10000, color: stop.color, opacity: 1 }))
}

/** Every gradient of a computed `background-image`, as the tree contract holds a gradient; `url()`s and `none` left out. */
export function parseCssGradients(backgroundImage: string): CollectedGradient[] {
  const gradients: CollectedGradient[] = []
  for (const item of topLevelItems(backgroundImage)) {
    const call = callOf(item)
    if (call === null) continue
    const args = topLevelItems(call.body)
    const base = { paint: 'fill' as const, units: 'objectBoundingBox' as const, transform: null }
    if (call.name === 'linear-gradient' || call.name === 'repeating-linear-gradient') {
      const first = (args[0] ?? '').replace(/\s+in\s+[a-z-]+(\s+(shorter|longer|increasing|decreasing)\s+hue)?$/, '').replace(/^in\s+[a-z-]+.*$/, '').trim()
      const angle = /^(-?[0-9.]+)(deg|turn|rad)$/.exec(first)
      const side = /^to\s+(.+)$/.exec(first)?.[1]?.split(/\s+/).sort((a, b) => (a === 'top' || a === 'bottom' ? -1 : b === 'top' || b === 'bottom' ? 1 : 0)).join(' ')
      const isDirection = angle !== null || side !== undefined || /^in\s/.test(args[0] ?? '')
      const degrees = angle ? Number(angle[1]) * (angle[2] === 'turn' ? 360 : angle[2] === 'rad' ? 180 / Math.PI : 1) : side !== undefined ? (SIDE_ANGLES[side] ?? 180) : 180
      gradients.push({ ...base, kind: 'linear', ...linearGeometry(degrees), stops: stopsOf(isDirection ? args.slice(1) : args) })
    } else if (call.name === 'radial-gradient' || call.name === 'repeating-radial-gradient') {
      const first = args[0] ?? ''
      const isShape = !/^(rgb|rgba|oklch|oklab|color|hsl|hsla|lab|lch|#|transparent)/.test(first.trim())
      const at = /\bat\s+(\S+)(?:\s+(\S+))?/.exec(isShape ? first : '')
      gradients.push({ ...base, kind: 'radial', cx: at?.[1] ?? '50%', cy: at?.[2] ?? at?.[1] ?? '50%', rx: '50%', ry: '50%', fx: null, fy: null, stops: stopsOf(isShape ? args.slice(1) : args) })
    }
  }
  return gradients
}

/** An address as the tree keeps it: a path on the app's own server, else as written. */
const addressOf = (url: string, origin: string): string => (url.startsWith(`${origin}/`) ? url.slice(origin.length) : url)

/** The images an element draws: its `<img>` source, then its background's `url()`s. */
const imagesOf = (raw: RawWebNode, origin: string): string[] => {
  const urls = [...(raw.css['background-image'] ?? '').matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map((match) => match[1] ?? '')
  return [...(raw.src === null ? [] : [raw.src]), ...urls].filter((url) => url !== '' && !url.startsWith('data:')).map((url) => addressOf(url, origin))
}

/** The svg elements that paint: the others (a group, the svg itself) only hand their colours down. */
const SVG_PAINTS = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'use'])

/** What else a fill, a stroke and a gradient's stop are painted with: part of the outline's digest, where each is used. */
const SVG_PAINTED_WITH: Record<'fill' | 'stroke' | 'stop', readonly string[]> = {
  fill: ['fill-rule', 'fill-opacity'],
  stroke: ['stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-opacity'],
  stop: ['stop-opacity'],
}

/** What an svg element draws: its computed colours, where it paints, and its outline's digest; null for any other element. */
const svgMarksIn = (raw: RawWebNode): SvgMarks | null => {
  if (raw.outline === undefined) return null
  const marks: SvgMarks = {}
  for (const use of ['fill', 'stroke'] as const) {
    const value = raw.css[use] ?? ''
    // A gradient's address holds an id a page may draw anew at each load.
    if (SVG_PAINTS.has(raw.tag) && value !== '' && value !== 'none') marks[use] = value.startsWith('url(') ? 'url' : value
  }
  if (raw.tag === 'stop' && (raw.css['stop-color'] ?? '') !== '') marks.stop = raw.css['stop-color'] ?? ''
  const painted = (['fill', 'stroke', 'stop'] as const).flatMap((use) => (marks[use] === undefined ? [] : SVG_PAINTED_WITH[use]))
  const outline = [raw.outline, ...painted.flatMap((property) => (raw.css[property] === undefined ? [] : [`${property}=${raw.css[property]}`]))].filter((part) => part !== '').join(' ')
  if (outline !== '') marks.shape = createHash('sha256').update(outline).digest('hex').slice(0, 16)
  return Object.keys(marks).length === 0 ? null : marks
}

/** One element the collector read, and everything under it, as the tree contract's node. */
export function webTreeNode(raw: RawWebNode, options: WebTreeOptions): TreeNode {
  const kept = options.ownComponents === null ? raw.owners : raw.owners.filter((owner) => options.ownComponents?.has(owner.name))
  const images = imagesOf(raw, options.origin)
  const gradients = parseCssGradients(raw.css['background-image'] ?? '')
  const svg = svgMarksIn(raw)
  return {
    type: raw.tag,
    testID: raw.testID,
    className: raw.className,
    style: styleOf(raw.css, raw.text !== null),
    ...(images.length > 0 ? { images } : {}),
    ...(gradients.length > 0 ? { gradients } : {}),
    ...(svg === null ? {} : { svg }),
    text: raw.text,
    owners: kept.map((owner) => owner.name),
    ownerKeys: kept.map((owner) => owner.key),
    box: raw.box,
    children: raw.children.map((child) => webTreeNode(child, options)),
  }
}
