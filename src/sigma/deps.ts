// ════════════════════════════════════════════════════════════════════════════
//  sigma · run-time dependencies
// ════════════════════════════════════════════════════════════════════════════
//
//  The plugin ships no node_modules, so the TypeScript compiler API and Playwright (pinned in
//  tools/sigma/package.json + lockfile) are found, in order, in:
//    1. tools/sigma/node_modules              (CI, development: `npm ci --prefix tools/sigma`)
//    2. $GRIMOIRE_SIGMA_DEPS/node_modules     (an explicit cache)
//    3. <user cache>/grimoire/sigma-deps/<lockfile hash>/node_modules
//  and installed into 3 with `npm ci --omit=dev` (integrity-checked against the lockfile) when
//  none has it. Comparing two captures never needs it: only a build reads the project's code, and
//  only a web capture drives a browser. Playwright's Chromium (~250 MB) is another matter: it is
//  downloaded only after the owner says yes (`sigma install-browser --yes`), into its own folder.

import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type TS from 'typescript'
import { useTypeScript } from './ts-api.ts'

/** tools/sigma/: the built file's own folder, where its package.json and lockfile are. */
const SIGMA_HOME = path.dirname(fileURLToPath(import.meta.url))
const SIGMA_LOCK = path.join(SIGMA_HOME, 'package-lock.json')

const sigmaLockHash = (): string => createHash('sha256').update(readFileSync(SIGMA_LOCK)).digest('hex').slice(0, 12)
/** Every run-time dependency the lockfile pins is there (a node_modules from before one was added is not enough). */
const hasSigmaDeps = (dir: string): boolean => ['typescript', 'playwright'].every((name) => existsSync(path.join(dir, name, 'package.json')))

/** The user's cache folder for grimoire. */
const userCacheBase = (): string => process.env.XDG_CACHE_HOME || (process.platform === 'darwin' ? path.join(homedir(), 'Library', 'Caches') : path.join(homedir(), '.cache'))

/** Where the dependencies are installed when tools/sigma/node_modules has none. */
export function sigmaCacheDir(): string {
  if (process.env.GRIMOIRE_SIGMA_DEPS) return process.env.GRIMOIRE_SIGMA_DEPS
  return path.join(userCacheBase(), 'grimoire', 'sigma-deps', sigmaLockHash())
}

/**
 * Where Playwright keeps the browser it downloads (`PLAYWRIGHT_BROWSERS_PATH`): GRIMOIRE_SIGMA_BROWSERS,
 * else a folder of the user cache that a change of the lockfile does not move, so the ~250 MB are
 * downloaded once.
 */
export function sigmaBrowsersDir(): string {
  if (process.env.GRIMOIRE_SIGMA_BROWSERS) return process.env.GRIMOIRE_SIGMA_BROWSERS
  return path.join(userCacheBase(), 'grimoire', 'sigma-browsers')
}

/** The node_modules that holds the dependencies, or null when none does yet. */
export function findSigmaDeps(): string | null {
  for (const dir of [path.join(SIGMA_HOME, 'node_modules'), path.join(sigmaCacheDir(), 'node_modules')]) if (hasSigmaDeps(dir)) return dir
  return null
}

