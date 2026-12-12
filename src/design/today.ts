// ════════════════════════════════════════════════════════════════════════════
//  design · today: a design's today artboard is the app canvas's artboard, as real elements
// ════════════════════════════════════════════════════════════════════════════
//
//  docs/specs/2026-12-10-sigma-canvas-design.md, D7: today is the artboard `sigma init` wrote for the
//  state, the same markup, never a picture. The Design type decides how it gets into a design:
//    - `<dc-import>` mounts a sibling `.dc.html` of the same canvas (format.md, "Child DCs"), and a
//      design is its own canvas once published, so it cannot import an artboard of the app's canvas;
//    - a design system on a canvas "is a copy in the canvas's own files": its files under
//      `project/ds/<folder>/` and one record in the index's `designSystems` (design-system-components.md,
//      "Installing a design system on the canvas"). The artboard links its install as `ds/<folder>/…`.
//  Since the model pass (issue #283), sigma init writes each screen's frame "to draw" and a model
//  draws it as real elements with live text, each with its `sigma://` reference: today copies that
//  drawing, and refuses, by name, a frame still to draw rather than copy an empty box.
//  So today is a copy: the state's artboard file, byte for byte, at the design's root, and the app
//  canvas's install of its system under the design's own `ds/<folder>/`, with its record. design.json
//  records where the copy came from and the state's tree hash then, so `check --hub` says when it is
//  stale. `--changed <Name>` starts the changed artboard as a second copy, which the session then edits.
//  Nothing is written until every input is read and checked: a refusal leaves the folder as it was.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, posix, resolve } from 'node:path'
import { DS_DIR, INDEX_FILE, SIDECAR_FILE, UNSOURCED, isArtboardPath, isRecord, listFiles, sidecarText } from './canvas.ts'
import type { BoardMeta, Sidecar, TodaySource } from './canvas.ts'
import { readDesign } from './check.ts'
import { appCanvas } from './hub.ts'
import { DesignError } from './pack.ts'

/** A design system's folder under `ds/`, as the type names one. */
const SYSTEM_FOLDER = /^[a-z0-9][a-z0-9_-]{0,63}$/
/** The type's spacing between frames in a row. */
const GAP_X = 80

export type TodayOptions = { hub: string; app: string; state: string; as?: string | null; changed?: string | null }
export type TodayResult = {
  folder: string
  state: string
  today: string
  changed: string | null
  source: TodaySource
  written: string[]
  removed: string[]
}

type Board = { x: number; y: number; w: number; h: number; title?: string } & Record<string, unknown>
type SystemRecord = { namespace: string } & Record<string, unknown>

/** A name the copy may take: an artboard at the design's root, where its `ds/…` links resolve. */
function rootArtboard(flag: string, name: string): string {
  if (name.includes('/') || !isArtboardPath(name)) throw new DesignError(`${flag} ${name}: an artboard at the design's root: a name that ends .dc.html, starts with a letter, a digit or _, then only those, "." and "-"`, 2)
  return name
}

const readJsonFile = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}

const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** Whether the frame of `state` in an artboard is still the box sigma init wrote to draw (`data-sigma-draw="to draw"`). */
function stillToDraw(html: string, state: string): boolean {
  for (const tag of html.match(/<[a-z][^>]*\bdata-sigma-state="[^"]*"[^>]*>/gi) ?? []) {
    if (tag.includes(`data-sigma-state="${state}"`) && /\bdata-sigma-draw="to draw"/.test(tag)) return true
  }
  return false
}

/**
 * Fill a design's today artboard from the app canvas: the state's artboard and the app's system
 * install, each source recorded. Creates the design folder when it has no canvas.json and no design.json.
 */
