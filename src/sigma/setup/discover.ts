// ════════════════════════════════════════════════════════════════════════════
//  sigma · setup · discover: what each app of a hub is, read from its files
// ════════════════════════════════════════════════════════════════════════════
//
//  Discovery reads and never writes. The hub's repos come from its grimoire.config.json (read the
//  way every checkout reads it, through scripts/project-config.mjs); the hub itself is an app too
//  when its own package.json says so. Each app is read from its files alone: package.json for its
//  kind, `.storybook/main.*` for its stories, the router's folder for its routes, the source files
//  for the env vars and clients its data comes through and for the libraries of creative
//  development. Nothing is run, nothing is booted: the devices are listed by the caller.

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { plural } from '../compare.ts'
import { byCodePoint } from '../types.ts'
import type {
  AppKind,
  CreativeCandidate,
  DataSource,
  DeviceInventory,
  DiscoveredApp,
  DiscoveredDevices,
  DiscoveredNative,
  DiscoveredRoutes,
  DiscoveredStorybook,
  DiscoveredTokens,
  SigmaDiscovery,
  SigmaHook,
  SimulatorEntry,
} from './types.ts'

/** grimoire's checkout: this built file is tools/sigma/sigma.mjs. */
export const GRIMOIRE_ROOT = fileURLToPath(new URL('../..', import.meta.url))

/** The hub's grimoire.config.json as every checkout sees it (a linked worktree reads through to its main checkout's). */
export function readHubConfig(hub: string): Record<string, unknown> {
  const out = execFileSync(process.execPath, [path.join(GRIMOIRE_ROOT, 'scripts', 'project-config.mjs'), '--root', hub], { encoding: 'utf8' })
  const value: unknown = JSON.parse(out)
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/** The repos a hub config lists: those with a string name and path. */
const hubRepos = (config: Record<string, unknown>): { name: string; path: string }[] =>
  (Array.isArray(config['repos']) ? (config['repos'] as unknown[]) : []).flatMap((entry) => {
    const repo = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>
    return typeof repo['name'] === 'string' && typeof repo['path'] === 'string' ? [{ name: repo['name'], path: repo['path'] }] : []
  })

// ── files ──

/** Folders never read, at any depth: installs, builds, native build output, version control. */
const NEVER_READ = new Set(['node_modules', '.git', '.next', '.expo', '.turbo', '.vercel', 'dist', 'build', 'coverage', 'Pods', 'target', 'DerivedData', '.worktrees', '.grimoire'])
/** Folders at the app root that are native projects: never JavaScript worth reading. */
const NATIVE_AT_ROOT = new Set(['ios', 'android'])
/** Folders at the app root that hold the project's tooling, not the app. */
const TOOLING_AT_ROOT = new Set(['scripts', 'tools', 'bin', 'docs'])
const SOURCE_FILE = /\.(tsx?|jsx?|mjs|cjs)$/
const isTestSource = (file: string): boolean => /\.(test|spec)\.[cm]?[jt]sx?$/.test(file) || /(^|\/)__[a-z-]+__\//.test(file) || /(^|\/)e2e\//.test(file)

/** Every file under `root`, `/`-separated and relative to it, sorted; the folders above and those `skip` names (relative to `root`) left out. */
function filesOf(root: string, skip: ReadonlySet<string>): string[] {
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
        if (!NEVER_READ.has(entry.name) && !skip.has(rel) && !(dir === '' && NATIVE_AT_ROOT.has(entry.name))) visit(rel)
      } else if (entry.isFile()) found.push(rel)
    }
  }
  visit('')
  return found.sort()
}

const isDir = (file: string): boolean => {
  try {
    return statSync(file).isDirectory()
  } catch {
    return false
  }
}

const readText = (file: string): string | null => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

/** JSON with comments and trailing commas, as tsconfig allows; null when it still does not parse. */
function parseLooseJson(text: string): unknown {
  const stripped = text.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_match, quoted: string | undefined) => quoted ?? '').replace(/,(\s*[}\]])/g, '$1')
  try {
    return JSON.parse(stripped)
  } catch {
    return null
  }
}

const sortedUnique = (items: Iterable<string>): string[] => [...new Set(items)].sort()

// ── package.json ──

type PackageJson = { name: string | null; deps: Set<string> }

function readPackageJson(root: string): PackageJson | null {
  const text = readText(path.join(root, 'package.json'))
  if (text === null) return null
  const value = parseLooseJson(text)
  const record = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const deps = new Set<string>()
  for (const key of ['dependencies', 'devDependencies', 'peerDependencies']) {
    const block = record[key]
    if (typeof block === 'object' && block !== null) for (const name of Object.keys(block)) deps.add(name)
  }
  return { name: typeof record['name'] === 'string' ? record['name'] : null, deps }
}

/** Expo or React Native is a React Native target; Next and Vite are web targets. */
export const appKindOf = (deps: ReadonlySet<string>): AppKind =>
  deps.has('expo') || deps.has('react-native') ? 'react-native' : deps.has('next') ? 'web-next' : deps.has('vite') ? 'web-vite' : 'none'

// ── source imports and env reads ──

const IMPORT = /\bimport\s+(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?['"]([^'"]+)['"]|\bexport\s+(?:type\s+)?[\w*{}\s,$]+?\s+from\s+['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)|\brequire\(\s*['"]([^'"]+)['"]\s*\)/g
const ENV_READ = /\bprocess\.env\.([A-Z][A-Z0-9_]*)|\bprocess\.env\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]|\bimport\.meta\.env\.([A-Z][A-Z0-9_]*)/g

type SourceFile = { file: string; text: string; imports: string[]; env: string[] }

const importsIn = (text: string): string[] => [...text.matchAll(IMPORT)].map((match) => match[1] ?? match[2] ?? match[3] ?? match[4] ?? '').filter((spec) => spec !== '')
const envReadsIn = (text: string): string[] => sortedUnique([...text.matchAll(ENV_READ)].map((match) => match[1] ?? match[2] ?? match[3] ?? ''))

/** A specifier's package: `@scope/name/sub` → `@scope/name`, `gsap/ScrollTrigger` → `gsap`. */
const packageOf = (spec: string): string => (spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : (spec.split('/')[0] ?? spec))

