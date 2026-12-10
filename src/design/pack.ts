// ════════════════════════════════════════════════════════════════════════════
//  design · pack, record and unpack: git is the record, the canvas is where people look (spec D3)
// ════════════════════════════════════════════════════════════════════════════
//
//  Only a session reaches the canvas (its MCP tools). These commands hold every rule, so its part is
//  a fixed sequence:
//    publish:  pack → upload_asset each file of `upload` → pack --blobs <map> → publish_files the copy
//              → record --slug --version
//    pull:     list_files + read_file each canvas file into a folder → unpack → read_asset each download
//  The version guard: design.json records the canvas's version and each file's hash at the last sync.
//  When git and the canvas both changed one file since then, unpack refuses (unless --theirs, after the
//  owner saw both sides); a file changed on one side only takes that side. pack --live refuses when the
//  canvas moved past the recorded version and git changed too (pull first). A conflict is never merged.

import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path'
import { checkFolder, readDesign } from './check.ts'
import {
  ASSETS_DIR, BLOB_ID, BLOB_PREFIX, INDEX_FILE, SIDECAR_FILE, assetFiles, canonicalRef, canvasFiles, isRecord, isTextFile, listFiles,
  resolveRef, rewriteRefs, sha256, sidecarText, splitRef,
} from './canvas.ts'
import type { Sidecar } from './canvas.ts'

/** A refusal that names its exit code: 1 refused, 2 usage, 3 the version guard. */
export class DesignError extends Error {
  code: number
  details: unknown
  constructor(message: string, code = 1, details: unknown = null) {
    super(message)
    this.code = code
    this.details = details
  }
}

/** Whether `child` is `parent` or under it. */
const inside = (child: string, parent: string): boolean => {
  const rel = relative(parent, child)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

/** The folder's sidecar, or a refusal naming the first fault. */
function sidecarOf(folder: string): Sidecar {
  const { sidecar, faults } = readDesign(folder)
  if (sidecar === null) throw new DesignError(faults.find((fault) => fault.startsWith(SIDECAR_FILE)) ?? faults[0] ?? `${SIDECAR_FILE}: not valid`)
  return sidecar
}

/** Write design.json when it changed in value: an unchanged sidecar keeps its bytes. */
function saveSidecar(folder: string, sidecar: Sidecar): void {
  const file = join(folder, SIDECAR_FILE)
  const before: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (JSON.stringify(before) !== JSON.stringify(sidecar)) writeFileSync(file, sidecarText(sidecar))
}

const sortedRecord = <T>(record: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))

/** Each canvas file's sha256, as git holds it now. */
const gitHashes = (folder: string): Record<string, string> => Object.fromEntries(canvasFiles(folder).map((file) => [file, sha256(readFileSync(join(folder, file)))]))

/** The files whose hash differs between two sides, either side missing included. */
const differing = (a: Record<string, string>, b: Record<string, string>): string[] => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((file) => a[file] !== b[file]).sort()

/** A blob map's value, `/_blob/<id>` or `<id>`, as its id. */
const blobIdOf = (value: string): string => (value.startsWith(BLOB_PREFIX) ? value.slice(BLOB_PREFIX.length) : value)

/** A JSON object of strings, read from a --blobs file. */
function readMap(file: string): Record<string, string> {
  let value: unknown
  try {
    value = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new DesignError(`--blobs ${file}: not a JSON file`, 2)
  }
  if (!isRecord(value) || !Object.values(value).every((entry) => typeof entry === 'string')) throw new DesignError(`--blobs ${file}: must map strings to strings`, 2)
  return value as Record<string, string>
}

export type PackResult = { folder: string; out: string; files: string[]; upload: { file: string; path: string }[]; ready: boolean }

/**
 * A copy of the folder to publish, at `<out>/project/<file>`: each asset that has a blob named by it,
 * and the list of assets with no blob yet, or whose bytes changed since their upload. `blobs` maps
 * `assets/<file>` to the ids the uploads gave, recorded in design.json first with each file's hash. `live`, the canvas's version now, refuses when it moved past the
 * recorded one and git changed too.
 */
