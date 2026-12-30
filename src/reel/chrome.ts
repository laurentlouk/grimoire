// reel · a Chrome DevTools client with no dependency: Node's own WebSocket and a Chrome already on
// the machine. It never downloads a browser.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { dropPath, holdChild, holdPath, killNow } from './held.ts'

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

/** A tool a render needs is not on this machine: the message names it and how to install it. */
export class ToolMissing extends Error {}

/**
 * The Chrome a render drives, looked up in this order: REEL_CHROME, the system paths, then Sigma's
 * Chromium (its newest revision). Throws ToolMissing, naming REEL_CHROME, when there is none.
 */
export function findChrome(env: NodeJS.ProcessEnv, { systemPaths = SYSTEM_CHROMES, exists = existsSync }: { systemPaths?: readonly string[]; exists?: (path: string) => boolean } = {}): ChromeFound {
  const named = env.REEL_CHROME
  if (named) {
    if (exists(named)) return { path: named, source: 'REEL_CHROME' }
    throw new ToolMissing(`REEL_CHROME names ${named}, which does not exist`)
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
  throw new ToolMissing(`no Chrome found: install Google Chrome, or set REEL_CHROME to a Chrome or Chromium executable (looked in the system paths and in ${dir})`)
}

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void; method: string; timer: NodeJS.Timeout }
type Message = { id?: number; method?: string; sessionId?: string; params?: any; result?: any; error?: { message: string } }

/** How long one DevTools call or event may take before reel gives up on Chrome. */
export const DEVTOOLS_TIMEOUT_MS = 30000

/** The schemes that reach the network. Everything else (file:, data:, blob:, about:, chrome-error:) stays on the machine. */
const NETWORK_SCHEME = /^(https?|wss?|ftp):/i
/** The requests an offline browser pauses, then fails: every one to the network. */
const BLOCKED_PATTERNS = [{ urlPattern: 'http*' }, { urlPattern: 'ws*' }, { urlPattern: 'ftp*' }]
/**
 * The flags that keep an offline Chrome off the network for every target, under the requests it
 * fails itself: no host name resolves, and every connection, loopback's too, goes to a closed proxy.
 */
const OFFLINE_FLAGS = ['--host-resolver-rules=MAP * ~NOTFOUND', '--proxy-server=127.0.0.1:9', '--proxy-bypass-list=<-loopback>']
/** Every new target, and every target it starts (iframes, workers), is attached, paused until it is set up. */
const AUTO_ATTACH = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }

const inTime = (ms: number): string => (ms < 1000 ? `${ms} ms` : `${ms / 1000} s`)
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export type BrowserOptions = {
  /** Blocks the network in the browser, for every target (a render). A walk may need it: a site served locally. */
  offline?: boolean
  /** Lets a page opened from a file read the files beside it (a design's `<dc-import>`): `--allow-file-access-from-files`. */
  fileAccess?: boolean
  timeoutMs?: number
}

/**
 * A headless Chrome driven over the DevTools protocol. No call waits forever: each has a deadline, and
 * a socket that closes or a Chrome that exits fails every call and event still waiting, at once.
 */
export class Browser {
  ws: WebSocket
  proc: ChildProcess
  dir: string
  offline: boolean
  timeoutMs: number
  next = 0
  pending = new Map<number, Pending>()
  listeners: ((m: Message) => void)[] = []
  waiting = new Set<(e: Error) => void>()
  /** Why Chrome can no longer answer, once it cannot. */
  gone: Error | null = null
  /** Every URL a target tried to reach on the network: blocked when the browser is offline. */
  network: string[] = []
  /** The session of each attached target, and the set-up it gets before it runs. */
  sessions = new Map<string, string>()
  setups = new Map<string, Promise<void>>()

  constructor(ws: WebSocket, proc: ChildProcess, dir: string, { offline = false, timeoutMs = DEVTOOLS_TIMEOUT_MS }: BrowserOptions = {}) {
    this.ws = ws
    this.proc = proc
    this.dir = dir
    this.offline = offline
    this.timeoutMs = timeoutMs
    ws.onmessage = (ev) => this.receive(String(ev.data))
    ws.onclose = () => this.fail('Chrome closed its DevTools connection')
    ws.onerror = () => this.fail('the DevTools connection to Chrome broke')
    proc.once('exit', (code, signal) => this.fail(`Chrome exited (${signal ?? code})`))
    this.on((m) => this.watch(m))
  }