/** The import alias tsconfig's `paths` maps (`@/*` → `@/`), and the folder it maps to. */
export function aliasOf(root: string): { alias: string; target: string } | null {
  const value = parseLooseJson(readText(path.join(root, 'tsconfig.json')) ?? '')
  const options = (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)['compilerOptions'] : null) as Record<string, unknown> | null | undefined
  const paths = (typeof options === 'object' && options !== null ? options['paths'] : null) as Record<string, unknown> | null | undefined
  if (typeof paths !== 'object' || paths === null) return null
  for (const [key, targets] of Object.entries(paths)) {
    const first = Array.isArray(targets) ? targets[0] : undefined
    if (key.endsWith('/*') && typeof first === 'string' && first.endsWith('/*')) {
      return { alias: key.slice(0, -1), target: path.posix.normalize(first.slice(0, -2)).replace(/^\.$/, '') }
    }
  }
  return null
}

const RESOLVE_SUFFIXES = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '/index.ts', '/index.tsx', '/index.js', '/index.jsx']

/** The app file a specifier names, when it is relative or through the alias; null for a package. */
function resolveLocal(from: string, spec: string, alias: { alias: string; target: string } | null, known: ReadonlySet<string>): string | null {
  let base: string
  if (spec.startsWith('.')) base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec))
  else if (alias !== null && spec.startsWith(alias.alias)) base = path.posix.normalize(path.posix.join(alias.target, spec.slice(alias.alias.length)))
  else return null
  for (const suffix of RESOLVE_SUFFIXES) if (known.has(`${base}${suffix}`)) return `${base}${suffix}`
  return null
}

// ── Storybook ──

