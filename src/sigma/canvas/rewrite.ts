// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · a recapture or a preview rewrites only what its trees changed
// ════════════════════════════════════════════════════════════════════════════
//
//  `sigma init` wrote the app's design files and `sigma.json`, which holds each state's tree hash
//  (writer.ts). After a recapture or a preview (recapture.ts), the app's capture folder holds the
//  trees of the code as it is now. This draws the app again through the same writer, from the same
//  inputs (init.ts `canvasInputOf`), with the commit and time `sigma.json` names, so a file no
//  changed tree reaches comes out byte for byte as it is (spec D1):
//  1. An app with no `sigma.json`, or with one past this version, is left as it is, saying why.
//     A state the canvas draws that the capture's manifest no longer holds, but its journal does (a
//     preview leaves a state it reached and did not capture again off its board), is drawn from the
//     journal: its old tree, so its files stay as they are. One the journal dropped (gone) is not.
//  2. The states whose tree hash differs from `sigma.json`'s are the changed ones: added and gone
//     states count. A pixel-only change (a bundled image, a font or a CDN image replaced under the
//     same name) changes the hash, so it counts.
//  3. Each file whose bytes differ is written whole (a temp, renamed into place); each file the
//     writer no longer writes is removed; every other file is left untouched, `sigma.json` last.
//     Without writing (`write: false`), it says the same and touches nothing: what `sigma canvas
//     --pr` reports before the owner's yes.
//  The files are written into the hub's working tree; committing them is canvas/commit.ts's, after
//  `land`'s question or `sigma baseline --refresh` (spec D6). The capture folder it draws from is the
//  app's (a recapture, a PR's gate) or main's baseline (the refresh): both hold a manifest, a journal
//  and trees.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createFsStore } from '../capture/store.ts'
import { readCaptureManifest } from '../generator/site.ts'
import type { HubApp } from '../hub.ts'
import { byCodePoint, type NativePlatform } from '../types.ts'
import type { CdnFetch } from './cdn.ts'
import { canvasInputOf } from './input.ts'
import { CANVAS_LIMITS, type CanvasLimits, type CanvasState } from './types.ts'
import { writeCanvas } from './writer.ts'

/** What `sigma.json` says of the files it sits beside: which code and when, on which platform, and each state. */
export type CanvasRecord = { version: number; app: string; platform: NativePlatform; commit: string; at: string; states: CanvasState[] }

/** What a rewrite did: the states whose tree changed, the files it wrote and removed (relative to the app's design folder); or why it did nothing. */
export type CanvasRewrite = { changed: string[]; written: string[]; removed: string[] } | { skipped: string }

/** The app's design folder: `<design>/<app>/`. */
export const designDirOf = (design: string, app: string): string => path.join(design, app)

/** The app's `sigma.json`, null when `sigma init` never wrote it or it does not read. */
export function readCanvasRecord(design: string, app: string): CanvasRecord | null {
  try {
    const record = JSON.parse(readFileSync(path.join(designDirOf(design, app), 'sigma.json'), 'utf8')) as CanvasRecord
    return Array.isArray(record.states) ? record : null
  } catch {
    return null
  }
}

/** Where a state is drawn in the app's canvas, from the hub: its artboard, or its component's preview in the system. */
export function canvasPathOf(record: CanvasRecord, design: string, hub: string, id: string): string | null {
  const state = record.states.find((entry) => entry.id === id)
  if (state === undefined) return null
  const file = state.kind === 'screen' ? state.artboard : `system/project/components/${state.component}/preview.html`
  return path.relative(hub, path.join(designDirOf(design, record.app), file)).split(path.sep).join('/')
}

/** Every file under `dir`, relative to it with `/`, sorted. */
function designFilesUnder(dir: string, under = ''): string[] {
  if (!existsSync(path.join(dir, under))) return []
  return readdirSync(path.join(dir, under), { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? designFilesUnder(dir, path.posix.join(under, entry.name)) : [path.posix.join(under, entry.name)]))
    .sort(byCodePoint)
}