export function pack(folderArg: string, outArg: string, options: { blobs?: string | null; live?: string | null } = {}): PackResult {
  const folder = resolve(folderArg)
  const out = resolve(outArg)
  if (inside(out, folder) || inside(folder, out)) throw new DesignError(`the copy goes outside the design folder, and the folder outside the copy: ${out}`, 2)
  const checked = checkFolder(folder)
  if (checked.faults.length > 0) throw new DesignError(`${folder} does not pass check:\n${checked.faults.map((fault) => `  ✗ ${fault}`).join('\n')}`)
  const sidecar = sidecarOf(folder)
  if (options.live != null && sidecar.canvas !== null && options.live !== sidecar.canvas.version) {
    const git = differing(gitHashes(folder), sidecar.canvas.synced)
    if (git.length > 0) throw new DesignError(`the canvas is at ${options.live}, design.json records ${sidecar.canvas.version}, and git changed too`, 3, { git })
  }
  // each asset's bytes now; an upload recorded with other bytes is stale, and goes again
  const current = Object.fromEntries(assetFiles(folder).map((file) => [file, sha256(readFileSync(join(folder, file)))]))
  const merged = { ...sidecar.assets }
  const hashes = { ...(sidecar.assetHashes ?? {}) }
  if (options.blobs != null) {
    for (const [file, value] of Object.entries(readMap(options.blobs))) {
      const id = blobIdOf(value)
      if (current[file] === undefined) throw new DesignError(`--blobs: ${file} is not a file of ${ASSETS_DIR}/`, 2)
      if (!BLOB_ID.test(id)) throw new DesignError(`--blobs: ${file}: ${value} is not a blob id`, 2)
      merged[file] = id
      hashes[file] = current[file]
    }
  }
  // a blob recorded with no hash (a pull's download) is taken as the file it was saved to
  for (const file of Object.keys(merged)) if (hashes[file] === undefined && current[file] !== undefined) hashes[file] = current[file]
  sidecar.assets = sortedRecord(merged)
  if (Object.keys(hashes).length > 0) sidecar.assetHashes = sortedRecord(hashes)
  saveSidecar(folder, sidecar)
  const stale = new Set(Object.keys(current).filter((file) => merged[file] === undefined || hashes[file] !== current[file]))
  const published = Object.fromEntries(Object.entries(merged).filter(([file]) => !stale.has(file)))
  const project = join(out, 'project')
  rmSync(project, { recursive: true, force: true })
  const files: string[] = []
  for (const file of canvasFiles(folder)) {
    const source = readFileSync(join(folder, file))
    const copied = isTextFile(file)
      ? rewriteToBlobs(file, source.toString('utf8'), published)
      : source
    mkdirSync(dirname(join(project, file)), { recursive: true })
    writeFileSync(join(project, file), copied)
    files.push(`project/${file}`)
  }
  const upload = [...stale].sort().map((file) => ({ file, path: join(folder, file) }))
  const result: PackResult = { folder, out, files: files.sort(), upload, ready: upload.length === 0 }
  writeFileSync(join(out, 'pack.json'), `${JSON.stringify(result, null, 2)}\n`)
  return result
}

/** git's form → the canvas's: each canonical reference to an asset with a blob becomes `/_blob/<id>`. */
const rewriteToBlobs = (file: string, text: string, assets: Record<string, string>): string =>
  rewriteRefs(text, ({ raw }) => {
    const { path, suffix } = splitRef(raw)
    if (path.startsWith(BLOB_PREFIX)) return null
    const target = resolveRef(file, path)
    const id = assets[target]
    return id !== undefined && path === canonicalRef(file, target) ? `${BLOB_PREFIX}${id}${suffix}` : null
  })

/** After a publish: the canvas's slug and version, and each file's hash as git holds it, which the canvas now holds too. */
export function record(folderArg: string, slug: string, version: string): { folder: string; canvas: Sidecar['canvas'] } {
  const folder = resolve(folderArg)
  const sidecar = sidecarOf(folder)
  sidecar.canvas = { slug, version, synced: sortedRecord(gitHashes(folder)) }
  saveSidecar(folder, sidecar)
  return { folder, canvas: sidecar.canvas }
}

export type UnpackResult = {
  folder: string
  version: string
  changed: string[]
  added: string[]
  removed: string[]
  downloads: { blob: string; url: string; file: string }[]
}

/**
 * The canvas's files (as read_file gave them, under `canvasArg` or its `project/`) written back into
 * the folder. Each `/_blob/<id>` becomes its file: through design.json, else `blobs` (`{ "<id>": "assets/<file>" }`),
 * else `assets/<id>`, listed to download. Only what the canvas changed since the last sync is written
 * (a file it removed is deleted), so a change in git alone is kept. A file both sides changed is
 * refused (code 3), unless `theirs`.
 */