function storybookOf(root: string, files: readonly string[], kind: AppKind, sources: readonly SourceFile[], resolveFrom: (from: string, spec: string) => string | null): DiscoveredStorybook | null {
  const main = files.find((file) => /^\.storybook\/main\.[cm]?[jt]sx?$/.test(file))
  if (main === undefined) return null
  const text = readText(path.join(root, main)) ?? ''
  const list = /\bstories\s*:\s*\[([\s\S]*?)\]/.exec(text)?.[1] ?? ''
  const stories = [...list.matchAll(/['"`]([^'"`]+)['"`]/g)].map((match) => match[1] ?? '')
  const firstGlob = stories[0] ?? ''
  const fixedPart = firstGlob.slice(0, firstGlob.search(/[*?{[(]/) === -1 ? firstGlob.length : firstGlob.search(/[*?{[(]/))
  const storiesDir = path.posix.normalize(path.posix.join('.storybook', fixedPart.slice(0, fixedPart.lastIndexOf('/') + 1) || '.')).replace(/\/$/, '')
  const preview = files.find((file) => /^\.storybook\/preview\.[cm]?[jt]sx?$/.test(file)) ?? null
  return {
    configDir: '.storybook',
    main,
    stories,
    storiesDir,
    preview,
    sigmaHook: kind === 'react-native' ? sigmaHookOf(preview, sources, resolveFrom) : null,
  }
}

// ── Sigma's hook (tools/sigma/app/CONTRACT.md) ──

const RUNTIME_SPEC = '@grimoire/sigma-runtime'
const RUNTIME_REQUIRE = /\brequire\(\s*["']@grimoire\/sigma-runtime["']\s*\)/g
const RUNTIME_IMPORT = /\b(?:import|export)\b[^;]*?\bfrom\s*["']@grimoire\/sigma-runtime["']|\bimport\s*\(?\s*["']@grimoire\/sigma-runtime["']/
const HOOK_LINE = 'let sigma = null; try { sigma = require("@grimoire/sigma-runtime"); } catch {}'
const DECORATOR_LINE = '...(sigma ? [sigma.decorator] : [])'

/** Whether `index` of `text` sits inside the braces of a `try` block (strings and comments are not told apart: a hook is two plain lines). */
function insideTry(text: string, index: number): boolean {
  for (const match of text.slice(0, index).matchAll(/\btry\s*\{/g)) {
    let depth = 0
    for (let at = (match.index ?? 0) + match[0].length - 1; at < index; at++) {
      if (text[at] === '{') depth++
      else if (text[at] === '}') depth--
      if (depth === 0) break
    }
    if (depth > 0) return true
  }
  return false
}

/** The names a file's imports bind, each with the specifier it comes from: `import A, { b as c } from 's'`, `import * as n from 's'`, `export { d } from 's'`. */
function importedNames(text: string): { name: string; spec: string }[] {
  const found: { name: string; spec: string }[] = []
  for (const match of text.matchAll(/\b(?:import|export)\s+(?:type\s+)?([\w*{}\s,$]+?)\s+from\s+['"]([^'"]+)['"]/g)) {
    const clause = match[1] ?? ''
    const spec = match[2] ?? ''
    const named = /\{([^}]*)\}/.exec(clause)?.[1] ?? ''
    for (const part of named.split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim() ?? ''
      if (/^[A-Za-z_$][\w$]*$/.test(name)) found.push({ name, spec })
    }
    const outside = clause.replace(/\{[^}]*\}/, '')
    const star = /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(outside)?.[1]
    if (star !== undefined) found.push({ name: star, spec })
    const plain = /^\s*([A-Za-z_$][\w$]*)\s*(?:,|$)/.exec(outside)?.[1]
    if (plain !== undefined && plain !== 'type') found.push({ name: plain, spec })
  }
  return found
}

/**
 * Sigma's hook (spec D8a): some source file of the app requires `@grimoire/sigma-runtime` inside a
 * `try`, the preview reaches that file (it is the preview, or the preview imports it, directly or
 * through its imports), and the preview adds a decorator from it (`<name>.decorator`, the name bound
 * in the preview to the runtime or imported from a module that reaches the hook). Each missing part
 * is named. Discovery's sources already leave installs, builds and tests out.
 */
function sigmaHookOf(preview: string | null, sources: readonly SourceFile[], resolveFrom: (from: string, spec: string) => string | null): SigmaHook {
  const missing: string[] = []
  const hookFiles: string[] = []
  const unsafe: string[] = []
  for (const source of sources) {
    if (!source.text.includes(RUNTIME_SPEC)) continue
    const requires = [...source.text.matchAll(RUNTIME_REQUIRE)].map((match) => match.index ?? 0)
    if (requires.some((index) => insideTry(source.text, index))) hookFiles.push(source.file)
    if (RUNTIME_IMPORT.test(source.text) || requires.some((index) => !insideTry(source.text, index))) unsafe.push(source.file)
  }
  const byFile = new Map(sources.map((source) => [source.file, source]))
  const reachOf = (start: string): Set<string> => {
    const seen = new Set([start])
    const queue = [start]
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      for (const spec of byFile.get(file)?.imports ?? []) {
        const next = resolveFrom(file, spec)
        if (next !== null && !seen.has(next)) {
          seen.add(next)
          queue.push(next)
        }
      }
    }
    return seen
  }
  const reached = preview === null ? new Set<string>() : reachOf(preview)
  const file = hookFiles.find((candidate) => reached.has(candidate)) ?? hookFiles[0] ?? null
  if (preview === null) missing.push('the app has no .storybook/preview file')
  if (hookFiles.length === 0) missing.push(`no source file requires ${RUNTIME_SPEC} inside a try: \`${HOOK_LINE}\``)
  for (const bad of unsafe) missing.push(`${bad} reaches ${RUNTIME_SPEC} outside a try: every build without Sigma would break`)
  if (preview === null) return { present: false, file, missing }
  if (file !== null && !reached.has(file)) missing.push(`${preview} does not import ${file}, directly or through its imports`)
  // The names in the preview that stand for the runtime.
  const previewText = byFile.get(preview)?.text ?? ''
  const hooks = new Set(hookFiles)
  const runtimeNames = new Set<string>()
  if (hooks.has(preview)) for (const match of previewText.matchAll(/\b(?:let|const|var)\s+([A-Za-z_$][\w$]*)/g)) runtimeNames.add(match[1] ?? '')
  for (const { name, spec } of importedNames(previewText)) {
    const target = resolveFrom(preview, spec)
    if (target !== null && [...reachOf(target)].some((reachedFile) => hooks.has(reachedFile))) runtimeNames.add(name)
  }
  const decorates = [...previewText.matchAll(/\b([A-Za-z_$][\w$]*)\s*\??\.\s*decorator\b/g)].some((match) => runtimeNames.has(match[1] ?? ''))
  if (!decorates) missing.push(`${preview} adds no decorator from Sigma's runtime: \`${DECORATOR_LINE}\` in its decorators`)
  return { present: missing.length === 0, file, missing }
}

// ── routes ──

const isGroupSegment = (segment: string): boolean => /^\(.+\)$/.test(segment)
const dynamicSegmentsOf = (routes: readonly string[]): string[] => sortedUnique(routes.flatMap((route) => route.split('/').filter((segment) => /^\[.+\]$/.test(segment))))

/** The packages that draw a page's paths from code: no file names them. */
const CLIENT_ROUTERS = ['react-router-dom', 'react-router', '@tanstack/react-router', 'wouter']

/** The module an html entry loads (`<script type="module" src="/src/main.tsx">`), from the app root; null when it loads none of the app's. */
function entryModuleOf(html: string, text: string, base: string, known: ReadonlySet<string>): string | null {
  for (const [tag] of text.matchAll(/<script\b[^>]*>/gi)) {
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]
    if (src === undefined || !/\btype\s*=\s*["']module["']/i.test(tag) || /^(?:[a-z]+:)?\/\//i.test(src)) continue
    const file = path.posix.join(src.startsWith('/') ? base : path.posix.dirname(html), src)
    if (SOURCE_FILE.test(file) && known.has(file)) return file
  }
  return null
}

/**
 * A Vite app's pages: its html entries, as its dev server serves them, each drawn by the module it
 * loads. `index.html` is its folder's path, any other its own name. They count from the folder of the
 * first one, Vite's `root`.
 */
function viteRoutesOf(files: readonly string[], read: (file: string) => string): { dir: string; router: 'vite-html'; pages: { file: string; route: string }[] } | null {
  const known = new Set(files)
  const depth = (file: string): number => file.split('/').length
  const html = files.filter((file) => file.endsWith('.html') && file.split('/')[0] !== 'public').sort((a, b) => depth(a) - depth(b) || byCodePoint(a, b))
  const base = html.filter((file) => path.posix.basename(file) === 'index.html').map((file) => path.posix.dirname(file)).find((dir) => entryModuleOf(path.posix.join(dir, 'index.html'), read(path.posix.join(dir, 'index.html')), dir, known) !== null)
  if (base === undefined) return null
  const pages = html.flatMap((file) => {
    const rel = path.posix.relative(base, file)
    const module = rel.startsWith('../') ? null : entryModuleOf(file, read(file), base, known)
    return module === null ? [] : [{ file: module, route: `/${rel.replace(/(^|\/)index\.html$/, '$1')}` }]
  })
  // The folder that holds every entry's module.
  const [first = [], ...others] = pages.map((page) => path.posix.dirname(page.file).split('/'))
  const shared = first.filter((_, index) => others.every((other) => first.slice(0, index + 1).every((segment, at) => other[at] === segment)))
  return { dir: shared.join('/') || '.', router: 'vite-html', pages }
}

/** The router's folder and the route files in it: the screens, without layouts, `+` files, tests and stories. */
function routeFilesOf(files: readonly string[], kind: AppKind, deps: ReadonlySet<string>, read: (file: string) => string): { dir: string; router: DiscoveredRoutes['router']; pages: { file: string; route: string }[] } | null {
  if (kind === 'web-vite') return viteRoutesOf(files, read)
  if (kind === 'react-native' && deps.has('expo-router')) {
    const dir = ['app', 'src/app'].find((candidate) => files.some((file) => file.startsWith(`${candidate}/`)))
    if (dir === undefined) return null
    const pages = files
      .filter((file) => file.startsWith(`${dir}/`) && SOURCE_FILE.test(file) && !isTestSource(file) && !/\.stories\.[jt]sx?$/.test(file))
      .filter((file) => {
        const base = file.split('/').pop() ?? ''
        return !base.startsWith('_layout') && !base.startsWith('+')
      })
      .map((file) => {
        const segments = file.slice(dir.length + 1).replace(SOURCE_FILE, '').split('/').filter((segment) => !isGroupSegment(segment))
        if (segments[segments.length - 1] === 'index') segments.pop()
        return { file, route: `/${segments.join('/')}` }
      })
    return { dir, router: 'expo-router', pages }
  }
  if (kind === 'web-next') {
    const dir = ['src/app', 'app'].find((candidate) => files.some((file) => file.startsWith(`${candidate}/`) && /\/page\.[jt]sx?$/.test(file)))
    if (dir === undefined) return null
    const pages = files
      .filter((file) => file.startsWith(`${dir}/`) && /\/page\.[jt]sx?$/.test(file))
      .flatMap((file) => {
        const segments = file.slice(dir.length + 1).split('/').slice(0, -1)
        if (segments.some((segment) => segment.startsWith('_'))) return []
        const kept = segments.filter((segment) => !isGroupSegment(segment) && !segment.startsWith('@'))
        return [{ file, route: `/${kept.join('/')}` }]
      })
    return { dir, router: 'next-app', pages }
  }
  return null
}

// ── components and tokens ──

const ATOMIC_LEVELS = ['atoms', 'molecules', 'organisms', 'templates']

function componentsOf(root: string): { dir: string; levels: string[] } | null {
  const dir = ['components', 'src/components'].find((candidate) => isDir(path.join(root, candidate)))
  if (dir === undefined) return null
  return { dir, levels: ATOMIC_LEVELS.filter((level) => isDir(path.join(root, dir, level))) }
}

function discoveredTokensOf(root: string, files: readonly string[], deps: ReadonlySet<string>, components: { dir: string } | null, routes: { dir: string; router: string } | null): DiscoveredTokens {
  const atRoot = (pattern: RegExp): string | null => files.find((file) => !file.includes('/') && pattern.test(file)) ?? null
  const textStyles = files
    .filter((file) => components !== null && file.startsWith(`${components.dir}/`) && /(^|\/)(text|typography)\.[jt]sx?$/i.test(file))
    .flatMap((file) => [...(readText(path.join(root, file)) ?? '').matchAll(/^export const (\w*(?:Typography|TextStyles?|TextVariants?))\b/gm)].map((match) => ({ file, export: match[1] ?? '' })))
  const layoutPattern = routes?.router === 'expo-router' ? /\/_layout\.[jt]sx?$/ : /\/layout\.[jt]sx?$/
  const layouts = routes === null ? [] : files.filter((file) => file.startsWith(`${routes.dir}/`) && layoutPattern.test(file)).sort((a, b) => a.split('/').length - b.split('/').length || byCodePoint(a, b))
  const nativewind = deps.has('nativewind')
  return {
    tailwindConfig: atRoot(/^tailwind\.config\.[cm]?[jt]s$/),
    themeCss: files.filter((file) => file.endsWith('.css') && /^\s*@theme\b/m.test(readText(path.join(root, file)) ?? '')),
    textStyles,
    constantsDir: ['constants', 'src/constants'].find((candidate) => isDir(path.join(root, candidate))) ?? null,
    appConfig: atRoot(/^app\.config\.[cm]?[jt]s$/),
    rootLayout: layouts[0] ?? null,
    assetsDir: ['assets', 'public'].find((candidate) => isDir(path.join(root, candidate))) ?? null,
    nativewind,
    rem: nativewind ? 14 : 16,
  }
}

// ── the Expo app's identity ──

function nativeOf(root: string, files: readonly string[], sources: readonly SourceFile[]): DiscoveredNative {
  const configs = ['app.json', ...files.filter((file) => /^app\.config\.[cm]?[jt]s$/.test(file))].map((file) => readText(path.join(root, file)) ?? '').join('\n')
  const field = (key: string): string | null => new RegExp(`["']?\\b${key}["']?\\s*:\\s*["']([^"']+)["']`).exec(configs)?.[1] ?? null
  const metro = files.filter((file) => /^metro\.config\.[cm]?[jt]s$/.test(file)).map((file) => readText(path.join(root, file)) ?? '').join('\n')
  const port = /\bwebsockets\s*:\s*\{[^}]*?\bport\s*:\s*(\d+)/.exec(metro)?.[1]
  return {
    name: field('name'),
    scheme: field('scheme'),
    bundleId: field('bundleIdentifier'),
    storybookEnv: sortedUnique(sources.flatMap((source) => source.env.filter((name) => name.includes('STORYBOOK')))),
    controlPort: port === undefined ? null : Number(port),
  }
}

// ── data sources ──

/** The clients and SDKs whose import marks a data source, and the protocol each speaks. */
const DATA_CLIENTS: { matches: (spec: string) => boolean; kind: DataSource['kind'] }[] = [
  { matches: (spec) => ['graphql-request', 'urql', '@apollo/client'].includes(packageOf(spec)) || packageOf(spec).startsWith('@urql/'), kind: 'graphql' },
  { matches: (spec) => ['next-sanity', '@sanity/client'].includes(packageOf(spec)), kind: 'sanity' },
  { matches: (spec) => packageOf(spec) === 'firebase' || packageOf(spec).startsWith('@react-native-firebase/'), kind: 'firebase' },
  { matches: (spec) => /grpc/i.test(packageOf(spec)) || packageOf(spec).startsWith('@connectrpc/'), kind: 'grpc' },
  { matches: (spec) => ['@tanstack/react-query', 'axios', 'ky', 'swr'].includes(packageOf(spec)), kind: 'http' },
]

/** An SDK configured by a project id rather than a URL: its env vars carry its name. */
const SDK_ENV_KEYWORD: Partial<Record<DataSource['kind'], string>> = { sanity: 'SANITY', firebase: 'FIREBASE' }

/** An env var that looks like an API endpoint; datastores read by the server are not one. */
const isEndpointVar = (name: string): boolean => /_URL$|_URI$|_ENDPOINT$|_API(_|$)|GRAPHQL|GQL/.test(name) && !/REDIS|^KV_|DATABASE|POSTGRES|MYSQL|MONGO/.test(name)
const graphqlVar = (name: string): boolean => /GRAPHQL|GQL/.test(name)

/**
 * Data sources: each client or SDK the code imports (a local module of its own whose folder names
 * gRPC counts, as a native gRPC client does), with the env vars read in its users and the files they
 * import; then each endpoint env var no client already accounts for.
 */
function dataSourcesOf(sources: readonly SourceFile[], resolveFrom: (from: string, spec: string) => string | null, localModules: readonly string[]): DataSource[] {
  const grpcModules = localModules.filter((dir) => /grpc/i.test(dir.split('/').pop() ?? ''))
  const grpcModuleOf = (file: string): string | null => grpcModules.find((dir) => file.startsWith(`${dir}/`)) ?? null
  const byFile = new Map(sources.map((source) => [source.file, source]))
  const envNear = (file: string): string[] => {
    const source = byFile.get(file)
    if (source === undefined) return []
    const hops = source.imports.flatMap((spec) => {
      const local = resolveFrom(file, spec)
      return local === null ? [] : (byFile.get(local)?.env ?? [])
    })
    return [...source.env, ...hops]
  }
  const clients = new Map<string, { kind: DataSource['kind']; files: Set<string> }>()
  for (const source of sources) {
    for (const spec of source.imports) {
      const local = resolveFrom(source.file, spec)
      const module = local === null ? null : grpcModuleOf(local)
      const known = local === null ? DATA_CLIENTS.find((client) => client.matches(spec)) : module === null ? undefined : { kind: 'grpc' as const }
      // A local module's own files are not its users.
      if (known === undefined || (module !== null && source.file.startsWith(`${module}/`))) continue
      const client = module ?? packageOf(spec)
      const entry = clients.get(client) ?? { kind: known.kind, files: new Set<string>() }
      entry.files.add(source.file)
      clients.set(client, entry)
    }
  }
  const viaClients: DataSource[] = [...clients.entries()]
    .sort(([a], [b]) => byCodePoint(a, b))
    .map(([client, { kind, files }]) => {
      const keyword = SDK_ENV_KEYWORD[kind]
      const seam = sortedUnique([...files].flatMap(envNear).filter((name) => isEndpointVar(name) || (keyword !== undefined && name.includes(keyword))))
      return { kind: kind === 'http' && seam.some(graphqlVar) ? 'graphql' : kind, client, seam, files: [...files].sort() }
    })
  const seams = new Set(viaClients.flatMap((source) => source.seam))
  const viaEnv = sortedUnique(sources.flatMap((source) => source.env.filter(isEndpointVar)))
    .filter((name) => !seams.has(name))
    .map((name): DataSource => ({ kind: graphqlVar(name) ? 'graphql' : 'http', client: null, seam: [name], files: sources.filter((source) => source.env.includes(name)).map((source) => source.file) }))
  return [...viaClients, ...viaEnv]
}

// ── creative development ──

/** The libraries of creative development: WebGL and 3D, 2D canvases, motion graphics, scroll-driven scenes. */
const CREATIVE_PACKAGES = (name: string): boolean =>
  ['three', 'pixi.js', 'ogl', 'regl', 'postprocessing', 'lenis', 'lottie-web', 'lottie-react', 'lottie-react-native', '@shopify/react-native-skia'].includes(name) ||
  /^@react-three\/|^@pixi\/|^@lottiefiles\//.test(name)
const SCROLL_STORY_FOLDER = /^(story|stories-scroll|scroll|scrolly|scrollytelling|scroll-story|parallax)$/i

function signalsIn(source: SourceFile): string[] {
  const signals = source.imports.map(packageOf).filter(CREATIVE_PACKAGES)
  if (source.imports.some((spec) => packageOf(spec) === 'gsap') && /\bScrollTrigger\b/.test(source.text)) signals.push('gsap ScrollTrigger')
  return sortedUnique(signals)
}

function creativeOf(
  sources: readonly SourceFile[],
  componentsDir: string | null,
  routeFiles: readonly { file: string; route: string }[],
  resolveFrom: (from: string, spec: string) => string | null,
): CreativeCandidate[] {
  const inComponents = (file: string): string[] | null => (componentsDir !== null && file.startsWith(`${componentsDir}/`) ? file.slice(componentsDir.length + 1).split('/') : null)
  /** The folder a file belongs to: two folders below the components folder (one when it sits directly in the first), else its own folder. */
  const keyOf = (file: string): string => {
    const rest = inComponents(file)
    if (rest === null || componentsDir === null) return path.posix.dirname(file)
    if (rest.length === 1) return file
    return [componentsDir, ...rest.slice(0, Math.min(2, rest.length - 1))].join('/')
  }
  const found = new Map<string, { signals: Set<string>; files: Set<string> }>()
  const note = (folder: string, signals: string[], file: string | null): void => {
    const entry = found.get(folder) ?? { signals: new Set<string>(), files: new Set<string>() }
    for (const signal of signals) entry.signals.add(signal)
    if (file !== null) entry.files.add(file)
    found.set(folder, entry)
  }
  for (const source of sources) {
    const signals = signalsIn(source)
    if (signals.length > 0) note(keyOf(source.file), signals, source.file)
  }
  // A folder named like a scroll story, one or two levels below the components folder, is a candidate by its name.
  for (const source of sources) {
    const rest = inComponents(source.file)
    if (rest === null || componentsDir === null) continue
    const at = rest.slice(0, -1).findIndex((segment, index) => index < 2 && SCROLL_STORY_FOLDER.test(segment))
    if (at >= 0) note([componentsDir, ...rest.slice(0, at + 1)].join('/'), ['scroll-story folder'], null)
  }
  // Two candidates or more in one folder below the components folder are that folder; a candidate inside another is part of it.
  const byParent = new Map<string, string[]>()
  for (const folder of found.keys()) {
    const parent = path.posix.dirname(folder)
    if (componentsDir !== null && parent.startsWith(`${componentsDir}/`)) byParent.set(parent, [...(byParent.get(parent) ?? []), folder])
  }
  for (const [parent, children] of byParent) {
    if (children.length < 2) continue
    for (const child of children) {
      const entry = found.get(child)
      if (entry === undefined) continue
      note(parent, [...entry.signals], null)
      for (const file of entry.files) found.get(parent)?.files.add(file)
      found.delete(child)
    }
  }
  for (const folder of [...found.keys()]) {
    const outer = [...found.keys()].find((other) => other !== folder && folder.startsWith(`${other}/`))
    const entry = found.get(folder)
    if (outer === undefined || entry === undefined) continue
    note(outer, [...entry.signals], null)
    for (const file of entry.files) found.get(outer)?.files.add(file)
    found.delete(folder)
  }
  // The routes whose screen reaches a candidate through its imports.
  const importsOf = new Map(sources.map((source) => [source.file, source.imports.map((spec) => resolveFrom(source.file, spec)).filter((file): file is string => file !== null)]))
  const reachOf = (start: string): Set<string> => {
    const seen = new Set<string>([start])
    const queue = [start]
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      for (const next of importsOf.get(file) ?? []) {
        if (!seen.has(next)) {
          seen.add(next)
          queue.push(next)
        }
      }
    }
    return seen
  }
  const reaches = routeFiles.map((page) => ({ route: page.route, files: reachOf(page.file) }))
  return [...found.entries()]
    .sort(([a], [b]) => byCodePoint(a, b))
    .map(([folder, entry]) => ({
      folder,
      signals: [...entry.signals].sort(),
      files: entry.files.size,
      routes: sortedUnique(reaches.filter((reach) => [...reach.files].some((file) => file === folder || file.startsWith(`${folder}/`))).map((reach) => reach.route)),
    }))
}

// ── one app ──

const absentApp = (name: string, repo: string, present: boolean): DiscoveredApp => ({
  name,
  repo,
  present,
  kind: 'none',
  storybook: null,
  routes: null,
  components: null,
  importAlias: null,
  tokens: null,
  native: null,
  nonCodeDirs: [],
  dataSources: [],
  creative: [],
})

/** Everything discovery reads from one app's folder; `skip` names folders of it that are not its own (the repos a hub app lists inside itself). */
export function discoverApp(root: string, name: string, repo: string, skip: readonly string[] = []): DiscoveredApp {
  if (!isDir(root)) return absentApp(name, repo, false)
  const pkg = readPackageJson(root)
  const kind = pkg === null ? 'none' : appKindOf(pkg.deps)
  if (pkg === null || kind === 'none') return absentApp(name, repo, true)
  const skipped = new Set(skip)
  const files = filesOf(root, skipped)
  const known = new Set(files)
  const alias = aliasOf(root)
  const resolveFrom = (from: string, spec: string): string | null => resolveLocal(from, spec, alias, known)
  const sources: SourceFile[] = files
    .filter((file) => SOURCE_FILE.test(file) && !isTestSource(file))
    .map((file) => {
      const text = readText(path.join(root, file)) ?? ''
      return { file, text, imports: importsIn(text), env: envReadsIn(text) }
    })
  // The project's tooling (release scripts, gates) reads env vars too, but it is not where the app gets its data.
  const appSources = sources.filter((source) => source.file.includes('/') && !TOOLING_AT_ROOT.has(source.file.split('/')[0] ?? ''))
  const localModules = files.filter((file) => /(^|\/)(package|expo-module\.config)\.json$/.test(file) && file.includes('/')).map((file) => path.posix.dirname(file))
  const routeFiles = routeFilesOf(files, kind, pkg.deps, (file) => readText(path.join(root, file)) ?? '')
  const routeList = routeFiles === null ? [] : sortedUnique(routeFiles.pages.map((page) => page.route))
  // A route a story renders: a story file that imports the route's file (what `sigma build` ties first).
  const storyImports = new Set(sources.filter((source) => /\.stories\.[jt]sx?$/.test(source.file)).flatMap((source) => source.imports.map((spec) => resolveFrom(source.file, spec))))
  const withStory = routeFiles === null ? [] : sortedUnique(routeFiles.pages.filter((page) => storyImports.has(page.file)).map((page) => page.route))
  const clientRouter = routeFiles?.router === 'vite-html' ? CLIENT_ROUTERS.find((name) => pkg.deps.has(name)) : undefined
  const routes: DiscoveredRoutes | null = routeFiles === null ? null : { dir: routeFiles.dir, router: routeFiles.router, routes: routeList, dynamicSegments: dynamicSegmentsOf(routeList), withStory, ...(clientRouter === undefined ? {} : { clientRouter }) }
  const components = componentsOf(root)
  // A folder whose only sources are tests (a native library's) is not app code.
  const codeDirs = new Set(files.filter((file) => file.includes('/') && SOURCE_FILE.test(file) && !isTestSource(file)).map((file) => file.split('/')[0] ?? ''))
  const rootDirs = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !NEVER_READ.has(entry.name) && !skipped.has(entry.name)).map((entry) => entry.name)
  return {
    name,
    repo,
    present: true,
    kind,
    storybook: storybookOf(root, files, kind, sources, resolveFrom),
    routes,
    components,
    importAlias: alias?.alias ?? null,
    tokens: discoveredTokensOf(root, files, pkg.deps, components, routes),
    native: kind === 'react-native' ? nativeOf(root, files, sources) : null,
    nonCodeDirs: rootDirs.filter((dir) => NATIVE_AT_ROOT.has(dir) || !codeDirs.has(dir)).sort(),
    dataSources: dataSourcesOf(appSources, resolveFrom, localModules),
    creative: creativeOf(appSources, components?.dir ?? null, routeFiles?.pages ?? [], resolveFrom),
  }
}

// ── a web app's pages, and what each reaches ──

/**
 * One page of a file router, or one html entry of a Vite app: every app file it reaches through imports, its layouts' included
 * (`reaches`), and the files it renders: itself, its layouts, and what they import directly
 * (`renders`). A folder left out of the board leaves out a page that renders from it, not one whose
 * shared UI borrows a helper from it.
 */
export type DiscoveredPage = { route: string; file: string; reaches: string[]; renders: string[] }

/**
 * Every page of the app at `root` (sorted by route in code-point order, so every platform lists
 * them alike), its data sources and its router's folder: what the web driver plans its states
 * from, and the React Native driver its route states. A page reaches what it imports, and what
 * the layouts and templates of its folders import (they wrap it), transitively.
 */
export function discoverPages(root: string): { pages: DiscoveredPage[]; dataSources: DataSource[]; routesDir: string; router: DiscoveredRoutes['router'] } {
  const pkg = readPackageJson(root)
  if (pkg === null) throw new Error(`no package.json at ${root}`)
  const kind = appKindOf(pkg.deps)
  const files = filesOf(root, new Set())
  const known = new Set(files)
  const alias = aliasOf(root)
  const resolveFrom = (from: string, spec: string): string | null => resolveLocal(from, spec, alias, known)
  const sources: SourceFile[] = files
    .filter((file) => SOURCE_FILE.test(file) && !isTestSource(file))
    .map((file) => {
      const text = readText(path.join(root, file)) ?? ''
      return { file, text, imports: importsIn(text), env: envReadsIn(text) }
    })
  const routeFiles = routeFilesOf(files, kind, pkg.deps, (file) => readText(path.join(root, file)) ?? '')
  if (routeFiles === null) throw new Error(`no file router at ${root}`)
  const importsOf = new Map(sources.map((source) => [source.file, source.imports.map((spec) => resolveFrom(source.file, spec)).filter((file): file is string => file !== null)]))
  const wrappers = (page: string): string[] => {
    const found: string[] = []
    for (let dir = path.posix.dirname(page); dir === routeFiles.dir || dir.startsWith(`${routeFiles.dir}/`); dir = path.posix.dirname(dir)) {
      found.push(...files.filter((file) => path.posix.dirname(file) === dir && /^(layout|template)\.[jt]sx?$/.test(path.posix.basename(file))))
    }
    return found
  }
  const reachOf = (starts: string[]): string[] => {
    const seen = new Set<string>(starts)
    const queue = [...starts]
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      for (const next of importsOf.get(file) ?? []) {
        if (!seen.has(next)) {
          seen.add(next)
          queue.push(next)
        }
      }
    }
    return [...seen].sort()
  }
  const directOf = (starts: string[]): string[] => [...new Set([...starts, ...starts.flatMap((file) => importsOf.get(file) ?? [])])].sort()
  const appSources = sources.filter((source) => source.file.includes('/') && !TOOLING_AT_ROOT.has(source.file.split('/')[0] ?? ''))
  const localModules = files.filter((file) => /(^|\/)(package|expo-module\.config)\.json$/.test(file) && file.includes('/')).map((file) => path.posix.dirname(file))
  return {
    pages: routeFiles.pages
      .map((page) => {
        const starts = [page.file, ...wrappers(page.file)]
        return { route: page.route, file: page.file, reaches: reachOf(starts), renders: directOf(starts) }
      }).sort((a, b) => byCodePoint(a.route, b.route) || byCodePoint(a.file, b.file)),
    dataSources: dataSourcesOf(appSources, resolveFrom, localModules),
    routesDir: routeFiles.dir,
    router: routeFiles.router,
  }
}

