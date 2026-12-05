// ════════════════════════════════════════════════════════════════════════════
//  sigma · what a change reaches: the states to capture again
// ════════════════════════════════════════════════════════════════════════════
//
//  An edit changes files. A captured state (a story, a page) shows what its entry files reach
//  through their imports: a story its stories file (and Storybook's preview, which decorates every
//  story), a web page its page file and every layout above it. So the states to capture again are
//  those whose entries reach a changed file. A token file (the Tailwind config, a theme stylesheet)
//  reaches every state.
//
//  The import graph is read as text, without a compiler, as an over-approximation: an import in a
//  comment still counts, which only ever captures more, never less.

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { SigmaBuildConfig } from './config.ts'
import { PLATFORMS, byCodePoint, type Platform } from './types.ts'

/** Every file of the app and, for each source file, the app files it imports (sorted). */
export type ImportGraph = { files: Set<string>; imports: Map<string, string[]> }

const REACH_SKIPPED = new Set(['node_modules', '.git', '.next', '.expo', '.turbo', '.vercel', 'dist', 'build', 'coverage', 'Pods', '.worktrees', '.grimoire'])
const REACH_NATIVE = new Set(['ios', 'android'])
const REACH_SOURCE = /\.(tsx?|jsx?|mjs|cjs)$/
const REACH_EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js', '.mjs', '.cjs']
/** React Native and Expo pick `x.ios.tsx` over `x.tsx` per platform: an import of `./x` may load any of them. */
const REACH_PLATFORM_SUFFIXES = ['', '.ios', '.android', '.native', '.web']
/** A side-effect import (`import './x.css'`), and a call (`require('./x')`, `import('./x')`). */
const IMPORT_CALL_PATTERNS = [/(?:^|[^.\w$])import\s*['"]([^'"]+)['"]/g, /(?:^|[^.\w$])(?:require|import)\s*\(\s*['"]([^'"]+)['"]\s*\)/g]
/** What an `import … from` or `export … from` is read through: the keyword, a `from '…'`, and what ends a clause (a quote, a backtick, a `;`). */
const IMPORT_CLAUSE_TOKENS = /(?<![.\w$])(?:import|export)(?=\s)|\bfrom\s*['"]([^'"]+)['"]|['"`;]/g

/**
 * Every specifier `text` imports. A clause is an `import` or `export` keyword followed, before any
 * quote, backtick or `;`, by `from '…'`. It is read in one pass over the tokens: a regular
 * expression spanning the clause took time quadratic in the length of a file of clauses with no `from`.
 */
function importSpecifiers(text: string): string[] {
  const found: string[] = []
  let open = false
  for (const match of text.matchAll(IMPORT_CLAUSE_TOKENS)) {
    const token = match[0]
    if (token === 'import' || token === 'export') open = true
    else {
      if (open && match[1] !== undefined) found.push(match[1])
      open = false
    }
  }
  for (const pattern of IMPORT_CALL_PATTERNS) for (const match of text.matchAll(pattern)) found.push(match[1] ?? '')
  return found
}

function appFiles(root: string, skipAtRoot: ReadonlySet<string>): string[] {
  const found: string[] = []
  const visit = (dir: string): void => {
    let entries
    try {
      entries = readdirSync(path.join(root, dir), { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const rel = dir === '' ? entry.name : `${dir}/${entry.name}`
      if (entry.isDirectory()) {
        if (REACH_SKIPPED.has(entry.name) || (dir === '' && (REACH_NATIVE.has(entry.name) || skipAtRoot.has(entry.name)))) continue
        visit(rel)
      } else if (entry.isFile()) found.push(rel)
    }
  }
  visit('')
  return found.sort(byCodePoint)
}

/** An import prefix and the folders (from the app root) it stands for. */
type ImportAlias = { prefix: string; dirs: string[] }

/** `tsconfig.json` read leniently: its comments and trailing commas dropped. Null when there is none or it cannot be read. */
function readTsconfig(root: string): Record<string, unknown> | null {
  try {
    const text = readFileSync(path.join(root, 'tsconfig.json'), 'utf8')
      .replace(/("(?:[^"\\]|\\.)*")|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_all, quoted: string | undefined) => quoted ?? '')
      .replace(/,(\s*[}\]])/g, '$1')
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** The aliases imports go through: tsconfig's `paths` (`@/*` to `./src/*`), then the build config's import alias for the app root. */
function importAliases(root: string, importAlias: string | null): ImportAlias[] {
  const options = readTsconfig(root)?.['compilerOptions']
  const record = (typeof options === 'object' && options !== null ? options : {}) as Record<string, unknown>
  const baseUrl = typeof record['baseUrl'] === 'string' ? record['baseUrl'] : '.'
  const paths = (typeof record['paths'] === 'object' && record['paths'] !== null ? record['paths'] : {}) as Record<string, unknown>
  const aliases: ImportAlias[] = []
  for (const [key, targets] of Object.entries(paths)) {
    if (!key.endsWith('/*') || !Array.isArray(targets)) continue
    const dirs = targets.filter((target): target is string => typeof target === 'string' && target.endsWith('/*')).map((target) => path.posix.normalize(path.posix.join(baseUrl, target.slice(0, -2))))
    if (dirs.length > 0) aliases.push({ prefix: key.slice(0, -1), dirs })
  }
  if (importAlias !== null && importAlias !== '' && !aliases.some((alias) => alias.prefix === importAlias)) aliases.push({ prefix: importAlias, dirs: ['.'] })
  return aliases.sort((a, b) => b.prefix.length - a.prefix.length)
}

/** The app files an import of `base` (a path from the root, without a known extension) may load. */
function candidatesOf(base: string, files: ReadonlySet<string>): string[] {
  if (files.has(base)) return [base]
  const withExtension = (stem: string): string[] => REACH_EXTENSIONS.flatMap((extension) => REACH_PLATFORM_SUFFIXES.map((suffix) => `${stem}${suffix}${extension}`)).filter((file) => files.has(file))
  const direct = withExtension(base)
  return direct.length > 0 ? direct : withExtension(`${base}/index`)
}

/** The app's import graph, from `root`: relative imports and those through an alias (tsconfig's `paths`, else the build config's `@/` for the app root); packages are left out. */
export function buildImportGraph(root: string, options: { importAlias: string | null; skipAtRoot: readonly string[] }): ImportGraph {
  const list = appFiles(root, new Set(options.skipAtRoot))
  const files = new Set(list)
  const aliases = importAliases(root, options.importAlias)
  const imports = new Map<string, string[]>()
  for (const file of list) {
    if (!REACH_SOURCE.test(file)) continue
    let text: string
    try {
      text = readFileSync(path.join(root, file), 'utf8')
    } catch {
      continue
    }
    const targets = new Set<string>()
    for (const specifier of importSpecifiers(text)) {
      const alias = aliases.find((entry) => specifier.startsWith(entry.prefix))
      const bases = specifier.startsWith('.')
        ? [path.posix.join(path.posix.dirname(file), specifier)]
        : alias === undefined
          ? []
          : alias.dirs.map((dir) => path.posix.join(dir, specifier.slice(alias.prefix.length)))
      for (const base of bases.map((entry) => path.posix.normalize(entry))) {
        if (base.startsWith('..')) continue
        for (const target of candidatesOf(base, files)) if (target !== file) targets.add(target)
      }
    }
    imports.set(file, [...targets].sort(byCodePoint))
  }
  return { files, imports }
}

/** The changed files and every file that imports one of them, directly or not. */
export function dependentsOf(graph: ImportGraph, changed: readonly string[]): Set<string> {
  const importers = new Map<string, string[]>()
  for (const [file, targets] of graph.imports) for (const target of targets) importers.set(target, [...(importers.get(target) ?? []), file])
  const reached = new Set(changed)
  const queue = [...changed]
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    for (const importer of importers.get(next) ?? []) {
      if (reached.has(importer)) continue
      reached.add(importer)
      queue.push(importer)
    }
  }
  return reached
}

/** What the selection reads of a catalog: where each state's story or page lives. */
export type ReachCatalog = {
  components: { variants: { storyId: string; storyFile: string }[] }[]
  screens: { screens: { file: string; variants: { storyId: string; storyFile: string; mappedBy: string }[] }[] }
  unmatchedStories: { storyId: string; storyFile: string }[]
}

export type SelectedState = {
  id: string
  /** The platforms it was captured on, in the board's order. */
  platforms: Platform[]
  /** The changed files it reaches, sorted. */
  via: string[]
}

export type RecaptureSelection = {
  states: SelectedState[]
  /** Changed files no state reaches. */
  unreached: string[]
  /** States of the capture the catalog ties to no file: never selected. */
  unmapped: string[]
}

/** A web page's layouts and templates, from its folder up to the routes folder. */
const layoutsAbove = (page: string, routesDir: string, files: ReadonlySet<string>): string[] => {
  const found: string[] = []
  for (let dir = path.posix.dirname(page); ; dir = path.posix.dirname(dir)) {
    for (const name of ['layout', 'template']) for (const extension of REACH_EXTENSIONS) if (files.has(`${dir}/${name}${extension}`)) found.push(`${dir}/${name}${extension}`)
    if (dir === routesDir || dir === '.' || !dir.startsWith(routesDir)) break
  }
  return found
}

/** The states of the capture whose imports reach the changed files (paths relative to the app root). */
export function recaptureSelection(input: { root: string; layout: SigmaBuildConfig; catalog: ReachCatalog; manifest: { stories: { id: string; platform: Platform }[] }; changed: readonly string[] }): RecaptureSelection {
  const { root, layout, catalog, manifest } = input
  const changed = [...new Set(input.changed)].sort(byCodePoint)
  const graph = buildImportGraph(root, { importAlias: layout.importAlias === '' ? null : layout.importAlias, skipAtRoot: layout.skipAtRoot })
  const routesDir = path.posix.normalize(layout.routes.dir)
  const previews = [...graph.files].filter((file) => path.posix.dirname(file) === path.posix.normalize(layout.stories.dir) && /^preview\.[cm]?[jt]sx?$/.test(path.posix.basename(file)))
  const entries = new Map<string, Set<string>>()
  const add = (id: string, files: string[]): void => {
    entries.set(id, new Set([...(entries.get(id) ?? []), ...files]))
  }
  for (const component of catalog.components) for (const variant of component.variants) add(variant.storyId, [variant.storyFile, ...previews])
  for (const story of catalog.unmatchedStories) add(story.storyId, [story.storyFile, ...previews])
  for (const screen of catalog.screens.screens)
    for (const variant of screen.variants) add(variant.storyId, variant.mappedBy === 'route' ? [screen.file, ...layoutsAbove(screen.file, routesDir, graph.files)] : [variant.storyFile, ...previews])
  const tokenFiles = new Set([layout.tokens.tailwindConfig, ...(layout.tokens.themeCss ?? [])].filter((file): file is string => typeof file === 'string').map((file) => path.posix.normalize(file)))
  const everywhere = changed.filter((file) => tokenFiles.has(file))
  // Per changed file, every file that reaches it.
  const reachedBy = new Map(changed.map((file) => [file, dependentsOf(graph, [file])]))

  const platformsOf = new Map<string, Platform[]>()
  for (const story of manifest.stories) platformsOf.set(story.id, [...(platformsOf.get(story.id) ?? []), story.platform])
  const states: SelectedState[] = []
  const unmapped: string[] = []
  const reaching = new Set<string>()
  for (const [id, platforms] of [...platformsOf].sort(([a], [b]) => byCodePoint(a, b))) {
    const own = entries.get(id)
    if (own === undefined) {
      unmapped.push(id)
      continue
    }
    const via = changed.filter((file) => everywhere.includes(file) || [...own].some((entry) => reachedBy.get(file)?.has(entry)))
    if (via.length === 0) continue
    via.forEach((file) => reaching.add(file))
    states.push({ id, platforms: PLATFORMS.filter((platform) => platforms.includes(platform)), via })
  }
  return { states, unreached: changed.filter((file) => !reaching.has(file)), unmapped }
}

// ── what reaches no state yet may change what renders ──
//
// The import graph sees only what a source file imports by a literal path. A changed file it ties to
// no state may still change what renders: a dependency (package.json, a lockfile), the bundler's or
// the compiler's config, a stylesheet another one `@import`s, a JSON a computed `import()` loads,
// an image, a story file whose state is not captured yet. So only what is clearly not UI is left out:
//   • docs: `*.md`, `*.markdown`, `*.txt`, `*.rst`, `*.adoc`, LICENSE, CHANGELOG, AUTHORS,
//     CODEOWNERS, and anything under a `docs/` folder (not `*.mdx`: a docs page can render);
//   • tests: `*.test.*`, `*.spec.*`, `*.snap`, and anything under `__tests__/`, `__mocks__/`,
//     `__snapshots__/`, `e2e/`, `test/` or `tests/`;
//   • repository meta: anything under `.github/`, `.husky/`, `.vscode/` or `.idea/`, and git's,
//     the editor's, Node's version, Prettier's and ESLint's own files.
// Every other unreached file may change what renders.

const NOT_UI_DIRS = new Set(['docs', '__tests__', '__mocks__', '__snapshots__', 'e2e', 'test', 'tests', '.github', '.husky', '.vscode', '.idea'])
const NOT_UI_FILES = [
  /\.(?:md|markdown|txt|rst|adoc)$/i,
  /^(?:LICENSE|LICENCE|CHANGELOG|AUTHORS|CODEOWNERS)(?:\.[\w-]+)?$/i,
  /\.(?:test|spec)\.[cm]?[jt]sx?$/,
  /\.snap$/,
  /^\.(?:gitignore|gitattributes|gitmodules|editorconfig|nvmrc|node-version|prettierignore|eslintignore)$/,
  /^\.prettierrc(?:\.[\w]+)?$/,
  /^prettier\.config\.[cm]?[jt]s$/,
  /^\.eslintrc(?:\.[\w]+)?$/,
  /^eslint\.config\.[cm]?[jt]s$/,
]

/** Whether a changed file (relative to the app root) is clearly not UI: see above. */
const clearlyNotUi = (file: string): boolean => {
  const parts = file.split('/')
  const name = parts[parts.length - 1] ?? ''
  return parts.slice(0, -1).some((dir) => NOT_UI_DIRS.has(dir)) || NOT_UI_FILES.some((pattern) => pattern.test(name))
}

/** Of the changed files no state reaches, those that may still change what renders (all but docs, tests and repository meta), in their order. */
export const renderingUnreached = (unreached: readonly string[]): string[] => unreached.filter((file) => !clearlyNotUi(file))

/** A few of `files` for a message: the first three, then how many more. */
export const someFiles = (files: readonly string[]): string => `${files.slice(0, 3).join(', ')}${files.length > 3 ? `, and ${files.length - 3} more` : ''}`

/** A regular expression matching exactly these ids, for a capture's `--only`. */
export const onlyPattern = (ids: readonly string[]): string => `^(?:${ids.map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`