  static async launch(bin: string, options: BrowserOptions = {}): Promise<Browser> {
    if (typeof WebSocket !== 'function') throw new Error(`reel drives Chrome with Node's own WebSocket: run it on Node 22 or later (this is ${process.version})`)
    const dir = mkdtempSync(join(tmpdir(), 'reel-chrome-'))
    holdPath(dir)
    const args = [
      '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`,
      '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
      '--hide-scrollbars', '--force-device-scale-factor=1',
      '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-default-apps', '--no-pings',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows', '--font-render-hinting=none',
      '--disable-lcd-text', // on Linux, Chrome smooths text with coloured edges, which a phone's screen does not have
      ...(options.offline ? OFFLINE_FLAGS : []),
      ...(options.fileAccess ? ['--allow-file-access-from-files'] : []),
      ...(process.platform === 'darwin' ? ['--use-gl=angle', '--use-angle=metal', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] : []),
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      'about:blank',
    ]
    // its own process group: a signal kills Chrome and its helpers together
    const proc = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'], detached: true })
    holdChild(proc, true)
    const giveUp = (): void => {
      killNow(proc)
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
      dropPath(dir)
    }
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
      giveUp()
      throw error
    }
    const ws = new WebSocket(url)
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('the DevTools socket did not open in 20 s')), 20000)
        ws.onopen = () => {
          clearTimeout(timer)
          resolve(null)
        }
        ws.onerror = () => {
          clearTimeout(timer)
          reject(new Error('the DevTools socket failed'))
        }
      })
    } catch (error) {
      ws.close()
      giveUp()
      throw error
    }
    const b = new Browser(ws, proc, dir, options)
    try {
      await b.send('Target.setAutoAttach', AUTO_ATTACH)
    } catch (error) {
      await b.close()
      throw error
    }
    return b
  }

  private receive(data: string): void {
    let m: Message
    try {
      m = JSON.parse(data) as Message
    } catch {
      return
    }
    if (m.id !== undefined) {
      const p = this.pending.get(m.id)
      if (!p) return
      this.pending.delete(m.id)
      clearTimeout(p.timer)
      if (m.error) p.reject(new Error(`${p.method}: ${m.error.message}`))
      else p.resolve(m.result)
    } else for (const l of [...this.listeners]) l(m)
  }

  /** Chrome can no longer answer: every call and event waiting fails now, naming its method, and so does every later one. */
  private fail(why: string): void {
    if (this.gone) return
    this.gone = new Error(why)
    for (const p of this.pending.values()) {
      clearTimeout(p.timer)
      p.reject(new Error(`${p.method}: ${why}`))
    }
    this.pending.clear()
    for (const reject of [...this.waiting]) reject(this.gone)
  }

  /** Every attached target is set up before it runs; every request to the network is recorded, and failed when offline. */
  private watch(m: Message): void {
    if (m.method === 'Target.attachedToTarget') {
      const sessionId = String(m.params?.sessionId ?? '')
      this.sessions.set(String(m.params?.targetInfo?.targetId ?? ''), sessionId)
      this.setups.set(sessionId, this.setUp(sessionId, m.params?.waitingForDebugger === true))
    } else if (m.method === 'Fetch.requestPaused') {
      this.record(String(m.params?.request?.url ?? ''))
      this.send('Fetch.failRequest', { requestId: m.params?.requestId, errorReason: 'BlockedByClient' }, m.sessionId).catch(() => {})
    } else if (m.method === 'Network.requestWillBeSent') this.record(String(m.params?.request?.url ?? ''))
    else if (m.method === 'Network.webSocketCreated') this.record(String(m.params?.url ?? ''))
  }

  private record(url: string): void {
    if (NETWORK_SCHEME.test(url) && !this.network.includes(url)) this.network.push(url)
  }

  /** A target, before it runs: the targets it starts are attached too, and when offline its requests to the network are paused, then failed. */
  private async setUp(sessionId: string, paused: boolean): Promise<void> {
    const steps: Promise<unknown>[] = [this.send('Target.setAutoAttach', AUTO_ATTACH, sessionId)]
    if (this.offline) steps.push(this.send('Network.enable', {}, sessionId), this.send('Fetch.enable', { patterns: BLOCKED_PATTERNS }, sessionId))
    // a target that has no such domain (a worker with no Target domain) still runs; the flags still hold it
    await Promise.allSettled(steps)
    if (paused) await this.send('Runtime.runIfWaitingForDebugger', {}, sessionId).catch(() => {})
  }

  send(method: string, params: object = {}, sessionId?: string, timeoutMs = this.timeoutMs): Promise<any> {
    if (this.gone) return Promise.reject(new Error(`${method}: ${this.gone.message}`))
    const id = ++this.next
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`${method}: Chrome gave no answer in ${inTime(timeoutMs)}`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, method, timer })
      try {
        this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
      } catch {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(new Error(`${method}: the DevTools connection is closed`))
      }
    })
  }

  on(fn: (m: Message) => void): () => void {
    this.listeners.push(fn)
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn)
    }
  }

  /** The first message `match` takes, within the deadline; `what` names it in an error. */
  private until(what: string, match: (m: Message) => boolean, timeoutMs: number): Promise<Message> {
    if (this.gone) return Promise.reject(new Error(`${what}: ${this.gone.message}`))
    return new Promise((resolve, reject) => {
      const done = (): void => {
        clearTimeout(timer)
        off()
        this.waiting.delete(failed)
      }
      const failed = (e: Error): void => {
        done()
        reject(new Error(`${what}: ${e.message}`))
      }
      const off = this.on((m) => {
        if (!match(m)) return
        done()
        resolve(m)
      })
      const timer = setTimeout(() => {
        done()
        reject(new Error(`${what}: Chrome sent nothing in ${inTime(timeoutMs)}`))
      }, timeoutMs)
      this.waiting.add(failed)
    })
  }

  waitFor(method: string, sessionId: string, timeoutMs = this.timeoutMs): Promise<any> {
    return this.until(method, (m) => m.method === method && m.sessionId === sessionId, timeoutMs).then((m) => m.params)
  }

  /** The browser's name and version, as Chrome gives it (HeadlessChrome/158.0…). */
  async version(): Promise<string> {
    const v = await this.send('Browser.getVersion')
    return String(v.product ?? '')
  }

  /** A page laid out at width × height CSS pixels, set up (offline: its network blocked) before it loads anything. */
  async newPage(width: number, height: number): Promise<Page> {
    const { targetId } = await this.send('Target.createTarget', { url: 'about:blank' })
    const sessionId =
      this.sessions.get(targetId) ??
      String((await this.until('Target.attachedToTarget', (m) => m.method === 'Target.attachedToTarget' && m.params?.targetInfo?.targetId === targetId, this.timeoutMs)).params?.sessionId)
    await this.setups.get(sessionId)
    const page = new Page(this, sessionId)
    await page.send('Page.enable')
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    return page
  }

  /** Closes Chrome (killed with its helpers when it does not exit in time), then removes its profile. */
  async close(): Promise<void> {
    const exited = new Promise((r) => {
      if (this.proc.exitCode !== null || this.proc.signalCode !== null) r(null)
      else this.proc.once('exit', r)
    })
    if (!this.gone) await this.send('Browser.close', {}, undefined, 3000).catch(() => {})
    await Promise.race([exited, pause(this.gone ? 1000 : 5000)])
    killNow(this.proc)
    await Promise.race([exited, pause(2000)])
    try {
      this.ws.close()
    } catch {
      // already closed
    }
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    dropPath(this.dir)
  }
}

