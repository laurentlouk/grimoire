// ════════════════════════════════════════════════════════════════════════════
//  sigma · web · the bytes a page drew from the app's own server, kept by content
// ════════════════════════════════════════════════════════════════════════════
//
//  A canvas loads nothing from a server (spec docs/specs/2026-12-11-sigma-web-canvas-design.md, W7
//  and W8), and the dev server is gone once the capture ends. So while it runs, each page's fonts
//  and same-origin images are read once and kept in the capture folder, named by their content:
//    • an image the tree names on the app's own server (an `<img>`, a CSS background), read from
//      the dev server, at most `MAX_CDN_IMAGE_BYTES`, kept as `assets/<sha256-16>.<ext>` when it is
//      a PNG, JPEG, GIF, WebP or SVG; else the tree says why;
//    • each font face the page loaded (`document.fonts`), matched to the `@font-face` rule that
//      names its file, read from the dev server, at most `MAX_FONT_BYTES`, kept as
//      `fonts/<sha256-16>.<ext>`. A face from another host is not read: its URL is kept with why.
//  The tree names them (types.ts `WebFiles`), so its hash changes with their bytes. A cross-origin
//  image is left to `sigma init`, which copies it from the asset CDN the capture config names.

import { createHash } from 'node:crypto'
import { cdnExtensionOf } from '../../canvas/cdn.ts'
import { MAX_CDN_IMAGE_BYTES, MAX_FONT_BYTES } from '../../canvas/types.ts'
import type { CollectedTree, TreeNode, WebFiles, WebFont } from '../../types.ts'

/** A font face the page loaded, as the page names it, and the URL its `@font-face` rule loads it from. */
export type LoadedFace = { family: string; weight: string; style: string; url: string }

/** In the page: each loaded font face and the URL of its `@font-face` rule's first `url()`; faces with no such rule (a `local()` one) left out. */
export const LOADED_FONTS_SCRIPT = `(() => {
  const unquote = (text) => text.trim().replace(/^["']|["']$/g, '')
  const weightOf = (text) => (text === '' || text === 'normal' ? '400' : text === 'bold' ? '700' : text)
  const rangeOf = (text) => (text === '' ? 'U+0-10FFFF' : text).toUpperCase().replace(/\\s+/g, '')
  const rules = []
  const visit = (list) => {
    for (const rule of list) {
      if (rule instanceof CSSFontFaceRule) rules.push(rule)
      else if (rule.cssRules) visit(rule.cssRules)
    }
  }
  for (const sheet of document.styleSheets) {
    try { visit(sheet.cssRules) } catch { /* a sheet of another origin cannot be read */ }
  }
  const faces = []
  for (const face of document.fonts) {
    if (face.status !== 'loaded') continue
    const rule = rules.find((candidate) => {
      const style = candidate.style
      return unquote(style.getPropertyValue('font-family')) === unquote(face.family)
        && weightOf(style.getPropertyValue('font-weight')) === weightOf(face.weight)
        && (style.getPropertyValue('font-style') || 'normal') === face.style
        && rangeOf(style.getPropertyValue('unicode-range')) === rangeOf(face.unicodeRange)
    })
    const url = rule === undefined ? null : /url\\(\\s*["']?([^"')]+)["']?\\s*\\)/.exec(rule.style.getPropertyValue('src'))?.[1]
    if (url) faces.push({ family: unquote(face.family), weight: face.weight, style: face.style, url: new URL(url, rule.parentStyleSheet?.href ?? location.href).href })
  }
  return faces
})()`

/** `woff2`, `woff`, `ttf` or `otf`, by the file's first bytes; null for anything else. */
export const fontExtensionOf = (bytes: Buffer): string | null => {
  const tag = bytes.subarray(0, 4).toString('latin1')
  if (tag === 'wOF2') return 'woff2'
  if (tag === 'wOFF') return 'woff'
  if (tag === 'OTTO') return 'otf'
  if (tag === 'true' || bytes.subarray(0, 4).equals(Buffer.from([0, 1, 0, 0]))) return 'ttf'
  return null
}

/** A CSS weight as a number: `bold` is 700, a variable face's range (`100 900`) its first; 400 for anything else. */
const weightNumberOf = (weight: string): number => {
  if (weight === 'bold') return 700
  const first = Number.parseInt(weight, 10)
  return Number.isFinite(first) ? first : 400
}

