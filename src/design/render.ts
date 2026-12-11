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
//    3. Once the fonts and the pictures are in, and a short quiet window (QUIET_MS) has passed for a
//       late error, the runtime's verdict is read. A drawn artboard becomes
//       `<out>/<path without .dc.html>.png`.
//  An artboard is not drawn, and has no PNG, when (its `cause` in render.json):
//    - `unknown-tag`: its template holds a tag the format does not name;
//    - `script-error`: its script, a bundle's, or the drawing throws, or an error comes after it is
//      drawn (a timer that throws, a promise no one catches);
//    - `network-font`: it fetches a font from the network (a font goes in assets/);
//    - `network`: it reaches the network for anything else;
//    - `unmapped-blob`: it names a `/_blob/<id>` design.json does not map to a file;
//    - `outside`: it reads a file outside the design folder, or a link in it that leads outside,
//      nowhere, or to a folder (such a link is never copied to the staging folder: a link to a file
//      inside the folder is copied as that file);
//    - `too-tall`: a page whose height at its width is past MAX_SIDE;
//    - `no-runtime`: it does not load `./support.js`, the head line every artboard keeps;
//    - `no-chrome` or `chrome`: no Chrome on the machine, or Chrome failed on it.
//  render.json names every artboard of canvas.json's order, drawn or not, and why. A PNG from an
//  earlier render, and the earlier render.json, are deleted before any work: a stale picture is never
//  shown, even when the render then fails. Each PNG and render.json is written whole (a temp file in
//  the same folder, then a rename), so a reader never sees half of one.

import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, posix, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Browser, ToolMissing, findChrome } from '../reel/chrome.ts'
import type { Page } from '../reel/chrome.ts'
import { dropPath, holdPath } from '../reel/held.ts'
import { BLOB_PREFIX, INDEX_FILE, MAX_SIDE, SIDECAR_FILE, canonicalRef, isRecord, readIndex, readSidecar, rewriteRefs, splitRef } from './canvas.ts'
import { DesignError } from './pack.ts'
import { DESIGN_RUNTIME } from './runtime.ts'

export type RenderCauseKind = 'unknown-tag' | 'script-error' | 'network-font' | 'network' | 'unmapped-blob' | 'outside' | 'too-tall' | 'no-runtime' | 'no-chrome' | 'chrome'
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

/** How long a page stays quiet, once its fonts and pictures are in, before its verdict is read: a late error shows. */
export const QUIET_MS = 150

