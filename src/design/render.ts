// ════════════════════════════════════════════════════════════════════════════
//  design · render: each artboard of a design folder drawn offline into a PNG at its frame's size
// ════════════════════════════════════════════════════════════════════════════
//
//  `design.mjs render <folder> <out>` (spec 2026-12-09 D5). The plan page, the recap and the videos
//  show these pictures; a canvas is never screenshotted, since that needs a sign-in.
//    1. The folder is copied to a staging folder, with grimoire's runtime (runtime.ts) as the
//       `support.js` beside every artboard, as the viewer serves its own. Each `/_blob/<id>` that
//       design.json maps to a file under assets/ is written as that file's path.
//    2. Each artboard opens in the reel's offline Chrome (src/reel/chrome.ts): every request to the
//       network fails, and every file read must be inside the staging folder. The page is the frame's
//       `w` × `h` CSS pixels at one pixel each; a page (`expand: "fill"`) is its `w`, and its height at
//       that width.
//    3. Once the fonts and the pictures are in, the runtime's verdict is read. A drawn artboard
//       becomes `<out>/<path without .dc.html>.png`.
//  An artboard is not drawn, and has no PNG, when (its `cause` in render.json):
//    - `unknown-tag`: its template holds a tag the format does not name;
//    - `script-error`: its script, a bundle's, or the drawing throws;
//    - `network-font`: it fetches a font from the network (a font goes in assets/);
//    - `network`: it reaches the network for anything else;
//    - `unmapped-blob`: it names a `/_blob/<id>` design.json does not map to a file;
//    - `outside`: it reads a file outside the design folder;
//    - `no-runtime`: it does not load `./support.js`, the head line every artboard keeps;
//    - `no-chrome` or `chrome`: no Chrome on the machine, or Chrome failed on it.
//  render.json names every artboard of canvas.json's order, drawn or not, and why. A PNG from an
//  earlier render of an artboard not drawn now is deleted: a stale picture is never shown.

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, posix, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Browser, ToolMissing, findChrome } from '../reel/chrome.ts'
import type { Page } from '../reel/chrome.ts'
import { dropPath, holdPath } from '../reel/held.ts'
import { BLOB_PREFIX, INDEX_FILE, SIDECAR_FILE, canonicalRef, isRecord, readIndex, readSidecar, rewriteRefs, splitRef } from './canvas.ts'
import { DesignError } from './pack.ts'
import { DESIGN_RUNTIME } from './runtime.ts'

export type RenderCauseKind = 'unknown-tag' | 'script-error' | 'network-font' | 'network' | 'unmapped-blob' | 'outside' | 'no-runtime' | 'no-chrome' | 'chrome'
export type RenderCause = { kind: RenderCauseKind; text: string }
/** One artboard as render.json names it: its PNG (from the out folder) and size when drawn, else its cause. */
export type RenderedBoard = {
  file: string
  title: string | null
  w: number
  h: number
  page: boolean
  png: string | null
  size: { width: number; height: number } | null
  cause: RenderCause | null
  /** Font families the artboard names that did not load: the page fell back to another font. */
  fallbacks: string[]
}
export type RenderResult = { schema: 1; folder: string; chrome: string | null; artboards: RenderedBoard[] }

