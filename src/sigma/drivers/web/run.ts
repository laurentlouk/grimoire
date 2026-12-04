// ════════════════════════════════════════════════════════════════════════════
//  sigma · web · a capture run: the dev server, Chromium, every page, the manifest
// ════════════════════════════════════════════════════════════════════════════
//
//  Starts the app's dev server itself, opens each state (a page in a locale and a viewport) in a
//  fresh Chromium page, settles it as Playwright's screenshotter does (animations fast-forwarded,
//  the caret hidden, fonts and images loaded, then N identical full-page screenshots in a row, the
//  core's settle loop), reads its tree through the collector, and journals it in the capture
//  folder the React Native driver writes: `manifest.json` (platform `web`), `trees/web/`,
//  `images/`. A page that is not captured (data, creative development) is in the manifest as
//  quarantined, with why. The server and the browser are stopped at the end, on an error, and on
//  Ctrl-C. A production build stops the run: its component names are minified.

import { execFile } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { readGitInfo } from '../../capture/git.ts'
import { captureAll, StateFailedError } from '../../capture/loop.ts'
import { buildManifest } from '../../capture/manifest.ts'
import { createFsStore } from '../../capture/store.ts'
import type { CaptureStory, Collected, QuarantineEntry, RunFn } from '../../capture/types.ts'
import type { SigmaWebCaptureConfig, WebViewport } from '../../config.ts'
import { installChromium, installedChromium, loadPlaywright, type PlaywrightContext, type PlaywrightPage } from '../../deps.ts'
import { readPngSize } from '../../png.ts'
import { componentNamesOf, discoverPages } from '../../setup/discover.ts'
import type { CollectedTree } from '../../types.ts'
import { type RawCollection, webCollectorScript } from './collector.ts'
import { startDevServer } from './server.ts'
import { planWebStates, type WebState } from './states.ts'
import { webTreeNode } from './tree.ts'

export const WEB_CAPTURE_USAGE = 'usage: sigma capture --hub <dir> --app <app root> --config <web capture config> [--resume] [--again] [--only <regex>] [--out <dir>] [--yes]\n'

export type WebCaptureArgs = {
  app: string
  /** Where captures land, instead of the config's `outDir`. */
  out: string | null
  /** A regular expression on state ids: only those are captured. */
  only: string | null
  resume: boolean
  again: boolean
  /** The owner's yes to download Chromium when it is missing. */
  yes: boolean
}

/** The command line of `sigma capture` for a web app, checked; throws naming what is wrong. */
export const parseWebCaptureArgs = (argv: string[]): WebCaptureArgs & { hub: string; config: string } => {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      hub: { type: 'string' },
      app: { type: 'string' },
      config: { type: 'string' },
      out: { type: 'string' },
      only: { type: 'string' },
      resume: { type: 'boolean', default: false },
      again: { type: 'boolean', default: false },
      yes: { type: 'boolean', default: false },
    },
  })
  const [extra] = positionals
  if (extra !== undefined) throw new Error(`unexpected argument ${extra}`)
  const { hub, app, config } = values
  if (hub === undefined) throw new Error('--hub is required')
  if (app === undefined) throw new Error('--app is required')
  if (config === undefined) throw new Error('--config is required')
  const only = values.only ?? null
  if (only !== null) {
    try {
      new RegExp(only)
    } catch {
      throw new Error(`--only is not a regular expression: ${only}`)
    }
  }
  return { hub, app, config, out: values.out ?? null, only, resume: values.resume, again: values.again, yes: values.yes }
}

/** Who quarantines a page that is not captured, as the manifest says. */
const SKIP_OWNER = 'sigma web driver'

/** What the page is given before its screenshots: no caret, no smooth scroll, no framework overlay (Next's dev indicator). */
const SETTLE_CSS = `*, *::before, *::after { caret-color: transparent !important; scroll-behavior: auto !important; }
nextjs-portal, [data-nextjs-toast], [data-nextjs-dev-tools-button] { display: none !important; }`

/** In the page: fonts loaded, every image loaded (lazy ones made eager) and decoded, within `timeoutMs`. */
const READY_SCRIPT = (timeoutMs: number): string => `(async () => {
  const images = Array.from(document.images)
  for (const image of images) if (image.loading === 'lazy') image.loading = 'eager'
  const loaded = Promise.all(images.map((image) => image.complete ? image.decode().catch(() => undefined) : new Promise((done) => { image.addEventListener('load', () => image.decode().catch(() => undefined).then(done)); image.addEventListener('error', done) })))
  await Promise.race([Promise.all([document.fonts.ready, loaded]), new Promise((done) => setTimeout(done, ${timeoutMs}))])
  return true
})()`

