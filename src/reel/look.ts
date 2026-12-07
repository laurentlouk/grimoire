// reel · the company's look (spec D14): a Sigma catalog's design system mapped onto the scene tokens.
// The templates never change; only their tokens do. The catalog is `<capture>/site/data/catalog.json`,
// and its `tokens` hold every colour the app draws (with its roles and how often), every text style and
// the font files the app embeds. Each token is read like this:
//   the background  the most used opaque colour whose roles include background
//   the panel       the next opaque background colour, not saturated, that the ink reads on
//   the ink         the most used text colour, the background's own colour left out
//   the muted ink   the next text colour, not saturated, that reads on the background
//   the rule        the most used border colour
//   the accent      the most used saturated tint or background colour (the templates' `red`)
//   the tones       slate, amber, green and violet: the palette's colour nearest each one's hue
//   the on-colours  what is drawn on each tone and on the muted ink (a pill's text, a mark): the app's
//                   text colour that reads best on it, else pure black or white
//   the faces       the most used text style's font file for the body, the most used bold one's for
//                   the headings, read from the repository and loaded with @font-face
// A colour drawn translucent is laid on the background first. "Reads on" means a contrast of 4.5:1 or
// more, the floor every text pair holds: the ink on the background and on the panel, the muted ink on
// the background, and each on-colour on its tone. When the ink fails it on the background, the
// background, the ink and the surfaces read against them fall back to grimoire's. The accent and the
// tones on the background are shown in the contrasts, with no floor (D14). Every token the catalog
// cannot give falls back, and the look file names each one with why. A render that wears the look
// copies those into its report, with the faces Chrome could not load.
import { closeSync, openSync, readFileSync, readSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { GRIMOIRE_LOOK } from './scenes.ts'
import type { Look } from './scenes.ts'
import { DARK_LIGHT, FIELD_PANEL, GLASS, LIGHT_PLACES } from './stage.ts'
import type { LightToken, SetLight, StageSet } from './stage.ts'
import { PAGE_HEIGHT, PAGE_WIDTH } from './timing.ts'

/** The contrast text must keep on what it is drawn on: WCAG's floor for body text. */
export const CONTRAST_FLOOR = 4.5
/** From this chroma (CIE LCh) a colour counts as saturated: the accent's floor, and the surfaces' ceiling. */
export const SATURATED_CHROMA = 30
/** Under this chroma a colour is a grey, whose hue means nothing: no tone comes from it. */
export const TONE_CHROMA = 20
/** How far, in degrees of hue, a palette colour may lie from a tone's own to stand for it. */
export const TONE_REACH = 30
/** The most a face's font file may weigh: a page embeds it whole, once per scene. */
export const FACE_MAX_MB = 8
/** The system font stack: what draws a face the look cannot load. */
export const SYSTEM_FONTS = GRIMOIRE_LOOK.sans

export const LOOK_USAGE = 'reel look --catalog <catalog.json> [--root <repo>] [--name <name>] [--out <look.json>]'

/** The colour tokens, in the look file's order. `sans` and `serif` are the faces. */
export const LOOK_COLORS = ['bg', 'panel', 'deep', 'ink', 'mute', 'rule', 'red', 'slate', 'amber', 'green', 'violet', 'onRed', 'onSlate', 'onAmber', 'onGreen', 'onViolet', 'onMute'] as const
type ColorKey = (typeof LOOK_COLORS)[number]
type ToneKey = 'slate' | 'amber' | 'green' | 'violet'
const TONE_KEYS: readonly ToneKey[] = ['slate', 'amber', 'green', 'violet']
/** Each fill a pill or a mark sits on, the token drawn on it, and what the look file calls the fill. */
const ON_FILLS = [['red', 'onRed', 'the accent'], ['slate', 'onSlate', 'the slate'], ['amber', 'onAmber', 'the amber'], ['green', 'onGreen', 'the green'], ['violet', 'onViolet', 'the violet'], ['mute', 'onMute', 'the muted ink']] as const
/** The text pairs held to the floor, then the pairs shown without one: the accent and the tones, as text on the background. */
const FLOORED_PAIRS: readonly (readonly [ColorKey, ColorKey])[] = [['ink', 'bg'], ['ink', 'panel'], ['mute', 'bg'], ...ON_FILLS.map(([fill, on]) => [on, fill] as const)]
const SHOWN_PAIRS: readonly (readonly [ColorKey, ColorKey])[] = (['red', ...TONE_KEYS] as const).map((tone) => [tone, 'bg'] as const)

export type LookFallback = { what: string; used: string; why: string }
export type FaceFormat = 'truetype' | 'opentype' | 'woff' | 'woff2'
/** One font file of a face: its role, the family it belongs to, and the weights it draws (a CSS range). */
export type LookFace = { role: 'sans' | 'serif'; family: string; file: string; path: string; weight: string; format: FaceFormat }

/** What `reel look` writes: the tokens, where each came from, the faces, the contrasts and every fallback. */
export type LookFile = {
  schema: 1
  name: string
  catalog: string
  root: string
  look: Record<ColorKey | 'sans' | 'serif', string>
  from: Record<ColorKey | 'sans' | 'serif', string>
  faces: LookFace[]
  contrast: Record<string, number>
  fallbacks: LookFallback[]
}

// ── colours ──

type Rgb = [number, number, number]

/** `#rrggbb` or `#rrggbbaa` (the catalog's form) → its channels and its alpha, from 0 to 1; null for anything else. */
function rgbaOf(id: string): { rgb: Rgb; alpha: number } | null {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(id)
  if (!m) return null
  const n = Number.parseInt(m[1] as string, 16)
  return { rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255], alpha: m[2] === undefined ? 1 : Number.parseInt(m[2], 16) / 255 }
}
const hexOfRgb = (rgb: Rgb): string => `#${rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('')}`
const rgbOfHex = (hex: string): Rgb => (rgbaOf(hex) as { rgb: Rgb }).rgb