/** What the page says once it has loaded and been quiet a moment: the runtime's verdict, its errors, and its height. */
const STATUS_SCRIPT = `(async () => {
  await document.fonts.ready
  await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((done) => { img.onload = img.onerror = done }))))
  await new Promise((done) => setTimeout(done, ${QUIET_MS}))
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

/**
 * A link in the design folder a render does not follow: one that leads outside the folder, nowhere,
 * or to a folder (which could loop). Its path from the folder, with `/`, and why, as a cause says it.
 * It is never copied to the staging folder; an artboard that reads it is refused (`outside`).
 */
export type EscapingLink = { rel: string; why: string }

/** The escaping link a read of `file` in the staging folder goes through, if any: the file is the link, or under it. */
const linkAt = (file: string, stage: string, links: readonly EscapingLink[]): EscapingLink | null => {
  const rel = relative(stage, file).split(sep).join('/')
  return links.find((link) => rel === link.rel || rel.startsWith(`${link.rel}/`)) ?? null
}

/** The cause of a page that loaded: what it reached, then the runtime's verdict. */
function causeOf(status: Status, reached: string[], stage: string, links: readonly EscapingLink[] = []): RenderCause | null {
  const network = reached.filter((url) => NETWORK.test(url))
  const fonts = network.filter((url) => NETWORK_FONT.test(url))
  if (fonts.length > 0) return { kind: 'network-font', text: `it fetches a font from the network (${fonts[0]}): put the font in assets/ and name it with @font-face` }
  if (network.length > 0) return { kind: 'network', text: `it reaches the network (${network[0]}), which an offline render refuses` }
  const files = reached.filter((url) => /^file:/i.test(url)).map((url) => {
    try {
      return fileURLToPath(url)
    } catch {
      return url
    }
  })
  const outside = files.filter((file) => !insideStage(file, stage))
  if (outside.length > 0) return { kind: 'outside', text: `it reads a file outside the design folder (${(outside[0] as string).split(sep).join('/')})` }
  for (const file of files) {
    const link = linkAt(file, stage, links)
    if (link !== null) return { kind: 'outside', text: `it reads ${link.rel}, a link ${link.why}` }
  }
  if (status.render === null) return { kind: 'no-runtime', text: 'it does not load ./support.js: keep the head line <script src="./support.js"></script> exactly' }
  if (!status.render.ok) return { kind: status.render.kind === 'unknown-tag' ? 'unknown-tag' : 'script-error', text: status.render.error ?? 'its script fails' }
  if (status.errors.length > 0) return { kind: 'script-error', text: `it fails after it is drawn: ${status.errors[0]}` }
  return null
}

/** `data` written whole at `file`: a temp file in the same folder, then a rename. */
function writeWhole(file: string, data: string | Buffer): void {
  const temp = join(dirname(file), `.${basename(file)}.tmp-${process.pid}`)
  try {
    writeFileSync(temp, data)
    renameSync(temp, file)
  } finally {
    rmSync(temp, { force: true })
  }
}

/**
 * The links of the design folder `root` (its real path) a render does not follow, each with why;
 * `skip` says whether a path is left out of the copy anyway. A link to a file inside the folder is
 * followed: the copy holds that file.
 */
export function escapingLinks(root: string, skip: (path: string) => boolean = () => false): EscapingLink[] {
  const found: EscapingLink[] = []
  const walk = (dir: string): void => {
    let names: string[]
    try {
      names = readdirSync(dir).sort()
    } catch {
      return
    }
    for (const name of names) {
      const at = join(dir, name)
      if (skip(at)) continue
      const stat = lstatSync(at)
      if (stat.isSymbolicLink()) {
        let real: string | null = null
        try {
          real = realpathSync(at)
        } catch {
          real = null
        }
        const rel = relative(root, at).split(sep).join('/')
        if (real === null) found.push({ rel, why: `that leads nowhere (${readlinkSync(at)})` })
        else if (real !== root && !insideStage(real, root)) found.push({ rel, why: `that leads outside the design folder (${real.split(sep).join('/')})` })
        else if (statSync(real).isDirectory()) found.push({ rel, why: `to a folder (${relative(root, real).split(sep).join('/') || '.'}), which a render does not follow` })
      } else if (stat.isDirectory()) walk(at)
    }
  }
  walk(root)
  return found
}

/** Draws one artboard in its own page: its PNG, or why not. */
async function renderBoard(browser: Browser, url: string, w: number, h: number, page: boolean, stage: string, links: readonly EscapingLink[]): Promise<{ png: Buffer | null; height: number; cause: RenderCause | null; failed: string[] }> {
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
    const cause = causeOf(status, reached, stage, links)
    if (cause !== null) return { png: null, height: h, cause, failed: status.failed }
    if (page && status.height > MAX_SIDE) return { png: null, height: h, cause: { kind: 'too-tall', text: `the page is ${status.height} px tall at its width of ${w} px, past the ${MAX_SIDE} px a render draws: split it into artboards` }, failed: status.failed }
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
  // an earlier render never outlives this one, even when this one then fails
  mkdirSync(out, { recursive: true })
  rmSync(join(out, RENDER_FILE), { force: true })
  for (const entry of entries) rmSync(join(out, pngOf(entry.file)), { force: true })

  // the staging copy: no link (each one inside the folder copied as its file), the runtime beside each
  // artboard, each mapped blob as its file
  const real = realpathSync(folder)
  const hidden = (path: string): boolean => path !== real && basename(path).startsWith('.')
  const links = escapingLinks(real, hidden)
  const refused = new Set(links.map((link) => join(real, ...link.rel.split('/'))))
  const stage = realpathSync(mkdtempSync(join(tmpdir(), 'grimoire-design-render-')))
  holdPath(stage)
  let chrome: string | null = null
  try {
    cpSync(real, stage, { recursive: true, dereference: true, filter: (from) => !hidden(from) && !refused.has(from) })
    for (const dir of new Set(boards.map((file) => posix.dirname(file)))) {
      if (existsSync(join(stage, dir))) writeFileSync(join(stage, dir, SUPPORT_FILE), DESIGN_RUNTIME)
    }
    for (const entry of entries) {
      const at = join(stage, entry.file)
      const link = linkAt(at, stage, links)
      if (link !== null) {
        entry.cause = { kind: 'outside', text: `it is read through ${link.rel}, a link ${link.why}` }
        continue
      }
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
              const drawn = await renderBoard(browser, pathToFileURL(join(stage, entry.file)).href, entry.w, entry.h, entry.page, stage, links)
              entry.fallbacks = drawn.failed
              if (drawn.cause !== null || drawn.png === null) entry.cause = drawn.cause
              else {
                const png = pngOf(entry.file)
                mkdirSync(dirname(join(out, png)), { recursive: true })
                writeWhole(join(out, png), drawn.png)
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
  writeWhole(join(out, RENDER_FILE), `${JSON.stringify(result, null, 2)}\n`)
  return result
}