export const RENDER_FILE = 'render.json'
/** The runtime's file name beside each artboard, as the viewer serves it. */
export const SUPPORT_FILE = 'support.js'
const NETWORK_FONT = /fonts\.(googleapis|gstatic)\.com|\.(woff2?|ttf|otf)([?#]|$)/i
const NETWORK = /^(https?|wss?|ftp):/i

/** Where an artboard's PNG goes, from the out folder: its path, `.dc.html` made `.png`. */
export const pngOf = (file: string): string => file.replace(/\.dc\.html$/, '.png')

/** What the page says once it has loaded: the runtime's verdict, its errors, and its height. */
const STATUS_SCRIPT = `(async () => {
  await document.fonts.ready
  await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((done) => { img.onload = img.onerror = done }))))
  const failed = [...document.fonts].filter((face) => face.status === 'error').map((face) => face.family.replace(/^["']|["']$/g, ''))
  const body = document.body
  return { render: window.__dcRender || null, errors: window.__dcErrors || [], failed: [...new Set(failed)], height: Math.ceil(Math.max(document.documentElement.scrollHeight, body ? body.scrollHeight : 0)) }
})()`

type Status = { render: { ok: boolean; kind?: string; error?: string } | null; errors: string[]; failed: string[]; height: number }

/** The blobs an artboard names that design.json does not map, and its text with the mapped ones written as their files. */
export function mapBlobs(file: string, text: string, assets: Record<string, string>): { text: string; unmapped: string[] } {
  const byId = new Map(Object.entries(assets).map(([asset, id]) => [id, asset]))
  const unmapped: string[] = []
  const out = rewriteRefs(text, (ref) => {
    if (!ref.raw.startsWith(BLOB_PREFIX)) return null
    const { path, suffix } = splitRef(ref.raw)
    const id = path.slice(BLOB_PREFIX.length)
    const asset = byId.get(id)
    if (asset === undefined) {
      if (!unmapped.includes(id)) unmapped.push(id)
      return null
    }
    return canonicalRef(file, asset) + suffix
  })
  return { text: out, unmapped }
}

const insideStage = (file: string, root: string): boolean => {
  const rel = relative(root, file)
  return rel !== '' && !rel.startsWith('..') && !rel.startsWith(sep) && !/^[A-Za-z]:/.test(rel)
}

/** The cause of a page that loaded: what it reached, then the runtime's verdict. */
function causeOf(status: Status, reached: string[], stage: string): RenderCause | null {
  const network = reached.filter((url) => NETWORK.test(url))
  const fonts = network.filter((url) => NETWORK_FONT.test(url))
  if (fonts.length > 0) return { kind: 'network-font', text: `it fetches a font from the network (${fonts[0]}): put the font in assets/ and name it with @font-face` }
  if (network.length > 0) return { kind: 'network', text: `it reaches the network (${network[0]}), which an offline render refuses` }
  const outside = reached.filter((url) => /^file:/i.test(url)).map((url) => {
    try {
      return fileURLToPath(url)
    } catch {
      return url
    }
  }).filter((file) => !insideStage(file, stage))
  if (outside.length > 0) return { kind: 'outside', text: `it reads a file outside the design folder (${(outside[0] as string).split(sep).join('/')})` }
  if (status.render === null) return { kind: 'no-runtime', text: 'it does not load ./support.js: keep the head line <script src="./support.js"></script> exactly' }
  if (!status.render.ok) return { kind: status.render.kind === 'unknown-tag' ? 'unknown-tag' : 'script-error', text: status.render.error ?? 'its script fails' }
  return null
}

/** Draws one artboard in its own page: its PNG, or why not. */
async function renderBoard(browser: Browser, url: string, w: number, h: number, page: boolean, stage: string): Promise<{ png: Buffer | null; height: number; cause: RenderCause | null; failed: string[] }> {
  const tab: Page = await browser.newPage(w, h)
  const reached: string[] = []
  const off = browser.on((m) => {
    if (m.sessionId !== tab.sid) return
    const seen = m.method === 'Network.requestWillBeSent' || m.method === 'Fetch.requestPaused' ? String(m.params?.request?.url ?? '') : m.method === 'Network.webSocketCreated' ? String(m.params?.url ?? '') : ''
    if (seen !== '' && !/^(data|blob|about):/i.test(seen) && !reached.includes(seen)) reached.push(seen)
  })
  try {
    await tab.goto(url)
    const status = await tab.eval<Status>(STATUS_SCRIPT)
    const cause = causeOf(status, reached, stage)
    if (cause !== null) return { png: null, height: h, cause, failed: status.failed }
    const height = page ? Math.max(40, status.height) : h
    if (height !== h) await tab.send('Emulation.setDeviceMetricsOverride', { width: w, height, deviceScaleFactor: 1, mobile: false })
    return { png: await tab.png({ width: w, height }), height, cause: null, failed: status.failed }
  } finally {
    off()
    await tab.send('Page.close').catch(() => {})
  }
}

/** Renders every artboard of `folder` into `out`; writes and returns render.json. */
export async function renderDesign(folderArg: string, outArg: string, { env = process.env, log = () => {} }: { env?: NodeJS.ProcessEnv; log?: (line: string) => void } = {}): Promise<RenderResult> {
  const folder = resolve(folderArg)
  const out = resolve(outArg)
  if (!existsSync(join(folder, INDEX_FILE))) throw new DesignError(`${folder}: no ${INDEX_FILE}: not a design folder`, 1)
  let rawIndex: unknown
  try {
    rawIndex = JSON.parse(readFileSync(join(folder, INDEX_FILE), 'utf8'))
  } catch {
    throw new DesignError(`${INDEX_FILE}: not JSON`, 1)
  }
  const { index, faults } = readIndex(rawIndex)
  if (index === null) throw new DesignError(faults.join('; '), 1)
  let assets: Record<string, string> = {}
  if (existsSync(join(folder, SIDECAR_FILE))) {
    try {
      const { sidecar } = readSidecar(JSON.parse(readFileSync(join(folder, SIDECAR_FILE), 'utf8')), new Set(Object.keys(index.boards)))
      if (sidecar !== null) assets = sidecar.assets
    } catch {
      // a design.json that does not read maps no blob: an artboard that names one says so
    }
  }
  const boards = index.order.filter((file) => isRecord(index.boards[file]))
  const entries: RenderedBoard[] = boards.map((file) => {
    const meta = index.boards[file] as Record<string, unknown>
    return { file, title: typeof meta['title'] === 'string' ? meta['title'] : null, w: Math.round(meta['w'] as number), h: Math.round(meta['h'] as number), page: meta['expand'] === 'fill', png: null, size: null, cause: null, fallbacks: [] }
  })
  mkdirSync(out, { recursive: true })
  for (const entry of entries) rmSync(join(out, pngOf(entry.file)), { force: true })

  // the staging copy: the runtime beside each artboard, each mapped blob as its file
  const stage = realpathSync(mkdtempSync(join(tmpdir(), 'grimoire-design-render-')))
  holdPath(stage)
  let chrome: string | null = null
  try {
    cpSync(folder, stage, { recursive: true, filter: (from) => from === folder || !basename(from).startsWith('.') })
    for (const dir of new Set(boards.map((file) => posix.dirname(file)))) writeFileSync(join(stage, dir, SUPPORT_FILE), DESIGN_RUNTIME)
    for (const entry of entries) {
      const at = join(stage, entry.file)
      if (!existsSync(at)) {
        entry.cause = { kind: 'script-error', text: `${entry.file} is listed in ${INDEX_FILE} and missing` }
        continue
      }
      const mapped = mapBlobs(entry.file, readFileSync(at, 'utf8'), assets)
      if (mapped.unmapped.length > 0) entry.cause = { kind: 'unmapped-blob', text: `it names ${mapped.unmapped.map((id) => `${BLOB_PREFIX}${id}`).join(', ')}, which ${SIDECAR_FILE} does not map to a file under assets/: pull it with design.mjs unpack` }
      else writeFileSync(at, mapped.text)
    }
    const todo = entries.filter((entry) => entry.cause === null)
    if (todo.length > 0) {
      let browser: Browser | null = null
      try {
        const found = findChrome(env)
        browser = await Browser.launch(found.path, { offline: true, fileAccess: true })
        chrome = await browser.version()
      } catch (error) {
        const kind: RenderCauseKind = error instanceof ToolMissing ? 'no-chrome' : 'chrome'
        for (const entry of todo) entry.cause = { kind, text: (error as Error).message }
      }
      if (browser !== null) {
        try {
          for (const entry of todo) {
            log(`design render: ${entry.file}`)
            try {
              const drawn = await renderBoard(browser, pathToFileURL(join(stage, entry.file)).href, entry.w, entry.h, entry.page, stage)
              entry.fallbacks = drawn.failed
              if (drawn.cause !== null || drawn.png === null) entry.cause = drawn.cause
              else {
                const png = pngOf(entry.file)
                mkdirSync(dirname(join(out, png)), { recursive: true })
                writeFileSync(join(out, png), drawn.png)
                entry.png = png
                entry.size = { width: entry.w, height: drawn.height }
              }
            } catch (error) {
              entry.cause = { kind: 'chrome', text: (error as Error).message }
            }
          }
        } finally {
          await browser.close()
        }
      }
    }
  } finally {
    rmSync(stage, { recursive: true, force: true })
    dropPath(stage)
  }
  const result: RenderResult = { schema: 1, folder, chrome, artboards: entries }
  writeFileSync(join(out, RENDER_FILE), `${JSON.stringify(result, null, 2)}\n`)
  return result
}