/**
 * `pages` with the paths the capture config names beside them: what a client router draws, which no
 * file declares. Each is the page at `/`, opened elsewhere: its module draws them all.
 */
export function withPaths(pages: readonly DiscoveredPage[], paths: readonly string[]): DiscoveredPage[] {
  const known = new Set(pages.map((page) => page.route))
  const added = sortedUnique(paths.filter((route) => !known.has(route)))
  const home = pages.find((page) => page.route === '/')
  if (added.length === 0) return [...pages]
  if (home === undefined) throw new Error(`paths names ${added.join(', ')}, and the app has no page at / to draw ${added.length === 1 ? 'it' : 'them'}`)
  return [...pages, ...added.map((route) => ({ ...home, route }))].sort((a, b) => byCodePoint(a.route, b.route) || byCodePoint(a.file, b.file))
}

const COMPONENT_DECLARATION = /\b(?:function|class)\s+([A-Z][A-Za-z0-9_]*)|\b(?:const|let|var)\s+([A-Z][A-Za-z0-9_]*)\s*[:=]/g

/**
 * The names the app's own sources declare in component case (`function Navbar`, `const Button =`):
 * what an owner of a captured element must be called to be one of the app's components, not the
 * framework's or a library's. Read from the files alone, tests left out.
 */
