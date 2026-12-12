// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · publishing an app's canvas to Claude Design, and keeping the record
// ════════════════════════════════════════════════════════════════════════════
//
//  Each app's design folder holds two documents (canvas spec D8): the Design System
//  (`system/project/`) and the screens canvas (`screens/project/`). The session publishes them
//  with the Claude Design tools, private to the owner (spec 2026-12-11 D4): this file only plans
//  what to send and records what was sent.
//
//  1. `sigma publish` plans each document: its type, its title, the document it was published to
//     (from `published.json`), and the files to send in calls of at most 255 paths and 15 MiB, the
//     index last (`design-system.json`, `canvas.json`). Only the files whose bytes differ from the
//     record are listed; a file the record holds that is gone is listed to remove. A document
//     recorded nowhere is to create, with every file.
//  2. The screens canvas installs the published system: the `canvas.json` it sends names the
//     system's address and version in its `designSystems` record. That copy is staged in the
//     capture folder's `publish/screens/`, never written into the design folder.
//     A component no captured story draws is left out of the Design System sent: its card would hold
//     no drawing. Its files stay in the design folder.
//  3. A document past its type's cap (a Design System 4,080 files, a canvas 512) is refused,
//     before anything is sent.
//  4. `sigma publish --record` writes `published.json` beside `sigma.json`: per document, its slug,
//     address, version and time, and the hash of each file sent, from the plan the session sent.
//     With no plan, it records only the document: a document that exists is adopted, and the next
//     plan lists every file to send to it.
//  5. `published.json` is only this file's: `sigma init` and a canvas rewrite carry it through.

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { hubApp, readHub } from '../hub.ts'
import { byCodePoint } from '../types.ts'
import { designDirOf, readCanvasRecord } from './record.ts'
import { COVER_FOLDER, PUBLISHED_FILE } from './types.ts'


/** The documents of an app's canvas. */
export const PUBLISH_DOCS = ['system', 'screens'] as const
export type PublishDoc = (typeof PUBLISH_DOCS)[number]

/** Each document: its folder in the design folder, its Claude Design type, its index, its cap. */
const DOCS: Record<PublishDoc, { folder: string; type: string; index: string; cap: number }> = {
  system: { folder: 'system/project', type: 'Design System', index: 'design-system.json', cap: 4080 },
  screens: { folder: 'screens/project', type: 'Design', index: 'canvas.json', cap: 512 },
}

/** The most paths, and bytes, one publish call takes. */
export const PUBLISH_CALL_PATHS = 255
export const PUBLISH_CALL_BYTES = 15 * 1024 * 1024

/** One file to send: its path in the document, its file on disk, the hash of its bytes. */
export type PublishFile = { as: string; path: string; sha256: string }

/** A document's publish, as `published.json` records it. */
export type PublishedDoc = { slug: string; url: string; version: string; at: string; files: Record<string, string> }
export type Published = { version: 1 } & Partial<Record<PublishDoc, PublishedDoc>>

/** What to send of one document; `refused` when it cannot be published as it is. */
export type PublishPlanDoc = {
  doc: PublishDoc
  type: string
  title: string
  slug: string | null
  url: string | null
  version: string | null
  batches: PublishFile[][]
  remove: string[]
  unchanged: number
  /** The components left out of the Design System: no captured story draws them. Absent when none. */
  undrawn?: number
  refused?: string
}

/** What to send of one app, or why it is skipped. */
export type PublishPlanApp = { name: string; docs: PublishPlanDoc[] } | { name: string; skipped: string }

const hashOfBytes = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** The app's `published.json`, an empty record when there is none or it does not read. */
export function readPublished(design: string): Published {
  try {
    const record = JSON.parse(readFileSync(path.join(design, PUBLISHED_FILE), 'utf8')) as Published
    return record.version === 1 ? record : { version: 1 }
  } catch {
    return { version: 1 }
  }
}

/** The files a writer produced, with the design folder's `published.json` carried through as it is. */
export function withPublished<T extends { path: string; bytes: Buffer }>(design: string, files: readonly T[]): (T | { path: string; bytes: Buffer })[] {
  const file = path.join(design, PUBLISHED_FILE)
  if (!existsSync(file) || files.some((entry) => entry.path === PUBLISHED_FILE)) return [...files]
  return [...files, { path: PUBLISHED_FILE, bytes: readFileSync(file) }]
}

