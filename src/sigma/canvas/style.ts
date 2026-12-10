// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · what the canvas's files share: escaping, inline CSS, the app's fonts
// ════════════════════════════════════════════════════════════════════════════
//
//  The code draws no element of the canvas (issue #283): a model draws every frame from its brief
//  (brief.ts). What is left here serves the files the code still writes: the frames to draw, the
//  system's tokens and cover, the tree hash's fonts, and the code-improvement report's look of a
//  component (improve.ts), which needs to know a native-only host.

/** A CSS declaration: its property (kebab case) and value. */
export type CssDeclaration = [string, string]

/** A font the app embeds, as the catalog declares it. */
export type CanvasFontFace = { file: string; family: string; weight: number; italic: boolean; registeredAs: string[] }

/** Hosts with no HTML equivalent: a map, a video, a picker, a switch, a slider, an svg drawing. */
const NATIVE_ONLY = /Map|Video|Picker|Switch|WebView|Camera|Slider|^RNSVGSvgView/

export const isNativeOnly = (type: string): boolean => NATIVE_ONLY.test(type)

/** The face that draws `family`: a name it is registered under, else the family itself at the nearest weight. */
export const canvasFaceOf = (fonts: readonly CanvasFontFace[], family: string, weight: number, italic: boolean): CanvasFontFace | null => {
  const registered = fonts.find((font) => font.registeredAs.includes(family) || font.file.replace(/^.*\//, '').replace(/\.[^.]+$/, '') === family)
  if (registered) return registered
  const candidates = fonts.filter((font) => font.family === family)
  return [...candidates].sort((a, b) => Number(a.italic !== italic) - Number(b.italic !== italic) || Math.abs(a.weight - weight) - Math.abs(b.weight - weight))[0] ?? null
}

/** The CSS font stack of a family, quoted; the system font after it. */
export const fontStack = (family: string): string => `'${family.replace(/['"\\;{}<>]/g, '')}', system-ui, sans-serif`

/** Declarations as an inline `style` attribute's text. */
export const inlineCss = (css: readonly CssDeclaration[]): string => css.map(([property, value]) => `${property}: ${value}`).join('; ')

/** Text safe as HTML content or a double-quoted attribute. */
export const canvasEscape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