/** `a` mixed with `t` of `b`, both `#rrggbb`. */
export function mixColors(a: string, b: string, t: number): string {
  const x = rgbOfHex(a)
  const y = rgbOfHex(b)
  return hexOfRgb([x[0] * (1 - t) + y[0] * t, x[1] * (1 - t) + y[1] * t, x[2] * (1 - t) + y[2] * t])
}

/** A catalog colour as it shows on `bg`: a translucent one is laid on it. */
const drawnOn = (id: string, bg: string): string => {
  const c = rgbaOf(id) as { rgb: Rgb; alpha: number }
  return mixColors(bg, hexOfRgb(c.rgb), c.alpha)
}

const linearChannel = (c: number): number => {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const luminanceOf = (hex: string): number => {
  const [r, g, b] = rgbOfHex(hex).map(linearChannel) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The contrast of two opaque colours, from 1 to 21 (WCAG's ratio). */
export function contrastOf(a: string, b: string): number {
  const [hi, lo] = [luminanceOf(a), luminanceOf(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** A colour's lightness, chroma and hue (CIE LCh, D65): chroma says how saturated, hue says which colour. */
export function lchOf(hex: string): { l: number; c: number; h: number } {
  const [lr, lg, lb] = rgbOfHex(hex).map(linearChannel) as Rgb
  const x = (lr * 0.4124 + lg * 0.3576 + lb * 0.1805) / 0.95047
  const y = lr * 0.2126 + lg * 0.7152 + lb * 0.0722
  const z = (lr * 0.0193 + lg * 0.1192 + lb * 0.9505) / 1.08883
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const a = 500 * (f(x) - f(y))
  const b = 200 * (f(y) - f(z))
  return { l: 116 * f(y) - 16, c: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 }
}

const hueGap = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}
const isSaturated = (hex: string): boolean => lchOf(hex).c >= SATURATED_CHROMA
const isDarkColor = (hex: string): boolean => contrastOf(hex, '#ffffff') > contrastOf(hex, '#000000')
const roundRatio = (n: number): number => Math.round(n * 100) / 100

// ── the catalog ──

type PaletteColor = { id: string; roles: string[]; uses: number; name: string | null }
type TextStyle = { family: string | null; size: number; weight: number; face: string | null; uses: number }
type FontFile = { file: string; family: string; weight: number; italic: boolean }

const lookRecord = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
/** How many elements draw a token, every platform together. */
const tokenUses = (use: unknown): number => Object.values(lookRecord(lookRecord(use)?.['count']) ?? {}).reduce<number>((sum, n) => sum + (typeof n === 'number' && Number.isFinite(n) ? n : 0), 0)
const tokenList = (tokens: Record<string, unknown>, key: string): unknown[] => {
  const v = tokens[key]
  if (!Array.isArray(v)) throw new Error(`tokens.${key}: must be an array (is this a catalog Sigma's build wrote?)`)
  return v
}

/** The parts of a catalog's token inventory the look reads, each list most used first. Throws, naming the field, on what is not one. */
export function catalogTokens(raw: unknown): { colors: PaletteColor[]; styles: TextStyle[]; fonts: FontFile[] } {
  const tokens = lookRecord(lookRecord(raw)?.['tokens'])
  if (!tokens) throw new Error('tokens: is missing (is this a catalog Sigma\'s build wrote?)')
  const colors = tokenList(tokens, 'colors').map((c, i): PaletteColor => {
    const e = lookRecord(c) ?? {}
    const id = e['id']
    if (typeof id !== 'string' || rgbaOf(id) === null) throw new Error(`tokens.colors[${i}].id: must be a colour, #rrggbbaa`)
    const roles = Array.isArray(e['roles']) ? e['roles'].filter((r): r is string => typeof r === 'string') : []
    const first = Array.isArray(e['names']) ? lookRecord(e['names'][0])?.['name'] : undefined
    return { id: id.toLowerCase(), roles, uses: tokenUses(e['use']), name: typeof first === 'string' ? first : null }
  })
  const styles = tokenList(tokens, 'textStyles').map((s, i): TextStyle => {
    const e = lookRecord(s) ?? {}
    const style = lookRecord(e['style'])
    if (!style) throw new Error(`tokens.textStyles[${i}].style: must be an object`)
    const family = style['fontFamily']
    const face = e['face']
    return {
      family: typeof family === 'string' && family !== '' ? family : null,
      size: typeof style['fontSize'] === 'number' ? style['fontSize'] : 14,
      weight: Number.parseInt(String(style['fontWeight'] ?? '400'), 10) || 400,
      face: typeof face === 'string' && face !== '' ? face : null,
      uses: tokenUses(e['use']),
    }
  })
  const fonts = tokenList(tokens, 'fonts').flatMap((f): FontFile[] => {
    const e = lookRecord(f) ?? {}
    const file = e['file']
    if (typeof file !== 'string' || file === '') return []
    return [{ file, family: typeof e['family'] === 'string' ? e['family'] : basename(file).replace(/\.[^.]+$/, '').split('-')[0] ?? file, weight: typeof e['weight'] === 'number' ? e['weight'] : 400, italic: e['italic'] === true }]
  })
  // most used first; the catalog's own order (first sight) breaks a tie
  const byUse = <T extends { uses: number }>(list: T[]): T[] => list.map((x, i) => ({ x, i })).sort((a, b) => b.x.uses - a.x.uses || a.i - b.i).map(({ x }) => x)
  return { colors: byUse(colors.filter((c) => c.uses > 0)), styles: byUse(styles), fonts }
}

// ── the faces ──

/** A font file of the repository, checked: inside it, a file of 8 MB at most, and one of the four formats a page loads. */
export function faceFile(root: string, file: string): { path: string; format: FaceFormat } | { why: string } {
  const path = resolve(root, file)
  let real: string
  let size: number
  try {
    real = realpathSync(path)
    const stat = statSync(real)
    if (!stat.isFile()) return { why: `${file} is not a file (${path})` }
    size = stat.size
  } catch {
    return { why: `${file} is not in the repository (no ${path})` }
  }
  const inside = relative(realpathSync(root), real)
  if (inside === '' || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) return { why: `${file} lies outside the repository (${root})` }
  if (size > FACE_MAX_MB * 2 ** 20) return { why: `${file} weighs ${(size / 2 ** 20).toFixed(1)} MB, over the ${FACE_MAX_MB} MB a face may weigh` }
  const head = Buffer.alloc(4)
  const fd = openSync(real, 'r')
  try {
    readSync(fd, head, 0, 4, 0)
  } finally {
    closeSync(fd)
  }
  const magic = head.toString('latin1')
  const format: FaceFormat | null = magic === '\u0000\u0001\u0000\u0000' || magic === 'true' ? 'truetype' : magic === 'OTTO' ? 'opentype' : magic === 'wOFF' ? 'woff' : magic === 'wOF2' ? 'woff2' : null
  if (format === null) return { why: `${file} is not a font file a page loads (${magic === 'ttcf' ? 'a collection of faces' : 'not TrueType, OpenType, WOFF or WOFF2'})` }
  return { path, format }
}

/** The weights the templates draw each face at: the body at 400, 500 and 600, the headings at 600. */
const FACE_WEIGHTS: Record<LookFace['role'], number[]> = { sans: [400, 500, 600], serif: [600] }

const styleWords = (s: TextStyle): string => `${s.family ?? 'the system font'}, ${s.size}px at ${s.weight}`

/**
 * One role's font files, each covering a range of weights so the browser never thickens a face itself.
 * The text style's own file draws the template weight nearest its own; each other weight takes the
 * family's upright file nearest it.
 */
function roleFaces(role: LookFace['role'], style: TextStyle, fonts: FontFile[], root: string, fall: (what: string, used: string, why: string) => void): { faces: LookFace[]; family: string } | { why: string } {
  if (style.face === null) return { why: `the most used ${role === 'sans' ? '' : 'bold '}text style (${styleWords(style)}) draws ${style.family === null ? 'the system font' : `${style.family}, and the app embeds no file of it`}` }
  const main = faceFile(root, style.face)
  if ('why' in main) return main
  const family = fonts.find((f) => f.file === style.face)?.family ?? basename(style.face).replace(/\.[^.]+$/, '').split('-')[0] ?? style.face
  const own = FACE_WEIGHTS[role].reduce((best, w) => (Math.abs(w - style.weight) < Math.abs(best - style.weight) ? w : best))
  const upright = fonts.filter((f) => f.family === family && !f.italic)
  const pins: { w: number; file: string; path: string; format: FaceFormat }[] = []
  for (const w of FACE_WEIGHTS[role]) {
    let pick = { file: style.face, ...main }
    if (w !== own) {
      const near = [...upright].sort((a, b) => Math.abs(a.weight - w) - Math.abs(b.weight - w) || b.weight - a.weight)[0]
      if (near && near.file !== style.face) {
        const checked = faceFile(root, near.file)
        if ('why' in checked) fall(role, style.face, `the file for its weight ${w}: ${checked.why}`)
        else pick = { file: near.file, ...checked }
      }
    }
    pins.push({ w, ...pick })
  }
  // consecutive weights on one file make one face; the boundaries sit halfway between template weights
  const groups: (typeof pins)[] = []
  for (const p of pins) {
    const last = groups.at(-1)
    if (last && last[0]?.file === p.file) last.push(p)
    else groups.push([p])
  }
  const faces = groups.map((g, i): LookFace => {
    const first = g[0] as (typeof pins)[number]
    const prev = groups[i - 1]?.at(-1)
    const next = groups[i + 1]?.[0]
    const lo = prev ? Math.floor((prev.w + first.w) / 2) + 1 : 1
    const hi = next ? Math.floor(((g.at(-1) as (typeof pins)[number]).w + next.w) / 2) : 1000
    return { role, family, file: first.file, path: first.path, weight: `${lo} ${hi}`, format: first.format }
  })
  return { faces, family }
}

// ── the mapping ──

/** The look of a catalog (D14): its tokens, where each came from, its faces, its contrasts and every fallback. */
export function lookOfCatalog(raw: unknown, { catalog, root, name }: { catalog: string; root: string; name: string }): LookFile {
  const { colors, styles, fonts } = catalogTokens(raw)
  const fallbacks: LookFallback[] = []
  const fall = (what: string, used: string, why: string): void => {
    fallbacks.push({ what: `look.${what}`, used, why })
  }
  const look = {} as LookFile['look']
  const from = {} as LookFile['from']
  const G = GRIMOIRE_LOOK
  const told = (c: PaletteColor, what: string): string => `${c.id}${c.name ? ` (${c.name})` : ''}: ${what}, ${c.uses} use${c.uses === 1 ? '' : 's'}`
  const withRole = (role: string) => colors.filter((c) => c.roles.includes(role))

  // The background and the ink: the floor decides whether the app's surfaces hold.
  const bgPick = withRole('background').find((c) => rgbaOf(c.id)?.alpha === 1)
  const bgHex = bgPick ? drawnOn(bgPick.id, '#000000') : null
  const inkPick = bgPick ? withRole('text').find((c) => c.id !== bgPick.id) : undefined
  const inkHex = bgHex && inkPick ? drawnOn(inkPick.id, bgHex) : null
  const failed = !bgPick || !bgHex
    ? 'the catalog has no opaque background colour'
    : !inkPick || !inkHex
      ? 'the catalog has no text colour but the background\'s'
      : contrastOf(inkHex, bgHex) < CONTRAST_FLOOR
        ? `the ink ${inkHex} on the background ${bgHex} is ${roundRatio(contrastOf(inkHex, bgHex))}:1, under the ${CONTRAST_FLOOR}:1 floor`
        : null
  const surfaceIds = new Set<string>()
  if (failed !== null || !bgPick || !inkPick || !bgHex || !inkHex) {
    // under the floor: the surfaces are read against each other, so they fall back together
    for (const k of ['bg', 'ink', 'panel', 'deep', 'mute', 'rule'] as const) {
      look[k] = G[k]
      from[k] = 'grimoire\'s'
      if (k === 'bg' || k === 'ink') fall(k, G[k], failed ?? '')
      else if (k !== 'deep') fall(k, G[k], 'the background and the ink are grimoire\'s, and this surface is read against them')
    }
  } else {
    const bg = bgHex
    const ink = inkHex
    surfaceIds.add(bgPick.id)
    look.bg = bg
    from.bg = told(bgPick, 'the most used opaque background')
    look.ink = ink
    from.ink = told(inkPick, 'the most used text colour')

    const panelPick = withRole('background')
      .filter((c) => c.id !== bgPick.id && rgbaOf(c.id)?.alpha === 1)
      .find((c) => !isSaturated(drawnOn(c.id, bg)) && contrastOf(ink, drawnOn(c.id, bg)) >= CONTRAST_FLOOR)
    if (panelPick) {
      surfaceIds.add(panelPick.id)
      look.panel = drawnOn(panelPick.id, bg)
      from.panel = told(panelPick, 'the next opaque background the ink reads on')
    } else {
      const t = [0.06, 0.04, 0.02].find((x) => contrastOf(ink, mixColors(bg, ink, x)) >= CONTRAST_FLOOR) ?? 0
      look.panel = mixColors(bg, ink, t)
      from.panel = 'a mix of the background and the ink'
      fall('panel', look.panel, `no other opaque background colour, not saturated, carries the ink at ${CONTRAST_FLOOR}:1: a mix of the background and the ink`)
    }

    const mutePick = withRole('text')
      .filter((c) => c.id !== bgPick.id && c.id !== inkPick.id)
      .find((c) => drawnOn(c.id, bg) !== ink && !isSaturated(drawnOn(c.id, bg)) && contrastOf(drawnOn(c.id, bg), bg) >= CONTRAST_FLOOR)
    if (mutePick) {
      look.mute = drawnOn(mutePick.id, bg)
      from.mute = told(mutePick, 'the next text colour that reads on the background')
    } else {
      const t = [0.4, 0.3, 0.2, 0.1].find((x) => contrastOf(mixColors(ink, bg, x), bg) >= CONTRAST_FLOOR) ?? 0
      look.mute = mixColors(ink, bg, t)
      from.mute = 'the ink, mixed toward the background'
      fall('mute', look.mute, `no other text colour, not saturated, reads on the background at ${CONTRAST_FLOOR}:1: the ink mixed toward the background`)
    }

    const rulePick = withRole('border')[0]
    if (rulePick) {
      look.rule = drawnOn(rulePick.id, bg)
      from.rule = told(rulePick, 'the most used border colour')
    } else {
      look.rule = mixColors(bg, ink, 0.18)
      from.rule = 'a mix of the background and the ink'
      fall('rule', look.rule, 'the catalog has no border colour: a mix of the background and the ink')
    }
    look.deep = isDarkColor(bg) ? mixColors(bg, '#000000', 0.3) : mixColors(bg, ink, 0.08)
    from.deep = isDarkColor(bg) ? 'the background, darker' : 'the background, toward the ink'
  }

  // The accent, then the tones by hue, each on the background as drawn.
  const bg = look.bg
  const accentPick = colors
    .filter((c) => (c.roles.includes('tint') || c.roles.includes('background')) && !surfaceIds.has(c.id))
    .find((c) => isSaturated(drawnOn(c.id, bg)))
  if (accentPick) {
    look.red = drawnOn(accentPick.id, bg)
    from.red = told(accentPick, 'the most used saturated tint or background colour')
  } else {
    look.red = G.red
    from.red = 'grimoire\'s'
    fall('red', G.red, `the catalog has no saturated tint or background colour (chroma ${SATURATED_CHROMA} or more): it is the accent`)
  }
  const seen = new Set<string>([look.red])
  const candidates = colors.flatMap((c) => {
    const hex = drawnOn(c.id, bg)
    if (surfaceIds.has(c.id) || seen.has(hex) || lchOf(hex).c < TONE_CHROMA) return []
    seen.add(hex)
    return [{ c, hex, h: lchOf(hex).h }]
  })
  const pairs = TONE_KEYS.flatMap((tone) => candidates.map((x) => ({ tone, x, gap: hueGap(x.h, lchOf(G[tone]).h) })))
    .filter((p) => p.gap <= TONE_REACH)
    .sort((a, b) => a.gap - b.gap || b.x.c.uses - a.x.c.uses)
  const taken = new Set<string>()
  for (const p of pairs) {
    if (look[p.tone] !== undefined || taken.has(p.x.hex)) continue
    taken.add(p.x.hex)
    look[p.tone] = p.x.hex
    from[p.tone] = told(p.x.c, `the palette's nearest hue, ${Math.round(p.gap)}° from grimoire's`)
  }
  for (const tone of TONE_KEYS) {
    if (look[tone] !== undefined) continue
    look[tone] = G[tone]
    from[tone] = 'grimoire\'s'
    fall(tone, G[tone], `no colour of the palette (chroma ${TONE_CHROMA} or more) lies within ${TONE_REACH}° of its hue (${Math.round(lchOf(G[tone]).h)}°)`)
  }

  // What is drawn on each tone, the accent and the muted ink: of the background, the ink and the app's
  // own opaque text colours (white on its buttons, say), the one that reads best on that fill. When
  // none reaches the floor, pure black or white does: one of them reads at 4.58:1 or more on any colour.
  const inks = [
    { hex: look.bg, said: 'the background' },
    { hex: look.ink, said: 'the ink' },
    ...withRole('text').filter((c) => rgbaOf(c.id)?.alpha === 1).map((c) => ({ hex: drawnOn(c.id, bg), said: `${c.id}, a text colour of the app` })),
  ]
  for (const [fill, on, called] of ON_FILLS) {
    const best = inks.reduce((a, b) => (contrastOf(b.hex, look[fill]) > contrastOf(a.hex, look[fill]) ? b : a))
    if (contrastOf(best.hex, look[fill]) >= CONTRAST_FLOOR) {
      look[on] = best.hex
      from[on] = `${best.said}: what reads best on ${called}`
      continue
    }
    const black = contrastOf('#000000', look[fill]) >= contrastOf('#ffffff', look[fill])
    look[on] = black ? '#000000' : '#ffffff'
    from[on] = black ? 'pure black' : 'pure white'
    fall(on, look[on], `no text colour of the app reads on ${called}, ${look[fill]}, at ${CONTRAST_FLOOR}:1 (the best, ${best.hex}, is ${roundRatio(contrastOf(best.hex, look[fill]))}:1)`)
  }
  const contrast: Record<string, number> = {}
  for (const [a, b] of [...FLOORED_PAIRS, ...SHOWN_PAIRS]) contrast[`${a}/${b}`] = roundRatio(contrastOf(look[a], look[b]))
  // the rules above keep each text pair at the floor; one that is not is named, never left silent
  for (const [a, b] of FLOORED_PAIRS) {
    const ratio = contrastOf(look[a], look[b])
    if (ratio < CONTRAST_FLOOR) fallbacks.push({ what: `contrast.${a}/${b}`, used: `${look[a]} on ${look[b]}, as drawn`, why: `it reads at ${roundRatio(ratio)}:1, under the ${CONTRAST_FLOOR}:1 floor` })
  }

  // The faces: the body's, then the headings'.
  const faces: LookFace[] = []
  const body = styles[0]
  const heading = styles.find((s) => s.weight >= 600) ?? body
  let bodyFamily: string | null = null
  if (!body) {
    look.sans = SYSTEM_FONTS
    from.sans = 'the system font stack'
    fall('sans', 'the system font stack', 'the catalog has no text style')
  } else {
    const r = roleFaces('sans', body, fonts, root, fall)
    if ('why' in r) {
      look.sans = SYSTEM_FONTS
      from.sans = 'the system font stack'
      fall('sans', 'the system font stack', r.why)
    } else {
      faces.push(...r.faces)
      bodyFamily = r.family
      look.sans = `"reel-sans", ${SYSTEM_FONTS}`
      from.sans = `${r.family}: the most used text style's face (${styleWords(body)})`
    }
  }
  const headingFamily = heading?.face ? (fonts.find((f) => f.file === heading.face)?.family ?? null) : null
  if (!heading || heading === body || (headingFamily !== null && headingFamily === bodyFamily)) {
    look.serif = look.sans
    from.serif = 'the body\'s face: the most used bold text style draws the same family'
    if (bodyFamily === null) fall('serif', 'the system font stack', 'the headings draw the body\'s family, and the body has no face')
  } else {
    const r = roleFaces('serif', heading, fonts, root, fall)
    if ('why' in r) {
      look.serif = SYSTEM_FONTS
      from.serif = 'the system font stack'
      fall('serif', 'the system font stack', r.why)
    } else {
      faces.push(...r.faces)
      look.serif = `"reel-serif", ${SYSTEM_FONTS}`
      from.serif = `${r.family}: the most used bold text style's face (${styleWords(heading)})`
    }
  }

  const ordered = {} as LookFile['look']
  const orderedFrom = {} as LookFile['from']
  for (const k of [...LOOK_COLORS, 'sans', 'serif'] as const) {
    ordered[k] = look[k]
    orderedFrom[k] = from[k]
  }
  return { schema: 1, name, catalog, root, look: ordered, from: orderedFrom, faces, contrast, fallbacks }
}

// ── the set (spec D7, the company's half) ──

/** Pixels between two points of the frame where the ink's contrast on the set is read. */
const SET_STEP = 24

/** A light the set casts, with its colour. */
export type LitLight = SetLight & { color: string }
/**
 * A look's set: light or dark, its field, its lights (top left, top right, foot; null: unlit), the
 * ink's lowest contrast on the set and on its glass, where it comes from, and every fallback.
 */
export type LookSet = { tone: StageSet['tone']; field: string; lights: (LitLight | null)[]; contrast: { 'ink/set': number; 'ink/glass': number }; from: string; fallbacks: LookFallback[] }

/**
 * The tones that light the set beside the accent, in the order they are taken: the first two the look
 * gives itself. The slate and the green come first, as in grimoire's set. The amber comes last: it
 * marks what waits on the owner, and a set lit by it reads as a warning.
 */
export const LIGHT_TONES: readonly ToneKey[] = ['slate', 'green', 'violet', 'amber']
/** How the set's lights dim, a share of their strength, while the ink reads under the floor where the set is most lit. */
const LIGHT_DIMS = [1, 0.75, 0.5, 0.25, 0]
/** What the set's `from` calls each light's token. */
const LIGHT_SAID: Record<LightToken, string> = { red: 'its accent', slate: 'its slate', green: 'its green', violet: 'its violet', amber: 'its amber' }
/** "a", "a and b", "a, b and c". */
const listed = (items: readonly string[]): string => (items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1) ?? ''}`)

/**
 * The ink's lowest contrast on the set, and on the glass over it, read every SET_STEP px of the frame.
 * The set is laid as Chrome draws it: the field's gradient, then each light, the foot's first (the CSS
 * lists the top left's first, so it lies on top), each fading out across its ellipse.
 */
function inkOnSet(look: Look, lights: readonly (LitLight | null)[]): { set: number; glass: number } {
  const top = mixColors(look.bg, look.panel, FIELD_PANEL / 100)
  let set = Infinity
  let glass = Infinity
  for (let y = 0; y <= PAGE_HEIGHT; y += SET_STEP) {
    for (let x = 0; x <= PAGE_WIDTH; x += SET_STEP) {
      let at = mixColors(top, look.bg, y / PAGE_HEIGHT)
      for (const i of [2, 1, 0]) {
        const l = lights[i]
        const p = LIGHT_PLACES[i]
        if (!l || !p) continue
        const d = Math.hypot((x - (p.x / 100) * PAGE_WIDTH) / p.rx, (y - (p.y / 100) * PAGE_HEIGHT) / p.ry)
        const a = (l.strength / 100) * Math.max(0, 1 - d / (p.fade / 100))
        if (a > 0) at = mixColors(at, l.color, a)
      }
      set = Math.min(set, contrastOf(look.ink, at))
      glass = Math.min(glass, contrastOf(look.ink, mixColors(at, look.panel, GLASS / 100)))
    }
  }
  return { set, glass }
}

/**
 * A look's set (D7): the field from its background, the light from its accent and two tones, the glass
 * from its panel. No token is added: the set is read from the look's own, and from the fallbacks its
 * look file names.
 */
export function setOf(look: Look, fallbacks: readonly LookFallback[] = []): LookSet {
  const fell = new Set(fallbacks.map((f) => f.what))
  const fellBack = (k: ColorKey): string => (fell.has(`look.${k}`) ? ` (look.${k} fell back)` : '')
  const tone: StageSet['tone'] = isDarkColor(look.bg) ? 'dark' : 'light'
  // only the look's own colours light it: a token its look file names as a fallback is grimoire's,
  // and a grey's hue means nothing. A place with none stays unlit, and the field shows there.
  const own = (k: LightToken): boolean => !fell.has(`look.${k}`) && lchOf(look[k]).c >= TONE_CHROMA
  const tones = LIGHT_TONES.filter(own)
  const picks: (LightToken | null)[] = [own('red') ? 'red' : null, tones[0] ?? null, tones[1] ?? null]
  const fallen: LookFallback[] = []
  if (picks[0] === null)
    fallen.push({ what: 'set.lights[0]', used: 'unlit', why: fell.has('look.red') ? 'the accent is grimoire\'s, not the look\'s own (look.red fell back)' : `the accent, ${look.red}, is a grey (chroma ${Math.round(lchOf(look.red).c)}, under ${TONE_CHROMA})` })
  const fewTones = tones[0] === undefined ? 'none is the look\'s own colour: each fell back or is a grey' : `only its ${tones[0]} is the look's own colour: the others fell back or are grey`
  for (const i of [1, 2]) if (picks[i] === null) fallen.push({ what: `set.lights[${i}]`, used: 'unlit', why: `of its slate, green, violet and amber, ${fewTones}` })
  const scale = tone === 'dark' ? DARK_LIGHT : 1
  const cast = (dim: number): (LitLight | null)[] =>
    picks.map((token, i) => (token === null || dim === 0 ? null : { token, color: look[token], strength: Number(((LIGHT_PLACES[i]?.strength ?? 0) * scale * dim).toFixed(3)) }))

  // The ink must read at the floor on the set, and on its glass, where the set is most lit: the lights
  // dim until it does. When even an unlit set cannot carry it, what still fails is named.
  const full = inkOnSet(look, cast(1))
  let lights = cast(1)
  let ink = full
  let dim = 1
  for (const d of picks.some((t) => t !== null) ? LIGHT_DIMS : [1]) {
    dim = d
    lights = cast(d)
    ink = d === 1 ? full : inkOnSet(look, lights)
    if (ink.set >= CONTRAST_FLOOR && ink.glass >= CONTRAST_FLOOR) break
  }
  if (dim < 1) {
    const where = full.set <= full.glass ? 'on the set' : 'on its glass'
    fallen.push({ what: 'set.lights', used: dim === 0 ? 'unlit' : `at ${dim * 100}% of their strength`, why: `at full strength the ink reads at ${roundRatio(Math.min(full.set, full.glass))}:1 ${where} where it is most lit, under the ${CONTRAST_FLOOR}:1 floor` })
  }
  for (const [pair, ratio, on] of [['ink/set', ink.set, 'the set'], ['ink/glass', ink.glass, 'the glass']] as const) {
    if (ratio < CONTRAST_FLOOR) fallen.push({ what: `contrast.${pair}`, used: `${look.ink} on ${on}, unlit`, why: `it reads at ${roundRatio(ratio)}:1, under the ${CONTRAST_FLOOR}:1 floor` })
  }
  const lit = lights.flatMap((l) => (l ? [LIGHT_SAID[l.token]] : []))
  return {
    tone,
    field: look.bg,
    lights,
    contrast: { 'ink/set': roundRatio(ink.set), 'ink/glass': roundRatio(ink.glass) },
    from: `the ${look.name} look: the field from its background${fellBack('bg')}, ${lit.length > 0 ? `the light from ${listed(lit)}` : 'no light'}, the glass from its panel${fellBack('panel')}`,
    fallbacks: fallen,
  }
}

/** The app a catalog belongs to: `<capture>/site/data/catalog.json` names its capture folder, which is the app's. */
export function catalogName(catalog: string): string {
  const dir = dirname(resolve(catalog))
  return basename(dir) === 'data' && basename(dirname(dir)) === 'site' ? basename(dirname(dirname(dir))) : basename(dir)
}

/** `reel look`: a catalog's look, written to --out (else printed), its fallbacks on stderr. Returns the exit code: 0, or 2 on a bad call or a catalog it cannot read. */
export function lookMain(argv: readonly string[], log: (line: string) => void): number {
  const flags = new Map<string, string>()
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i] ?? ''
    const value = argv[i + 1]
    if (!['--catalog', '--root', '--name', '--out'].includes(key) || value === undefined || flags.has(key)) {
      log(`reel: look: ${value === undefined && key ? `${key} needs a value` : `unknown argument ${key}`}\nusage: ${LOOK_USAGE}`)
      return 2
    }
    flags.set(key, value)
  }
  const catalogArg = flags.get('--catalog')
  if (catalogArg === undefined) {
    log(`reel: look: --catalog is required\nusage: ${LOOK_USAGE}`)
    return 2
  }
  const catalog = resolve(catalogArg)
  const root = resolve(flags.get('--root') ?? process.cwd())
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(catalog, 'utf8'))
  } catch (error) {
    log(`reel: look: ${catalog} cannot be read: ${(error as Error).message}`)
    return 2
  }
  let file: LookFile
  try {
    file = lookOfCatalog(raw, { catalog, root, name: flags.get('--name') ?? catalogName(catalog) })
  } catch (error) {
    log(`reel: look: ${catalog} is refused: ${(error as Error).message}`)
    return 2
  }
  const text = `${JSON.stringify(file, null, 1)}\n`
  const out = flags.get('--out')
  for (const f of file.fallbacks) log(`reel: fallback: ${f.what}: ${f.used} (${f.why})`)
  if (out === undefined) process.stdout.write(text)
  else {
    const path = resolve(out)
    writeFileSync(`${path}.part`, text)
    renameSync(`${path}.part`, path)
    console.log(`reel: wrote ${path}: the look of ${file.name}, ${file.faces.length} face file${file.faces.length === 1 ? '' : 's'}, ink on background ${file.contrast['ink/bg']}:1, ${file.fallbacks.length} fallback${file.fallbacks.length === 1 ? '' : 's'}`)
  }
  return 0
}

