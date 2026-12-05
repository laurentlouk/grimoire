// ════════════════════════════════════════════════════════════════════════════
//  sigma · a web app's declared tokens: Tailwind 4's @theme, and its toolchain
// ════════════════════════════════════════════════════════════════════════════
//
//  Tailwind 4 declares a project's tokens in CSS, in `@theme { --color-ink: …; }` blocks. They are
//  read with the project's own toolchain when it has one (`@tailwindcss/node`, from the app's
//  node_modules: the design system Tailwind builds, every `var()` resolved as Tailwind resolves it),
//  and parsed from the files otherwise. The palette and the scales a captured value is checked
//  against come from the app's Tailwind too: its colours, its `--spacing` step, its radii.
//
//  A fluid token (`clamp(34px, min(6.1vw, 11svh), 118px)`) has no one value: it is resolved at each
//  viewport the capture used, as the browser resolves it there.

import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseCssColor } from '../css-color.ts'
import { paletteOf, type Toolchain } from '../toolchain.ts'

/** One `--name: value` of an `@theme` block, and the file that declares it (relative to the app root). */
export type ThemeToken = { name: string; value: string; file: string }

/** Every variable the `@theme` blocks of `css` declare, in order; comments and line breaks dropped. */
export function parseThemeTokens(css: string, file: string): ThemeToken[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const tokens: ThemeToken[] = []
  for (const block of text.matchAll(/@theme\b[^{]*\{/g)) {
    let depth = 1
    let at = (block.index ?? 0) + block[0].length
    const start = at
    while (at < text.length && depth > 0) {
      if (text[at] === '{') depth += 1
      if (text[at] === '}') depth -= 1
      at += 1
    }
    const body = text.slice(start, at - 1)
    for (const declaration of body.split(';')) {
      const match = /^\s*(--[\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(declaration)
      if (match) tokens.push({ name: match[1] ?? '', value: (match[2] ?? '').replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')'), file })
    }
  }
  return tokens
}

/** Where a length is resolved: the viewport, the root font size, and the variables `var()` may name. */
export type LengthContext = { width: number; height: number; rem: number; vars: Record<string, string> }

type Value = { n: number; length: boolean }

/** A CSS length expression (`clamp()`, `min()`, `max()`, `calc()`, `var()`, px, rem, em, vw, vh and their s/l/d forms) in pixels; null when it is not a length. */
export function evaluateCssLength(expression: string, context: LengthContext): number | null {
  const tokens = expression.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?[a-z%]*|var\(\s*--[\w-]+\s*\)|[a-z-]+\(|[()+*/,-]/gi)
  if (tokens === null) return null
  let at = 0
  const seen = new Set<string>()
  const unitPixels = (unit: string): number | null => {
    if (unit === '' ) return null
    if (unit === 'px') return 1
    if (unit === 'rem' || unit === 'em') return context.rem
    if (/^[sld]?vw$/.test(unit)) return context.width / 100
    if (/^[sld]?vh$/.test(unit)) return context.height / 100
    if (unit === 'vmin') return Math.min(context.width, context.height) / 100
    if (unit === 'vmax') return Math.max(context.width, context.height) / 100
    return Number.NaN
  }
  const fail = (): never => {
    throw new Error('not a length')
  }
  const list = (): Value[] => {
    const values = [sum()]
    while (tokens[at] === ',') {
      at += 1
      values.push(sum())
    }
    if (tokens[at] !== ')') fail()
    at += 1
    return values
  }
  const factor = (): Value => {
    const token = tokens[at] ?? fail()
    at += 1
    if (token === '(') {
      const [inner] = list()
      return inner ?? fail()
    }
    const variable = /^var\(\s*(--[\w-]+)\s*\)$/.exec(token)
    if (variable) {
      const name = variable[1] ?? ''
      const value = context.vars[name]
      if (value === undefined || seen.has(name)) fail()
      seen.add(name)
      const inner = evaluateCssLength(value as string, { ...context, vars: Object.fromEntries(Object.entries(context.vars).filter(([key]) => key !== name)) })
      if (inner === null) fail()
      return { n: inner as number, length: true }
    }
    if (token.endsWith('(')) {
      const name = token.slice(0, -1).toLowerCase()
      const args = list()
      const length = args.some((arg) => arg.length)
      if (name === 'calc' && args.length === 1) return args[0] as Value
      if (name === 'min' && args.length > 0) return { n: Math.min(...args.map((arg) => arg.n)), length }
      if (name === 'max' && args.length > 0) return { n: Math.max(...args.map((arg) => arg.n)), length }
      if (name === 'clamp' && args.length === 3) {
        const [low, value, high] = args.map((arg) => arg.n) as [number, number, number]
        return { n: Math.max(low, Math.min(value, high)), length }
      }
      return fail()
    }
    const number = /^(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i.exec(token)
    if (!number) return fail()
    const unit = (number[2] ?? '').toLowerCase()
    const per = unitPixels(unit)
    if (per !== null && Number.isNaN(per)) fail()
    return per === null ? { n: Number(number[1]), length: false } : { n: Number(number[1]) * per, length: true }
  }
  const product = (): Value => {
    let left = factor()
    while (tokens[at] === '*' || tokens[at] === '/') {
      const op = tokens[at]
      at += 1
      const right = factor()
      left = op === '*' ? { n: left.n * right.n, length: left.length || right.length } : { n: left.n / right.n, length: left.length }
    }
    return left
  }
  const sum = (): Value => {
    let left = product()
    while (tokens[at] === '+' || tokens[at] === '-') {
      const op = tokens[at]
      at += 1
      const right = product()
      left = { n: op === '+' ? left.n + right.n : left.n - right.n, length: left.length || right.length }
    }
    return left
  }
  try {
    const result = sum()
    if (at !== tokens.length || !result.length || !Number.isFinite(result.n)) return null
    return Math.round(result.n * 1000) / 1000
  } catch {
    return null
  }
}

/** A declared value that depends on the viewport, resolved at each one the capture used. */
export type FluidToken = { name: string; formula: string; file: string; values: { viewport: string; px: number }[] }

/** The declared tokens whose value depends on the viewport (a `vw`/`vh` unit, directly or through `var()`), each resolved at `viewports`. */
export function fluidTokens(tokens: readonly ThemeToken[], viewports: readonly { width: number; height: number }[], rem: number): FluidToken[] {
  const vars = Object.fromEntries(tokens.map((token) => [token.name, token.value]))
  const fluid = (value: string, depth = 0): boolean =>
    /\d(?:[sld]?v[wh]|vmin|vmax)\b/.test(value) || (depth < 8 && [...value.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].some((match) => fluid(vars[match[1] ?? ''] ?? '', depth + 1)))
  return tokens.flatMap((token) => {
    if (!fluid(token.value)) return []
    const values = viewports.flatMap((viewport) => {
      const px = evaluateCssLength(token.value, { width: viewport.width, height: viewport.height, rem, vars })
      return px === null ? [] : [{ viewport: `${viewport.width}×${viewport.height}`, px }]
    })
    return values.length === 0 ? [] : [{ name: token.name, formula: token.value, file: token.file, values }]
  })
}

/** The toolchain a web app's captures are named with: its Tailwind's palette and scales, the browser's colours, its declared tokens. */
export type WebToolchain = Toolchain & {
  /** The project's own `@theme` tokens (Tailwind's defaults left out), values as the toolchain resolves them. */
  declared: ThemeToken[]
  /** `tailwind`: read through the app's `@tailwindcss/node`; `parsed`: from the files. */
  themeSource: 'tailwind' | 'parsed'
}

/** Tailwind's own flag on a theme value it ships (not the project's). */
const THEME_DEFAULT = 4

type DesignSystem = { theme: { entries(): Iterable<[string, { value: string; options: number }]> } }
type TailwindNode = { __unstable__loadDesignSystem(css: string, options: { base: string }): Promise<DesignSystem> }

/** Every theme value Tailwind sees, the project's and its own, through the app's `@tailwindcss/node`; null when the app has none that loads. */
async function designSystemTokens(appRoot: string, files: readonly string[]): Promise<{ all: Map<string, string>; own: ThemeToken[] } | null> {
  const appRequire = createRequire(path.join(appRoot, 'package.json'))
  let entry: string
  try {
    entry = appRequire.resolve('@tailwindcss/node')
  } catch {
    return null
  }
  try {
    const esm = entry.replace(/\.js$/, '.mjs')
    const tailwind = (await import(pathToFileURL(existsSync(esm) ? esm : entry).href)) as TailwindNode
    const all = new Map<string, string>()
    const own: ThemeToken[] = []
    for (const file of files) {
      const absolute = path.join(appRoot, file)
      const css = readFileSync(absolute, 'utf8')
      const system = await tailwind.__unstable__loadDesignSystem(css, { base: path.dirname(absolute) })
      const declaredHere = new Set(parseThemeTokens(css, file).map((token) => token.name))
      for (const [name, { value, options }] of system.theme.entries()) {
        all.set(name, value)
        if ((options & THEME_DEFAULT) === 0 && declaredHere.has(name) && !own.some((token) => token.name === name)) own.push({ name, value: value.replace(/\s+/g, ' '), file })
      }
    }
    return { all, own }
  } catch {
    return null
  }
}

/** Tailwind 4's radii (`--radius-xs` to `--radius-4xl`, in rem), for an app whose Tailwind ships no theme.css to read them from. */
const TAILWIND_4_RADII = [0.125, 0.25, 0.375, 0.5, 0.75, 1, 1.5, 2]

/** A theme length in pixels (`0.25rem` → 4); null when it is not one. */
const themePixels = (value: string | undefined, rem: number): number | null => (value === undefined ? null : evaluateCssLength(value, { width: 0, height: 0, rem, vars: {} }))

/** The web app's toolchain: its Tailwind's palette, theme and scales, and the browser's colour parser. */
export async function loadWebToolchain(appRoot: string, themeCss: readonly string[]): Promise<WebToolchain> {
  const root = path.resolve(appRoot)
  const appRequire = createRequire(path.join(root, 'package.json'))
  let palette: Record<string, string> = {}
  try {
    const colors = appRequire('tailwindcss/colors') as Record<string, unknown>
    palette = paletteOf((colors['default'] as Record<string, unknown> | undefined) ?? colors)
  } catch {
    palette = {}
  }
  const system = await designSystemTokens(root, themeCss)
  let theme: Map<string, string>
  let declared: ThemeToken[]
  if (system !== null) {
    theme = system.all
    declared = system.own
  } else {
    // Tailwind's own theme.css (Tailwind 4), when the app's package has one, then the project's.
    theme = new Map()
    try {
      const themeFile = appRequire.resolve('tailwindcss/theme.css')
      for (const token of parseThemeTokens(readFileSync(themeFile, 'utf8'), 'tailwindcss/theme.css')) theme.set(token.name, token.value)
    } catch {
      // A Tailwind before 4 has no theme.css.
    }
    declared = themeCss.flatMap((file) => parseThemeTokens(readFileSync(path.join(root, file), 'utf8'), file))
    for (const token of declared) theme.set(token.name, token.value)
  }
  return {
    normalizeColor: parseCssColor,
    palette,
    declared,
    themeSource: system === null ? 'parsed' : 'tailwind',
    scales: (rem) => {
      // Tailwind 4 spaces in steps of `--spacing` (any whole step, and the half steps up to 3.5).
      const step = themePixels(theme.get('--spacing') ?? '0.25rem', rem) ?? 4
      const spacing = [...new Set([...[1, 3, 5, 7].map((half) => (half * step) / 2), ...Array.from({ length: 96 }, (_, index) => (index + 1) * step)])].sort((a, b) => a - b)
      const declaredRadii = [...theme.entries()].filter(([name]) => /^--radius(-|$)/.test(name)).flatMap(([, value]) => themePixels(value, rem) ?? [])
      const radii = declaredRadii.length > 0 ? declaredRadii : TAILWIND_4_RADII.map((value) => value * rem)
      const radius = [...new Set([...radii, 9999])].sort((a, b) => a - b)
      // `border-N` is N pixels for any whole N.
      const borderWidth = Array.from({ length: 16 }, (_, index) => index + 1)
      return { spacing, radius, borderWidth }
    },
  }
}
