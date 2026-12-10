// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · a tree node's flattened style as CSS, and what a node becomes
// ════════════════════════════════════════════════════════════════════════════
//
//  React Native lays out with flexbox (Yoga), so each host element becomes a flex `<div>` (spec D2):
//    • the column default written out (CSS's is a row), `position: relative` and `flex-shrink: 0`,
//      Yoga's defaults, on every element; `box-sizing: border-box`, as Yoga sizes boxes;
//    • every style key the browser has an equivalent for, numbers as px, in one fixed order;
//    • a text element (`RCTText`) as one block of live text, in the app's font when it embeds it;
//    • a host with no HTML equivalent (a map, a video, a picker, a switch) as a labelled placeholder
//      of its measured size; an svg drawing is an inline `<svg>` (svg.ts) when the capture kept its
//      attributes;
//    • every element at its measured size (`pinnedCss`), so the drawing matches the device where the
//      browser's flow and Yoga's would part; the flow still places it among its siblings.
//  A size the style gives as a number the component's source never writes is a size set by code at
//  run time: kept as it was measured, and noted.

import { parseCssColor } from '../css-color.ts'
import type { CollectedGradient, TreeNode } from '../types.ts'

/** A CSS declaration: its property (kebab case) and value. */
export type CssDeclaration = [string, string]

/** A font the app embeds, as the catalog declares it. */
export type CanvasFontFace = {
  file: string
  family: string
  weight: number
  italic: boolean
  registeredAs: string[]
  /** Its ascender plus its descender, per em, as its `hhea` table gives them: the height of a line with no leading. */
  extent?: number
}

/** A TrueType or OpenType font's ascender plus descender per em (`hhea`), or null when its tables cannot be read. */
export const fontExtentOf = (bytes: Buffer): number | null => {
  if (bytes.length < 12) return null
  const count = bytes.readUInt16BE(4)
  const tables = new Map<string, number>()
  for (let at = 0; at < count && 12 + at * 16 + 16 <= bytes.length; at++) tables.set(bytes.toString('latin1', 12 + at * 16, 16 + at * 16), bytes.readUInt32BE(12 + at * 16 + 8))
  const head = tables.get('head')
  const hhea = tables.get('hhea')
  if (head === undefined || hhea === undefined || head + 20 > bytes.length || hhea + 8 > bytes.length) return null
  const units = bytes.readUInt16BE(head + 18)
  if (units === 0) return null
  return (bytes.readInt16BE(hhea + 4) - bytes.readInt16BE(hhea + 6)) / units
}

/**
 * The catalog's fonts as the canvas matches text to them, each with its extent read from its bytes
 * (`fontsRead`, by file): the one list the writer draws with and the tree hash reads.
 */
export const canvasFacesOf = (fonts: readonly Omit<CanvasFontFace, 'extent'>[], fontsRead: ReadonlyMap<string, Buffer | string>): CanvasFontFace[] =>
  fonts.map((font) => {
    const bytes = fontsRead.get(font.file)
    const extent = bytes instanceof Buffer ? fontExtentOf(bytes) : null
    return { file: font.file, family: font.family, weight: font.weight, italic: font.italic, registeredAs: font.registeredAs, ...(extent === null ? {} : { extent }) }
  })

/** What a node is drawn as. */
export type DrawnNode = {
  css: CssDeclaration[]
  /** Live text: the element's whole paragraph. */
  text?: string
  children?: DrawnNode[]
  /**
   * Images from the asset CDN, drawn over the element's box: each by its copy's path in the system
   * (`assets/cdn/<hash>.png`), or null when it is not copied (a picture slot, labelled `label`).
   */
  images?: { src: string | null; fit: string; label: string }[]
  /** A bundled image, by its path in the system (`assets/Images/noise.png`), painted as the element's background. */
  asset?: { src: string; repeat: boolean; width: number; height: number; fit: string }
  /** A native-only host: its type, drawn as a labelled placeholder. */
  native?: string
  /** An svg drawing, as inline `<svg>` markup, drawn inside the element (svg.ts). */
  svg?: string
  /** Why the element is approximate (`size set by code`). */
  note?: string
}