// ── wearing a look in a render ──

const FONT_MIME: Record<FaceFormat, string> = { truetype: 'font/ttf', opentype: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' }
export type FaceStatus = 'loaded' | 'error' | 'unused' | 'unread'
/** A look a render wears: the tokens (with its faces as @font-face rules, and its set), its fallbacks (the set's last), how each face fared, and its set. */
export type WornLook = { file: string; look: Look; faces: (LookFace & { status: FaceStatus })[]; contrast: Record<string, number>; fallbacks: LookFallback[]; set: LookSet }

/**
 * Reads a look file for a render. Each face's file is checked again as `reel look` checked it (inside
 * the repository, 8 MB at most, a font's first bytes), from the look's root and the face's file: the
 * path written beside them is not trusted. Then it is read and embedded in the page as a data: URL, so
 * a page still loads nothing from the network. A face that fails a check or cannot be read is never
 * embedded, and is named as a fallback. The set comes from the tokens and the fallbacks the file
 * names (setOf), and its own fallbacks follow the file's. Throws, naming the field, on a file that is
 * not a look.
 */
export function readLook(file: string): WornLook {
  const raw = lookRecord(JSON.parse(readFileSync(file, 'utf8')))
  if (!raw || raw['schema'] !== 1) throw new Error('schema: must be 1 (a file reel look wrote)')
  const tokens = lookRecord(raw['look'])
  if (!tokens) throw new Error('look: must be an object')
  const look = { ...GRIMOIRE_LOOK, name: typeof raw['name'] === 'string' && raw['name'] !== '' ? raw['name'] : 'look' }
  for (const k of LOOK_COLORS) {
    const v = tokens[k]
    if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) throw new Error(`look.${k}: must be a colour, #rrggbb`)
    look[k] = v
  }
  for (const k of ['sans', 'serif'] as const) {
    const v = tokens[k]
    if (typeof v !== 'string' || v.trim() === '' || /[;{}<>]/.test(v)) throw new Error(`look.${k}: must be a CSS font-family list`)
    look[k] = v
  }
  const fallbacks: LookFallback[] = (Array.isArray(raw['fallbacks']) ? raw['fallbacks'] : []).map((f, i) => {
    const e = lookRecord(f)
    if (!e || typeof e['what'] !== 'string' || typeof e['used'] !== 'string' || typeof e['why'] !== 'string') throw new Error(`fallbacks[${i}]: must be { what, used, why }`)
    return { what: e['what'], used: e['used'], why: e['why'] }
  })
  const set = setOf(look, fallbacks)
  const contrast: Record<string, number> = {}
  for (const [k, v] of Object.entries(lookRecord(raw['contrast']) ?? {})) if (typeof v === 'number') contrast[k] = v
  const root = raw['root']
  if (typeof root !== 'string' || !isAbsolute(root)) throw new Error('root: must be an absolute path (the repository the faces come from)')
  const faces: WornLook['faces'] = []
  const rules: string[] = []
  ;(Array.isArray(raw['faces']) ? raw['faces'] : []).forEach((f, i) => {
    const e = lookRecord(f)
    const role = e?.['role']
    const weight = e?.['weight']
    const format = e?.['format']
    const faceName = e?.['file']
    if (!e || (role !== 'sans' && role !== 'serif') || typeof weight !== 'string' || !/^\d{1,4} \d{1,4}$/.test(weight) || typeof format !== 'string' || !Object.hasOwn(FONT_MIME, format) || typeof faceName !== 'string' || faceName === '')
      throw new Error(`faces[${i}]: must be { role: sans | serif, family, file (in the root), path, weight: "<lo> <hi>", format }`)
    const checked = faceFile(root, faceName)
    const face: LookFace = { role, family: String(e['family'] ?? ''), file: faceName, path: resolve(root, faceName), weight, format: 'why' in checked ? (format as FaceFormat) : checked.format }
    const unread = (why: string): void => {
      faces.push({ ...face, status: 'unread' })
      fallbacks.push({ what: `look.${role}`, used: 'the system font stack', why })
    }
    if ('why' in checked) return unread(checked.why)
    let bytes: Buffer
    try {
      bytes = readFileSync(checked.path)
    } catch (error) {
      return unread(`${face.file} could not be read: ${(error as Error).message}`)
    }
    faces.push({ ...face, status: 'unused' })
    rules.push(`@font-face{font-family:"reel-${role}";src:url(data:${FONT_MIME[face.format]};base64,${bytes.toString('base64')}) format("${face.format}");font-weight:${weight};font-style:normal;font-display:block}`)
  })
  fallbacks.push(...set.fallbacks)
  return { file: resolve(file), look: { ...look, faces: rules.join(''), set }, faces, contrast, fallbacks, set }
}

