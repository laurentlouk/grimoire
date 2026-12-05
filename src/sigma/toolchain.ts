// ════════════════════════════════════════════════════════════════════════════
//  sigma · the project's own toolchain
// ════════════════════════════════════════════════════════════════════════════
//
//  A captured colour or size is named after the token the project's own tools give it: its
//  Tailwind's default palette and scales, and its React Native's colour parser (the one that runs
//  on device). Both are loaded from the app root, as the app resolves them, never from Sigma's
//  dependencies: the board then agrees with the version the app ships.

import { createRequire } from 'node:module'
import path from 'node:path'

/** A colour, as React Native parses it on device: 0xRRGGBBAA, or null for what is not a colour. */
export type NormalizeColor = (color: string) => number | null | undefined

export type Toolchain = {
  normalizeColor: NormalizeColor
  /** `gray-800` → `#1f2937`, plus `white` and `black`. */
  palette: Record<string, string>
  /** Tailwind's spacing, radius and border width scales, in points at `rem` points per rem. */
  scales(rem: number): { spacing: number[]; radius: number[]; borderWidth: number[] }
}

/** Names Tailwind 3 keeps only as deprecated aliases (reading them warns). */
const DEPRECATED_COLORS = new Set(['lightBlue', 'warmGray', 'trueGray', 'coolGray', 'blueGray'])

/** Tailwind's palette as `name-shade` → hex; keywords (`transparent`, `current`) left out. */
export function paletteOf(colors: Record<string, unknown>): Record<string, string> {
  const palette: Record<string, string> = {}
  for (const name of Object.keys(colors)) {
    if (DEPRECATED_COLORS.has(name)) continue
    const value = colors[name]
    if (typeof value === 'string') {
      if (value.startsWith('#')) palette[name] = value
      continue
    }
    if (value && typeof value === 'object') for (const [shade, hex] of Object.entries(value)) if (typeof hex === 'string') palette[`${name}-${shade}`] = hex
  }
  return palette
}

/** `0.25rem` / `1px` → points. */
const pointsOf = (value: unknown, rem: number): number | null => {
  const match = typeof value === 'string' ? /^(-?[0-9.]+)(rem|px)$/.exec(value) : null
  if (!match) return null
  const n = Number(match[1])
  return match[2] === 'rem' ? n * rem : n
}

const scaleOf = (values: unknown, rem: number): number[] =>
  [
    ...new Set(
      Object.values(typeof values === 'object' && values !== null ? values : {})
        .map((value) => pointsOf(value, rem))
        .filter((value): value is number => value !== null),
    ),
  ].sort((a, b) => a - b)

/** Tailwind's scales from its default theme, in points. */
export function scalesOf(theme: Record<string, unknown>, rem: number): { spacing: number[]; radius: number[]; borderWidth: number[] } {
  return { spacing: scaleOf(theme.spacing, rem), radius: scaleOf(theme.borderRadius, rem), borderWidth: scaleOf(theme.borderWidth, rem) }
}

/** The module's value, through a CommonJS default when it has one. */
const moduleValue = (loaded: unknown): unknown => (loaded && typeof loaded === 'object' && 'default' in loaded && Object.keys(loaded).length === 1 ? (loaded as { default: unknown }).default : loaded)

/** The toolchain of the app at `appRoot`, resolved from its own node_modules. */
export function loadToolchain(appRoot: string): Toolchain {
  const appRequire = createRequire(path.join(path.resolve(appRoot), 'package.json'))
  const load = (name: string): unknown => {
    try {
      return moduleValue(appRequire(name))
    } catch (error) {
      throw new Error(`the app at ${appRoot} does not resolve ${name} (install its dependencies): ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`)
    }
  }
  const normalize = load('@react-native/normalize-colors')
  if (typeof normalize !== 'function') throw new Error(`@react-native/normalize-colors, as the app at ${appRoot} resolves it, is not a function`)
  const colors = load('tailwindcss/colors') as Record<string, unknown>
  const theme = load('tailwindcss/defaultTheme') as Record<string, unknown>
  return {
    normalizeColor: normalize as NormalizeColor,
    palette: paletteOf(colors),
    scales: (rem) => scalesOf(theme, rem),
  }
}
