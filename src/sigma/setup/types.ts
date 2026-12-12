// ════════════════════════════════════════════════════════════════════════════
//  sigma · setup · what discovery finds in a hub, and what setup asks and writes
// ════════════════════════════════════════════════════════════════════════════
//
//  Every path an app's record holds is relative to that app's root, `/`-separated, sorted where
//  it is a list. The hub's own paths (an app's `repo`) are relative to the hub.

/** What package.json says an app is: Expo or React Native, Next, Vite, or none of them. */
export type AppKind = 'react-native' | 'web-next' | 'web-vite' | 'none'

export type DiscoveredStorybook = {
  /** The folder of Storybook's config, `.storybook`. */
  configDir: string
  /** Its `main.*` file. */
  main: string
  /** The globs `main` lists under `stories`, as written there (relative to `configDir`). */
  stories: string[]
  /** The folder the first glob reaches into, from the app root: where a new story is written. */
  storiesDir: string
  /** Its `preview.*` file; null when there is none. */
  preview: string | null
  /** On React Native: Sigma's hook (tools/sigma/app/CONTRACT.md), in the preview or a module it imports. null on the web. */
  sigmaHook: SigmaHook | null
}

/**
 * Sigma's hook in a React Native app: a source file that requires `@grimoire/sigma-runtime` inside a
 * `try` (the preview itself, or a module it reaches through its imports), and the preview adding a
 * decorator from it. `present` only when nothing is missing.
 */
export type SigmaHook = {
  present: boolean
  /** The file holding the optional require (the one the preview reaches, when several do); null when none does. */
  file: string | null
  /** What is missing, each said so the owner can add it; empty when present. */
  missing: string[]
}

export type DiscoveredRoutes = {
  /** The router's folder: `app`, `src/app`; for Vite, the folder of the modules its html entries load. */
  dir: string
  router: 'expo-router' | 'next-app' | 'vite-html'
  /** Every screen's path, `[lng]`-style segments kept, groups dropped. Sorted, each once. */
  routes: string[]
  /** The dynamic segments those paths hold, sorted, each once. */
  dynamicSegments: string[]
  /** The routes a story renders (a story file imports the route's file), sorted: the others are the board's gaps, which route states fill. */
  withStory: string[]
  /** The package that draws more paths from code, on a Vite app that has one: the capture config's `paths` names them. */
  clientRouter?: string
}

export type DiscoveredTokens = {
  /** A Tailwind 3 config file at the app root. */
  tailwindConfig: string | null
  /** The CSS files declaring Tailwind 4 tokens in an `@theme` block. */
  themeCss: string[]
  /** The exported objects that look like the text component's variants, each in its file. */
  textStyles: { file: string; export: string }[]
  /** A folder of constants files. */
  constantsDir: string | null
  /** The Expo app config, when it is code (`app.config.js`/`.ts`): its font plugin lists the embedded fonts. */
  appConfig: string | null
  /** The router's root layout. */
  rootLayout: string | null
  /** The folder of bundled images: `assets`, or `public` on the web. */
  assetsDir: string | null
  /** NativeWind draws 1rem as 14 points; the web's rem is 16 pixels. */
  nativewind: boolean
  rem: number
}

/** What an Expo app says about itself: its config, its Storybook switch, its control server's port. */
export type DiscoveredNative = {
  name: string | null
  scheme: string | null
  bundleId: string | null
  /** The env vars read in code that switch Storybook on (`EXPO_PUBLIC_STORYBOOK_ENABLED`). */
  storybookEnv: string[]
  /** The port of Storybook's websockets in metro.config, when it names one. */
  controlPort: number | null
}

/** How an app gets its data: a client or SDK, or an endpoint env var read with plain `fetch`. */
export type DataSource = {
  kind: 'graphql' | 'http' | 'sanity' | 'firebase' | 'grpc'
  /** The package (or local module, for gRPC) the code imports; null for an env var read with plain fetch. */
  client: string | null
  /** The env vars that point it somewhere else, the seam Sigma can redirect; empty: no seam. */
  seam: string[]
  /** The source files that use it. */
  files: string[]
}

/** A folder of creative development (WebGL, canvas, scroll-driven story): setup asks whether the board includes it. */
export type CreativeCandidate = {
  folder: string
  /** What marks it: the libraries its files import, or `scroll-story folder` for its name. */
  signals: string[]
  /** How many of its source files carry a signal. */
  files: number
  /** The routes whose screens reach it through their imports. */
  routes: string[]
}