/** One page of the browser. */
export class Page {
  b: Browser
  sid: string

  constructor(b: Browser, sid: string) {
    this.b = b
    this.sid = sid
  }

  send(method: string, params: object = {}, timeoutMs?: number): Promise<any> {
    return this.b.send(method, params, this.sid, timeoutMs)
  }

  async goto(url: string): Promise<void> {
    const loaded = this.b.waitFor('Page.loadEventFired', this.sid)
    try {
      await this.send('Page.navigate', { url })
    } catch (error) {
      loaded.catch(() => {})
      throw error
    }
    await loaded
  }

  async eval<T = any>(expression: string): Promise<T> {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
    return r.result.value as T
  }

  /** A PNG of the page's width × height CSS pixels, at one pixel per CSS pixel: given twice the deadline of a call. */
  async png({ width, height }: { width: number; height: number }): Promise<Buffer> {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } }, this.b.timeoutMs * 2)
    return Buffer.from(data, 'base64')
  }

  /** A JPEG of the page's width × height CSS pixels, scaled by `scale`: given twice the deadline of a call. */
  async shot({ width, height, scale = 1, quality = 92 }: { width: number; height: number; scale?: number; quality?: number }): Promise<Buffer> {
    const { data } = await this.send('Page.captureScreenshot', { format: 'jpeg', quality, optimizeForSpeed: true, clip: { x: 0, y: 0, width, height, scale } }, this.b.timeoutMs * 2)
    return Buffer.from(data, 'base64')
  }
}