export function installSigmaDeps(log: (line: string) => void = () => {}): string {
  const dir = sigmaCacheDir()
  mkdirSync(dir, { recursive: true })
  copyFileSync(path.join(SIGMA_HOME, 'package.json'), path.join(dir, 'package.json'))
  copyFileSync(SIGMA_LOCK, path.join(dir, 'package-lock.json'))
  log(`installing Sigma's dependencies (the TypeScript compiler API and Playwright, ~35 MB) into ${dir}`)
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const r = spawnSync(npm, ['ci', '--omit=dev', '--no-audit', '--no-fund', '--ignore-scripts', '--prefix', dir], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const nm = path.join(dir, 'node_modules')
  if (r.status !== 0 || !hasSigmaDeps(nm)) throw new Error(`could not install Sigma's dependencies (npm ci in ${dir} exited ${r.status}): ${(r.stderr || r.error?.message || '').trim().slice(-400)}\nInstall them by hand: npm ci --omit=dev --prefix "${dir}"`)
  return nm
}

/** The few parts of Playwright the web driver uses; its own types stay out of the built file's type check. */
export type PlaywrightApi = {
  chromium: {
    executablePath(): string
    launch(options: { headless: boolean; args?: string[]; channel?: 'chrome' }): Promise<PlaywrightBrowser>
  }
}

export type PlaywrightBrowser = {
  version(): string
  newContext(options: { viewport: { width: number; height: number }; deviceScaleFactor: number; locale?: string; timezoneId?: string; reducedMotion?: 'reduce'; colorScheme?: 'light'; serviceWorkers?: 'block' }): Promise<PlaywrightContext>
  close(): Promise<void>
}

export type PlaywrightRoute = { request(): { url(): string }; continue(): Promise<void>; abort(): Promise<void>; fulfill(response: { status: number; contentType: string; body: string }): Promise<void> }

export type PlaywrightContext = {
  addInitScript(script: { content: string }): Promise<void>
  route(url: string, handler: (route: PlaywrightRoute) => Promise<void>): Promise<void>
  newPage(): Promise<PlaywrightPage>
  close(): Promise<void>
}

export type PlaywrightPage = {
  goto(url: string, options: { waitUntil: 'load'; timeout: number }): Promise<{ status(): number } | null>
  url(): string
  evaluate<T>(script: string): Promise<T>
  addStyleTag(options: { content: string }): Promise<unknown>
  screenshot(options: { fullPage: boolean; animations: 'disabled'; caret: 'hide'; scale: 'device'; type: 'png'; clip?: { x: number; y: number; width: number; height: number } }): Promise<Buffer>
  on(event: 'pageerror', handler: (error: Error) => void): void
  close(): Promise<void>
}

/**
 * Loads Playwright (installing Sigma's dependencies on first use unless `install` is false), its
 * browsers looked up in `sigmaBrowsersDir()`. The browser itself is not downloaded here.
 */
export async function loadPlaywright({ install = true, log }: { install?: boolean; log?: (line: string) => void } = {}): Promise<PlaywrightApi> {
  const nm = findSigmaDeps() ?? (install ? installSigmaDeps(log) : null)
  if (!nm) throw new Error('Playwright is not installed: run a build once (it installs it) or `npm ci --prefix tools/sigma`')
  // Read by Playwright when it looks a browser up, so set before it is loaded.
  process.env.PLAYWRIGHT_BROWSERS_PATH = sigmaBrowsersDir()
  const loaded = (await import(pathToFileURL(path.join(nm, 'playwright', 'index.mjs')).href)) as PlaywrightApi
  return loaded
}

/** Chromium's executable, as Playwright names it, when it has been downloaded; null when it has not. */
export function installedChromium(playwright: PlaywrightApi): string | null {
  const executable = playwright.chromium.executablePath()
  return existsSync(executable) ? executable : null
}

/** What the owner is told before Chromium is downloaded. */
export const browserConsentText = (): string => `Playwright's Chromium, about 250 MB to download (600 MB on disk), into ${sigmaBrowsersDir()}.`

/** Downloads Playwright's Chromium into `sigmaBrowsersDir()`: only ever called after the owner said yes. */
export function installChromium(log: (line: string) => void = () => {}): void {
  const nm = findSigmaDeps() ?? installSigmaDeps(log)
  log(`downloading ${browserConsentText()}`)
  const r = spawnSync(process.execPath, [path.join(nm, 'playwright', 'cli.js'), 'install', 'chromium'], {
    encoding: 'utf8',
    stdio: ['ignore', 'inherit', 'pipe'],
    env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: sigmaBrowsersDir() },
  })
  if (r.status !== 0) throw new Error(`could not download Chromium (playwright install exited ${r.status}): ${(r.stderr || r.error?.message || '').trim().slice(-400)}`)
}

/** Loads the compiler API (installing it on first use unless `install` is false) and makes it the one every module reads. */
export async function loadTypeScript({ install = true, log }: { install?: boolean; log?: (line: string) => void } = {}): Promise<typeof TS> {
  const nm = findSigmaDeps() ?? (install ? installSigmaDeps(log) : null)
  if (!nm) throw new Error('the TypeScript compiler API is not installed: run a build once (it installs it) or `npm ci --prefix tools/sigma`')
  const loaded = (await import(pathToFileURL(path.join(nm, 'typescript', 'lib', 'typescript.js')).href)) as { default: typeof TS }
  useTypeScript(loaded.default)
  return loaded.default
}