export function componentNamesOf(root: string): Set<string> {
  const names = new Set<string>()
  for (const file of filesOf(root, new Set())) {
    if (!/\.[jt]sx?$/.test(file) || isTestSource(file) || TOOLING_AT_ROOT.has(file.split('/')[0] ?? '')) continue
    for (const match of (readText(path.join(root, file)) ?? '').matchAll(COMPONENT_DECLARATION)) names.add(match[1] ?? match[2] ?? '')
  }
  names.delete('')
  return names
}

// ── devices ──

/** Every available simulator `xcrun simctl list devices available -j` lists, with its runtime (`iOS-27-2`). */
export function parseSimctlDevices(json: string): SimulatorEntry[] {
  const { devices } = JSON.parse(json) as { devices: Record<string, { name: string; state: string; isAvailable?: boolean }[]> }
  return Object.entries(devices).flatMap(([runtime, list]) =>
    list.filter((device) => device.isAvailable !== false).map((device) => ({ name: device.name, runtime: runtime.split('.').pop() ?? runtime, booted: device.state === 'Booted' })),
  )
}

/** The AVD names `emulator -list-avds` prints, its log lines left out. */
export const parseAvds = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^[\w.-]+$/.test(line))

const runtimeVersion = (runtime: string): number[] => (runtime.match(/\d+/g) ?? []).map(Number)
const newerFirst = (a: string, b: string): number => {
  const [left, right] = [runtimeVersion(a), runtimeVersion(b)]
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (right[index] ?? 0) - (left[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

/** A numbered iPhone (`iPhone 18 Pro`) is the common form factor; `iPhone Duo` or `iPhone Air` is a special one. */
const numbered = (name: string): boolean => /^iPhone \d/.test(name)

/** The iPhones and AVDs a capture can pin, best first: booted, numbered, the newest runtime's, then by name. */
export function devicesOf(inventory: DeviceInventory): DiscoveredDevices {
  const iphones = inventory.ios
    .filter((device) => device.name.startsWith('iPhone'))
    .sort((a, b) => Number(b.booted) - Number(a.booted) || Number(numbered(b.name)) - Number(numbered(a.name)) || newerFirst(a.runtime, b.runtime) || a.name.localeCompare(b.name))
  const ios = [...new Set(iphones.map((device) => device.name))]
  const android = sortedUnique(inventory.android)
  return { ios, android, defaults: { ios: ios[0] ?? null, android: android[0] ?? null } }
}

/** What this machine offers, read-only: simctl's list and the emulator's AVDs; an absent tool lists nothing. Nothing is booted. */
export function listDeviceInventory(): DeviceInventory {
  const quiet = (file: string, args: string[]): string | null => {
    try {
      return execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20_000 })
    } catch {
      return null
    }
  }
  const simctl = quiet('xcrun', ['simctl', 'list', 'devices', 'available', '-j'])
  const sdk = process.env['ANDROID_HOME'] ?? process.env['ANDROID_SDK_ROOT'] ?? path.join(process.env['HOME'] ?? '', 'Library', 'Android', 'sdk')
  const emulator = existsSync(path.join(sdk, 'emulator', 'emulator')) ? path.join(sdk, 'emulator', 'emulator') : 'emulator'
  const avds = quiet(emulator, ['-list-avds'])
  let ios: SimulatorEntry[] = []
  try {
    ios = simctl === null ? [] : parseSimctlDevices(simctl)
  } catch {
    ios = []
  }
  return { ios, android: avds === null ? [] : parseAvds(avds) }
}

// ── the hub ──

/**
 * Every app of the hub: each repo its config lists (in its order), then the hub itself when its
 * own package.json makes it an app. `inventory` is what the machine offers for devices; null when
 * they were not listed. The devices are given only when an app is React Native.
 */
export function discoverHub(hub: string, { inventory }: { inventory: DeviceInventory | null }): SigmaDiscovery {
  if (!isDir(hub)) throw new Error(`no hub at ${hub}`)
  const repos = hubRepos(readHubConfig(hub))
  const apps = repos.map((repo) => discoverApp(path.resolve(hub, repo.path), repo.name, repo.path))
  const listsHub = repos.some((repo) => path.resolve(hub, repo.path) === path.resolve(hub))
  if (!listsHub) {
    // The repos the hub lists inside itself, and its own sigma folder (setup's files), are not the hub app's code.
    const inside = [...repos.map((repo) => path.relative(path.resolve(hub), path.resolve(hub, repo.path)).split(path.sep).join('/')).filter((rel) => rel !== '' && !rel.startsWith('..')), 'sigma']
    const own = discoverApp(hub, path.basename(path.resolve(hub)), '.', inside)
    if (own.kind !== 'none') apps.push(own)
  }
  const needsDevices = apps.some((app) => app.kind === 'react-native')
  return { hub, apps, devices: needsDevices && inventory !== null ? devicesOf(inventory) : null }
}

// ── the summary ──

/** The Storybook line's word on Sigma's hook: present (and where, when not in the preview), or what is missing. */
const hookSummary = ({ sigmaHook, preview }: DiscoveredStorybook): string =>
  sigmaHook === null ? '' : sigmaHook.present ? `, Sigma hook present${sigmaHook.file === preview ? '' : ` (${sigmaHook.file ?? ''})`}` : `, Sigma hook missing: ${sigmaHook.missing.join('; ')}`

/** The discovery, short: one paragraph per app. */
export function formatDiscovery(discovery: SigmaDiscovery): string {
  const lines = [`hub ${discovery.hub}`, '']
  for (const app of discovery.apps) {
    lines.push(`${app.name} (${app.repo}): ${app.present ? app.kind : 'not cloned'}`)
    if (app.present && app.kind !== 'none') {
      const { storybook, routes, components, tokens } = app
      lines.push(
        storybook === null
          ? '  storybook: none'
          : `  storybook: ${storybook.main}, ${plural(storybook.stories.length, 'story glob')}${hookSummary(storybook)}`,
      )
      lines.push(routes === null ? '  routes: none' : `  routes: ${routes.routes.length} in ${routes.dir} (${routes.router})${routes.dynamicSegments.length > 0 ? `, dynamic ${routes.dynamicSegments.join(' ')}` : ''}`)
      const withoutStory = routes === null || storybook === null ? [] : routes.routes.filter((route) => !routes.withStory.includes(route))
      if (app.kind === 'react-native' && withoutStory.length > 0) {
        lines.push(`  routes without a story: ${withoutStory.join(' ')} (captured from the route itself with a route scenario: sigma capture --source routes)`)
      }
      lines.push(components === null ? '  components: none' : `  components: ${components.dir}${components.levels.length > 0 ? ` (${components.levels.join(', ')})` : ''}`)
      if (tokens !== null) {
        const parts = [
          ...(tokens.tailwindConfig === null ? [] : [tokens.tailwindConfig]),
          ...(tokens.themeCss.length === 0 ? [] : [`@theme in ${tokens.themeCss.join(', ')}`]),
          ...(tokens.textStyles.length === 0 ? [] : [`text styles ${tokens.textStyles.map((style) => `${style.file}#${style.export}`).join(', ')}`]),
          ...(tokens.constantsDir === null ? [] : [`constants in ${tokens.constantsDir}`]),
          `rem ${tokens.rem}${tokens.nativewind ? ' (NativeWind)' : ''}`,
        ]
        lines.push(`  tokens: ${parts.join(', ')}`)
      }
      if (app.dataSources.length === 0) lines.push('  data: none found')
      for (const source of app.dataSources) {
        lines.push(`  data: ${source.kind} ${source.client === null ? 'endpoint' : `via ${source.client}`}, ${source.seam.length === 0 ? 'no seam' : `seam ${source.seam.join(' ')}`}`)
      }
      if (app.creative.length === 0) lines.push('  creative development: none')
      for (const candidate of app.creative) {
        lines.push(
          `  creative development: ${candidate.folder} (${candidate.signals.join(', ')}; ${plural(candidate.files, 'file')}${candidate.routes.length > 0 ? `; reached by ${candidate.routes.join(', ')}` : ''})`,
        )
      }
    }
    lines.push('')
  }
  const { devices } = discovery
  lines.push(
    devices === null
      ? 'devices: not listed'
      : `devices: iOS ${devices.ios.length === 0 ? 'none' : devices.ios.join(', ')}; Android ${devices.android.length === 0 ? 'none' : devices.android.join(', ')}`,
  )
  return `${lines.join('\n')}\n`
}
