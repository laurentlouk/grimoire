// ════════════════════════════════════════════════════════════════════════════
//  design · a Claude Design canvas kept in git: its files, its index and grimoire's sidecar
// ════════════════════════════════════════════════════════════════════════════
//
//  A design folder (`docs/specs/<date>-<topic>.design/`, spec D2) holds:
//    - the canvas's own files, as the Design type writes them under `project/`: `canvas.json`, the
//      index, and one `<Name>.dc.html` per artboard (folders allowed), plus any support file;
//    - `assets/`, the pictures and fonts the artboards name by a relative path (`assets/x.png`, or
//      `../assets/x.png` from an artboard in a folder). On the canvas they are uploads, `/_blob/<id>`;
//    - `ds/<folder>/`, a design system installed as the type installs one: its files, published as
//      files, and a `designSystems` record in the index. `design.mjs today` installs the app's;
//    - `design.json`, grimoire's sidecar: what each artboard stands for, and the canvas it was synced
//      with (D2, D3);
//    - `changes/`, the changes canvas video out writes (sigma-canvas spec, D5): a design folder of its
//      own, before and after per changed screen, published apart when the owner asks.
//  The shapes come from the Design type's own reference (describe_type: its instructions and
//  `reference/format.md`). Nothing here guesses past them: an unknown key of the index is kept as it is.

import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync } from 'node:fs'
import { join, posix } from 'node:path'
import { CHANGES_DIR } from './changes-dir.ts'

export type Role = 'today' | 'new' | 'changed'
/**
 * Where a today artboard was copied from: the app canvas's artboard (its path from the hub) and the
 * state's tree hash in sigma.json then (docs/specs/2026-12-10-sigma-canvas-design.md, D7). `check --hub`
 * says when the app canvas's hash moved on.
 */
export type TodaySource = { artboard: string; treeHash: string }
/** A box of an artboard the app does not control (a map, a photo, a live number), in its pixels, and why: `match` leaves it out. */
export type IgnoreBox = { x: number; y: number; w: number; h: number; why: string }
export type BoardMeta = { role: Role; state: string | null; route: string | null; source?: TodaySource; ignore?: IgnoreBox[] }
/** The canvas a folder was last synced with: its slug, its version, and each canvas file's sha256 then (git's form). */
export type CanvasRecord = { slug: string; version: string; synced: Record<string, string> }
/**
 * D2's shape, and `assetHashes`: each uploaded asset's sha256 when it was uploaded, so a file changed
 * since is uploaded again rather than shown from its stale blob.
 */
export type Sidecar = { schema: 1; spec: string | null; canvas: CanvasRecord | null; assets: Record<string, string>; assetHashes?: Record<string, string>; boards: Record<string, BoardMeta> }
export type CanvasIndex = { v: number; boards: Record<string, Record<string, unknown>>; order: string[] } & Record<string, unknown>

export const INDEX_FILE = 'canvas.json'
export const SIDECAR_FILE = 'design.json'
export const ASSETS_DIR = 'assets'
/** Where a design system is installed on the canvas: `ds/<folder>/`, its files published as files. */
export const DS_DIR = 'ds'
/** Where an upload lives on the canvas: `/_blob/<id>`. */
export const BLOB_PREFIX = '/_blob/'
/** The largest side of an artboard, in CSS pixels: a frame's `w` and `h`, and a page's height as drawn. */
export const MAX_SIDE = 8000
/** Files a pack rewrites and a check scans: the rest is copied as bytes. */
const TEXT_EXTENSIONS = new Set(['.html', '.css', '.js', '.json', '.svg', '.md', '.txt'])

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
export const isTextFile = (file: string): boolean => TEXT_EXTENSIONS.has(posix.extname(file).toLowerCase())
export const sha256 = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex')

/** Sorted posix paths of the regular files under `dir`, dot files and symlinks left out; `skip` says which top-level names to leave out. */
export function listFiles(dir: string, skip: ReadonlySet<string> = new Set()): string[] {
  const out: string[] = []
  const walk = (abs: string, rel: string): void => {
    for (const name of readdirSync(abs).sort()) {
      if (name.startsWith('.') || (rel === '' && skip.has(name))) continue
      const child = join(abs, name)
      const childRel = rel === '' ? name : `${rel}/${name}`
      const stat = lstatSync(child)
      if (stat.isDirectory()) walk(child, childRel)
      else if (stat.isFile()) out.push(childRel)
    }
  }
  if (existsSync(dir)) walk(dir, '')
  return out.sort()
}

/** The canvas's files in a design folder: everything but `design.json`, `assets/` and the changes canvas (`changes/`). */
export const canvasFiles = (folder: string): string[] => listFiles(folder, new Set([SIDECAR_FILE, ASSETS_DIR, CHANGES_DIR]))
/** The folder's assets, as `assets/<file>`. */
export const assetFiles = (folder: string): string[] => listFiles(join(folder, ASSETS_DIR)).map((file) => `${ASSETS_DIR}/${file}`)

