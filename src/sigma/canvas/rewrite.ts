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
//  3. A frame whose state's tree did not change keeps what a model drew in it: a screen's in its
//     artboard, a component story's in its preview. One whose tree a model drew before, in one of
//     the hub's last commits of the folder, gets that drawing back (a PR closed unmerged): the
//     history is read once a run, and only for a frame the folder cannot keep. Any other frame is
//     written "to draw" again, its siblings kept, and its brief goes to the capture folder's
//     `draw/` with the screenshot the capture holds, if any, listed for `sigma init --cleanup`
//     (brief.ts, #283).
//     Before a model is asked, the drawing the folder holds is corrected where its tree changed, and
//     checked (atomic.ts): a colour that changed is written into the element that has it. Only what
//     that cannot do is left to draw. It needs a browser (`drawer`): without one, nothing is corrected.
//  4. Each file whose bytes differ is written whole (a temp, renamed into place); each file the
//     writer no longer writes is removed; every other file is left untouched, `sigma.json` last.
//     Without writing (`write: false`), it says the same and touches nothing: what `sigma canvas
//     --pr` reports before the owner's yes.
//  5. Writing, it holds the app's design folder lock (gate/run-lock.ts, the one sigma init's swap
//     takes) while it reads the folder, draws and writes: Sigma's own writers (a recapture, the PR's
//     canvas, main's refresh, init's swap) never write one app's design files at once. A caller that
//     commits what it wrote (the PR's canvas, the refresh) takes the lock itself (takeDesignFolder)
//     and holds it through its commit, so no other run's half-written file is committed with it. A
//     live holder is waited for up to `wait` ms, then this run is refused, naming it; a stopped one's
//     lock is broken, and what stopped runs left of it is cleared first. Without writing, it takes no
//     lock. The model pass that draws frames edits artboards with the agent's own tools: outside it.
//  6. A device view's frame (views.ts) follows its screen's: drawn from the view's capture of the
//     screen as it is now, else kept as the canvas holds it. `viewsOnly` (`sigma views --write`)
//     writes nothing, saying so, when any other state would change: that is a recapture's.
//  The files are written into the hub's working tree; committing them is canvas/commit.ts's, after
//  `land`'s question or `sigma baseline --refresh` (spec D6). The capture folder it draws from is the
//  app's (a recapture, a PR's gate) or main's baseline (the refresh): both hold a manifest, a journal
//  and trees.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createFsStore } from '../capture/store.ts'
import { readCaptureManifest } from '../generator/site.ts'
import { clearFolderLock, takeFolderLock, type RunCheck } from '../gate/run-lock.ts'
import type { HubApp } from '../hub.ts'
import { byCodePoint, type Platform } from '../types.ts'
import type { ArtboardDrawer } from './artboard-compare.ts'
import { correctedFrames } from './atomic.ts'
import type { CdnFetch } from './cdn.ts'
import { writeBriefs } from './brief.ts'
import { artboardOfState, isFramePath } from './frames.ts'
import { canvasInputOf, canvasScreenshotsOf, viewsGuard } from './input.ts'
import { designDirOf, readCanvasRecord, type CanvasRecord } from './record.ts'
import { sameTreeHash } from './tree-hash.ts'
import { KEPT_FILE, isKeptTree } from './trees.ts'
import { CANVAS_LIMITS, PUBLISHED_FILE, TOKENS_FILE, type CanvasDrawing, type CanvasInput, type CanvasLimits, type CanvasOutput, type CanvasState } from './types.ts'
import { writeCanvas } from './writer.ts'

/**
 * What a rewrite did: the states whose tree changed, the files it wrote and removed (relative to the
 * app's design folder), the drawings it corrected with no model (`patched`), and the states left to draw
 * by a model, screens and components, with why a drawing could not be corrected (`left`); or why it did nothing.
 */
export type CanvasRewritten = { changed: string[]; written: string[]; removed: string[]; patched?: string[]; toDraw: string[]; left?: { id: string; why: string }[] }
export type CanvasRewrite = CanvasRewritten | { skipped: string }

