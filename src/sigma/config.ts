// ════════════════════════════════════════════════════════════════════════════
//  sigma · what a build needs to know about the project
// ════════════════════════════════════════════════════════════════════════════
//
//  Sigma knows no project. Everything a build reads that one project lays out its own way (where
//  its components, routes and stories live, which files declare its tokens, its asset bucket's
//  snapshot, the copy its board shows) comes from the project's build config: a JSON file the
//  caller passes with `--config`. Paths in it are relative to the app root, except the two asset
//  files, which are relative to the config file.
//
//  A capture reads the project's capture config the same way (`sigma capture --config`): its
//  devices, its app's ids, its Metro switches, the control server, the timings, and the values
//  the app is sent (`sigma/configure`). Its paths are relative to the hub (`--hub`).

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { BOTH_NATIVE, type NativePlatform, type Platform } from './types.ts'
import { VIEW_NAME, type DeviceView } from './views.ts'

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
  /** A web app: the CSS files whose Tailwind 4 `@theme` blocks declare its tokens. Absent for a React Native app. */
  themeCss?: string[]
}

export type SigmaBuildConfig = {
  /** Directories skipped at the app root when the project is scanned (node_modules and the like are always skipped). */
  skipAtRoot: string[]
  /**
   * The component library: its folder, and its levels (sub-folders), in the order the board shows
   * them. The order is also their rank, low to high (atoms first): the code-improvement report flags
   * a component that imports one of a later level (canvas/improve.ts). A file directly in the folder
   * is level `other`, which has no rank.
   */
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
  /** Folders of the app the board leaves out (creative development): none of their components is in the catalog. Absent: none. */
  exclude?: string[]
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

type Shape = 'string' | 'number' | 'boolean' | 'string[]' | 'string{}' | 'string[]{}' | 'object' | { [key: string]: Shape | Shape[] } | ['nullable', Shape] | ['optional', Shape]

const nullable = (shape: Shape): Shape => ['nullable', shape]
/** A key that may be left out (a setting only one kind of app has). */
const optional = (shape: Shape | Shape[]): Shape => ['optional', shape as Shape]
const isOptional = (shape: Shape | Shape[]): boolean => Array.isArray(shape) && shape[0] === 'optional'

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
    themeCss: optional('string[]'),
  },
  exclude: optional('string[]'),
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
  if (Array.isArray(shape) && shape[0] === 'optional') return shapeProblems(value, shape[1] as Shape, at)
  if (Array.isArray(shape)) {
    if (!Array.isArray(value)) return [`${at} must be a list`]
    return value.flatMap((item, index) => shapeProblems(item, shape[0] as Shape, `${at}[${index}]`))
  }
  if (shape === 'string') return typeof value === 'string' ? [] : [`${at} must be a string`]
  if (shape === 'number') return typeof value === 'number' && Number.isFinite(value) ? [] : [`${at} must be a number`]
  if (shape === 'boolean') return typeof value === 'boolean' ? [] : [`${at} must be true or false`]
  if (shape === 'string[]') return Array.isArray(value) && value.every((item) => typeof item === 'string') ? [] : [`${at} must be a list of strings`]
  if (shape === 'object') return typeof value === 'object' && value !== null && !Array.isArray(value) ? [] : [`${at} must be an object`]
  if (shape === 'string{}') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return [`${at} must be an object of strings`]
    return Object.entries(value).flatMap(([key, inner]) => (typeof inner === 'string' ? [] : [`${at}.${key} must be a string`]))
  }
  if (shape === 'string[]{}') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return [`${at} must be an object of string lists`]
    return Object.entries(value).flatMap(([key, inner]) => (Array.isArray(inner) && inner.every((item) => typeof item === 'string') ? [] : [`${at}.${key} must be a list of strings`]))
  }
  if (typeof shape === 'string') return [`${at}: unknown shape ${shape}`]
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [`${at} must be an object`]
  const record = value as Record<string, unknown>
  return [
    ...Object.entries(shape).flatMap(([key, inner]) =>
      key in record ? shapeProblems(record[key], inner as Shape, at ? `${at}.${key}` : key) : isOptional(inner) ? [] : [`${at ? `${at}.${key}` : key} is missing`],
    ),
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

/** The project's values a capture run reads (`sigma capture --config`). */
export type SigmaCaptureConfig = {
  /**
   * The reference devices, pinned so a capture says what it was taken on: the iPhone simulator, by
   * name or UDID, and the Android emulator's AVD. The app is captured on the platforms it pins a
   * device for, one or both: every command takes those alone (`pinnedPlatforms`).
   */
  devices: { ios?: string; android?: string }
  /** The app as the devices know it: its bundle id (iOS) or application id (Android), and the scheme its dev client opens. */
  app: { bundleId: string; scheme: string }
  /** Metro's switches the app reads (the Storybook flag its `metro.config.js` reads, say), set when Sigma starts it. */
  metro: { env: Record<string, string> }
  /** Where the Metro-side control server listens (the app's `withStorybook({ websockets })`). */
  controlUrl: string
  /** A story is settled when `identical` screenshots in a row, `intervalMs` apart, are the same; still changing after `timeoutMs`, it fails. */
  settle: { intervalMs: number; timeoutMs: number; identical: number }
  /** How long to wait for the app to answer a request (a tree, a motion switch, `sigma/configure`). */
  treeTimeoutMs: number
  /** Relaunch the app every this many stories (0: never): after a few hundred it stops answering. */
  restartEvery: number
  /** Stories that cannot be captured yet; null for none. Absolute once read. */
  quarantineFile: string | null
  /** Where captures land unless `--out` says otherwise. Absolute once read. */
  outDir: string
  /** What the app is sent before the first story (`sigma/configure`, tools/sigma/app/CONTRACT.md). */
  channel: { assetHosts: string[]; screenTitles: string[]; edgeToEdgeTitles: string[] }
  /** The asset CDN's bucket `sigma assets` lists, and where its snapshot is written (absolute once read); null for none. */
  assets: { bucket: string; region: string; host: string; snapshot: string } | null
  /** A capture of the app's own routes, without Storybook (spec D3, D7). Absent: stories only. */
  routes?: SigmaRoutesConfig
  /** The extra iOS screens the canvas also draws each screen at (views.ts), in the order it shows them. Absent: none. */
  views?: DeviceView[]
}

/** How Sigma captures the app's own routes: each opened by deep link, once per route scenario naming it (drivers/rn/route-states.ts). */
export type SigmaRoutesConfig = {
  /** Metro's switches for the app's normal root (its Storybook flag off). */
  metro: { env: Record<string, string> }
  /**
   * The hub's project module (absolute once read; null for none), bundled into the app for the run:
   * its `prepare(values)` puts the app in a state before the route opens (a session, say).
   */
  project: string | null
  /** Folders of the app left out of the board. Absent: none. */
  exclude?: string[]
  /** Each scenario: the routes it opens, the values of their dynamic segments, and its project module's values. */
  scenarios: { name: string; pages: { route: string; params: Record<string, string[]> }[]; prepare: Record<string, unknown> | null }[]
}

const VIEW_SHAPES: Shape[] = [{ name: 'string', label: 'string', device: 'string', screen: { width: 'number', height: 'number' }, statusBar: optional({ x: 'number', y: 'number', width: 'number', height: 'number' }), gate: optional('boolean') }]

const CAPTURE_SHAPE: Shape = {
  devices: { ios: optional('string'), android: optional('string') },
  app: { bundleId: 'string', scheme: 'string' },
  metro: { env: 'string{}' },
  controlUrl: 'string',
  settle: { intervalMs: 'number', timeoutMs: 'number', identical: 'number' },
  treeTimeoutMs: 'number',
  restartEvery: 'number',
  quarantineFile: nullable('string'),
  outDir: 'string',
  channel: { assetHosts: 'string[]', screenTitles: 'string[]', edgeToEdgeTitles: 'string[]' },
  assets: nullable({ bucket: 'string', region: 'string', host: 'string', snapshot: 'string' }),
  routes: optional({
    metro: { env: 'string{}' },
    project: nullable('string'),
    exclude: optional('string[]'),
    scenarios: [{ name: 'string', pages: [{ route: 'string', params: 'string[]{}' }], prepare: nullable('object') }],
  }),
  views: optional(VIEW_SHAPES),
}

/** The problem of a number under `min`, or not whole. */
const atLeast = (at: string, number: unknown, min: number): string[] =>
  typeof number === 'number' && !(Number.isInteger(number) && number >= min) ? [`${at} must be a whole number of ${min} or more`] : []

/** Problems a well-shaped capture config can still have: counts and timings out of range, a control URL that is not one. */
function captureValueProblems(value: unknown): string[] {
  const record = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const settleValues = (typeof record['settle'] === 'object' && record['settle'] !== null ? record['settle'] : {}) as Record<string, unknown>
  const url = record['controlUrl']
  const devices = recordOf(record['devices'])
  return [
    ...(typeof record['devices'] === 'object' && record['devices'] !== null && devices['ios'] === undefined && devices['android'] === undefined ? ['devices pins no device: give ios, android or both'] : []),
    ...atLeast('settle.intervalMs', settleValues['intervalMs'], 0),
    ...atLeast('settle.timeoutMs', settleValues['timeoutMs'], 1),
    ...atLeast('settle.identical', settleValues['identical'], 2),
    ...atLeast('treeTimeoutMs', record['treeTimeoutMs'], 1),
    ...atLeast('restartEvery', record['restartEvery'], 0),
    ...(typeof url === 'string' && !/^https?:\/\/[^/]/.test(url) ? ['controlUrl must be an http:// or https:// address'] : []),
    ...folderProblems(recordOf(record['routes'])['exclude'], 'routes.exclude'),
    ...scenarioProblems(recordOf(record['routes'])['scenarios'], 'routes.scenarios', 'route'),
    ...viewProblems(record['views']),
  ]
}

/** Problems well-shaped views can still have: a bad or repeated name, no label or device, a size that is none. */
function viewProblems(views: unknown): string[] {
  const seen = new Set<string>()
  return (Array.isArray(views) ? views : []).flatMap((view: unknown, index) => {
    const at = `views[${index}]`
    const { name, label, device, screen } = recordOf(view)
    const named = typeof name !== 'string' ? [] : !VIEW_NAME.test(name) ? [`${at}.name must be letters and digits, with single - or _ between them`] : seen.has(name) ? [`${at}.name ${name} is named twice`] : []
    if (typeof name === 'string') seen.add(name)
    return [
      ...named,
      ...(label === '' ? [`${at}.label must not be empty`] : []),
      ...(device === '' ? [`${at}.device must not be empty`] : []),
      ...atLeast(`${at}.screen.width`, recordOf(screen)['width'], 1),
      ...atLeast(`${at}.screen.height`, recordOf(screen)['height'], 1),
    ]
  })
}

/** Every problem in the views the capture config at `file` names, whatever else it holds; none when it names none. It throws when the file cannot be read as JSON. */
export function viewsProblemsOf(file: string): string[] {
  const views = recordOf(readConfigJson(file))['views']
  return views === undefined ? [] : [...shapeProblems(views, VIEW_SHAPES, 'views'), ...viewProblems(views)]
}

/** Each listed folder that is not one of the app's, relative to its root. */
function folderProblems(folders: unknown, at: string): string[] {
  return (Array.isArray(folders) ? folders : []).flatMap((folder, index) =>
    typeof folder === 'string' && (folder === '' || path.isAbsolute(folder) || folder.split('/').includes('..')) ? [`${at}[${index}] must be a folder of the app, relative to its root`] : [],
  )
}

/** The capture config `value` stands for (its `$` comments dropped), its paths resolved from `hub`, or an error naming every problem in it. */
export function parseCaptureConfig(value: unknown, hub: string): SigmaCaptureConfig {
  const problems = [...shapeProblems(value, CAPTURE_SHAPE, ''), ...captureValueProblems(value)]
  if (problems.length > 0) throw new Error(`the capture config is not valid:\n  ${problems.join('\n  ')}`)
  const config = withoutComments(value) as SigmaCaptureConfig
  return {
    ...config,
    quarantineFile: config.quarantineFile === null ? null : path.resolve(hub, config.quarantineFile),
    outDir: path.resolve(hub, config.outDir),
    assets: config.assets && { ...config.assets, snapshot: path.resolve(hub, config.assets.snapshot) },
    ...(config.routes === undefined ? {} : { routes: { ...config.routes, project: config.routes.project === null ? null : path.resolve(hub, config.routes.project) } }),
  }
}

/** The native platforms a capture config pins a device for, in the board's order. */
export const pinnedPlatforms = (devices: Partial<Record<NativePlatform, unknown>>): NativePlatform[] => BOTH_NATIVE.filter((platform) => typeof devices[platform] === 'string')

/**
 * The platforms an app is captured on: a web app's, the web; a native app's, those its capture config
 * pins a device for. Both when its config cannot be read: the capture then says what is wrong.
 */
export function appPlatforms(app: { kind: string; captureConfig: string | null }): Platform[] {
  if (app.kind === 'web-next' || app.kind === 'web-vite') return ['web']
  if (app.captureConfig === null) return [...BOTH_NATIVE]
  try {
    // A config with no device names none: it is refused when it captures, so both stand until then.
    const pinned = pinnedPlatforms(recordOf(recordOf(JSON.parse(readFileSync(app.captureConfig, 'utf8')))['devices']))
    return pinned.length === 0 ? [...BOTH_NATIVE] : pinned
  } catch {
    return [...BOTH_NATIVE]
  }
}

/** Reads and checks the capture config at `file` (keys starting with `$` are comments); its paths are resolved from `hub`. */
export function readCaptureConfig(file: string, hub: string): SigmaCaptureConfig {
  return parseCaptureConfig(readConfigJson(file), hub)
}

/** The JSON of a capture config file, or an error naming the file. */
function readConfigJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`cannot read the capture config ${file}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** One browser window a web app is captured in: its size in CSS pixels and its device pixel ratio. */
export type WebViewport = { width: number; height: number; scale: number }

/** What a capture of a web app reads (`sigma capture --config`, with `"platform": "web"`). */
export type SigmaWebCaptureConfig = {
  platform: 'web'
  /**
   * The app's own development server, which Sigma starts and stops: the command (run by the shell
   * at the app root, `{port}` replaced by the port, which is also in `PORT`), the port (null: a free
   * one), extra env vars, the path answered once it is up, and how long it may take.
   */
  server: { command: string; port: number | null; env: Record<string, string>; readyPath: string; readyTimeoutMs: number }
  /** Every page is captured in each of these windows. */
  viewports: WebViewport[]
  /** The locale segment of the routes (`[lng]`) and the values it is captured with; null when the routes have none. */
  locales: { segment: string; values: string[] } | null
  /** Paths the app's client router draws from code (`/about`, `/post/1`), which no file names: each is captured as a page. Left out: only the pages files declare. */
  paths?: string[]
  /** Folders of the app left out of the board (creative development): a page that renders from one (it or its layouts import it directly) is not captured. */
  exclude: string[]
  /** Hosts other than the app's own: `allow`ed ones load, `ignore`d ones are blocked quietly (analytics), any other is blocked and fails the page. */
  network: { allow: string[]; ignore: string[] }
  settle: { intervalMs: number; timeoutMs: number; identical: number }
  /** Where captures land unless `--out` says otherwise. Absolute once read. */
  outDir: string
  /**
   * The data scenarios (spec D7): each names the pages captured with the fixture server answering
   * from that scenario, and the values of each page's dynamic segments. Left out: no page needing
   * data is captured. The sources replayed are the hub's sigma block's (data/data-config.ts).
   */
  data?: { scenarios: { name: string; pages: { route: string; params: Record<string, string[]> }[] }[] }
  /**
   * The asset CDN the pages load images from, as a React Native capture config names it: `sigma init`
   * copies those images into the canvas (canvas spec D11). Left out: no image of another host is copied.
   */
  assets?: { host: string }
}

const WEB_CAPTURE_SHAPE: Shape = {
  platform: 'string',
  server: { command: 'string', port: nullable('number'), env: 'string{}', readyPath: 'string', readyTimeoutMs: 'number' },
  viewports: [{ width: 'number', height: 'number', scale: 'number' }],
  locales: nullable({ segment: 'string', values: 'string[]' }),
  paths: optional('string[]'),
  exclude: 'string[]',
  network: { allow: 'string[]', ignore: 'string[]' },
  settle: { intervalMs: 'number', timeoutMs: 'number', identical: 'number' },
  outDir: 'string',
  data: optional({ scenarios: [{ name: 'string', pages: [{ route: 'string', params: 'string[]{}' }] }] }),
  assets: optional({ host: 'string' }),
}

const recordOf = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {})

/** Problems a well-shaped web capture config can still have: values out of range, empty lists, paths outside the app. */
function webCaptureValueProblems(value: unknown): string[] {
  const record = recordOf(value)
  const server = recordOf(record['server'])
  const settleValues = recordOf(record['settle'])
  const locales = record['locales'] === null ? null : recordOf(record['locales'])
  const wholeAtLeast = (number: unknown, min: number): boolean => typeof number !== 'number' || (Number.isInteger(number) && number >= min)
  const atLeast = (at: string, number: unknown, min: number): string[] => (wholeAtLeast(number, min) ? [] : [`${at} must be a whole number of ${min} or more`])
  const viewports = Array.isArray(record['viewports']) ? record['viewports'] : null
  const port = server['port']
  const exclude = Array.isArray(record['exclude']) ? record['exclude'] : []
  const paths = Array.isArray(record['paths']) ? record['paths'] : []
  return [
    ...paths.flatMap((route, index) => (typeof route === 'string' && !/^\/[^\s?#[\]]*$/.test(route) ? [`paths[${index}] must be a path to open, like '/about': no query, no [segment]`] : [])),
    ...(typeof record['platform'] === 'string' && record['platform'] !== 'web' ? ["platform must be 'web'"] : []),
    ...(server['command'] === '' ? ['server.command must not be empty'] : []),
    ...(typeof port === 'number' && !(Number.isInteger(port) && port >= 1 && port <= 65535) ? ['server.port must be a whole number from 1 to 65535, or null for a free one'] : []),
    ...(typeof server['readyPath'] === 'string' && !server['readyPath'].startsWith('/') ? ["server.readyPath must start with '/'"] : []),
    ...atLeast('server.readyTimeoutMs', server['readyTimeoutMs'], 1),
    ...(viewports !== null && viewports.length === 0 ? ['viewports must name at least one viewport'] : []),
    ...(viewports ?? []).flatMap((viewport, index) => {
      const size = recordOf(viewport)
      const scale = size['scale']
      return [
        ...atLeast(`viewports[${index}].width`, size['width'], 1),
        ...atLeast(`viewports[${index}].height`, size['height'], 1),
        ...(typeof scale === 'number' && !(scale > 0) ? [`viewports[${index}].scale must be more than 0`] : []),
      ]
    }),
    ...(locales !== null && typeof locales['segment'] === 'string' && !/^\[[^[\]./]+\]$/.test(locales['segment']) ? ["locales.segment must be a dynamic segment, like '[lng]'"] : []),
    ...(locales !== null && Array.isArray(locales['values']) && locales['values'].length === 0 ? ['locales.values must name at least one locale'] : []),
    ...folderProblems(exclude, 'exclude'),
    ...atLeast('settle.intervalMs', settleValues['intervalMs'], 0),
    ...atLeast('settle.timeoutMs', settleValues['timeoutMs'], 1),
    ...atLeast('settle.identical', settleValues['identical'], 2),
    ...scenarioProblems(recordOf(record['data'])['scenarios'], 'data.scenarios', 'page'),
  ]
}

/** Problems well-shaped scenarios (`at`: a web capture's data scenarios, a React Native app's route scenarios) can still have: a bad or repeated name, no page, a route that is not one. */
function scenarioProblems(scenarios: unknown, list: string, unit: 'page' | 'route'): string[] {
  if (!Array.isArray(scenarios)) return []
  const seen = new Set<string>()
  return scenarios.flatMap((scenario: unknown, index: number) => {
    const at = `${list}[${index}]`
    const { name, pages } = recordOf(scenario)
    const problems = (Array.isArray(pages) ? pages : []).flatMap((page: unknown, pageIndex: number) => {
      const route = recordOf(page)['route']
      return typeof route === 'string' && !route.startsWith('/') ? [`${at}.pages[${pageIndex}].route must start with '/'`] : []
    })
    if (typeof name === 'string' && seen.has(name)) problems.push(`${at}.name ${name} is named twice`)
    if (typeof name === 'string') seen.add(name)
    if (Array.isArray(pages) && pages.length === 0) problems.push(`${at}.pages must name at least one ${unit}`)
    if (typeof name === 'string' && !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) problems.push(`${at}.name must be letters, digits, - and _`)
    return problems
  })
}

/** True when `value` is a web capture config (it says `"platform": "web"`), not a React Native one. */
export const isWebCaptureConfig = (value: unknown): boolean => recordOf(value)['platform'] === 'web'

/** The web capture config `value` stands for (its `$` comments dropped), outDir resolved from `hub`, or an error naming every problem in it. */
export function parseWebCaptureConfig(value: unknown, hub: string): SigmaWebCaptureConfig {
  const problems = [...shapeProblems(value, WEB_CAPTURE_SHAPE, ''), ...webCaptureValueProblems(value)]
  if (problems.length > 0) throw new Error(`the web capture config is not valid:\n  ${problems.join('\n  ')}`)
  const config = withoutComments(value) as SigmaWebCaptureConfig
  return { ...config, outDir: path.resolve(hub, config.outDir) }
}

/** Reads and checks the web capture config at `file`; outDir is resolved from `hub`. */
export function readWebCaptureConfig(file: string, hub: string): SigmaWebCaptureConfig {
  return parseWebCaptureConfig(readConfigJson(file), hub)
}

/** The capture config at `file`, read as what it says it is: a web app's, or a React Native app's. */
export function readAnyCaptureConfig(file: string, hub: string): { platform: 'web'; config: SigmaWebCaptureConfig } | { platform: 'native'; config: SigmaCaptureConfig } {
  const value = readConfigJson(file)
  return isWebCaptureConfig(value) ? { platform: 'web', config: parseWebCaptureConfig(value, hub) } : { platform: 'native', config: parseCaptureConfig(value, hub) }
}