const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/
/** An artboard's path, as the type names them: ends `.dc.html`; each segment starts with a letter, a digit or `_`. */
export const isArtboardPath = (file: string): boolean => file.endsWith('.dc.html') && file.split('/').every((segment) => SEGMENT.test(segment) && segment !== '..')
/** An artboard that shows on the canvas: every `.dc.html` but a design system's (`ds/`). */
export const showsOnCanvas = (file: string): boolean => file.endsWith('.dc.html') && !file.startsWith('ds/')

const PAGE_ID = /^[A-Za-z0-9_-]{1,40}$/
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** canvas.json checked against the index's shape: v, boards, order, and pages, notes and launch when present. */
export function readIndex(raw: unknown): { index: CanvasIndex | null; faults: string[] } {
  const fault = (why: string): string => `${INDEX_FILE}: ${why}`
  if (!isRecord(raw)) return { index: null, faults: [fault('not an object')] }
  const faults: string[] = []
  const v = raw['v']
  if (!Number.isInteger(v) || (v as number) < 1) faults.push(fault('v must be a whole number from 1'))
  const pageIds = new Set<string>()
  if (raw['pages'] !== undefined) {
    const pages = raw['pages']
    if (!Array.isArray(pages) || pages.length > 40) faults.push(fault('pages must be a list of at most 40 { id, name }'))
    else pages.forEach((page, i) => {
      if (!isRecord(page) || typeof page['id'] !== 'string' || !PAGE_ID.test(page['id']) || typeof page['name'] !== 'string') faults.push(fault(`pages[${i}]: needs an id of 1 to 40 letters, digits, _ or -, and a name`))
      else if (pageIds.has(page['id'])) faults.push(fault(`pages[${i}]: the id ${page['id']} is listed twice`))
      else pageIds.add(page['id'])
    })
  }
  const boards = raw['boards']
  if (!isRecord(boards)) faults.push(fault('boards must be an object'))
  else for (const key of Object.keys(boards).sort()) {
    const where = `boards[${JSON.stringify(key)}]`
    const board = boards[key]
    if (!isArtboardPath(key)) faults.push(fault(`${where}: not an artboard path: it ends .dc.html, and each folder and the name start with a letter, a digit or _, then only those, "." and "-"`))
    if (!isRecord(board)) { faults.push(fault(`${where}: must be an object`)); continue }
    if (!finite(board['x']) || !finite(board['y'])) faults.push(fault(`${where}: x and y must be numbers`))
    const { w, h } = board
    if (!finite(w) || !finite(h) || w < 40 || w > MAX_SIDE || h < 40 || h > MAX_SIDE) faults.push(fault(`${where}: w and h must be numbers from 40 to ${MAX_SIDE}`))
    if (board['page'] !== undefined && !(typeof board['page'] === 'string' && pageIds.has(board['page']))) faults.push(fault(`${where}: page ${JSON.stringify(board['page'])} is not in pages`))
    if (board['expand'] !== undefined && board['expand'] !== 'fill') faults.push(fault(`${where}: expand must be "fill"`))
  }
  const order = raw['order']
  if (!Array.isArray(order) || !order.every((entry) => typeof entry === 'string')) faults.push(fault('order must be a list of artboard paths'))
  else if (isRecord(boards)) {
    const listed = new Set(Object.keys(boards))
    const twice = order.filter((entry, i) => order.indexOf(entry) !== i)
    if (twice.length > 0) faults.push(fault(`order lists ${[...new Set(twice)].join(', ')} twice`))
    const onlyBoards = [...listed].filter((key) => !order.includes(key)).sort()
    const onlyOrder = [...new Set(order as string[])].filter((key) => !listed.has(key)).sort()
    if (onlyBoards.length > 0 || onlyOrder.length > 0) {
      const parts = [onlyBoards.length > 0 ? `only in boards: ${onlyBoards.join(', ')}` : '', onlyOrder.length > 0 ? `only in order: ${onlyOrder.join(', ')}` : ''].filter((part) => part !== '')
      faults.push(fault(`order and boards must list the same artboards: ${parts.join('; ')}`))
    }
  }
  if (raw['notes'] !== undefined) {
    const notes = raw['notes']
    if (!isRecord(notes)) faults.push(fault('notes must be an object'))
    else for (const id of Object.keys(notes).sort()) {
      const note = notes[id]
      if (!PAGE_ID.test(id)) faults.push(fault(`notes[${JSON.stringify(id)}]: an id is 1 to 40 letters, digits, _ or -`))
      if (!isRecord(note) || !finite(note['x']) || !finite(note['y']) || typeof note['text'] !== 'string') faults.push(fault(`notes[${JSON.stringify(id)}]: needs x, y and text`))
    }
  }
  const launch = raw['launch']
  if (launch !== undefined) {
    const view = isRecord(launch) ? launch['view'] : undefined
    if (!isRecord(launch) || (view !== 'canvas' && view !== 'focused')) faults.push(fault('launch must be { "view": "canvas" }, { "view": "canvas", "page": <a page id> } or { "view": "focused", "file": <an artboard> }'))
    else if (view === 'canvas' && launch['page'] !== undefined && !(typeof launch['page'] === 'string' && pageIds.has(launch['page']))) faults.push(fault(`launch.page ${JSON.stringify(launch['page'])} is not in pages`))
    else if (view === 'focused' && launch['page'] !== undefined) faults.push(fault('launch.page goes with { "view": "canvas" } only: a focused launch opens its file'))
    else if (view === 'focused' && !(typeof launch['file'] === 'string' && isRecord(boards) && launch['file'] in boards)) faults.push(fault(`launch.file ${JSON.stringify(launch['file'])} is not an artboard`))
  }
  return { index: faults.length === 0 ? (raw as CanvasIndex) : null, faults }
}