/**
 * Each state of a record with its tree hash and the file its frame is in; a device view's with its
 * screen's hash and its window too. A twin (twins.ts), listed twice, has its screen's artboard and its
 * component's preview: each holds a drawing of its own, whose links are that file's.
 */
function drawnStatesOf(record: CanvasRecord): CanvasDrawing['states'] {
  const previews = new Map(record.states.flatMap((state) => (state.kind === 'component' ? [[state.id, artboardOfState(state)] as const] : [])))
  const drawn = new Map<string, { treeHash: string; artboard: string; preview?: string; base?: string; window?: { width: number; height: number } }>()
  for (const state of record.states) {
    const preview = previews.get(state.id)
    if (state.kind === 'component' && drawn.has(state.id)) continue
    drawn.set(state.id, {
      treeHash: state.treeHash,
      artboard: artboardOfState(state),
      ...(preview === undefined ? {} : { preview }),
      ...(state.kind === 'screen' && state.base !== undefined ? { base: state.base, ...(state.window === undefined ? {} : { window: state.window }) } : {}),
    })
  }
  return drawn
}

/** Whether a path names a file the writer reads of a canvas it draws again: a frame's, its tokens, a kept tree. */
const isReadBack = (file: string): boolean => isFramePath(file) || isKeptTree(file) || file === KEPT_FILE || file === TOKENS_FILE

/** Whether a path names an image the writer copied into the system. */
const isSystemImage = (file: string): boolean => /^system\/project\/assets\/(?:cdn|Images)\/[^./\\][^/\\]*$/.test(file)

/**
 * What the app's design folder holds, for a writer that draws it again on `platform`: each state's
 * tree hash and the file its frame is in, and that file's bytes. Null when it holds no canvas of that platform.
 */
export function previousCanvasOf(design: string, app: string, platform: Platform): CanvasDrawing | null {
  const record = readCanvasRecord(design, app)
  if (record === null || record.version !== 1 || record.platform !== platform) return null
  const dir = designDirOf(design, app)
  return {
    states: drawnStatesOf(record),
    file: (file) => (isReadBack(file) && existsSync(path.join(dir, file)) ? readFileSync(path.join(dir, file)) : null),
    uncaptured: new Map((record.uncaptured ?? []).map(({ id, why }) => [id, why])),
    missingImages: record.missingImages ?? [],
    image: (file) => (isSystemImage(file) && existsSync(path.join(dir, file)) ? readFileSync(path.join(dir, file)) : null),
  }
}

/** How many of the hub's commits of an app's design folder a rewrite looks back through for a drawing. */
export const CANVAS_HISTORY = 20

/** Runs git in the design folder `dir` for its bytes; null when git fails (no repository, no such file). */
function historyGit(dir: string, args: string[]): Buffer | null {
  try {
    return execFileSync('git', args, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 })
  } catch {
    return null
  }
}

/**
 * The canvases the hub's last commits of the app's design folder hold, newest first: what a model
 * drew there, for a tree that comes back. The log is read once however often it is asked for, each
 * commit's `sigma.json` once, and a file of a commit only when the writer asks for it. None when the
 * hub is in no git repository.
 */
export function earlierCanvasesOf(design: string, app: string, platform: Platform): () => Iterable<CanvasDrawing> {
  const dir = designDirOf(design, app)
  let read: CanvasDrawing[] | null = null
  return () => {
    if (read !== null) return read
    read = []
    if (!existsSync(dir)) return read
    const log = historyGit(dir, ['log', `-${CANVAS_HISTORY}`, '--format=%H', '--', '.'])
    for (const commit of log === null ? [] : log.toString('utf8').split('\n').filter((line) => /^[0-9a-f]{40,64}$/.test(line))) {
      const sidecar = historyGit(dir, ['show', `${commit}:./sigma.json`])
      if (sidecar === null) continue
      let record: CanvasRecord
      try {
        record = JSON.parse(sidecar.toString('utf8')) as CanvasRecord
      } catch {
        continue
      }
      if (record.version !== 1 || record.platform !== platform || !Array.isArray(record.states)) continue
      read.push({ states: drawnStatesOf(record), file: (file) => (isReadBack(file) ? historyGit(dir, ['show', `${commit}:./${file}`]) : null) })
    }
    return read
  }
}