/** Hosts with no HTML equivalent, drawn as a placeholder of their measured size. */
const DC_NATIVE_ONLY = /Map|Video|Picker|Switch|WebView|Camera|Slider|^RNSVGSvgView/

export const isNativeOnly = (type: string): boolean => DC_NATIVE_ONLY.test(type)

/** `RCTSwitch` → `Switch`, `RNSVGSvgView` → `Vector`, `ExpoVideoView` → `Video`: what a placeholder says. */
export const nativeLabel = (type: string): string => {
  if (/^RNSVGSvgView/.test(type)) return 'Vector'
  const bare = type.replace(/^(RCT|RNC|RNS|RN|AIR|Expo|Android|ViewManagerAdapter_)+/, '').replace(/(View|Manager|Component)$/, '')
  return bare === '' ? type : bare
}

/** A text element: its paragraph is one block of text. */
export const isTextHost = (node: TreeNode): boolean => node.text !== null && (/Text$/.test(node.type) || node.children.length === 0)

const dcPx = (value: unknown): string | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return `${value}px`
  if (typeof value === 'string' && /^-?[0-9.]+(px|%)$/.test(value.trim())) return value.trim()
  if (value === 'auto') return 'auto'
  return null
}

const dcWord = (value: unknown): string | null => (typeof value === 'string' && /^[A-Za-z-]+$/.test(value) ? value : null)

const dcNumber = (value: unknown): string | null => (typeof value === 'number' && Number.isFinite(value) ? String(value) : null)

