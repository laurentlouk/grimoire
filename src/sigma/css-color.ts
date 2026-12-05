// ════════════════════════════════════════════════════════════════════════════
//  sigma · a colour as a browser computes it
// ════════════════════════════════════════════════════════════════════════════
//
//  On the web a captured colour is what `getComputedStyle` says: `rgb()` and `rgba()` for the legacy
//  forms, and the colour's own space for the rest. Tailwind 4 writes its palette in `oklch()` and its
//  opacity modifiers through `color-mix(in oklab, …)`, which computes to `oklab()`. This reads each
//  into 0xRRGGBBAA, the form React Native's parser gives on device, so the token inventory treats
//  both platforms alike. A colour outside sRGB is clipped to it.

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value))

/** sRGB's transfer function: linear light to the encoded channel. */
const encodeSrgb = (linear: number): number => (linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055)

/** The packed colour, or NaN when a channel did not parse. */
const packRgba = (r: number, g: number, b: number, alpha: number): number => {
  if ([r, g, b, alpha].some(Number.isNaN)) return Number.NaN
  const byte = (channel: number): number => Math.round(clamp01(channel) * 255)
  return ((byte(r) << 24) | (byte(g) << 16) | (byte(b) << 8) | byte(alpha)) >>> 0
}

/** A number, or a percentage of `percentOf` (`63.7%` of 1 is 0.637); NaN for anything else. */
const cssNumberOf = (text: string, percentOf: number): number => {
  const trimmed = text.trim()
  if (trimmed === 'none') return 0
  if (trimmed.endsWith('%')) return (Number(trimmed.slice(0, -1)) / 100) * percentOf
  return Number(trimmed)
}

/** The channels and alpha of `name(a b c / alpha)` or `name(a, b, c, alpha)`; null when it is not that shape. */
const functionArgs = (text: string, names: string[]): { name: string; channels: string[]; alpha: string | null } | null => {
  const match = /^([a-z-]+)\((.*)\)$/i.exec(text.trim())
  if (!match || !names.includes((match[1] ?? '').toLowerCase())) return null
  const name = (match[1] ?? '').toLowerCase()
  const body = (match[2] ?? '').trim()
  if (body.includes(',')) {
    const parts = body.split(',').map((part) => part.trim())
    return { name, channels: parts.slice(0, 3), alpha: parts[3] ?? null }
  }
  const [main = '', alpha] = body.split('/')
  return { name, channels: main.trim().split(/\s+/), alpha: alpha === undefined ? null : alpha.trim() }
}

const cssAlphaOf = (alpha: string | null): number => (alpha === null ? 1 : cssNumberOf(alpha, 1))

/** OKLab to sRGB (Björn Ottosson's matrices), clipped. */
const fromOklab = (l: number, a: number, b: number, alpha: number): number => {
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  const r = 4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_
  const g = -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_
  const bl = -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_
  return packRgba(encodeSrgb(r), encodeSrgb(g), encodeSrgb(bl), alpha)
}

const NAMED: Record<string, number> = { transparent: 0x00000000, black: 0x000000ff, white: 0xffffffff }

/** A computed CSS colour as 0xRRGGBBAA; null for what is not one (or not one this reads: `currentcolor`, `lab()`). */
export function parseCssColor(text: string): number | null {
  const value = text.trim().toLowerCase()
  if (value in NAMED) return NAMED[value] ?? null
  const hexMatch = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(value)
  if (hexMatch) {
    const digits = hexMatch[1] ?? ''
    const full = digits.length <= 4 ? [...digits].map((digit) => digit + digit).join('') : digits
    return Number.parseInt(full.length === 6 ? `${full}ff` : full, 16) >>> 0
  }
  const parsed = functionArgs(value, ['rgb', 'rgba', 'oklch', 'oklab', 'color'])
  if (parsed === null) return null
  const { name, channels, alpha } = parsed
  let result: number | null = null
  if (name === 'rgb' || name === 'rgba') {
    const [r, g, b] = channels.map((channel) => cssNumberOf(channel, 255) / 255)
    if (channels.length === 3 && r !== undefined && g !== undefined && b !== undefined) result = packRgba(r, g, b, cssAlphaOf(alpha))
  } else if (name === 'oklab') {
    const [l, a, b] = [cssNumberOf(channels[0] ?? '', 1), cssNumberOf(channels[1] ?? '', 0.4), cssNumberOf(channels[2] ?? '', 0.4)]
    if (channels.length === 3) result = fromOklab(l, a, b, cssAlphaOf(alpha))
  } else if (name === 'oklch') {
    const [l, c, h] = [cssNumberOf(channels[0] ?? '', 1), cssNumberOf(channels[1] ?? '', 0.4), cssNumberOf((channels[2] ?? '').replace(/deg$/, ''), 1)]
    const radians = (h * Math.PI) / 180
    if (channels.length === 3) result = fromOklab(l, c * Math.cos(radians), c * Math.sin(radians), cssAlphaOf(alpha))
  } else {
    const [space, ...rest] = channels
    const [r, g, b] = rest.map((channel) => cssNumberOf(channel, 1))
    if (rest.length === 3 && r !== undefined && g !== undefined && b !== undefined) {
      if (space === 'srgb') result = packRgba(r, g, b, cssAlphaOf(alpha))
      else if (space === 'srgb-linear') result = packRgba(encodeSrgb(r), encodeSrgb(g), encodeSrgb(b), cssAlphaOf(alpha))
    }
  }
  return result === null || Number.isNaN(result) ? null : result
}
