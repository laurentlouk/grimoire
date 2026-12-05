// reel · a Chrome DevTools client with no dependency: Node's own WebSocket and a Chrome already on
// the machine. It never downloads a browser.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

/** Where a system Chrome lives, looked up in this order. */
export const SYSTEM_CHROMES: readonly string[] = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  join(homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
]

/** The executable inside one of Sigma's Chromium folders, by platform and layout. */
const SIGMA_EXECUTABLES = [
  'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
  'chrome-linux64/chrome',
  'chrome-linux/chrome',
]

/** The user's cache folder, as Sigma reads it (src/sigma/deps.ts). */
export function userCacheBase(env: NodeJS.ProcessEnv): string {
  return env.XDG_CACHE_HOME || (process.platform === 'darwin' ? join(homedir(), 'Library', 'Caches') : join(homedir(), '.cache'))
}

/** Where Sigma keeps the Chromium it downloads: GRIMOIRE_SIGMA_BROWSERS, else <user cache>/grimoire/sigma-browsers. */
export function sigmaBrowsersDir(env: NodeJS.ProcessEnv): string {
  return env.GRIMOIRE_SIGMA_BROWSERS || join(userCacheBase(env), 'grimoire', 'sigma-browsers')
}

export type ChromeFound = { path: string; source: 'REEL_CHROME' | 'system' | 'sigma' }

/**
 * The Chrome a render drives, looked up in this order: REEL_CHROME, the system paths, then Sigma's
 * Chromium (its newest revision). Throws, naming REEL_CHROME, when there is none.
 */
export function findChrome(env: NodeJS.ProcessEnv, { systemPaths = SYSTEM_CHROMES, exists = existsSync }: { systemPaths?: readonly string[]; exists?: (path: string) => boolean } = {}): ChromeFound {
  const named = env.REEL_CHROME
  if (named) {
    if (exists(named)) return { path: named, source: 'REEL_CHROME' }
    throw new Error(`REEL_CHROME names ${named}, which does not exist`)
  }
  const system = systemPaths.find((p) => exists(p))
  if (system) return { path: system, source: 'system' }
  const dir = sigmaBrowsersDir(env)
  let revisions: string[] = []
  try {
    revisions = readdirSync(dir).filter((d) => /^chromium-\d+$/.test(d))
  } catch {
    // no Sigma Chromium
  }
  revisions.sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)))
  for (const revision of revisions) {
    for (const executable of SIGMA_EXECUTABLES) {
      const path = join(dir, revision, executable)
      if (exists(path)) return { path, source: 'sigma' }
    }
  }
  throw new Error(`no Chrome found: install Google Chrome, or set REEL_CHROME to a Chrome or Chromium executable (looked in the system paths and in ${dir})`)
}

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void; method: string }
type Message = { id?: number; method?: string; sessionId?: string; params?: any; result?: any; error?: { message: string } }

/** A headless Chrome driven over the DevTools protocol. */
export class Browser {
  ws: WebSocket
  proc: ChildProcess
  dir: string
  next = 0
  pending = new Map<number, Pending>()
  listeners: ((m: Message) => void)[] = []

  constructor(ws: WebSocket, proc: ChildProcess, dir: string) {
    this.ws = ws
    this.proc = proc
    this.dir = dir
  }