/** A colour as the code wrote it; a value the browser could misread (a function inside, a quote) is left out. */
const dcColor = (value: unknown): string | null => (typeof value === 'string' && /^[#A-Za-z0-9(),.%\s/-]+$/.test(value) ? value.trim() : null)

/** `rgba()` of a colour at an opacity, or null when the colour does not read. */
const dcWithOpacity = (value: string, opacity: number): string | null => {
  const parsed = parseCssColor(value)
  if (parsed === null) return null
  const alpha = (((parsed >>> 0) & 0xff) / 255) * opacity
  return `rgba(${(parsed >>> 24) & 0xff}, ${(parsed >>> 16) & 0xff}, ${(parsed >>> 8) & 0xff}, ${Math.round(alpha * 1000) / 1000})`
}

/** The style keys that map one to one: the React Native key, the CSS property, how the value reads. */
const DC_DIRECT: [string, string, (value: unknown) => string | null][] = [
  ['flexWrap', 'flex-wrap', dcWord],
  ['justifyContent', 'justify-content', dcWord],
  ['alignItems', 'align-items', dcWord],
  ['alignSelf', 'align-self', dcWord],
  ['alignContent', 'align-content', dcWord],
  ['flexGrow', 'flex-grow', dcNumber],
  ['flexShrink', 'flex-shrink', dcNumber],
  ['flexBasis', 'flex-basis', dcPx],
  ['gap', 'gap', dcPx],
  ['rowGap', 'row-gap', dcPx],
  ['columnGap', 'column-gap', dcPx],
  ['width', 'width', dcPx],
  ['height', 'height', dcPx],
  ['minWidth', 'min-width', dcPx],
  ['maxWidth', 'max-width', dcPx],
  ['minHeight', 'min-height', dcPx],
  ['maxHeight', 'max-height', dcPx],
  ['aspectRatio', 'aspect-ratio', dcNumber],
  ['margin', 'margin', dcPx],
  ['marginHorizontal', 'margin-left', dcPx],
  ['marginHorizontal', 'margin-right', dcPx],
  ['marginVertical', 'margin-top', dcPx],
  ['marginVertical', 'margin-bottom', dcPx],
  ['marginStart', 'margin-left', dcPx],
  ['marginEnd', 'margin-right', dcPx],
  ['marginTop', 'margin-top', dcPx],
  ['marginRight', 'margin-right', dcPx],
  ['marginBottom', 'margin-bottom', dcPx],
  ['marginLeft', 'margin-left', dcPx],
  ['padding', 'padding', dcPx],
  ['paddingHorizontal', 'padding-left', dcPx],
  ['paddingHorizontal', 'padding-right', dcPx],
  ['paddingVertical', 'padding-top', dcPx],
  ['paddingVertical', 'padding-bottom', dcPx],
  ['paddingStart', 'padding-left', dcPx],
  ['paddingEnd', 'padding-right', dcPx],
  ['paddingTop', 'padding-top', dcPx],
  ['paddingRight', 'padding-right', dcPx],
  ['paddingBottom', 'padding-bottom', dcPx],
  ['paddingLeft', 'padding-left', dcPx],
  ['top', 'top', dcPx],
  ['right', 'right', dcPx],
  ['bottom', 'bottom', dcPx],
  ['left', 'left', dcPx],
  ['start', 'left', dcPx],
  ['end', 'right', dcPx],
  ['zIndex', 'z-index', dcNumber],
  ['opacity', 'opacity', dcNumber],
  ['backgroundColor', 'background-color', dcColor],
  ['borderWidth', 'border-width', dcPx],
  ['borderTopWidth', 'border-top-width', dcPx],
  ['borderRightWidth', 'border-right-width', dcPx],
  ['borderBottomWidth', 'border-bottom-width', dcPx],
  ['borderLeftWidth', 'border-left-width', dcPx],
  ['borderColor', 'border-color', dcColor],
  ['borderTopColor', 'border-top-color', dcColor],
  ['borderRightColor', 'border-right-color', dcColor],
  ['borderBottomColor', 'border-bottom-color', dcColor],
  ['borderLeftColor', 'border-left-color', dcColor],
  ['borderRadius', 'border-radius', dcPx],
  ['borderTopLeftRadius', 'border-top-left-radius', dcPx],
  ['borderTopRightRadius', 'border-top-right-radius', dcPx],
  ['borderBottomRightRadius', 'border-bottom-right-radius', dcPx],
  ['borderBottomLeftRadius', 'border-bottom-left-radius', dcPx],
  ['color', 'color', dcColor],
  ['fontSize', 'font-size', dcPx],
  ['fontWeight', 'font-weight', (value) => (typeof value === 'number' ? String(value) : dcWord(value) ?? (typeof value === 'string' && /^[0-9]+$/.test(value) ? value : null))],
  ['fontStyle', 'font-style', dcWord],
  ['lineHeight', 'line-height', dcPx],
  ['letterSpacing', 'letter-spacing', dcPx],
  ['textAlign', 'text-align', dcWord],
  ['textTransform', 'text-transform', dcWord],
  ['textDecorationLine', 'text-decoration-line', (value) => (typeof value === 'string' && /^[a-z -]+$/.test(value) ? value : null)],
  ['textDecorationColor', 'text-decoration-color', dcColor],
  ['textDecorationStyle', 'text-decoration-style', dcWord],
]

/** The keys that place an element in its parent: what an imported component's wrapper carries (canvas `x-import` keeps none). */
export const OUTER_PROPERTIES = new Set([
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'z-index',
  'flex-grow',
  'flex-shrink',
  'flex-basis',
  'align-self',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'width',
  'height',
  'min-width',
  'max-width',
  'min-height',
  'max-height',
  'aspect-ratio',
])

/** React Native's `transform` list as a CSS transform. */
const dcTransformOf = (value: unknown): string | null => {
  if (!Array.isArray(value)) return null
  const parts = value.flatMap((step): string[] => {
    if (typeof step !== 'object' || step === null) return []
    return Object.entries(step as Record<string, unknown>).flatMap(([key, amount]): string[] => {
      if (/^translate[XY]$/.test(key)) return dcPx(amount) === null ? [] : [`${key}(${dcPx(amount)})`]
      if (/^(rotate|rotate[XYZ]|skew[XY])$/.test(key)) return typeof amount === 'string' && /^-?[0-9.]+(deg|rad)$/.test(amount) ? [`${key}(${amount})`] : []
      if (/^scale[XY]?$/.test(key)) return dcNumber(amount) === null ? [] : [`${key}(${dcNumber(amount)})`]
      return []
    })
  })
  return parts.length === 0 ? null : parts.join(' ')
}

/** An svg length (`"0.5"`, `"50%"`) as a fraction of the box. */
const dcFraction = (value: string): number => (value.trim().endsWith('%') ? Number.parseFloat(value) / 100 : Number.parseFloat(value))

/** A gradient's colour stops, each at its own opacity. */
const dcStopsOf = (gradient: CollectedGradient): string =>
  gradient.stops.map((stop) => `${(stop.opacity < 1 ? dcWithOpacity(stop.color, stop.opacity) : null) ?? dcColor(stop.color) ?? 'transparent'} ${Math.round(stop.offset * 10000) / 100}%`).join(', ')

/** An inline svg as a CSS image, offline: a data address. */
const dcSvgImage = (markup: string): string => `url("data:image/svg+xml,${encodeURIComponent(markup).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29')}")`

/**
 * A linear gradient given in the element's unit square, as iOS draws one (a `CAGradientLayer`'s start
 * and end points): its colour lines square to the gradient in that unit square, then stretched with
 * it to the element's box. An svg in a unit view box, stretched, draws exactly that.
 */
const dcUnitGradient = (gradient: CollectedGradient & { kind: 'linear' }): string => {
  const stops = gradient.stops
    .map((stop) => `<stop offset="${Math.round(stop.offset * 1e6) / 1e6}" stop-color="${dcColor(stop.color) ?? '#000000'}"${stop.opacity < 1 ? ` stop-opacity="${stop.opacity}"` : ''}/>`)
    .join('')
  const at = (value: string): number => Math.round(dcFraction(value) * 1e6) / 1e6
  return dcSvgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1" preserveAspectRatio="none"><linearGradient id="g" x1="${at(gradient.x1)}" y1="${at(gradient.y1)}" x2="${at(gradient.x2)}" y2="${at(gradient.y2)}">${stops}</linearGradient><rect width="1" height="1" fill="url(#g)"/></svg>`)
}

/**
 * A fill gradient as a CSS background image. On iOS, a linear one in the element's unit square is
 * drawn stretched with it (`dcUnitGradient`), along one side too: CAGradientLayer blends its colours
 * unpremultiplied, as an svg gradient does, so a stop at `transparent` darkens the way it does on the
 * device (a CSS gradient fades it premultiplied). Elsewhere, as a CSS angle.
 */
export const gradientCss = (gradient: CollectedGradient, platform: 'ios' | 'android' | null = null): string => {
  if (gradient.kind === 'linear' && gradient.units !== 'userSpaceOnUse' && gradient.transform === null) {
    if (platform === 'ios') return dcUnitGradient(gradient as CollectedGradient & { kind: 'linear' })
    const [x1, y1, x2, y2] = [gradient.x1, gradient.y1, gradient.x2, gradient.y2].map(dcFraction) as [number, number, number, number]
    // Along one side, the box's stretch changes nothing: a CSS gradient, its stops where the points put them.
    if ((x1 === x2) !== (y1 === y2)) {
      const [from, to, angle] = y1 === y2 ? (x2 > x1 ? [x1, x2, 90] : [1 - x1, 1 - x2, 270]) : y2 > y1 ? [y1, y2, 180] : [1 - y1, 1 - y2, 0]
      if (from === 0 && to === 1) return `linear-gradient(${angle}deg, ${dcStopsOf(gradient)})`
      return `linear-gradient(${angle}deg, ${dcStopsOf({ ...gradient, stops: gradient.stops.map((stop) => ({ ...stop, offset: from + stop.offset * (to - from) })) })})`
    }
  }
  if (gradient.kind === 'linear') {
    const dx = dcFraction(gradient.x2) - dcFraction(gradient.x1)
    const dy = dcFraction(gradient.y2) - dcFraction(gradient.y1)
    const angle = Math.round(((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360)
    return `linear-gradient(${angle}deg, ${dcStopsOf(gradient)})`
  }
  return `radial-gradient(circle at ${Math.round(dcFraction(gradient.cx) * 100)}% ${Math.round(dcFraction(gradient.cy) * 100)}%, ${dcStopsOf(gradient)})`
}

/** The face that draws `family`: a name it is registered under, else the family itself at the nearest weight. */
export const canvasFaceOf = (fonts: readonly CanvasFontFace[], family: string, weight: number, italic: boolean): CanvasFontFace | null => {
  const registered = fonts.find((font) => font.registeredAs.includes(family) || font.file.replace(/^.*\//, '').replace(/\.[^.]+$/, '') === family)
  if (registered) return registered
  const candidates = fonts.filter((font) => font.family === family)
  return [...candidates].sort((a, b) => Number(a.italic !== italic) - Number(b.italic !== italic) || Math.abs(a.weight - weight) - Math.abs(b.weight - weight))[0] ?? null
}

/** The CSS font stack of a family, quoted; the system font after it. */
export const fontStack = (family: string): string => `'${family.replace(/['"\\;{}<>]/g, '')}', system-ui, sans-serif`

/** The font declarations of a text element: the face the app embeds for it, its weight and slant. */
export const textFontCss = (style: Record<string, unknown>, fonts: readonly CanvasFontFace[]): CssDeclaration[] => {
  const family = style['fontFamily']
  if (typeof family !== 'string' || family === '') return []
  const weight = Number.parseInt(String(style['fontWeight'] ?? '400'), 10) || 400
  const face = canvasFaceOf(fonts, family, weight, style['fontStyle'] === 'italic')
  if (face === null) return [['font-family', fontStack(family)]]
  return [['font-family', fontStack(face.family)], ['font-weight', String(face.weight)], ...(face.italic ? [['font-style', 'italic'] as CssDeclaration] : [])]
}

/**
 * Where iOS sets a line taller than its font: the glyphs a quarter of the leading lower than the
 * browser's half-and-half split puts them. Drawn as that much more padding at the top; only on iOS,
 * and only for a face whose metrics the system holds. Android sets the leading as the browser does.
 *
 * Where the quarter comes from: sigma fidelity on 27 screen states of one app, on the iOS
 * simulator (iPhone 18 Pro, 3 px per point), with one embedded font family. Two sample labels'
 * glyph rows, read off the screenshots, sat a quarter of the leading below the browser's. Over the
 * 27 states the share of text pixels that differ went from 24.11% to 23.31%: 16 states better, 10
 * worse by at most 0.4 of a percent, 1 unchanged. Never measured on Android, so never applied there.
 */
export const textBaselineCss = (style: Record<string, unknown>, fonts: readonly CanvasFontFace[], platform: 'ios' | 'android' | null): CssDeclaration[] => {
  if (platform !== 'ios') return []
  const lineHeight = style['lineHeight']
  const family = style['fontFamily']
  if (typeof lineHeight !== 'number' || typeof family !== 'string') return []
  const size = typeof style['fontSize'] === 'number' ? style['fontSize'] : DC_FONT_SIZE
  const face = canvasFaceOf(fonts, family, Number.parseInt(String(style['fontWeight'] ?? '400'), 10) || 400, style['fontStyle'] === 'italic')
  if (face === null || face.extent === undefined) return []
  const shift = (lineHeight - face.extent * size) / 4
  if (shift < 0.01) return []
  const padding = [style['paddingTop'], style['paddingVertical'], style['padding']].find((value) => value !== undefined)
  if (padding !== undefined && typeof padding !== 'number') return []
  return [['padding-top', `${Math.round(((padding ?? 0) + shift) * 1000) / 1000}px`]]
}

/** React Native's text size when the style gives none, on both platforms. */
const DC_FONT_SIZE = 14

/** The style keys of React Native's flexbox that the column default and Yoga's defaults stand in for. */
const dcLayoutDefaults = (style: Record<string, unknown>, text: boolean): CssDeclaration[] => {
  const flex = typeof style['flex'] === 'number' ? style['flex'] : null
  const declarations: CssDeclaration[] = []
  if (style['display'] === 'none') declarations.push(['display', 'none'])
  else if (!text) declarations.push(['display', 'flex'], ['flex-direction', dcWord(style['flexDirection']) ?? 'column'])
  declarations.push(['position', style['position'] === 'absolute' ? 'absolute' : 'relative'], ['box-sizing', 'border-box'])
  if (flex !== null && flex > 0) declarations.push(['flex-grow', String(flex)], ['flex-shrink', '1'], ['flex-basis', '0%'])
  else if (flex !== null && flex < 0) declarations.push(['flex-shrink', '1'])
  else declarations.push(['flex-shrink', '0'])
  if (text) declarations.push(['white-space', 'pre-wrap'])
  return declarations
}

/** Every declaration of `node`'s style, later ones overriding earlier ones of the same property. */
export const cssOfStyle = (style: Record<string, unknown>, text: boolean, fonts: readonly CanvasFontFace[]): CssDeclaration[] => {
  const declarations: CssDeclaration[] = dcLayoutDefaults(style, text)
  for (const [key, property, read] of DC_DIRECT) {
    if (!(key in style)) continue
    const value = read(style[key])
    if (value !== null) declarations.push([property, value])
  }
  const overflow = style['overflow']
  if (overflow === 'hidden' || overflow === 'scroll') declarations.push(['overflow', 'hidden'])
  const widths = ['borderWidth', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'].some((key) => typeof style[key] === 'number' && (style[key] as number) > 0)
  if (widths) {
    declarations.push(['border-style', dcWord(style['borderStyle']) ?? 'solid'])
    if (!['borderColor', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor'].some((key) => key in style)) declarations.push(['border-color', '#000000'])
  }
  const transform = dcTransformOf(style['transform'])
  if (transform !== null) declarations.push(['transform', transform])
  const shadowColor = dcColor(style['shadowColor'])
  const shadowOpacity = typeof style['shadowOpacity'] === 'number' ? style['shadowOpacity'] : 0
  if (shadowColor !== null && shadowOpacity > 0) {
    const offset = (style['shadowOffset'] ?? {}) as Record<string, unknown>
    const ink = dcWithOpacity(shadowColor, shadowOpacity)
    if (ink !== null) declarations.push(['box-shadow', `${dcPx(offset['width']) ?? '0px'} ${dcPx(offset['height']) ?? '0px'} ${dcPx(style['shadowRadius']) ?? '0px'} ${ink}`])
  }
  if (text) declarations.push(...(typeof style['fontSize'] === 'number' ? [] : [['font-size', `${DC_FONT_SIZE}px`] as CssDeclaration]), ...textFontCss(style, fonts))
  // The last declaration of a property wins, as in CSS: kept once, at its first place.
  const last = new Map<string, string>()
  for (const [property, value] of declarations) last.set(property, value)
  const seen = new Set<string>()
  return declarations.flatMap(([property]): CssDeclaration[] => {
    if (seen.has(property)) return []
    seen.add(property)
    return [[property, last.get(property) ?? '']]
  })
}

/** The properties a measured size replaces: the size itself, its bounds, and how flex would grow or shrink it. */
const DC_SIZED = new Set(['width', 'height', 'min-width', 'max-width', 'min-height', 'max-height', 'aspect-ratio', 'flex-grow', 'flex-shrink', 'flex-basis'])

/**
 * What a React Native transform does to the boxes the device measures: nothing (absent, or every step
 * an identity: a zero translation, a scale of 1, a turn of 0), a move (translations only: sizes and
 * what is inside keep their measures), or a warp (a scale, turn or skew: every box inside is measured
 * warped).
 */
export const transformKind = (transform: unknown): 'none' | 'move' | 'warp' => {
  if (transform === undefined || transform === null || transform === 'none') return 'none'
  if (!Array.isArray(transform)) return 'warp'
  let kind: 'none' | 'move' = 'none'
  for (const step of transform) {
    if (typeof step !== 'object' || step === null) return 'warp'
    for (const [name, value] of Object.entries(step as Record<string, unknown>)) {
      const amount = typeof value === 'number' ? value : typeof value === 'string' ? Number.parseFloat(value) : Number.NaN
      if (!Number.isFinite(amount)) return 'warp'
      if (/^translate[XY]?$/.test(name)) {
        if (amount !== 0) kind = 'move'
      } else if (/^scale[XY]?$/.test(name)) {
        if (amount !== 1) return 'warp'
      } else if (/^(rotate[XYZ]?|skew[XY]?)$/.test(name)) {
        if (amount !== 0) return 'warp'
      } else if (name !== 'perspective') return 'warp'
    }
  }
  return kind
}

/** How many lines the device set a text element on: one, or more. */
export type TextLines = 'one' | 'many'

/**
 * Whether a text element was set on one line: no line break in it, and its measured box shorter than
 * a line and a half. A line is its `lineHeight`, else its face's extent times its size, else 1.2 em.
 */
export const textLinesOf = (node: TreeNode, fonts: readonly CanvasFontFace[]): TextLines => {
  const style = node.style
  const size = typeof style['fontSize'] === 'number' ? style['fontSize'] : DC_FONT_SIZE
  const family = style['fontFamily']
  const face = typeof family === 'string' ? canvasFaceOf(fonts, family, Number.parseInt(String(style['fontWeight'] ?? '400'), 10) || 400, style['fontStyle'] === 'italic') : null
  const line = typeof style['lineHeight'] === 'number' && style['lineHeight'] > 0 ? style['lineHeight'] : (face?.extent ?? 1.2) * size
  return (node.text ?? '').includes('\n') || node.box === null || node.box.height >= 1.5 * line ? 'many' : 'one'
}

/**
 * An element's declarations at the size the device measured it, nothing to grow or shrink it, so
 * the artboard lays out as the screenshot shows it (the pixel bar of `sigma fidelity`). An element
 * scaled or turned keeps its own, as its box is measured warped.
 *
 * A text element is never given a hard size: the browser's glyphs may run wider than the device's,
 * and a pinned box would wrap them and clip the extra line. Set on one line, it keeps that line
 * (`white-space: pre`) at least as wide and as tall as measured; on more, its measured width, and at
 * least its measured height.
 */
export const pinnedCss = (css: readonly CssDeclaration[], box: { width: number; height: number } | null, style: Record<string, unknown>, lines: TextLines | null = null): CssDeclaration[] => {
  if (box === null || transformKind(style['transform']) === 'warp' || style['display'] === 'none') return [...css]
  const round = (value: number): number => Math.round(value * 1000) / 1000
  const width = `${round(box.width)}px`
  const height = `${round(box.height)}px`
  const kept = css.filter(([property]) => !DC_SIZED.has(property))
  if (lines === 'one') return [...kept.filter(([property]) => property !== 'white-space'), ['white-space', 'pre'], ['flex-shrink', '0'], ['min-width', width], ['min-height', height]]
  if (lines === 'many') return [...kept, ['flex-shrink', '0'], ['width', width], ['min-height', height]]
  return [...kept, ['flex-shrink', '0'], ['width', width], ['height', height]]
}

/** How a React Native `resizeMode` fits an image. */
export const fitOf = (mode: unknown): string => (mode === 'contain' ? 'contain' : mode === 'stretch' ? 'fill' : mode === 'center' ? 'none' : 'cover')

/** Declarations as an inline `style` attribute's text. */
export const inlineCss = (css: readonly CssDeclaration[]): string => css.map(([property, value]) => `${property}: ${value}`).join('; ')

/** `flex-grow` → `flexGrow`: a React style key. */
export const camelCss = (property: string): string => property.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase())