/** Writes `bytes` to `file` whole: into a temp beside it, renamed into place. */
function rewriteWhole(file: string, bytes: Buffer): void {
  mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  writeFileSync(temp, bytes)
  renameSync(temp, file)
}

/** A rewrite, and the kind of each state it names: a screen (an artboard) or a component. */
export type CanvasChanges = { rewrite: CanvasRewrite; kinds: ReadonlyMap<string, CanvasState['kind']> }

/** Draws the app again from its capture folder, and writes only the files that differ from its design folder. */
export async function rewriteCanvas(app: HubApp, design: string, options: { fetch: CdnFetch; limits?: CanvasLimits }): Promise<CanvasRewrite> {
  return (await canvasChanges(app, design, options)).rewrite
}

/**
 * Draws the app again from `app.captureDir`, and writes only the files that differ from its design
 * folder; with `write: false`, says which it would write and remove, and touches nothing.
 */
export async function canvasChanges(app: HubApp, design: string, options: { fetch: CdnFetch; limits?: CanvasLimits; write?: boolean }): Promise<CanvasChanges> {
  const record = readCanvasRecord(design, app.name)
  if (record === null) return { rewrite: { skipped: `no ${path.join(designDirOf(design, app.name), 'sigma.json')}: run sigma init on main first` }, kinds: new Map() }
  if (record.version !== 1) return { rewrite: { skipped: `its sigma.json is version ${record.version}, not one this Sigma writes: run sigma init on main` }, kinds: new Map() }
  const onBoard = new Set(readCaptureManifest(app.captureDir).stories.filter((story) => story.platform === record.platform).map((story) => story.id))
  const drawnBefore = new Set(record.states.map((state) => state.id))
  const also = createFsStore(app.captureDir)
    .list(record.platform)
    .filter((result) => drawnBefore.has(result.id) && !onBoard.has(result.id))
    .map(({ versionKey: _version, ...story }) => story)
  const output = writeCanvas(await canvasInputOf(app, { platform: record.platform, commit: record.commit, at: record.at, fetch: options.fetch, limits: options.limits ?? CANVAS_LIMITS, also }))
  const sidecar = output.files.find((file) => file.path === 'sigma.json')
  const drawn = sidecar === undefined ? [] : (JSON.parse(sidecar.bytes.toString('utf8')) as CanvasRecord).states
  const was = new Map(record.states.map((state) => [state.id, state.treeHash]))
  const is = new Map(drawn.map((state) => [state.id, state.treeHash]))
  const changed = [...new Set([...was.keys(), ...is.keys()])].filter((id) => was.get(id) !== is.get(id)).sort(byCodePoint)

  const kinds = new Map<string, CanvasState['kind']>([...record.states, ...drawn].map((state) => [state.id, state.kind]))

  const dir = designDirOf(design, app.name)
  const write = options.write !== false
  const produced = new Set(output.files.map((file) => file.path))
  const written: string[] = []
  // sigma.json last: until it is written, the next run still sees what this one did not finish.
  for (const file of [...output.files.filter((entry) => entry.path !== 'sigma.json'), ...(sidecar === undefined ? [] : [sidecar])]) {
    const at = path.join(dir, file.path)
    if (existsSync(at) && readFileSync(at).equals(file.bytes)) continue
    if (write) rewriteWhole(at, file.bytes)
    written.push(file.path)
  }
  const removed = designFilesUnder(dir).filter((file) => !produced.has(file))
  for (const file of write ? removed : []) {
    rmSync(path.join(dir, file), { force: true })
    // A folder the removal empties goes with it.
    for (let folder = path.dirname(path.join(dir, file)); folder.startsWith(`${dir}${path.sep}`) && readdirSync(folder).length === 0; folder = path.dirname(folder)) rmSync(folder, { recursive: true })
  }
  return { rewrite: { changed, written: written.sort(byCodePoint), removed }, kinds }
}