const READY_TIMEOUT_MS = 10000
const NAVIGATION_TIMEOUT_MS = 120000

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** A host as the network rules name it: `analytics.example.com`, `localhost:4123` for a port. */
const hostOf = (url: string): string | null => {
  try {
    return new URL(url).host
  } catch {
    return null
  }
}

/**
 * Captures every page of the web app in Chromium. Returns the exit code: 0 when the run went
 * through (a failed state is in the manifest, with why).
 */
export const runWebCapture = async (options: { args: WebCaptureArgs; config: SigmaWebCaptureConfig; log: (line: string) => void; warn: (line: string) => void }): Promise<number> => {
  const { args, config, log, warn } = options
  const appRoot = path.resolve(args.app)
  const runIn: RunFn = (cmd, cmdArgs) =>
    new Promise((resolve, reject) => {
      execFile(cmd, cmdArgs, { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, cwd: appRoot }, (error, stdout) => (error ? reject(error) : resolve(stdout)))
    })

  const playwright = await loadPlaywright({ log })
  if (installedChromium(playwright) === null) {
    if (!args.yes) throw new Error("Chromium is not installed: run `sigma install-browser` to see what it downloads, then again with --yes (or pass --yes here)")
    installChromium(log)
  }

  const outDir = args.out === null ? config.outDir : path.resolve(args.out)
  mkdirSync(outDir, { recursive: true })
  const store = createFsStore(outDir)
  const git = await readGitInfo(runIn, null)
  const { pages, dataSources } = discoverPages(appRoot)
  const plan = planWebStates({ pages, dataSources, locales: config.locales, viewports: config.viewports, exclude: config.exclude })
  const only = args.only === null ? null : new RegExp(args.only)
  const wanted = (id: string): boolean => only === null || only.test(id)
  const states = plan.states.filter((state) => wanted(state.id))
  const skipped = plan.skipped.filter((page) => wanted(page.id))
  const ownComponents = componentNamesOf(appRoot)
  log(`${states.length} states to capture, ${skipped.length} pages not captured, code version ${git.versionKey}`)
  for (const page of skipped) log(`  not captured: ${page.route}: ${page.reason}`)

  const server = await startDevServer({ appRoot, server: config.server, log })
  const ownHost = hostOf(server.origin)
  let browser: Awaited<ReturnType<typeof playwright.chromium.launch>> | null = null
  const stopAll = async (): Promise<void> => {
    await browser?.close().catch(() => undefined)
    await server.stop()
  }
  const onSignal = (): void => {
    void stopAll().finally(() => process.exit(130))
  }
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)

  try {
    browser = await playwright.chromium.launch({ headless: true })
    const device = `Chromium ${browser.version()}`
    const toStory = (entry: { id: string; title: string; name: string }): CaptureStory => ({ id: entry.id, title: entry.title, name: entry.name, type: 'story' })
    const quarantine: QuarantineEntry[] = skipped.map((page) => ({ id: page.id, reason: page.reason, date: new Date().toISOString().slice(0, 10), owner: SKIP_OWNER }))
    const indexIds = [...plan.states.map((state) => state.id), ...plan.skipped.map((page) => page.id)]
    const total = states.length + skipped.length
    let done = 0

    // One browser context per viewport (its size and density are the context's); the pages left
    // out are journalled with the first one.
    for (const [index, viewport] of config.viewports.entries()) {
      const here = states.filter((state) => state.viewport === viewport)
      const held = index === 0 ? skipped : []
      if (here.length === 0 && held.length === 0) continue
      const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: viewport.scale, locale: 'en-US', timezoneId: 'UTC', colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' })
      const session = await webSession({ context, origin: server.origin, ownHost, config, viewport, ownComponents, states: here })
      try {
        await captureAll({
          stories: [...here.map(toStory), ...held.map(toStory)],
          indexIds,
          quarantine: index === 0 ? quarantine : [],
          quarantineLabel: 'the web capture plan',
          control: { listStories: async () => [], selectStory: session.open },
          device: { platform: 'web', label: device, screenshot: session.screenshot },
          trees: { collect: session.collect, parameters: async () => ({}), motion: async () => undefined },
          clips: { record: () => Promise.reject(new Error('a web page records no clip')) },
          store,
          versionKey: git.versionKey,
          settle: config.settle,
          sleep,
          now: () => Date.now(),
          resume: args.resume,
          again: args.again,
          onProgress: (result) => {
            done += 1
            log(`[${done}/${total}] web ${result.id} ${result.status}${result.failure ? ` (${result.failure.class}: ${result.failure.reason})` : ''} ${(result.durationMs / 1000).toFixed(1)}s`)
          },
        })
      } finally {
        await session.close()
        await context.close().catch(() => undefined)
      }
    }

    const manifest = buildManifest({ git, devices: { web: device }, results: store.list('web') })
    writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
    const summary = manifest.platforms.web
    if (summary) log(`web: ${JSON.stringify(summary.counts)} in ${summary.seconds} s on ${summary.device}`)
    return 0
  } catch (error) {
    warn(`the web capture stopped: ${error instanceof Error ? error.message : String(error)}`)
    throw error
  } finally {
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
    await stopAll()
  }
}