export type DiscoveredApp = {
  /** The repo's name in grimoire.config.json, or the hub folder's name for the hub itself. */
  name: string
  /** Its path from the hub, `.` for the hub itself. */
  repo: string
  /** Whether its folder is there (a repo not cloned yet is not). */
  present: boolean
  kind: AppKind
  storybook: DiscoveredStorybook | null
  routes: DiscoveredRoutes | null
  components: { dir: string; levels: string[] } | null
  /** The import alias of the app root (`@/`), from tsconfig's `paths`. */
  importAlias: string | null
  tokens: DiscoveredTokens | null
  native: DiscoveredNative | null
  /** Folders at the app root that hold no JavaScript or TypeScript (native projects, docs, assets). */
  nonCodeDirs: string[]
  dataSources: DataSource[]
  creative: CreativeCandidate[]
}

export type DiscoveredDevices = {
  /** Available iPhone simulators: booted first, then the newest runtime, then by name. */
  ios: string[]
  /** Android virtual devices, by name. */
  android: string[]
  defaults: { ios: string | null; android: string | null }
}

export type SigmaDiscovery = {
  /** The hub, absolute. */
  hub: string
  apps: DiscoveredApp[]
  /** The devices a capture can pin; null when no app is React Native or they were not listed. */
  devices: DiscoveredDevices | null
}

/** One simulator as `xcrun simctl list devices available -j` lists it. */
export type SimulatorEntry = { name: string; runtime: string; booted: boolean }

/** What the machine offers, before any choice. */
export type DeviceInventory = { ios: SimulatorEntry[]; android: string[] }

// ── setup ──

/**
 * A question setup asks before it writes. Its answer is `answers[id]`: a list of strings for
 * `multi`, one of `options` for `choice`, any string for `text` (`options`, when any, are suggestions).
 * A question with an `app` is asked only when that app is in the board; one with `when` only when
 * that other answer equals its value.
 */
export type SetupQuestion = {
  id: string
  kind: 'multi' | 'choice' | 'text'
  prompt: string
  options: string[]
  default: string | string[] | null
  app: string | null
  when: { id: string; equals: string } | null
}

/** Something setup lists for a later step, never asked now: a data source (its capture is consented in its own slice, spec D7), or an app whose capture comes later (the web driver, routes without Storybook). */
export type LaterItem = { app: string; topic: 'data' | 'capture'; what: string }

export type SetupAnswers = Record<string, string | string[]>

export type PublishTarget = { target: 'local' } | { target: 'vercel'; project: string } | { target: 's3'; bucket: string; region: string }

/** One app of the hub's `sigma` block. */
export type SigmaAppEntry = {
  name: string
  repo: string
  kind: AppKind
  build: string
  capture: string | null
  /** Folders of the app left out of the board (creative development, by the owner's answer): what capture and build read. */
  exclude: string[]
  /** Every creative-development candidate the owner decided, folder to `include` or `exclude`: a decided one is never asked again. Absent when none was. */
  creative?: Record<string, 'include' | 'exclude'>
}

/**
 * `design`: the folder `sigma init` writes each app's Design System and screens canvas in, tracked by
 * git (`sigma/design`; setup stops when git ignores it). `preview`: a preview's cap and platform
 * (hub.ts `PreviewSettings`), written by hand; setup keeps it.
 */
export type SigmaBlock = { apps: SigmaAppEntry[]; out: string; design?: string; publish: PublishTarget; preview?: { max?: number; platform?: 'ios' | 'android' } }

/** A file setup would write: written when absent, otherwise compared. */
export type FileOutcome = { file: string; outcome: 'written' | 'same' | 'would-change'; differences: string[] }

export type SetupReport = {
  /** Every question for this run, answered or not. */
  questions: SetupQuestion[]
  later: LaterItem[]
  /** True when nothing was written: no answers and no `--yes`. */
  dryRun: boolean
  /**
   * Against the hub's current `sigma` block: apps new to it, apps it lists that discovery no longer
   * finds, creative candidates it has no decision for (asked), and excluded folders that are gone.
   */
  changes: {
    newApps: string[]
    goneApps: string[]
    openCandidates: { app: string; folder: string }[]
    goneExclusions: { app: string; folder: string }[]
  }
  files: FileOutcome[]
  /** The `sigma` block as proposed (the hub's existing one with only additions). */
  block: SigmaBlock | null
  /** What config-merge did to the hub's grimoire.config.json: the paths it added, the approved changes, those it left, and whether it wrote. */
  config: { file: string; added: string[]; changed: string[]; notApplied: string[]; written: boolean } | null
  /** React Native apps with Storybook: whether Sigma's hook is complete, the file holding it, and what is missing. */
  hooks: { app: string; preview: string | null; present: boolean; file: string | null; missing: string[]; expo: { honoured: boolean; reason: string | null } }[]
  /** The hook's lines from CONTRACT.md, when an app lacks it. */
  hookLines: string | null
}