  static async launch(bin: string): Promise<Browser> {
    if (typeof WebSocket !== 'function') throw new Error(`reel drives Chrome with Node's own WebSocket: run it on Node 22 or later (this is ${process.version})`)
    const dir = mkdtempSync(join(tmpdir(), 'reel-chrome-'))
    const args = [
      '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`,
      '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
      '--hide-scrollbars', '--force-device-scale-factor=1', '--allow-file-access-from-files',
      '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-default-apps', '--no-pings',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows', '--font-render-hinting=none',
      ...(process.platform === 'darwin' ? ['--use-gl=angle', '--use-angle=metal', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] : []),
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      'about:blank',
    ]
    const proc = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let url: string
    try {
      url = await new Promise<string>((resolve, reject) => {
        let buf = ''
        const timer = setTimeout(() => reject(new Error('Chrome did not start in 20 s')), 20000)
        proc.stderr?.on('data', (d) => {
          buf += d
          const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf)
          if (m?.[1]) {
            clearTimeout(timer)
            resolve(m[1])
          }
        })
        proc.on('error', (e) => {
          clearTimeout(timer)
          reject(new Error(`Chrome did not start: ${e.message}`))
        })
        proc.on('exit', (c) => {
          clearTimeout(timer)
          reject(new Error(`Chrome exited (${c}) before it listened: ${buf.trim().split('\n').at(-1) ?? ''}`))
        })
      })
    } catch (error) {
      proc.kill('SIGKILL')
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
      throw error
    }
    const ws = new WebSocket(url)
    const b = new Browser(ws, proc, dir)
    await new Promise((resolve, reject) => {
      ws.onopen = resolve
      ws.onerror = () => reject(new Error('the DevTools socket failed'))
    })
    ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data)) as Message
      if (m.id !== undefined) {
        const p = b.pending.get(m.id)
        if (!p) return
        b.pending.delete(m.id)
        if (m.error) p.reject(new Error(`${p.method}: ${m.error.message}`))
        else p.resolve(m.result)
      } else for (const l of b.listeners) l(m)
    }
    return b
  }

  send(method: string, params: object = {}, sessionId?: string): Promise<any> {
    const id = ++this.next
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method })
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
    })
  }

  on(fn: (m: Message) => void): () => void {
    this.listeners.push(fn)
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn)
    }
  }

  waitFor(method: string, sessionId: string, timeoutMs = 30000): Promise<any> {
    return new Promise((resolve, reject) => {
      const off = this.on((m) => {
        if (m.method === method && m.sessionId === sessionId) {
          clearTimeout(timer)
          off()
          resolve(m.params)
        }
      })
      const timer = setTimeout(() => {
        off()
        reject(new Error(`timed out waiting for ${method}`))
      }, timeoutMs)
    })
  }

  /** The browser's name and version, as Chrome gives it (HeadlessChrome/158.0…). */
  async version(): Promise<string> {
    const v = await this.send('Browser.getVersion')
    return String(v.product ?? '')
  }

  /** A page laid out at width × height CSS pixels, its network requests watched. */
  async newPage(width: number, height: number): Promise<Page> {
    const { targetId } = await this.send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true })
    const page = new Page(this, sessionId)
    this.on((m) => {
      if (m.method === 'Network.requestWillBeSent' && m.sessionId === sessionId) {
        const url = String(m.params?.request?.url ?? '')
        if (!/^(file|data|about|blob):/i.test(url)) page.requests.push(url)
      }
    })
    await page.send('Page.enable')
    await page.send('Network.enable')
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    return page
  }

  async close(): Promise<void> {
    const exited = new Promise((r) => {
      if (this.proc.exitCode !== null) r(null)
      else this.proc.once('exit', r)
    })
    try {
      await Promise.race([this.send('Browser.close'), new Promise((r) => setTimeout(r, 3000))])
    } catch {
      // already gone
    }
    await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))])
    if (this.proc.exitCode === null) this.proc.kill('SIGKILL')
    this.ws.close()
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
}

/** One page of the browser. `requests` lists every request it made to the network (not file:, data:, about: or blob:). */
export class Page {
  b: Browser
  sid: string
  requests: string[] = []

  constructor(b: Browser, sid: string) {
    this.b = b
    this.sid = sid
  }

  send(method: string, params: object = {}): Promise<any> {
    return this.b.send(method, params, this.sid)
  }

  async goto(url: string): Promise<void> {
    const loaded = this.b.waitFor('Page.loadEventFired', this.sid)
    await this.send('Page.navigate', { url })
    await loaded
  }

  async eval<T = any>(expression: string): Promise<T> {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
    return r.result.value as T
  }

  /** A JPEG of the page's width × height CSS pixels, scaled by `scale`. */
  async shot({ width, height, scale = 1, quality = 92 }: { width: number; height: number; scale?: number; quality?: number }): Promise<Buffer> {
    const { data } = await this.send('Page.captureScreenshot', { format: 'jpeg', quality, optimizeForSpeed: true, clip: { x: 0, y: 0, width, height, scale } })
    return Buffer.from(data, 'base64')
  }
}