/** Every file under `dir`, relative to it with `/`, sorted. Dot files are not the canvas's (the Finder's `.DS_Store`): left where they are, never counted. */
function designFilesUnder(dir: string, under = ''): string[] {
  if (!existsSync(path.join(dir, under))) return []
  return readdirSync(path.join(dir, under), { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.'))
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

/** What a rewrite did, as every command says it: the files, then what became of the changed drawings. */
export const rewriteLine = (rewrite: Pick<CanvasRewritten, 'written' | 'removed' | 'patched' | 'toDraw' | 'left'>): string => [`${rewrite.written.length} files written, ${rewrite.removed.length} removed`, ...redrawnParts(rewrite)].join('; ')

/** What became of the changed drawings: those corrected with no model, and those left to draw, each with why. */
export function redrawnParts(rewrite: Pick<CanvasRewritten, 'patched' | 'toDraw' | 'left'>): string[] {
  const why = new Map((rewrite.left ?? []).map((entry) => [entry.id, entry.why]))
  const patched = rewrite.patched ?? []
  return [
    ...(patched.length === 0 ? [] : [`corrected with no model: ${patched.join(', ')}`]),
    ...(rewrite.toDraw.length === 0 ? [] : [`to draw by the model pass: ${rewrite.toDraw.map((id) => `${id}${why.has(id) ? ` (${why.get(id)})` : ''}`).join(', ')}`]),
  ]
}

/** Whether a `sigma.json`'s bytes say what the one on disk says, but for the commit the canvas stands for. */
function sameButUpTo(bytes: Buffer, file: string): boolean {
  const without = (text: string): string => JSON.stringify({ ...(JSON.parse(text) as Record<string, unknown>), upTo: undefined })
  return existsSync(file) && without(bytes.toString('utf8')) === without(readFileSync(file, 'utf8'))
}

/** A rewrite, and the kind of each state it names: a screen (an artboard) or a component. */
export type CanvasChanges = { rewrite: CanvasRewrite; kinds: ReadonlyMap<string, CanvasState['kind']> }

/** How long a writer waits for another run's hold on the app's design folder, as sigma init's swap does. */
export const DESIGN_FOLDER_WAIT_MS = 60_000

/**
 * What a rewrite is given: the CDN's reader, the limits, whether it writes, how it waits for the design
 * folder's lock, whether its caller already holds that lock, whether only the device views may change,
 * the browser drawings are corrected in (`drawer`), the capture folder that holds the pictures when it
 * is not the one the trees are read from (`picturesIn`), and the commit the canvas stands for from now on
 * (`upTo`): written with what the rewrite changed, and alone only when `settle` asks for it, so a merge
 * that changes no drawing changes no file.
 */
export type CanvasChangesOptions = { fetch: CdnFetch; limits?: CanvasLimits; write?: boolean; wait?: number; check?: RunCheck; held?: boolean; viewsOnly?: boolean; drawer?: () => ArtboardDrawer; picturesIn?: string; upTo?: string; settle?: boolean }

/**
 * The canvas the writer gives for `drawing`, each drawing its change reached corrected where it can be
 * (atomic.ts): its files, the states corrected, and why each other one is a model's to draw. `dir`: the
 * app's design folder as it is. With no `drawer`, nothing is corrected.
 */
export async function correctedCanvas(drawing: CanvasInput, options: { dir: string; screenshots: ReadonlyMap<string, string>; drawer?: (() => ArtboardDrawer) | undefined }): Promise<{ output: CanvasOutput; patched: string[]; left: { id: string; why: string }[] }> {
  const output = writeCanvas(drawing)
  if (options.drawer === undefined || output.redraws.length === 0) return { output, patched: [], left: [] }
  const corrected = await correctedFrames({ redraws: output.redraws, files: output.files, dir: options.dir, platform: drawing.platform, screenshots: options.screenshots, drawer: options.drawer })
  const settled = corrected.patched.size + corrected.seeds.size === 0 ? output : writeCanvas({ ...drawing, patched: corrected.patched, seeds: corrected.seeds })
  const still = new Set(settled.report.toDraw)
  const patched = [...new Set([...corrected.patched.keys()].map((key) => key.slice(key.indexOf(' ') + 1)))].filter((id) => !still.has(id)).sort(byCodePoint)
  return { output: settled, patched, left: corrected.left.sort((a, b) => byCodePoint(a.id, b.id)) }
}

/**
 * Takes the app's design folder lock (step 5), after clearing what stopped runs left of it; the
 * release. Throws, naming the holder, when another run keeps it past `wait`. The wait blocks this
 * process (takeFolderLock's synchronous wait): safe because no caller runs two rewrites at once in
 * one process, whose holder's own awaits could then never finish.
 */
export function takeDesignFolder(design: string, app: string, { wait = DESIGN_FOLDER_WAIT_MS, check = {} }: { wait?: number; check?: RunCheck } = {}): () => void {
  const dir = designDirOf(design, app)
  clearFolderLock(dir, check)
  return takeFolderLock(dir, { wait, check, busy: `another Sigma run is writing ${dir}`, again: 'run it again once that one is done' })
}

/** Draws the app again from its capture folder, and writes only the files that differ from its design folder. */
export async function rewriteCanvas(app: HubApp, design: string, options: Omit<CanvasChangesOptions, 'write'>): Promise<CanvasRewrite> {
  return (await canvasChanges(app, design, options)).rewrite
}

/**
 * Draws the app again from `app.captureDir`, and writes only the files that differ from its design
 * folder; with `write: false`, says which it would write and remove, and touches nothing. Writing, it
 * holds the folder's lock while it reads, draws and writes (step 5), unless `held` says its caller
 * holds it, and throws when another run keeps it past `wait`.
 */
export async function canvasChanges(app: HubApp, design: string, options: CanvasChangesOptions): Promise<CanvasChanges> {
  if (options.write === false) return drawChanges(app, design, options, false)
  if (options.held === true) return drawChanges(app, design, options, true)
  const release = takeDesignFolder(design, app.name, { ...(options.wait === undefined ? {} : { wait: options.wait }), ...(options.check === undefined ? {} : { check: options.check }) })
  try {
    return await drawChanges(app, design, options, true)
  } finally {
    release()
  }
}

/** canvasChanges's drawing and writing, the lock already held when it writes. */
async function drawChanges(app: HubApp, design: string, options: CanvasChangesOptions, write: boolean): Promise<CanvasChanges> {
  const record = readCanvasRecord(design, app.name)
  if (record === null) return { rewrite: { skipped: `no ${path.join(designDirOf(design, app.name), 'sigma.json')}: run sigma init on main first` }, kinds: new Map() }
  if (record.version !== 1) return { rewrite: { skipped: `its sigma.json is version ${record.version}, not one this Sigma writes: run sigma init on main` }, kinds: new Map() }
  const onBoard = new Set(readCaptureManifest(app.captureDir).stories.filter((story) => story.platform === record.platform).map((story) => story.id))
  const drawnBefore = new Set(record.states.map((state) => state.id))
  const also = createFsStore(app.captureDir)
    .list(record.platform)
    .filter((result) => drawnBefore.has(result.id) && !onBoard.has(result.id))
    .map(({ versionKey: _version, ...story }) => story)
  const previous = previousCanvasOf(design, app.name, record.platform)
  const guarded = viewsGuard(app, record.platform, previous)
  if (guarded !== null) return { rewrite: { skipped: guarded }, kinds: new Map() }
  const input = await canvasInputOf(app, { platform: record.platform, commit: record.commit, at: record.at, fetch: options.fetch, limits: options.limits ?? CANVAS_LIMITS, also, previous })
  const earlier = earlierCanvasesOf(design, app.name, record.platform)
  const upTo = options.upTo ?? record.upTo
  const drawing = { ...input, earlier, ...(upTo === undefined ? {} : { upTo }) }
  const pictured = options.picturesIn === undefined ? app : { ...app, captureDir: options.picturesIn }
  const screenshots = canvasScreenshotsOf(pictured, input)
  const { output, patched, left } = await correctedCanvas(drawing, { dir: designDirOf(design, app.name), screenshots, drawer: options.drawer })
  const sidecar = output.files.find((file) => file.path === 'sigma.json')
  const drawn = sidecar === undefined ? [] : (JSON.parse(sidecar.bytes.toString('utf8')) as CanvasRecord).states
  const was = new Map(record.states.map((state) => [state.id, state.treeHash]))
  const is = new Map(drawn.map((state) => [state.id, state.treeHash]))
  const changed = [...new Set([...was.keys(), ...is.keys()])].filter((id) => !sameTreeHash(was.get(id) ?? null, is.get(id) ?? null)).sort(byCodePoint)

  if (options.viewsOnly === true) {
    const onView = new Set([...record.states, ...drawn].flatMap((state) => (state.kind === 'screen' && state.view !== undefined ? [state.id] : [])))
    const others = changed.filter((id) => !onView.has(id))
    if (others.length > 0) {
      return { rewrite: { skipped: `the capture folder holds other trees than the canvas: ${others.length} ${others.length === 1 ? 'state' : 'states'} of the app itself would change (${others.slice(0, 5).join(', ')}${others.length > 5 ? ', …' : ''}). Run sigma update first` }, kinds: new Map() }
    }
  }

  const kinds = new Map<string, CanvasState['kind']>([...record.states, ...drawn].map((state) => [state.id, state.kind]))

  const dir = designDirOf(design, app.name)
  // The record of what was published is no writer's: never removed (publish.ts).
  const produced = new Set([...output.files.map((file) => file.path), PUBLISHED_FILE])
  const removed = designFilesUnder(dir).filter((file) => !produced.has(file))
  const differing = output.files.filter((file) => !(existsSync(path.join(dir, file.path)) && readFileSync(path.join(dir, file.path)).equals(file.bytes))).map((file) => file.path)
  // Another commit and nothing else: no change of the canvas, unless the caller settles it there.
  if (options.settle !== true && upTo !== record.upTo && removed.length === 0 && differing.every((file) => file === 'sigma.json') && sidecar !== undefined && sameButUpTo(sidecar.bytes, path.join(dir, 'sigma.json'))) differing.length = 0
  const differs = new Set(differing)
  const written: string[] = []
  // sigma.json last: until it is written, the next run still sees what this one did not finish.
  for (const file of [...output.files.filter((entry) => entry.path !== 'sigma.json'), ...(sidecar === undefined ? [] : [sidecar])]) {
    const at = path.join(dir, file.path)
    if (!differs.has(file.path)) continue
    if (write) rewriteWhole(at, file.bytes)
    written.push(file.path)
  }
  for (const file of write ? removed : []) {
    rmSync(path.join(dir, file), { force: true })
    // A folder the removal empties goes with it.
    for (let folder = path.dirname(path.join(dir, file)); folder.startsWith(`${dir}${path.sep}`) && readdirSync(folder).length === 0; folder = path.dirname(folder)) rmSync(folder, { recursive: true })
  }
  // The briefs of the frames still to draw, with the screenshots this capture folder holds.
  if (write) writeBriefs(app, dir, output.briefs, screenshots)
  return { rewrite: { changed, written: written.sort(byCodePoint), removed, ...(patched.length === 0 ? {} : { patched }), toDraw: output.report.toDraw, ...(left.length === 0 ? {} : { left }) }, kinds }
}