export function today(folderArg: string, options: TodayOptions): TodayResult {
  const folder = resolve(folderArg)
  const asName = options.as == null ? null : rootArtboard('--as', options.as)
  const changedName = options.changed == null ? null : rootArtboard('--changed', options.changed)

  // ── the app canvas: its state, its artboard, its index ──
  const canvas = appCanvas(options.hub, options.app)
  if (typeof canvas === 'string') throw new DesignError(canvas)
  const id = options.state
  const state = canvas.states.find((candidate) => candidate.id === id)
  const uncaptured = canvas.uncaptured.find((candidate) => candidate.id === id)
  if (state === undefined) {
    if (uncaptured !== undefined) throw new DesignError(`${id} has no artboard on the app canvas of ${canvas.app}: ${uncaptured.why}`)
    throw new DesignError(`the app canvas of ${canvas.app} has no state ${id}: check the id, or run sigma update to bring the canvas to main`)
  }
  if (state.kind !== 'screen' || state.artboard === null) throw new DesignError(`${id} is a component state of ${canvas.app}: today is a screen's artboard`)
  const screens = posix.normalize(canvas.screens)
  const boardKey = posix.relative(screens, posix.normalize(state.artboard))
  if (boardKey.includes('/') || !isArtboardPath(boardKey)) throw new DesignError(`${canvas.rel}/sigma.json: ${id}'s artboard ${state.artboard} is not at the root of ${screens}/: run sigma init again`)
  const screensDir = join(canvas.dir, ...screens.split('/'))
  const sourceFile = join(screensDir, boardKey)
  if (!existsSync(sourceFile)) throw new DesignError(`${canvas.rel}/${state.artboard}: listed in sigma.json and missing: run sigma init again`)
  // A frame sigma init left to draw is an empty box until the model pass draws it: nothing to copy yet.
  if (stillToDraw(readFileSync(sourceFile, 'utf8'), id)) {
    throw new DesignError(`${id} is still to draw on the app canvas of ${canvas.app}: run the model pass on it first (sigma to-draw lists it), then today: nothing written`)
  }
  const sourceIndex = readJsonFile(join(screensDir, INDEX_FILE))
  const sourceBoard = isRecord(sourceIndex) && isRecord(sourceIndex['boards']) ? sourceIndex['boards'][boardKey] : undefined
  if (!isRecord(sourceIndex) || !isRecord(sourceBoard) || typeof sourceBoard['w'] !== 'number' || typeof sourceBoard['h'] !== 'number') {
    throw new DesignError(`${canvas.rel}/${screens}/${INDEX_FILE}: no frame for ${boardKey}: run sigma init again`)
  }
  const records: SystemRecord[] = []
  for (const record of Array.isArray(sourceIndex['designSystems']) ? sourceIndex['designSystems'] : []) {
    if (!isRecord(record) || typeof record['namespace'] !== 'string' || !SYSTEM_FOLDER.test(record['namespace'])) throw new DesignError(`${canvas.rel}/${screens}/${INDEX_FILE}: a designSystems record with no folder name: run sigma init again`)
    if (!existsSync(join(screensDir, DS_DIR, record['namespace']))) throw new DesignError(`${canvas.rel}/${screens}/${INDEX_FILE} installs ${record['namespace']}, and ${DS_DIR}/${record['namespace']}/ is missing: run sigma init again`)
    records.push(record as SystemRecord)
  }
  const ref = `sigma://${canvas.app}/${canvas.platform}/${id}`
  const source: TodaySource = { artboard: `${canvas.rel}/${state.artboard}`, treeHash: state.treeHash }

  // ── the design: read as it is, or new ──
  const fresh = !existsSync(join(folder, INDEX_FILE)) && !existsSync(join(folder, SIDECAR_FILE))
  let index: Record<string, unknown>
  let sidecar: Sidecar
  if (fresh) {
    index = { v: 3, createdOnFiles: { v: 1, at: new Date().toISOString() }, title: basename(folder).replace(/\.design$/, ''), launch: { view: 'canvas' }, pages: [], boards: {}, order: [], notes: {}, designSystems: [] }
    sidecar = { schema: 1, spec: null, canvas: null, assets: {}, boards: {} }
  } else {
    const read = readDesign(folder)
    // a today artboard with no source yet is what this command fills: its fault alone does not stop it
    const unsourced = read.sidecar === null && read.faults.filter((fault) => fault.startsWith(`${SIDECAR_FILE}:`)).every((fault) => fault.endsWith(UNSOURCED))
    const raw = unsourced ? readJsonFile(join(folder, SIDECAR_FILE)) : read.sidecar
    if (read.index === null || !isRecord(raw)) throw new DesignError(`${folder} does not read:\n${read.faults.map((fault) => `  ✗ ${fault}`).join('\n')}`)
    index = structuredClone(read.index) as Record<string, unknown>
    sidecar = structuredClone(raw) as Sidecar
  }
  const boards = (isRecord(index['boards']) ? index['boards'] : {}) as Record<string, Board>
  const order = (Array.isArray(index['order']) ? index['order'] : []) as string[]
  const todayName = asName ?? boardKey
  const known: BoardMeta | undefined = sidecar.boards[todayName]
  const refresh = known !== undefined && known.role === 'today' && known.state === ref && todayName in boards
  const taken = (name: string): boolean => name in boards || existsSync(join(folder, name))
  if (!refresh && taken(todayName)) throw new DesignError(`${todayName} is already an artboard of the design${known === undefined ? '' : `, ${known.role}${known.state === null ? '' : ` of ${known.state}`}`}: name the copy with --as`)
  if (changedName !== null && (changedName === todayName || taken(changedName))) throw new DesignError(`${changedName} is already an artboard of the design: name another, or leave --changed out`)
  const systems = (Array.isArray(index['designSystems']) ? index['designSystems'] : []) as Record<string, unknown>[]
  for (const record of records) {
    const there = systems.find((entry) => isRecord(entry) && entry['namespace'] === record.namespace)
    if (there !== undefined && (there['title'] !== record['title'] || there['artifact'] !== record['artifact'])) {
      throw new DesignError(`${DS_DIR}/${record.namespace}/ holds another system, ${JSON.stringify(there['title'])}: the design cannot install ${JSON.stringify(record['title'])} there`)
    }
  }

  // ── the new index and sidecar ──
  const { w, h } = sourceBoard as { w: number; h: number }
  const title = typeof sourceBoard['title'] === 'string' ? sourceBoard['title'] : id
  let right = Object.values(boards).reduce((edge, board) => Math.max(edge, board.x + board.w + GAP_X), 0)
  if (refresh) {
    const board = boards[todayName] as Board
    boards[todayName] = { ...board, w, h }
  } else {
    boards[todayName] = { x: right, y: 0, w, h, title: `Today · ${title}` }
    order.push(todayName)
    right += w + GAP_X
  }
  if (changedName !== null) {
    boards[changedName] = { x: right, y: 0, w, h, title: `Changed · ${title}` }
    order.push(changedName)
  }
  for (const record of records) {
    const at = systems.findIndex((entry) => isRecord(entry) && entry['namespace'] === record.namespace)
    if (at < 0) { systems.push(record); continue }
    // in place of the first record of the folder, a later one of it taken out (the type's install rule)
    systems[at] = record
    for (let later = systems.length - 1; later > at; later--) if (systems[later]?.['namespace'] === record.namespace) systems.splice(later, 1)
  }
  index['boards'] = boards
  index['order'] = order
  index['designSystems'] = systems
  sidecar.boards[todayName] = { role: 'today', state: ref, route: refresh ? (known?.route ?? null) : null, source }
  if (changedName !== null) sidecar.boards[changedName] = { role: 'changed', state: ref, route: null }

  // ── the files: the two copies, the install, the index and the sidecar; only what differs is written ──
  const files = new Map<string, Buffer>()
  const artboard = readFileSync(sourceFile)
  files.set(todayName, artboard)
  if (changedName !== null) files.set(changedName, artboard)
  const removals: string[] = []
  for (const record of records) {
    const from = join(screensDir, DS_DIR, record.namespace)
    const copied = listFiles(from)
    for (const file of copied) files.set(`${DS_DIR}/${record.namespace}/${file}`, readFileSync(join(from, file)))
    for (const file of listFiles(join(folder, DS_DIR, record.namespace))) if (!copied.includes(file)) removals.push(`${DS_DIR}/${record.namespace}/${file}`)
  }
  const indexBefore = fresh ? undefined : readJsonFile(join(folder, INDEX_FILE))
  if (!sameValue(indexBefore, index)) files.set(INDEX_FILE, Buffer.from(`${JSON.stringify(index, null, 2)}\n`))
  const sidecarBefore = fresh ? undefined : readJsonFile(join(folder, SIDECAR_FILE))
  if (!sameValue(sidecarBefore, sidecar)) files.set(SIDECAR_FILE, Buffer.from(sidecarText(sidecar)))

  const written: string[] = []
  for (const [file, bytes] of files) {
    const target = join(folder, ...file.split('/'))
    if (existsSync(target) && readFileSync(target).equals(bytes)) continue
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, bytes)
    written.push(file)
  }
  for (const file of removals) rmSync(join(folder, ...file.split('/')))
  return { folder, state: ref, today: todayName, changed: changedName, source, written: written.sort(), removed: removals.sort() }
}
