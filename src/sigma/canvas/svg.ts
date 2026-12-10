// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · a react-native-svg drawing as an inline <svg>, from the props the capture kept
// ════════════════════════════════════════════════════════════════════════════
//
//  The capture keeps each `RNSVG*` host's drawing attributes as the code gave them (types.ts
//  `SvgAttributes`). An `RNSVGSvgView` is drawn as one inline `<svg>` of its measured size: each host
//  below it the svg element it stands for (`RNSVGRect` a `<rect>`, `RNSVGGroup` a `<g>`), each
//  attribute under its svg name. Nothing is fetched: the drawing is markup.
//  Ids live in the whole page, and two drawings may both name a gradient `g`: each drawing's ids get
//  a prefix made from its content, and every `url(#…)` and `href="#…"` in it follows. Two drawings
//  with the same content share their ids, and their definitions are the same.

import { createHash } from 'node:crypto'
import { canonicalJson } from '../data/keys.ts'
import type { GradientStop, SvgAttributes, TreeNode } from '../types.ts'

/** The svg element each react-native-svg host stands for. */
const SVG_TAGS: Record<string, string> = {
  RNSVGGroup: 'g',
  RNSVGPath: 'path',
  RNSVGRect: 'rect',
  RNSVGCircle: 'circle',
  RNSVGEllipse: 'ellipse',
  RNSVGLine: 'line',
  RNSVGText: 'text',
  RNSVGTSpan: 'tspan',
  RNSVGTextPath: 'textPath',
  RNSVGUse: 'use',
  RNSVGSymbol: 'symbol',
  RNSVGDefs: 'defs',
  RNSVGLinearGradient: 'linearGradient',
  RNSVGRadialGradient: 'radialGradient',
  RNSVGClipPath: 'clipPath',
  RNSVGMask: 'mask',
  RNSVGPattern: 'pattern',
  RNSVGMarker: 'marker',
}

/** The attributes drawn, by their camel-case name: the svg name each is written under. */
const SVG_NAMES: Record<string, string> = {
  x: 'x',
  y: 'y',
  dx: 'dx',
  dy: 'dy',
  width: 'width',
  height: 'height',
  rx: 'rx',
  ry: 'ry',
  cx: 'cx',
  cy: 'cy',
  r: 'r',
  fx: 'fx',
  fy: 'fy',
  x1: 'x1',
  y1: 'y1',
  x2: 'x2',
  y2: 'y2',
  d: 'd',
  points: 'points',
  fill: 'fill',
  fillOpacity: 'fill-opacity',
  fillRule: 'fill-rule',
  stroke: 'stroke',
  strokeWidth: 'stroke-width',
  strokeOpacity: 'stroke-opacity',
  strokeLinecap: 'stroke-linecap',
  strokeLinejoin: 'stroke-linejoin',
  strokeDasharray: 'stroke-dasharray',
  strokeDashoffset: 'stroke-dashoffset',
  strokeMiterlimit: 'stroke-miterlimit',
  opacity: 'opacity',
  transform: 'transform',
  clipPath: 'clip-path',
  clipRule: 'clip-rule',
  mask: 'mask',
  id: 'id',
  viewBox: 'viewBox',
  preserveAspectRatio: 'preserveAspectRatio',
  gradientUnits: 'gradientUnits',
  gradientTransform: 'gradientTransform',
  patternUnits: 'patternUnits',
  patternContentUnits: 'patternContentUnits',
  patternTransform: 'patternTransform',
  maskUnits: 'maskUnits',
  maskContentUnits: 'maskContentUnits',
  clipPathUnits: 'clipPathUnits',
  href: 'href',
  fontSize: 'font-size',
  fontWeight: 'font-weight',
  fontFamily: 'font-family',
  fontStyle: 'font-style',
  textAnchor: 'text-anchor',
  letterSpacing: 'letter-spacing',
  color: 'color',
}

/** Whether a host is react-native-svg's root (`RNSVGSvgView`, `RNSVGSvgViewAndroid`). */
export const isSvgRoot = (type: string): boolean => /^RNSVGSvgView/.test(type)

/** Whether an svg root has something to draw: the capture kept the attributes of it or of a host under it. */
export const svgDrawable = (node: TreeNode): boolean => {
  const kept = (at: TreeNode): boolean => at.svg !== undefined || at.children.some(kept)
  return kept(node)
}

/** Text safe as an attribute value or text: no character that ends it or starts markup. */
const svgEscape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** An attribute's value as written, its ids prefixed; null when it is not a value an svg reads. */
const svgValue = (name: string, value: string | number | GradientStop[], prefix: string): string | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null
  if (typeof value !== 'string') return null
  if (name === 'id') return `${prefix}${value}`
  if (name === 'href') return value.startsWith('#') ? `#${prefix}${value.slice(1)}` : null
  return value.replace(/url\(\s*#([^)\s]+)\s*\)/g, (_match, id: string) => `url(#${prefix}${id})`)
}

/** An element's attributes as svg markup, in the order of `SVG_NAMES`. */
const svgAttributes = (attributes: SvgAttributes, prefix: string, leave: ReadonlySet<string> = new Set()): string =>
  Object.keys(SVG_NAMES)
    .filter((name) => name in attributes && !leave.has(name))
    .flatMap((name) => {
      const value = svgValue(name, attributes[name] as string | number | GradientStop[], prefix)
      return value === null ? [] : [` ${SVG_NAMES[name]}="${svgEscape(value)}"`]
    })
    .join('')

/** A gradient's colour stops as `<stop>` elements. */
const svgStops = (stops: unknown): string =>
  (Array.isArray(stops) ? (stops as GradientStop[]) : []).map((stop) => `<stop offset="${stop.offset}" stop-color="${svgEscape(stop.color)}"${stop.opacity === 1 ? '' : ` stop-opacity="${stop.opacity}"`}/>`).join('')

/** A host under the svg root and what it holds; nothing for a host no svg element stands for. */
const svgElement = (node: TreeNode, prefix: string): string => {
  const tag = SVG_TAGS[node.type]
  if (tag === undefined) return node.children.map((child) => svgElement(child, prefix)).join('')
  const attributes = svgAttributes(node.svg ?? {}, prefix)
  // react-native-svg sets a span's text as its `content`; a capture may also give it as the node's text.
  const content = node.svg?.['content']
  const words = typeof content === 'string' ? content : (node.text ?? '')
  const inner = /Gradient$/.test(tag) ? svgStops(node.svg?.['stops']) : node.children.length > 0 ? node.children.map((child) => svgElement(child, prefix)).join('') : tag === 'text' || tag === 'tspan' ? svgEscape(words) : ''
  return `<${tag}${attributes}>${inner}</${tag}>`
}

/**
 * An svg root as an inline `<svg>` of `width` × `height` points: its view box and how it fits
 * (`preserveAspectRatio`), its paints, the elements under it.
 */
export function svgMarkup(node: TreeNode, width: number, height: number): string {
  const prefix = `s${createHash('sha256').update(canonicalJson(node)).digest('hex').slice(0, 8)}-`
  const root = node.svg ?? {}
  const attributes = svgAttributes(root, prefix, new Set(['width', 'height', 'id', 'x', 'y', 'transform', 'opacity']))
  const inner = node.children.map((child) => svgElement(child, prefix)).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"${attributes} style="display: block; overflow: hidden">${inner}</svg>`
}

/** An svg drawing as a CSS image: a `data:` address that holds its markup, fetched from nowhere. */
export const svgCssImage = (markup: string): string => `url("data:image/svg+xml,${encodeURIComponent(markup).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29')}")`