const ROLES: readonly string[] = ['today', 'new', 'changed']
/** A Sigma state, as design.json names one: sigma://<app>/<platform>/<state>, no element path. */
export const STATE_REF = /^sigma:\/\/([^/#\s]+)\/(ios|android|web)\/([^/#\s]+)$/
/** A blob id, as design.json keeps one. */
export const BLOB_ID = /^[A-Za-z0-9_.-]+$/
const SHA256 = /^[0-9a-f]{64}$/
/** The end of the fault of a today artboard with no source: `design.mjs today` fills it, so it reads past it. */
export const UNSOURCED = 'a today artboard is copied from the app canvas: fill it with design.mjs today'

/** A box of an `ignore` list: whole numbers of pixels or not, never negative, with a size and a reason. */
const isIgnoreBox = (box: unknown): box is IgnoreBox => isRecord(box)
  && ['x', 'y', 'w', 'h'].every((key) => typeof box[key] === 'number' && Number.isFinite(box[key]) && (box[key] as number) >= 0)
  && (box['w'] as number) > 0 && (box['h'] as number) > 0 && typeof box['why'] === 'string' && box['why'].trim() !== ''

/** design.json checked against D2's shape; `boards` are the index's artboards, null when the index is broken. */
export function readSidecar(raw: unknown, boards: ReadonlySet<string> | null): { sidecar: Sidecar | null; faults: string[] } {
  const fault = (why: string): string => `${SIDECAR_FILE}: ${why}`
  if (!isRecord(raw)) return { sidecar: null, faults: [fault('not an object')] }
  const faults: string[] = []
  if (raw['schema'] !== 1) faults.push(fault('schema must be 1'))
  if (raw['spec'] !== null && typeof raw['spec'] !== 'string') faults.push(fault('spec must be a path or null'))
  const canvas = raw['canvas']
  if (canvas !== null) {
    const synced = isRecord(canvas) ? canvas['synced'] : undefined
    const ok = isRecord(canvas) && typeof canvas['slug'] === 'string' && canvas['slug'] !== '' && typeof canvas['version'] === 'string' && canvas['version'] !== ''
      && isRecord(synced) && Object.values(synced).every((hash) => typeof hash === 'string' && SHA256.test(hash))
    if (!ok) faults.push(fault('canvas must be null or { slug, version, synced: { <file>: <sha256> } }'))
  }
  const assets = raw['assets']
  if (!isRecord(assets)) faults.push(fault('assets must map a file under assets/ to its blob id'))
  else for (const file of Object.keys(assets).sort()) {
    const where = `assets[${JSON.stringify(file)}]`
    if (!file.startsWith(`${ASSETS_DIR}/`) || posix.normalize(file) !== file) faults.push(fault(`${where}: not a file under assets/`))
    const id = assets[file]
    if (typeof id !== 'string' || !BLOB_ID.test(id)) faults.push(fault(`${where}: the blob id must be letters, digits, ".", "_" or "-"`))
  }
  const hashes = raw['assetHashes']
  if (hashes !== undefined && !(isRecord(hashes) && Object.entries(hashes).every(([file, hash]) => file.startsWith(`${ASSETS_DIR}/`) && typeof hash === 'string' && SHA256.test(hash)))) {
    faults.push(fault('assetHashes must map a file under assets/ to the sha256 it had when uploaded'))
  }
  const metas = raw['boards']
  if (!isRecord(metas)) faults.push(fault('boards must be an object'))
  else for (const key of Object.keys(metas).sort()) {
    const where = `boards[${JSON.stringify(key)}]`
    const meta = metas[key]
    if (boards !== null && !boards.has(key)) faults.push(fault(`${where}: not an artboard of ${INDEX_FILE}`))
    if (!isRecord(meta)) { faults.push(fault(`${where}: must be { role, state, route }`)); continue }
    const state = meta['state'] ?? null
    const route = meta['route'] ?? null
    if (typeof meta['role'] !== 'string' || !ROLES.includes(meta['role'])) faults.push(fault(`${where}: role must be today, new or changed`))
    if (state !== null && !(typeof state === 'string' && STATE_REF.test(state))) faults.push(fault(`${where}: state must be sigma://<app>/<platform>/<state> or null`))
    if (route !== null && !(typeof route === 'string' && route.startsWith('/'))) faults.push(fault(`${where}: route must be a path that starts with / or null`))
    if (meta['role'] === 'today' && state === null) faults.push(fault(`${where}: a today artboard names the state it shows`))
    const source = meta['source']
    if (source === undefined) {
      if (meta['role'] === 'today') faults.push(fault(`${where}: ${UNSOURCED}`))
    } else if (meta['role'] !== 'today') faults.push(fault(`${where}: only a today artboard has a source`))
    else if (!isRecord(source) || typeof source['artboard'] !== 'string' || !source['artboard'].endsWith('.dc.html') || typeof source['treeHash'] !== 'string' || source['treeHash'] === '') {
      faults.push(fault(`${where}: source must be { artboard: <the app canvas's .dc.html, from the hub>, treeHash }`))
    }
    const ignore = meta['ignore']
    if (ignore === undefined) continue
    if (meta['role'] === 'today') faults.push(fault(`${where}: a today artboard is not compared: only a new or changed one has an ignore`))
    else if (!Array.isArray(ignore) || ignore.length === 0 || !ignore.every(isIgnoreBox)) faults.push(fault(`${where}: ignore must list boxes { x, y, w, h, why }, each with a size and why the app does not control it`))
  }
  return { sidecar: faults.length === 0 ? (raw as Sidecar) : null, faults }
}

/** design.json as the tool writes it: 2-space JSON and a final newline. */
export const sidecarText = (sidecar: Sidecar): string => `${JSON.stringify(sidecar, null, 2)}\n`

// ── references ──
//
//  A reference is a token between quotes or in url(…), with no space in it: `src="assets/x.png"`,
//  `url(assets/x.png)`, `fetch('assets/x.json')`, and a link into an installed system,
//  `href="ds/<folder>/tokens.css"`. Only a token that names an asset or a blob is ever rewritten, so
//  every other byte of a file is kept.

export type Ref = { raw: string; start: number; line: number }
const TOKEN = /(["'(])\s*([^"'()\s]+?)\s*(?=["')])/g

/** A path that starts in an installed system's folder: `ds/…`, `./ds/…`, `../ds/…`. */
const INTO_DS = new RegExp(`^(?:\\./)?(?:\\.\\./)*${DS_DIR}/`)

/** Each token of `text` that names `assets/`, `ds/` or a blob, with its offset and line. */
export function references(text: string): Ref[] {
  const refs: Ref[] = []
  for (const match of text.matchAll(TOKEN)) {
    const raw = match[2] ?? ''
    if (!raw.includes(`${ASSETS_DIR}/`) && !raw.startsWith(BLOB_PREFIX) && !INTO_DS.test(raw)) continue
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('//')) continue
    const start = (match.index ?? 0) + match[0].indexOf(raw, 1)
    refs.push({ raw, start, line: text.slice(0, start).split('\n').length })
  }
  return refs
}

/** A reference split into its path and what follows it (`?…`, `#…`). */
export const splitRef = (raw: string): { path: string; suffix: string } => {
  const cut = raw.search(/[?#]/)
  return cut < 0 ? { path: raw, suffix: '' } : { path: raw.slice(0, cut), suffix: raw.slice(cut) }
}

/** The folder-relative file a reference written in `file` points at: `/` is the canvas's root. */
export const resolveRef = (file: string, refPath: string): string => (refPath.startsWith('/') ? posix.normalize(refPath.slice(1)) : posix.normalize(posix.join(posix.dirname(file), refPath)))

/** How `file` names `target`: the plain relative path, the one form pack and unpack map. */
export const canonicalRef = (file: string, target: string): string => posix.relative(posix.join('/', posix.dirname(file)), posix.join('/', target))

/** `text` with each reference replaced by `swap(ref)`, or kept when it returns null. */
export function rewriteRefs(text: string, swap: (ref: Ref) => string | null): string {
  let out = ''
  let at = 0
  for (const ref of references(text)) {
    const next = swap(ref)
    if (next === null) continue
    out += text.slice(at, ref.start) + next
    at = ref.start + ref.raw.length
  }
  return out + text.slice(at)
}