/** One viewport's pages, opened one at a time: open, screenshot, collect. */
async function webSession(input: {
  context: PlaywrightContext
  origin: string
  ownHost: string | null
  config: SigmaWebCaptureConfig
  viewport: WebViewport
  ownComponents: ReadonlySet<string>
  states: WebState[]
}): Promise<{ open(id: string): Promise<void>; screenshot(): Promise<Buffer>; collect(id: string): Promise<Collected>; close(): Promise<void> }> {
  const { context, origin, ownHost, config, viewport } = input
  const byId = new Map(input.states.map((state) => [state.id, state]))
  let page: PlaywrightPage | null = null
  let blocked: string[] = []
  let errors: string[] = []
  let lastShot: { width: number; height: number } | null = null

  await context.addInitScript({ content: webCollectorScript() })
  await context.route('**/*', async (route) => {
    const url = route.request().url()
    const host = hostOf(url)
    if (host === null || host === ownHost || /^(data|blob):/.test(url) || config.network.allow.includes(host)) return route.continue()
    if (!config.network.ignore.includes(host)) blocked.push(url)
    return route.abort()
  })

  const current = (): PlaywrightPage => {
    if (page === null) throw new Error('no page is open')
    return page
  }

  const screenshot = async (): Promise<Buffer> => {
    const png = await current().screenshot({ fullPage: true, animations: 'disabled', caret: 'hide', scale: 'device', type: 'png' })
    lastShot = readPngSize(png)
    return png
  }

  return {
    screenshot,
    async open(id) {
      const state = byId.get(id)
      if (state === undefined) throw new Error(`no state ${id} in this viewport`)
      await page?.close().catch(() => undefined)
      blocked = []
      errors = []
      lastShot = null
      page = await context.newPage()
      page.on('pageerror', (error) => errors.push(error.message))
      const answer = await page.goto(`${origin}${state.path}`, { waitUntil: 'load', timeout: NAVIGATION_TIMEOUT_MS })
      const landed = new URL(page.url()).pathname
      if (landed !== state.path) throw new StateFailedError('redirected', `the page went to ${landed} instead of ${state.path}`)
      const status = answer?.status() ?? 0
      if (status >= 400) throw new StateFailedError('threw', `the server answered ${status} for ${state.path}`)
      const { renderer } = await page.evaluate<RawCollection>('window.__SIGMA__.collect()')
      if (renderer !== null && renderer.bundleType === 0) {
        throw new Error(`${state.path} was drawn by a production build of React: component names are minified there, so Sigma captures a development build only (the dev server)`)
      }
      await page.addStyleTag({ content: SETTLE_CSS })
      await page.evaluate(READY_SCRIPT(READY_TIMEOUT_MS))
    },
    async collect(id) {
      const raw = await current().evaluate<RawCollection>('window.__SIGMA__.collect()')
      const shot = lastShot ?? readPngSize(await screenshot())
      const issues = { network: [...blocked], remoteImages: [], threw: errors.length > 0 ? errors.join(' | ') : null }
      if (raw.root === null) return { tree: null, issues: { ...issues, threw: issues.threw ?? 'React committed no root into the document' } }
      const tree: CollectedTree = {
        storyId: id,
        platform: 'web',
        window: { width: shot.width / viewport.scale, height: shot.height / viewport.scale, scale: viewport.scale, fontScale: 1, viewport: { width: viewport.width, height: viewport.height } },
        root: webTreeNode(raw.root, { ownComponents: input.ownComponents, origin }),
      }
      return { tree, issues }
    },
    async close() {
      await page?.close().catch(() => undefined)
      page = null
    },
  }
}
