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
//  comment still counts, which only ever captures more, never less. A change is read against the
//  code before it too (`before`, the text then of each changed file that existed): a file it
//  removes stays in the graph with that text, so what imported it still reaches it, and so do the
//  files removed with it; a file it edits also imports what it imported then, so a file it stopped
//  importing (renamed away, say) is still reached through it. Any state that rendered a file before
//  the change, or renders it after, is selected.
//
//  Given the states the changed code declares (`current`), a reached state it no longer declares is
//  gone (the PR's board drops it), and a reached one that neither the capture nor the catalog knew
//  is new (captured on the platforms given).

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { SigmaBuildConfig } from './config.ts'
import { PLATFORMS, byCodePoint, type Platform } from './types.ts'

/** Every file of the app and, for each source file, the app files it imports (sorted). `resolve`: the app files an import of `specifier` in `file` may load. */
export type ImportGraph = { files: Set<string>; imports: Map<string, string[]>; resolve: (file: string, specifier: string) => string[] }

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

/**
 * The app's import graph, from `root`: relative imports and those through an alias (tsconfig's
 * `paths`, else the build config's `@/` for the app root); packages are left out. `before` holds a
 * change's files that existed before it, with their text then: one the change removed stays in the
 * graph with that text, and one it kept imports what that text imported as well as what it imports now.
 */
export function buildImportGraph(root: string, options: { importAlias: string | null; skipAtRoot: readonly string[]; before?: ReadonlyMap<string, string> }): ImportGraph {
  const before = options.before ?? new Map<string, string>()
  const onDisk = new Set(appFiles(root, new Set(options.skipAtRoot)))
  const files = new Set([...onDisk, ...before.keys()])
  const list = [...files].sort(byCodePoint)
  const aliases = importAliases(root, options.importAlias)
  const resolve = (file: string, specifier: string): string[] => {
    const alias = aliases.find((entry) => specifier.startsWith(entry.prefix))
    const bases = specifier.startsWith('.')
      ? [path.posix.join(path.posix.dirname(file), specifier)]
      : alias === undefined
        ? []
        : alias.dirs.map((dir) => path.posix.join(dir, specifier.slice(alias.prefix.length)))
    return bases.map((entry) => path.posix.normalize(entry)).flatMap((base) => (base.startsWith('..') ? [] : candidatesOf(base, files)))
  }
  const imports = new Map<string, string[]>()
  for (const file of list) {
    if (!REACH_SOURCE.test(file)) continue
    const texts: string[] = []
    if (onDisk.has(file)) {
      try {
        texts.push(readFileSync(path.join(root, file), 'utf8'))
      } catch {
        // unreadable now: only its text from before, if any, counts
      }
    }
    const then = before.get(file)
    if (then !== undefined) texts.push(then)
    if (texts.length === 0) continue
    const targets = new Set<string>()
    for (const specifier of texts.flatMap(importSpecifiers)) for (const target of resolve(file, specifier)) if (target !== file) targets.add(target)
    imports.set(file, [...targets].sort(byCodePoint))
  }
  return { files, imports, resolve }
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
  /** The platforms it was captured on, in the board's order; a new state's, those given. */
  platforms: Platform[]
  /** The changed files it reaches, sorted. */
  via: string[]
  /** With `showing`: those of `via` whose change its code shows (reach-names.ts), sorted. Absent otherwise. */
  shows?: string[]
  /** There only on a new state: one the changed code declares that neither the capture nor the catalog knew. */
  added?: true
}

/** A state the changed code declares: a story (reached through its stories file and Storybook's preview), or a route's (through its route file and the layouts above it). */
export type DeclaredState = { id: string; file: string; kind: 'story' | 'route' }