/** Run in a scene's page once it has settled: each face of the page, with how it loaded. */
export const FACES_SCRIPT = '[...document.fonts].map(f=>[f.family.replace(/^["\']|["\']$/g,""),String(f.weight),f.status])'

/** Notes how a page's faces loaded: a face counts as loaded once any page loaded it. */
export function noteFaces(worn: WornLook, seen: [string, string, string][]): void {
  for (const [family, weight, status] of seen) {
    const face = worn.faces.find((f) => `reel-${f.role}` === family && f.weight.replace(/\s+/g, ' ') === weight.replace(/\s+/g, ' '))
    if (!face || face.status === 'loaded' || face.status === 'unread') continue
    if (status === 'loaded') face.status = 'loaded'
    else if (status === 'error') face.status = 'error'
  }
}

/** The faces Chrome could not load: the system font stack drew their text. */
export const faceFallbacks = (worn: WornLook): LookFallback[] =>
  worn.faces.filter((f) => f.status === 'error').map((f) => ({ what: `look.${f.role}`, used: 'the system font stack', why: `Chrome could not load ${f.file}` }))

/** What a render's report says of a set: light or dark, its field, its lights, the ink's contrasts and its source. Its fallbacks join the report's own. */
export type SetReport = Omit<LookSet, 'fallbacks'>
const setReport = (s: LookSet): SetReport => ({ tone: s.tone, field: s.field, lights: s.lights, contrast: s.contrast, from: s.from })

/** What a render's report says of its look, beside its name: the file, each face and how it fared, the contrasts, and the set (grimoire's, with no look file). */
export function lookReport(worn: WornLook | null): { lookFile: string | null; faces: { role: string; family: string; file: string; weight: string; status: FaceStatus }[]; contrast: Record<string, number> | null; set: SetReport } {
  if (!worn) return { lookFile: null, faces: [], contrast: null, set: setReport(setOf(GRIMOIRE_LOOK)) }
  return { lookFile: worn.file, faces: worn.faces.map((f) => ({ role: f.role, family: f.family, file: f.file, weight: f.weight, status: f.status })), contrast: worn.contrast, set: setReport(worn.set) }
}
