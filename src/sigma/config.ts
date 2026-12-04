// ════════════════════════════════════════════════════════════════════════════
//  sigma · what a build needs to know about the project
// ════════════════════════════════════════════════════════════════════════════
//
//  Sigma knows no project. Everything a build reads that one project lays out its own way (where
//  its components, routes and stories live, which files declare its tokens, its asset bucket's
//  snapshot, the copy its board shows) comes from the project's build config: a JSON file the
//  caller passes with `--config`. Paths in it are relative to the app root, except the two asset
//  files, which are relative to the config file.

import { readFileSync } from 'node:fs'
import path from 'node:path'

/** The files that declare the project's tokens, each relative to the app root; null for one the project does not have. */
export type TokenFiles = {
  /** The text component's variants: the file, and the exported object that maps each variant to its style. */
  textStyles: { file: string; export: string } | null
  /** The app config whose font plugin lists the fonts the app embeds (an `.js` or `.ts` file). */
  appConfig: string | null
  /** The root layout, where the font loader registers extra names for those fonts. */
  rootLayout: string | null
  /** The Tailwind config: the colours its theme adds. */
  tailwindConfig: string | null
  /** A folder of constants files: every colour literal their exported constants declare. */
  constantsDir: string | null
  /** The folder the bundled images (textures) live in. */
  assetsDir: string
  /** Points per rem, as the styling library draws on device. */
  rem: number
}

export type SigmaBuildConfig = {
  /** Directories skipped at the app root when the project is scanned (node_modules and the like are always skipped). */
  skipAtRoot: string[]
  /** The component library: its folder, and its levels (sub-folders), in the order the board shows them. A file directly in the folder is level `other`. */
  components: { dir: string; levels: string[] }
  /** The file-based router's folder: every file in it is a route, except layouts and `+` files. */
  routes: { dir: string }
  /** The stories: the folder of the story tooling (its own setup is not app code), and the first title segment of a screen story. */
  stories: { dir: string; screensTitle: string }
  /** The import alias of the app root (`@/`), as the catalog writes each component's import. */
  importAlias: string
  tokens: TokenFiles
  /**
   * The asset CDN: the bucket's snapshot (JSON) and, optionally, the project's module that names
   * the code building asset addresses. Both relative to the config file; null for no asset view.
   */
  assets: { snapshot: string; builders: string | null } | null
  /** What the board says in the project's words. */
  site: {
    title: string
    /** The text a font specimen shows when no capture drew one. */
    sampleText: string
    /** Where a new story is written, as the board tells a reader. */
    storiesDir: string
    /** Asset folders in the order the board shows them, each with its heading; any other folder follows by name. */
    assetFolders: { folder: string; label: string }[]
  }
}

type Shape = 'string' | 'number' | 'string[]' | { [key: string]: Shape | Shape[] } | ['nullable', Shape]

const nullable = (shape: Shape): Shape => ['nullable', shape]

const CONFIG_SHAPE: Shape = {
  skipAtRoot: 'string[]',
  components: { dir: 'string', levels: 'string[]' },
  routes: { dir: 'string' },
  stories: { dir: 'string', screensTitle: 'string' },
  importAlias: 'string',
  tokens: {
    textStyles: nullable({ file: 'string', export: 'string' }),
    appConfig: nullable('string'),
    rootLayout: nullable('string'),
    tailwindConfig: nullable('string'),
    constantsDir: nullable('string'),
    assetsDir: 'string',
    rem: 'number',
  },
  assets: nullable({ snapshot: 'string', builders: nullable('string') }),
  site: {
    title: 'string',
    sampleText: 'string',
    storiesDir: 'string',
    assetFolders: [{ folder: 'string', label: 'string' }],
  },
}

/** Every way `value` departs from `shape`, as `<path> must be …` lines. */
function shapeProblems(value: unknown, shape: Shape | Shape[] | string, at: string): string[] {
  if (Array.isArray(shape) && shape[0] === 'nullable') return value === null ? [] : shapeProblems(value, shape[1] as Shape, at)
  if (Array.isArray(shape)) {
    if (!Array.isArray(value)) return [`${at} must be a list`]
    return value.flatMap((item, index) => shapeProblems(item, shape[0] as Shape, `${at}[${index}]`))
  }
  if (shape === 'string') return typeof value === 'string' ? [] : [`${at} must be a string`]
  if (shape === 'number') return typeof value === 'number' && Number.isFinite(value) ? [] : [`${at} must be a number`]
  if (shape === 'string[]') return Array.isArray(value) && value.every((item) => typeof item === 'string') ? [] : [`${at} must be a list of strings`]
  if (typeof shape === 'string') return [`${at}: unknown shape ${shape}`]
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [`${at} must be an object`]
  const record = value as Record<string, unknown>
  return [
    ...Object.entries(shape).flatMap(([key, inner]) => (key in record ? shapeProblems(record[key], inner as Shape, at ? `${at}.${key}` : key) : [`${at ? `${at}.${key}` : key} is missing`])),
    ...Object.keys(record).filter((key) => !(key in shape) && !key.startsWith('$')).map((key) => `${at ? `${at}.${key}` : key} is not a setting`),
  ]
}

/** `value` without its comments: the keys starting with `$`, at any depth. */
const withoutComments = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(withoutComments)
    : typeof value === 'object' && value !== null
      ? Object.fromEntries(Object.entries(value).filter(([key]) => !key.startsWith('$')).map(([key, inner]) => [key, withoutComments(inner)]))
      : value

/** The config `value` stands for (its `$` comments dropped), or an error naming every problem in it. Asset paths are resolved from `dir`. */
export function parseBuildConfig(value: unknown, dir: string): SigmaBuildConfig {
  const problems = shapeProblems(value, CONFIG_SHAPE, '')
  if (problems.length > 0) throw new Error(`the build config is not valid:\n  ${problems.join('\n  ')}`)
  const config = withoutComments(value) as SigmaBuildConfig
  return {
    ...config,
    assets: config.assets && {
      snapshot: path.resolve(dir, config.assets.snapshot),
      builders: config.assets.builders === null ? null : path.resolve(dir, config.assets.builders),
    },
  }
}

/** Reads and checks the build config at `file` (keys starting with `$` are comments). */
export function readBuildConfig(file: string): SigmaBuildConfig {
  let value: unknown
  try {
    value = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`cannot read the build config ${file}: ${error instanceof Error ? error.message : String(error)}`)
  }
  return parseBuildConfig(value, path.dirname(path.resolve(file)))
}