export type RecaptureSelection = {
  /** The states to capture again, and the new ones, by id. */
  states: SelectedState[]
  /** The captured states the change reaches that the changed code no longer declares: dropped, never captured. Empty when the declared states were not given. */
  gone: SelectedState[]
  /** Changed files no state reaches. */
  unreached: string[]
  /** States of the capture the catalog ties to no file: never selected. */
  unmapped: string[]
  /**
   * States the catalog knew that the capture holds none of, and that the change reaches (still
   * declared, when the declared states are given): neither captured again nor new, the capture
   * having left them out (spec D12).
   */
  uncaptured: { id: string; via: string[] }[]
  /**
   * Reached on a platform the selection does not capture again (a preview's other platform, the
   * states past its cap, or a recapture narrowed to one platform): kept at their old code version,
   * so off the new board until a whole capture or the gate takes them. Absent when there are none.
   */
  stale?: SelectedState[]
  /** With `showing`: the states the change reaches through a file and that show none of what changed there: not captured again. Absent otherwise. */
  unseen?: string[]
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

/**
 * The states of the capture whose imports reach the changed files (paths relative to the app root).
 * `before`: the changed files that existed before the change, with their text then (buildImportGraph). `current`: the states
 * the changed code declares, and the platforms a new one is captured on; given, a reached state it
 * no longer declares is gone, and a reached one that neither the capture nor the catalog knew is new.
 * `showing`: for each changed file, the files whose code shows its change (reach-names.ts): a captured
 * state none of whose files is one is `unseen`, and left out.
 */
export function recaptureSelection(input: {
  root: string
  layout: SigmaBuildConfig
  catalog: ReachCatalog
  manifest: { stories: { id: string; platform: Platform }[] }
  changed: readonly string[]
  before?: ReadonlyMap<string, string>
  /** The app's import graph, read with the same `before`, when the caller holds it. */
  graph?: ImportGraph
  current?: { declared: readonly DeclaredState[]; platforms: readonly Platform[] }
  showing?: (graph: ImportGraph) => ReadonlyMap<string, ReadonlySet<string>>
}): RecaptureSelection {
  const { root, layout, catalog, manifest, current } = input
  const changed = [...new Set(input.changed)].sort(byCodePoint)
  const graph = input.graph ?? buildImportGraph(root, { importAlias: layout.importAlias === '' ? null : layout.importAlias, skipAtRoot: layout.skipAtRoot, ...(input.before === undefined ? {} : { before: input.before }) })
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
  // What the catalog knew before the change: a declared state outside it, and outside the capture, is new.
  const known = new Set(entries.keys())
  const declared = new Set<string>()
  for (const state of current?.declared ?? []) {
    declared.add(state.id)
    add(state.id, state.kind === 'route' ? [state.file, ...layoutsAbove(state.file, routesDir, graph.files)] : [state.file, ...previews])
  }
  const tokenFiles = new Set([layout.tokens.tailwindConfig, ...(layout.tokens.themeCss ?? [])].filter((file): file is string => typeof file === 'string').map((file) => path.posix.normalize(file)))
  const everywhere = changed.filter((file) => tokenFiles.has(file))
  // Per changed file, every file that reaches it.
  const reachedBy = new Map(changed.map((file) => [file, dependentsOf(graph, [file])]))
  const viaOf = (own: ReadonlySet<string>): string[] => changed.filter((file) => everywhere.includes(file) || [...own].some((entry) => reachedBy.get(file)?.has(entry)))

  const platformsOf = new Map<string, Platform[]>()
  for (const story of manifest.stories) platformsOf.set(story.id, [...(platformsOf.get(story.id) ?? []), story.platform])
  for (const id of declared) if (!platformsOf.has(id) && !known.has(id)) platformsOf.set(id, [...(current?.platforms ?? [])])
  const states: SelectedState[] = []
  const gone: SelectedState[] = []
  const unmapped: string[] = []
  const unseen: string[] = []
  const showing = input.showing?.(graph)
  const shownOf = (own: ReadonlySet<string>, via: readonly string[]): string[] => via.filter((file) => everywhere.includes(file) || [...own].some((entry) => showing?.get(file)?.has(entry) === true))
  const reaching = new Set<string>()
  for (const [id, platforms] of [...platformsOf].sort(([a], [b]) => byCodePoint(a, b))) {
    const own = entries.get(id)
    if (own === undefined) {
      unmapped.push(id)
      continue
    }
    const via = viaOf(own)
    if (via.length === 0) continue
    via.forEach((file) => reaching.add(file))
    const shows = showing === undefined ? null : shownOf(own, via)
    const state: SelectedState = { id, platforms: PLATFORMS.filter((platform) => platforms.includes(platform)), via, ...(shows === null ? {} : { shows }) }
    if (current !== undefined && !declared.has(id)) gone.push(state)
    else if (!manifest.stories.some((story) => story.id === id)) states.push({ ...state, added: true })
    else if (shows === null || shows.length > 0) states.push(state)
    else unseen.push(id)
  }
  // A state the catalog knew and the capture holds none of: reached, it is neither captured again nor new.
  const uncaptured: { id: string; via: string[] }[] = []
  for (const id of [...known].sort(byCodePoint)) {
    if (platformsOf.has(id)) continue
    const via = viaOf(entries.get(id) ?? new Set())
    via.forEach((file) => reaching.add(file))
    const own = entries.get(id) ?? new Set<string>()
    if (via.length > 0 && (current === undefined || declared.has(id)) && (showing === undefined || shownOf(own, via).length > 0)) uncaptured.push({ id, via })
  }
  return { states, gone, unreached: changed.filter((file) => !reaching.has(file)), unmapped, uncaptured, ...(showing === undefined ? {} : { unseen }) }
}

// ── a selection on one platform ──

/**
 * The selection on one platform alone: each state keeps that platform, a state without it is
 * dropped, and what was reached on the other platforms is stale (kept off the new board).
 */
export function narrowToPlatform(selection: RecaptureSelection, platform: Platform): RecaptureSelection {
  const states = selection.states.filter((state) => state.platforms.includes(platform)).map((state) => ({ ...state, platforms: [platform] }))
  const stale = [
    ...(selection.stale ?? []),
    ...selection.states.flatMap((state) => {
      const others = state.platforms.filter((other) => other !== platform)
      return others.length === 0 ? [] : [{ id: state.id, platforms: others, via: state.via }]
    }),
  ].sort((a, b) => byCodePoint(a.id, b.id))
  return { ...selection, states, ...(stale.length === 0 ? {} : { stale }) }
}

// ── the preview: what a change shows first, capped, on one platform (spec D12) ──
//
// A recapture takes every state a change reaches, on every platform: for a shared component, much
// of the app. A preview takes what shows the change best, in this order, up to a cap:
//   1. the changed components' own stories (the catalog's `components[].variants`);
//   2. for each screen that renders one of them (the catalog's `screens[].components`, through
//      composition and barrels, by symbol), its first state;
//   3. the states a design names;
//   4. file reach (above), by id, for each changed file the catalog does not place: a hook, a util,
//      a stories file, a token file; and for a component it places but shows nowhere.
// The rest is left, listed with why: the gate captures it before merge. One platform only.

/** What the preview reads of a catalog, beyond what the selection reads: each component's file, each screen's components. */
export type PreviewCatalog = {
  components: { id: string; file: string; variants: { storyId: string; storyFile: string }[] }[]
  screens: { screens: { file: string; components: string[]; variants: { storyId: string; storyFile: string; mappedBy: string }[] }[] }
  unmatchedStories: { storyId: string; storyFile: string }[]
}

/** Why a preview takes a state: its order too. */
export type PreviewWhy = 'own story' | 'screen' | 'named' | 'file reach'

export type PreviewState = SelectedState & { why: PreviewWhy }

/** A state the preview reached and left out: past the cap, or named and unknown to the catalog. */
export type LeftState = { id: string; platforms: Platform[]; via: string[]; why: PreviewWhy | 'not in the catalog' }

export type PreviewSelection = RecaptureSelection & { states: PreviewState[]; left: LeftState[] }

/**
 * The preview of a change on `platform`: at most `max` states, in the order above. `named`: the
 * states a design names, taken whatever the cap, since each drawing is compared with its state. `catalogCurrent`: false when the catalog could not be rebuilt from the
 * code, so it may not place the changed files: every one then goes through file reach.
 */
export function previewSelection(input: {
  root: string
  layout: SigmaBuildConfig
  catalog: PreviewCatalog
  manifest: { stories: { id: string; platform: Platform }[] }
  changed: readonly string[]
  platform: Platform
  max: number
  named: readonly string[]
  catalogCurrent: boolean
  before?: ReadonlyMap<string, string>
}): PreviewSelection {
  const { catalog, manifest, platform } = input
  const changed = [...new Set(input.changed)].sort(byCodePoint)
  const candidates: { id: string; via: string[]; why: PreviewWhy }[] = []
  const take = (id: string, via: readonly string[], why: PreviewWhy): void => {
    const found = candidates.find((candidate) => candidate.id === id)
    if (found === undefined) candidates.push({ id, via: [...via], why })
    else found.via = [...new Set([...found.via, ...via])].sort(byCodePoint)
  }
  const placed = input.catalogCurrent ? catalog.components.filter((component) => changed.includes(component.file)) : []
  const placedFiles = new Set(placed.map((component) => component.file))
  // 1. Their own stories.
  for (const component of placed) for (const variant of component.variants) take(variant.storyId, [component.file], 'own story')
  // 2. The first state of each screen that renders one.
  for (const screen of catalog.screens.screens) {
    const via = [...new Set(placed.filter((component) => screen.components.includes(component.id)).map((component) => component.file))].sort(byCodePoint)
    const first = screen.variants[0]
    if (via.length > 0 && first !== undefined) take(first.storyId, via, 'screen')
  }
  // 3. What a design names.
  const known = new Set([...catalog.components.flatMap((component) => component.variants.map((variant) => variant.storyId)), ...catalog.screens.screens.flatMap((screen) => screen.variants.map((variant) => variant.storyId)), ...catalog.unmatchedStories.map((story) => story.storyId)])
  const unknown = input.named.filter((id) => !known.has(id))
  for (const id of input.named) if (known.has(id)) take(id, [], 'named')
  // 4. File reach for what the catalog does not place, or places and shows nowhere. File reach of
  // every changed file is read once: it also says what the preview reached and leaves stale.
  const shown = new Set(candidates.flatMap((candidate) => candidate.via))
  const byFile = changed.filter((file) => !placedFiles.has(file) || !shown.has(file))
  const reached = recaptureSelection({ root: input.root, layout: input.layout, catalog, manifest, changed, ...(input.before === undefined ? {} : { before: input.before }) })
  const reachedStates = [...reached.states.map(({ id, via }) => ({ id, via })), ...reached.uncaptured].sort((a, b) => byCodePoint(a.id, b.id))
  for (const state of reachedStates) {
    const via = state.via.filter((file) => byFile.includes(file))
    if (via.length > 0) take(state.id, via, 'file reach')
  }
  const onPlatform = (id: string): boolean => manifest.stories.some((story) => story.id === id && story.platform === platform)
  const asked = new Set(input.named)
  const past = candidates.filter((candidate, at) => at >= input.max && !asked.has(candidate.id))
  const taken = candidates.filter((candidate) => !past.includes(candidate))
  const states: PreviewState[] = taken.map((candidate) => ({ id: candidate.id, platforms: [platform], via: candidate.via, why: candidate.why, ...(onPlatform(candidate.id) ? {} : { added: true as const }) }))
  const left: LeftState[] = [...past.map((candidate) => ({ id: candidate.id, platforms: [platform], via: candidate.via, why: candidate.why })), ...unknown.map((id): LeftState => ({ id, platforms: [platform], via: [], why: 'not in the catalog' }))]
  // Reached and not captured again, on each platform it was captured on: kept off the new board.
  const staleVia = new Map<string, Set<string>>()
  for (const state of [...reachedStates, ...past]) staleVia.set(state.id, new Set([...(staleVia.get(state.id) ?? []), ...state.via]))
  const stale = [...staleVia]
    .flatMap(([id, via]): SelectedState[] => {
      const isTaken = taken.some((candidate) => candidate.id === id)
      const platforms = PLATFORMS.filter((other) => manifest.stories.some((story) => story.id === id && story.platform === other) && !(isTaken && other === platform))
      return platforms.length === 0 ? [] : [{ id, platforms, via: [...via].sort(byCodePoint) }]
    })
    .sort((a, b) => byCodePoint(a.id, b.id))
  const reaching = new Set(candidates.flatMap((candidate) => candidate.via))
  return { states, left, stale, gone: [], unreached: changed.filter((file) => !reaching.has(file)), unmapped: [], uncaptured: [] }
}

// ── what reaches no state yet may change what renders ──
//
// The import graph sees only what a source file imports by a literal path. A changed file it ties to
// no state may still change what renders: a dependency (package.json, a lockfile, a patch), the
// bundler's or the compiler's config, a stylesheet another one `@import`s, a JSON a computed
// `import()` loads, an image. So only what is clearly not UI is left out:
//   • docs: `*.md`, `*.markdown`, `*.txt`, `*.rst`, `*.adoc`, LICENSE, CHANGELOG, AUTHORS,
//     CODEOWNERS, and anything under a `docs/` folder (not `*.mdx`: a docs page can render);
//   • tests and their tools: `*.test.*`, `*.spec.*`, `*.snap`, anything under `__tests__/`,
//     `__mocks__/`, `__snapshots__/`, `e2e/`, `test/`, `tests/`, `test-utils/` or `.maestro/`, and
//     Jest's, Vitest's and Playwright's config and setup files;
//   • repository meta: anything under `.github/`, `.husky/`, `.vscode/`, `.idea/`, `.claude/` or
//     `.cursor/`, and git's, the editor's, Node's version, Prettier's, ESLint's and the security
//     scanners' (OSV-Scanner, Gitleaks) own files.
// Every other unreached file may change what renders.

const NOT_UI_DIRS = new Set(['docs', '__tests__', '__mocks__', '__snapshots__', 'e2e', 'test', 'tests', 'test-utils', '.maestro', '.github', '.husky', '.vscode', '.idea', '.claude', '.cursor'])
const NOT_UI_FILES = [
  /\.(?:md|markdown|txt|rst|adoc)$/i,
  /^(?:LICENSE|LICENCE|CHANGELOG|AUTHORS|CODEOWNERS)(?:\.[\w-]+)?$/i,
  /\.(?:test|spec)\.[cm]?[jt]sx?$/,
  /\.snap$/,
  /^\.(?:gitignore|gitattributes|gitmodules|editorconfig|nvmrc|node-version|prettierignore|eslintignore|gitleaks\.toml|gitleaksignore)$/,
  /^\.prettierrc(?:\.[\w]+)?$/,
  /^prettier\.config\.[cm]?[jt]s$/,
  /^\.eslintrc(?:\.[\w]+)?$/,
  /^eslint(?:\.[\w-]+)?\.config\.[cm]?[jt]s$/,
  /^(?:jest|vitest)\.(?:config|setup|env)\.[cm]?[jt]s$/,
  /^playwright\.config\.[cm]?[jt]s$/,
  /^osv-scanner\.toml$/,
]

/** Whether a changed file (relative to the app root) is clearly not UI: see above. */
const clearlyNotUi = (file: string): boolean => {
  const parts = file.split('/')
  const name = parts[parts.length - 1] ?? ''
  return parts.slice(0, -1).some((dir) => NOT_UI_DIRS.has(dir)) || NOT_UI_FILES.some((pattern) => pattern.test(name))
}

/** Of the changed files no state reaches, those that may still change what renders (all but docs, tests and their tools, and repository meta), in their order. */
export const renderingUnreached = (unreached: readonly string[]): string[] => unreached.filter((file) => !clearlyNotUi(file))

/** A few of `files` for a message: the first three, then how many more. */
export const someFiles = (files: readonly string[]): string => `${files.slice(0, 3).join(', ')}${files.length > 3 ? `, and ${files.length - 3} more` : ''}`

/** A regular expression matching exactly these ids, for a capture's `--only`. */
export const onlyPattern = (ids: readonly string[]): string => `^(?:${ids.map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`

/** Whether a `--only` pattern names its ids one by one, as `onlyPattern` writes it: `^(?:a|b)$`, with no wildcard in it. */
export const namesEachId = (pattern: string): boolean => {
  const ids = /^\^\(\?:(.+)\)\$$/.exec(pattern)?.[1]
  return ids !== undefined && !/[.*+?^${}()[\]\\]/.test(ids.replace(/\\[.*+?^${}()|[\]\\]/g, ''))
}
