// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · a tree node's flattened style as CSS, and what a node becomes
// ════════════════════════════════════════════════════════════════════════════
//
//  React Native lays out with flexbox (Yoga), so each host element becomes a flex `<div>` (spec D2):
//    • the column default written out (CSS's is a row), `position: relative` and `flex-shrink: 0`,
//      Yoga's defaults, on every element; `box-sizing: border-box`, as Yoga sizes boxes;
//    • every style key the browser has an equivalent for, numbers as px, in one fixed order;
//    • a text element (`RCTText`) as one block of live text, in the app's font when it embeds it;
//    • a host with no HTML equivalent (a map, a video, a picker, a switch, an svg drawing) as a
//      labelled placeholder: the measured box is used here only, for its size.
//  The measured box never places an element. A size the style gives as a number the component's
//  source never writes is a size set by code at run time: kept as it was measured, and noted.

import { parseCssColor } from '../css-color.ts'
import type { CollectedGradient, TreeNode } from '../types.ts'

/** A CSS declaration: its property (kebab case) and value. */
export type CssDeclaration = [string, string]

/** A font the app embeds, as the catalog declares it. */
export type CanvasFontFace = { file: string; family: string; weight: number; italic: boolean; registeredAs: string[] }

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

/** A fill gradient as a CSS background image. */
export const gradientCss = (gradient: CollectedGradient): string => {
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
const dcFontCss = (style: Record<string, unknown>, fonts: readonly CanvasFontFace[]): CssDeclaration[] => {
  const family = style['fontFamily']
  if (typeof family !== 'string' || family === '') return []
  const weight = Number.parseInt(String(style['fontWeight'] ?? '400'), 10) || 400
  const face = canvasFaceOf(fonts, family, weight, style['fontStyle'] === 'italic')
  if (face === null) return [['font-family', fontStack(family)]]
  return [['font-family', fontStack(face.family)], ['font-weight', String(face.weight)], ...(face.italic ? [['font-style', 'italic'] as CssDeclaration] : [])]
}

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
  if (text) declarations.push(...dcFontCss(style, fonts))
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

/** How a React Native `resizeMode` fits an image. */
export const fitOf = (mode: unknown): string => (mode === 'contain' ? 'contain' : mode === 'stretch' ? 'fill' : mode === 'center' ? 'none' : 'cover')

/** Declarations as an inline `style` attribute's text. */
export const inlineCss = (css: readonly CssDeclaration[]): string => css.map(([property, value]) => `${property}: ${value}`).join('; ')

/** `flex-grow` → `flexGrow`: a React style key. */
export const camelCss = (property: string): string => property.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase())