/** The bytes at `url`, at most `max`; or why there are none. */
async function readKept(url: string, max: number, fetch: typeof globalThis.fetch): Promise<Buffer | string> {
  let response: Response
  try {
    response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) })
  } catch (error) {
    return `the dev server could not be read: ${error instanceof Error ? error.message : String(error)}`
  }
  if (!response.ok) {
    await response.body?.cancel()
    return `the dev server answered ${response.status}`
  }
  const declared = Number(response.headers.get('content-length') ?? Number.NaN)
  if (Number.isFinite(declared) && declared > max) {
    await response.body?.cancel()
    return `larger than the ${max} bytes it may be`
  }
  const bytes = Buffer.from(await response.arrayBuffer())
  return bytes.length > max ? `larger than the ${max} bytes it may be` : bytes
}

const nodesOf = (node: TreeNode): TreeNode[] => [node, ...node.children.flatMap(nodesOf)]

const keptName = (bytes: Buffer, ext: string): string => `${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.${ext}`

/**
 * What keeps a capture's web files: `keep` reads what one page drew and returns its `WebFiles`. Each
 * address and URL is read once per keeper; `write` stores a file in the capture folder, once per name.
 */
export function createWebKeeper(input: { origin: string; fetch: typeof globalThis.fetch; write: (folder: 'assets' | 'fonts', name: string, bytes: Buffer) => void }) {
  const images = new Map<string, Promise<{ file: string } | { why: string }>>()
  const fonts = new Map<string, Promise<{ file: string } | { why: string }>>()
  const own = new URL(input.origin).host

  const keepImage = (address: string): Promise<{ file: string } | { why: string }> => {
    const known = images.get(address)
    if (known !== undefined) return known
    const read = (async () => {
      const bytes = await readKept(`${input.origin}${address}`, MAX_CDN_IMAGE_BYTES, input.fetch)
      if (typeof bytes === 'string') return { why: bytes }
      const ext = cdnExtensionOf(bytes)
      if (ext === null) return { why: 'not a PNG, JPEG, GIF, WebP or SVG' }
      const name = keptName(bytes, ext)
      input.write('assets', name, bytes)
      return { file: `assets/${name}` }
    })()
    images.set(address, read)
    return read
  }

  const keepFont = (url: string): Promise<{ file: string } | { why: string }> => {
    const known = fonts.get(url)
    if (known !== undefined) return known
    const read = (async () => {
      if (new URL(url).host !== own) return { why: "from another host than the app's own: left out" }
      const bytes = await readKept(url, MAX_FONT_BYTES, input.fetch)
      if (typeof bytes === 'string') return { why: bytes }
      const ext = fontExtensionOf(bytes)
      if (ext === null) return { why: 'not a WOFF2, WOFF, TrueType or OpenType font' }
      const name = keptName(bytes, ext)
      input.write('fonts', name, bytes)
      return { file: `fonts/${name}` }
    })()
    fonts.set(url, read)
    return read
  }

  return {
    /** The fonts and same-origin images of one page, kept: its tree's `web`. */
    async keep(tree: CollectedTree, faces: readonly LoadedFace[]): Promise<WebFiles> {
      const addresses = [...new Set(nodesOf(tree.root).flatMap((node) => node.images ?? []))].filter((address) => address.startsWith('/') && !address.startsWith('//')).sort()
      const kept: WebFiles['images'] = {}
      for (const address of addresses) kept[address] = await keepImage(address)
      const loaded: WebFont[] = []
      const seen = new Set<string>()
      for (const face of faces) {
        const key = `${face.family}\n${face.weight}\n${face.style}\n${face.url}`
        if (seen.has(key)) continue
        seen.add(key)
        const held = await keepFont(face.url)
        loaded.push({ family: face.family, weight: weightNumberOf(face.weight), italic: face.style !== 'normal', ...('file' in held ? { file: held.file } : { file: face.url, why: held.why }) })
      }
      loaded.sort((a, b) => (a.family < b.family ? -1 : a.family > b.family ? 1 : Number(a.italic) - Number(b.italic) || a.weight - b.weight || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0)))
      return { images: kept, fonts: loaded }
    },
  }
}