/** The files under a folder, relative to it, `/`-separated, sorted. Dot files are not the document's: the Finder's `.DS_Store` is never published. */
function docFilesUnder(dir: string, under = ''): string[] {
  if (!existsSync(path.join(dir, under))) return []
  return readdirSync(path.join(dir, under), { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.'))
    .flatMap((entry) => (entry.isDirectory() ? docFilesUnder(dir, path.posix.join(under, entry.name)) : entry.isFile() ? [path.posix.join(under, entry.name)] : []))
    .sort(byCodePoint)
}

/**
 * Files in calls of at most PUBLISH_CALL_PATHS paths and PUBLISH_CALL_BYTES bytes, in order, the
 * index last: at the end of the last call when it fits, else in one of its own.
 */
export function publishBatches(files: readonly (PublishFile & { bytes: number })[], index: (PublishFile & { bytes: number }) | null): PublishFile[][] {
  const batches: (PublishFile & { bytes: number })[][] = []
  for (const file of index === null ? files : [...files, index]) {
    const last = batches.at(-1)
    const bytes = (last ?? []).reduce((sum, entry) => sum + entry.bytes, 0)
    if (last === undefined || last.length >= PUBLISH_CALL_PATHS || (last.length > 0 && bytes + file.bytes > PUBLISH_CALL_BYTES)) batches.push([file])
    else last.push(file)
  }
  return batches.map((batch) => batch.map(({ bytes: _bytes, ...file }) => file))
}

/** Writes `text` to `file` whole: into a temp beside it, renamed into place. */
function writeRecordWhole(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  writeFileSync(temp, text)
  renameSync(temp, file)
}

/** The folder the screens canvas's index is staged in, in the app's capture folder. */
export const publishStageOf = (captureDir: string): string => path.join(captureDir, 'publish')

/**
 * The screens canvas's index as it is sent: each `designSystems` record of the app's own system
 * naming its published address and version. Staged in the capture folder; its path.
 */
function stagedCanvasIndex(design: string, captureDir: string, system: PublishedDoc | undefined, stage: boolean): { file: string; bytes: Uint8Array } {
  const source = path.join(design, DOCS.screens.folder, DOCS.screens.index)
  const staged = path.join(publishStageOf(captureDir), 'screens', DOCS.screens.index)
  let text = readFileSync(source, 'utf8')
  if (system !== undefined) {
    const index = JSON.parse(text) as Record<string, unknown>
    const records = Array.isArray(index['designSystems']) ? (index['designSystems'] as Record<string, unknown>[]) : []
    // Sigma installs one system in the canvas, its app's own: the first record.
    index['designSystems'] = records.map((record, at) => (at === 0 ? { ...record, artifact: system.url, version: system.version } : record))
    text = `${JSON.stringify(index)}\n`
  }
  if (stage) writeRecordWhole(staged, text)
  return { file: staged, bytes: Buffer.from(text) }
}

/** A document's title: its index's. */
function docTitleOf(index: Uint8Array): string {
  try {
    const title = (JSON.parse(Buffer.from(index).toString('utf8')) as { title?: unknown }).title
    return typeof title === 'string' ? title : ''
  } catch {
    return ''
  }
}

/** What to send of one document of an app. */
function planDoc(doc: PublishDoc, design: string, captureDir: string, published: Published, stage: boolean, drawn: ReadonlySet<string>): PublishPlanDoc {
  const { folder, type, index, cap } = DOCS[doc]
  const dir = path.join(design, folder)
  const record = published[doc]
  const indexed = doc === 'screens' ? stagedCanvasIndex(design, captureDir, published.system, stage) : { file: path.join(dir, index), bytes: readFileSync(path.join(dir, index)) }
  const undrawn = new Set<string>()
  const all = docFilesUnder(dir).filter((relative) => {
    const name = doc === 'system' ? /^components\/([^/]+)\//.exec(relative)?.[1] : undefined
    if (name === undefined || name === COVER_FOLDER || drawn.has(name)) return true
    undrawn.add(name)
    return false
  })
  const head = { doc, type, title: docTitleOf(indexed.bytes), slug: record?.slug ?? null, url: record?.url ?? null, version: record?.version ?? null, ...(undrawn.size === 0 ? {} : { undrawn: undrawn.size }) }
  if (all.length > cap) return { ...head, batches: [], remove: [], unchanged: 0, refused: `its ${all.length} files are past the ${cap} a ${type === 'Design' ? 'Design canvas' : type} holds` }
  const known = record?.files ?? {}
  const entryOf = (relative: string, file: string, bytes: Uint8Array = readFileSync(file)): PublishFile & { bytes: number } => ({ as: `project/${relative}`, path: file, sha256: hashOfBytes(bytes), bytes: bytes.length })
  const changed = (entry: PublishFile): boolean => record === undefined || known[entry.as] !== entry.sha256
  const files = all.filter((relative) => relative !== index).map((relative) => entryOf(relative, path.join(dir, relative)))
  const indexEntry = entryOf(index, indexed.file, indexed.bytes)
  const tooBig = [...files, indexEntry].find((entry) => entry.bytes > PUBLISH_CALL_BYTES)
  if (tooBig !== undefined) return { ...head, batches: [], remove: [], unchanged: 0, refused: `${tooBig.as} is ${tooBig.bytes} bytes, past the ${PUBLISH_CALL_BYTES} a call takes` }
  const sending = files.filter(changed)
  const present = new Set([...all.map((relative) => `project/${relative}`)])
  return {
    ...head,
    batches: publishBatches(sending, changed(indexEntry) ? indexEntry : null),
    remove: Object.keys(known).filter((as) => !present.has(as)).sort(byCodePoint),
    unchanged: files.length - sending.length + (changed(indexEntry) ? 0 : 1),
  }
}

/**
 * `sigma publish`: what to send of each app's documents. The screens canvas's index is staged,
 * unless `stage` is false (a status: only the counts are read).
 */
export function planPublish(options: { hub: string; app: string | null; stage?: boolean }): PublishPlanApp[] {
  const hub = readHub(options.hub)
  const apps = options.app === null ? hub.apps : [hubApp(hub, options.app)]
  return apps.map((app): PublishPlanApp => {
    const canvas = readCanvasRecord(hub.design, app.name)
    if (canvas === null) return { name: app.name, skipped: 'no sigma.json: run sigma init first' }
    const design = designDirOf(hub.design, app.name)
    const published = readPublished(design)
    const drawn = new Set(canvas.states.flatMap((state) => (state.kind === 'component' ? [state.component] : [])))
    return { name: app.name, docs: PUBLISH_DOCS.map((doc) => planDoc(doc, design, app.captureDir, published, options.stage ?? true, drawn)) }
  })
}

const publishCount = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** What `sigma publish` prints: a line per document. */
export function formatPublishPlan(apps: readonly PublishPlanApp[]): string {
  return apps
    .flatMap((app) => {
      if ('skipped' in app) return [`${app.name}: skipped: ${app.skipped}\n`]
      return app.docs.map((doc) => {
        const head = `${app.name} ${doc.doc} (${doc.type} "${doc.title}")${doc.url === null ? '' : ` at ${doc.url}`}`
        if (doc.refused !== undefined) return `${head}: refused: ${doc.refused}\n`
        const sending = doc.batches.reduce((sum, batch) => sum + batch.length, 0)
        const calls = publishCount(doc.batches.length, 'call', 'calls')
        const left = doc.undrawn === undefined ? '' : `; ${publishCount(doc.undrawn, 'component', 'components')} with no captured story left out`
        if (doc.slug === null) return `${head}: to create: ${publishCount(sending, 'file', 'files')} in ${calls}, the index last${left}\n`
        if (sending === 0 && doc.remove.length === 0) return `${head}: current${left}\n`
        const parts = [sending === 0 ? 'nothing changed' : `${publishCount(sending, 'file', 'files')} changed in ${calls}`]
        if (doc.remove.length > 0) parts.push(`${doc.remove.length} removed`)
        if (doc.unchanged > 0) parts.push(`${doc.unchanged} unchanged`)
        return `${head}: ${parts.join(', ')}${left}\n`
      })
    })
    .join('')
}

/**
 * `sigma publish --record`: a document's publish written into `published.json`. With the plan the
 * session sent, the hash of each file it listed, and the files it removed gone from the record.
 */
export function recordPublish(options: { hub: string; app: string; doc: PublishDoc; slug: string; url: string; version: string; plan: PublishPlanApp[] | null; now?: () => Date }): PublishedDoc {
  const hub = readHub(options.hub)
  const app = hubApp(hub, options.app)
  if (readCanvasRecord(hub.design, app.name) === null) throw new Error(`${app.name} has no canvas: run sigma init first`)
  const design = designDirOf(hub.design, app.name)
  const published = readPublished(design)
  const was = published[options.doc]
  // A record of another document starts afresh: what was sent to the old one is not in the new.
  const files: Record<string, string> = was !== undefined && was.slug === options.slug ? { ...was.files } : {}
  if (options.plan !== null) {
    const planned = options.plan.find((entry) => entry.name === app.name)
    const doc = planned === undefined || 'skipped' in planned ? undefined : planned.docs.find((entry) => entry.doc === options.doc)
    if (doc === undefined) throw new Error(`the plan names no ${options.doc} of ${app.name}: run sigma publish --json again and send what it lists`)
    if (doc.refused !== undefined) throw new Error(`the plan refused ${app.name}'s ${options.doc}: ${doc.refused}`)
    for (const as of doc.remove) delete files[as]
    for (const file of doc.batches.flat()) {
      if (!/^project\/[^\0]+$/.test(file.as) || file.as.split('/').includes('..') || !/^[0-9a-f]{64}$/.test(file.sha256)) throw new Error(`the plan lists ${JSON.stringify(file.as)}, not a file of a document: run sigma publish --json again`)
      files[file.as] = file.sha256
    }
  }
  const record: PublishedDoc = {
    slug: options.slug,
    url: options.url,
    version: options.version,
    at: (options.now ?? (() => new Date()))().toISOString(),
    files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => byCodePoint(a, b))),
  }
  const next: Published = { version: 1 }
  for (const doc of PUBLISH_DOCS) {
    const kept = doc === options.doc ? record : published[doc]
    if (kept !== undefined) next[doc] = kept
  }
  writeRecordWhole(path.join(design, PUBLISHED_FILE), `${JSON.stringify(next, null, 2)}\n`)
  return record
}