export function unpack(canvasArg: string, folderArg: string, options: { blobs?: string | null; version?: string | null; theirs?: boolean } = {}): UnpackResult {
  const given = resolve(canvasArg)
  const folder = resolve(folderArg)
  const source = existsSync(join(given, 'project')) && statSync(join(given, 'project')).isDirectory() ? join(given, 'project') : given
  if (!existsSync(join(source, INDEX_FILE))) throw new DesignError(`${given} holds no ${INDEX_FILE}`)
  const sidecar = sidecarOf(folder)
  const recorded = sidecar.canvas
  if (recorded === null) throw new DesignError(`${SIDECAR_FILE} records no canvas: publish it, then run record`)
  const names = new Map<string, string>()
  for (const [id, file] of Object.entries(options.blobs != null ? readMap(options.blobs) : {})) {
    const normal = posix.normalize(file)
    if (!normal.startsWith(`${ASSETS_DIR}/`) || normal !== file) throw new DesignError(`--blobs: ${file} is not a file under ${ASSETS_DIR}/`, 2)
    names.set(blobIdOf(id), file)
  }
  const fileOfBlob = new Map<string, string>()
  for (const [file, id] of Object.entries(sidecar.assets)) if (!fileOfBlob.has(id)) fileOfBlob.set(id, file)
  const assets = { ...sidecar.assets }
  const newBlobs = new Map<string, string>()

  // the canvas's side, in git's form
  const canvasSide = new Map<string, Buffer>()
  for (const file of listFiles(source)) {
    const bytes = readFileSync(join(source, file))
    if (!isTextFile(file)) { canvasSide.set(file, bytes); continue }
    const text = rewriteRefs(bytes.toString('utf8'), ({ raw }) => {
      const { path, suffix } = splitRef(raw)
      if (!path.startsWith(BLOB_PREFIX)) return null
      const id = path.slice(BLOB_PREFIX.length)
      let target = fileOfBlob.get(id) ?? names.get(id)
      if (target === undefined) {
        if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(id)) throw new DesignError(`${file}: ${raw} is not a blob id this can name a file after: name it with --blobs`)
        target = `${ASSETS_DIR}/${id}`
      }
      if (assets[target] !== undefined && assets[target] !== id) throw new DesignError(`${file}: ${raw} would be ${target}, which design.json maps to the blob ${assets[target]}: name it with --blobs`)
      if (!fileOfBlob.has(id)) { newBlobs.set(id, target); fileOfBlob.set(id, target); assets[target] = id }
      return `${canonicalRef(file, target)}${suffix}`
    })
    canvasSide.set(file, Buffer.from(text, 'utf8'))
  }
  const canvasHashes = Object.fromEntries([...canvasSide].map(([file, bytes]) => [file, sha256(bytes)]))
  const base = recorded.synced
  const gitNow = gitHashes(folder)
  const gitChanged = differing(gitNow, base)
  const canvasChanged = differing(canvasHashes, base)
  const both = gitChanged.filter((file) => canvasChanged.includes(file))
  if (both.length > 0 && options.theirs !== true) {
    throw new DesignError(`git and the canvas both changed ${both.join(', ')} since ${recorded.version}`, 3, { both, git: gitChanged, canvas: canvasChanged })
  }

  const changed: string[] = []
  const added: string[] = []
  const removed: string[] = []
  for (const file of canvasChanged) {
    const bytes = canvasSide.get(file)
    const target = join(folder, file)
    if (bytes === undefined) {
      if (existsSync(target)) { rmSync(target); removed.push(file) }
      continue
    }
    if (existsSync(target) && readFileSync(target).equals(bytes)) continue
    ;(existsSync(target) ? changed : added).push(file)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, bytes)
  }
  sidecar.canvas = { slug: recorded.slug, version: options.version ?? recorded.version, synced: sortedRecord(canvasHashes) }
  sidecar.assets = Object.keys(assets).length === Object.keys(sidecar.assets).length ? sidecar.assets : sortedRecord(assets)
  // an artboard the canvas's index no longer lists has no role left
  const index: unknown = JSON.parse(readFileSync(join(folder, INDEX_FILE), 'utf8'))
  if (isRecord(index) && isRecord(index['boards'])) {
    const boards = index['boards']
    const kept = Object.fromEntries(Object.entries(sidecar.boards).filter(([board]) => board in boards))
    if (Object.keys(kept).length !== Object.keys(sidecar.boards).length) sidecar.boards = kept
  }
  saveSidecar(folder, sidecar)
  const downloads = [...newBlobs].filter(([, file]) => !existsSync(join(folder, file))).map(([blob, file]) => ({ blob, url: `${BLOB_PREFIX}${blob}`, file }))
  return { folder, version: sidecar.canvas.version, changed: changed.sort(), added: added.sort(), removed: removed.sort(), downloads }
}
