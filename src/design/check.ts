// ════════════════════════════════════════════════════════════════════════════
//  design · check: is a design folder whole, mappable to its canvas, and free of credentials?
// ════════════════════════════════════════════════════════════════════════════
//
//  Faults (exit 1, and pack refuses):
//    - canvas.json against the index's shape; every artboard it lists exists; every .dc.html outside
//      ds/ is listed (the canvas shows each one, listed or not);
//    - design.json against D2's shape, its boards on the canvas, its mapped assets present;
//    - each reference to an asset resolves inside the folder, to a file that exists, written the one
//      way pack and unpack map (`assets/x.png`, `../assets/x.png`); no `/_blob/` address in git;
//    - a reference into an installed design system (`ds/<folder>/…`, published as files, never uploads)
//      names a file of it; a frame's picture, which the system's bundle draws from its own folder,
//      may name it from there (`assets/Images/x.png` for `ds/<folder>/assets/Images/x.png`);
//    - an `ignore` list that leaves almost nothing of its artboard to compare (match.ts);
//    - the copy carries no credential of the shapes the run records mask
//      (docs/specs/2026-12-06-secrets-in-run-records-design.md, D4): the build loop's
//      `grimoire:credential-shapes` block, read from workflows/orchestrate-loop.js.
//  Warnings (exit 0), with --hub (spec: "a design names a state that no longer exists"):
//    - a state design.json names that the app canvas's sigma.json does not hold, or holds on another
//      platform; an app with no canvas yet is read from its Sigma catalog instead;
//    - a today artboard whose state's tree hash in sigma.json is no longer the one it was copied at, or
//      whose app has no canvas (docs/specs/2026-12-10-sigma-canvas-design.md, D7);
//    - a new or changed artboard drawn at another size than the device its app is captured on: built, it
//      would not be the same screen (docs/specs/2026-12-16-factory-done-design.md, D6).

import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CHANGES_DIR } from './changes-dir.ts'
import {
  ASSETS_DIR, BLOB_PREFIX, DS_DIR, INDEX_FILE, SIDECAR_FILE, STATE_REF, assetFiles, canonicalRef, canvasFiles, isRecord, isTextFile,
  readIndex, readSidecar, references, resolveRef, showsOnCanvas, splitRef,
} from './canvas.ts'
import type { CanvasIndex, Sidecar } from './canvas.ts'
import { appCanvas, captureDirsOf, sigmaBlock } from './hub.ts'
import type { AppCanvas } from './hub.ts'
import { sameTreeHash } from '../sigma/canvas/tree-hash.ts'

export type CheckResult = { folder: string; faults: string[]; warnings: string[] }

/** The built file's folder: scripts/, beside project-config.mjs, below workflows/. */
const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url))
const ENGINE_FILE = join(SCRIPTS_DIR, '..', 'workflows', 'orchestrate-loop.js')

type Shape = [RegExp, boolean]
let shapes: Shape[] | null = null
/** The run records' credential shapes: [pattern with (kept prefix)(value), pair], one list for every script (D5). */
function credentialShapes(): Shape[] {
  if (shapes !== null) return shapes
  const source = readFileSync(ENGINE_FILE, 'utf8')
  const block = /\n\/\/ grimoire:credential-shapes start[^\n]*\n([\s\S]*?)\n\/\/ grimoire:credential-shapes end\n/.exec(source)
  if (block === null) throw new Error(`${ENGINE_FILE}: no "// grimoire:credential-shapes start" … "end" block`)
  shapes = new Function(`${block[1]}\nreturn CREDENTIAL_SHAPES`)() as Shape[]
  return shapes
}
/** A pair's value counts only when it looks like a credential, as the engine's maskText decides. */
const looksLikeCredential = (value: string): boolean => value.length >= 8 && /\d/.test(value) && !/^[$<]/.test(value)

/** The lines of `text` that hold a credential of a known shape. */
export function credentialLines(text: string): number[] {
  const lines = new Set<number>()
  for (const [pattern, pair] of credentialShapes()) {
    for (const match of text.matchAll(pattern)) {
      if (pair && !looksLikeCredential(match[2] ?? '')) continue
      const at = (match.index ?? 0) + (match[1] ?? '').length
      lines.add(text.slice(0, at).split('\n').length)
    }
  }
  return [...lines].sort((a, b) => a - b)
}

const readJson = (file: string): { value: unknown; fault: 'missing' | 'not JSON' | null } => {
  if (!existsSync(file)) return { value: null, fault: 'missing' }
  try {
    return { value: JSON.parse(readFileSync(file, 'utf8')), fault: null }
  } catch {
    return { value: null, fault: 'not JSON' }
  }
}

/** The most of an artboard its `ignore` boxes may cover. */
const IGNORE_SHARE = 0.9

/** An artboard whose `ignore` boxes leave almost nothing to compare: the boxes' union, counted on a grid of points. */
function ignoreFaults(index: CanvasIndex, sidecar: Sidecar): string[] {
  const faults: string[] = []
  for (const file of Object.keys(sidecar.boards).sort()) {
    const boxes = sidecar.boards[file]?.ignore ?? []
    const { w, h } = index.boards[file] ?? {}
    if (boxes.length === 0 || typeof w !== 'number' || typeof h !== 'number') continue
    let covered = 0
    for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) if (boxes.some((box) => x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h)) covered++
    if (covered / (Math.ceil(w / 4) * Math.ceil(h / 4)) > IGNORE_SHARE) faults.push(`${SIDECAR_FILE}: boards[${JSON.stringify(file)}]: ignore covers the whole artboard: nothing of it would be compared`)
  }
  return faults
}

/** The folder's index and sidecar, read and checked, with their faults. */
export function readDesign(folder: string): { index: CanvasIndex | null; sidecar: Sidecar | null; faults: string[] } {
  const faults: string[] = []
  const indexJson = readJson(join(folder, INDEX_FILE))
  let index: CanvasIndex | null = null
  if (indexJson.fault !== null) faults.push(`${INDEX_FILE}: ${indexJson.fault}`)
  else {
    const read = readIndex(indexJson.value)
    index = read.index
    faults.push(...read.faults)
  }
  const files = new Set(canvasFiles(folder))
  if (index !== null) for (const board of Object.keys(index.boards).sort()) if (!files.has(board)) faults.push(`${board}: listed in ${INDEX_FILE} and missing`)
  if (index !== null) for (const file of files) if (showsOnCanvas(file) && !(file in index.boards)) faults.push(`${file}: not listed in ${INDEX_FILE} (every .dc.html shows on the canvas)`)
  const sidecarJson = readJson(join(folder, SIDECAR_FILE))
  let sidecar: Sidecar | null = null
  if (sidecarJson.fault !== null) faults.push(`${SIDECAR_FILE}: ${sidecarJson.fault}`)
  else {
    const read = readSidecar(sidecarJson.value, index === null ? null : new Set(Object.keys(index.boards)))
    sidecar = read.sidecar
    faults.push(...read.faults)
    if (sidecar !== null && index !== null) faults.push(...ignoreFaults(index, sidecar))
    if (sidecar !== null) for (const file of Object.keys(sidecar.assets).sort()) if (!existsSync(join(folder, file))) faults.push(`${SIDECAR_FILE}: assets[${JSON.stringify(file)}]: missing`)
  }
  return { index, sidecar, faults }
}

/** The faults of each asset reference and each credential in the canvas's text files. */
function copyFaults(folder: string): string[] {
  const faults: string[] = []
  const assets = new Set(assetFiles(folder))
  const files = canvasFiles(folder)
  const installed = new Set(files.filter((file) => file.startsWith(`${DS_DIR}/`)))
  const systems = [...new Set([...installed].map((file) => file.split('/')[1] ?? ''))].sort()
  for (const file of files.filter(isTextFile)) {
    const text = readFileSync(join(folder, file), 'utf8')
    for (const ref of references(text)) {
      const where = `${file}:${ref.line}`
      if (ref.raw.startsWith(BLOB_PREFIX)) { faults.push(`${where}: ${ref.raw} in git: pull with unpack, which writes it back as a file`); continue }
      const { path } = splitRef(ref.raw)
      const target = resolveRef(file, path)
      if (target.startsWith(`${DS_DIR}/`)) { if (!installed.has(target)) faults.push(`${where}: ${ref.raw} is missing`); continue }
      if (target.startsWith(`${ASSETS_DIR}/`) && !assets.has(target) && systems.some((system) => installed.has(`${DS_DIR}/${system}/${target}`))) continue
      if (target.startsWith('..') || !target.startsWith(`${ASSETS_DIR}/`)) { faults.push(`${where}: ${ref.raw} is outside the design folder`); continue }
      if (!assets.has(target)) { faults.push(`${where}: ${ref.raw} is missing`); continue }
      const canonical = canonicalRef(file, target)
      if (path !== canonical) faults.push(`${where}: ${ref.raw}: write it ${canonical}, so it maps to its blob and back`)
    }
    for (const line of credentialLines(text)) faults.push(`${file}:${line}: a credential of a known shape: take it out of the copy`)
  }
  return faults
}

type CatalogStates = Map<string, Set<string>>
/** The states of an app's Sigma catalog (each story id, and the platforms it was captured on), or why there are none. */
function catalogOf(hub: string, app: string): CatalogStates | string {
  const block = sigmaBlock(hub)
  if (typeof block === 'string') return block
  const apps = Array.isArray(block['apps']) ? block['apps'] : []
  const entry = apps.find((candidate): candidate is Record<string, unknown> => isRecord(candidate) && candidate['name'] === app)
  if (entry === undefined) return `the hub's sigma block has no app ${app}`
  // where the app's captures land, as sigma's hub.ts reads it: the capture config's outDir, else <out>/<name>
  const out = resolve(hub, typeof block['out'] === 'string' ? block['out'] : 'sigma/captures')
  let captureDir = join(out, app)
  if (typeof entry['capture'] === 'string') {
    const capture = readJson(resolve(hub, entry['capture'])).value
    if (isRecord(capture) && typeof capture['outDir'] === 'string') captureDir = resolve(hub, capture['outDir'])
  }
  const catalog = readJson(join(captureDir, 'site', 'data', 'catalog.json')).value
  if (!isRecord(catalog)) return `no catalog for ${app}: run sigma build`
  const states: CatalogStates = new Map()
  const addVariants = (variants: unknown): void => {
    for (const variant of Array.isArray(variants) ? variants : []) {
      if (!isRecord(variant) || typeof variant['storyId'] !== 'string') continue
      const platforms = states.get(variant['storyId']) ?? new Set<string>()
      if (isRecord(variant['captures'])) for (const platform of Object.keys(variant['captures'])) platforms.add(platform)
      states.set(variant['storyId'], platforms)
    }
  }
  for (const component of Array.isArray(catalog['components']) ? catalog['components'] : []) if (isRecord(component)) addVariants(component['variants'])
  const screens = isRecord(catalog['screens']) ? catalog['screens']['screens'] : undefined
  for (const screen of Array.isArray(screens) ? screens : []) if (isRecord(screen)) addVariants(screen['variants'])
  return states
}

/**
 * A warning per state design.json names that the app canvas does not hold (its catalog, for an app
 * with no canvas yet), and per today copy the app canvas moved past.
 */
function hubWarnings(sidecar: Sidecar, hub: string): string[] {
  const warnings: string[] = []
  const catalogs = new Map<string, CatalogStates | string>()
  const canvases = new Map<string, AppCanvas | string>()
  for (const board of Object.keys(sidecar.boards).sort()) {
    const meta = sidecar.boards[board]
    const state = meta?.state ?? null
    const ref = state === null ? null : STATE_REF.exec(state)
    if (state === null || ref === null) continue
    const [, appRaw = '', platform = '', idRaw = ''] = ref
    const app = decodeURIComponent(appRaw)
    const id = decodeURIComponent(idRaw)
    const where = `${SIDECAR_FILE}: boards[${JSON.stringify(board)}]: ${state}`
    if (!canvases.has(app)) canvases.set(app, appCanvas(hub, app))
    const canvas = canvases.get(app) ?? ''
    // a today artboard is a copy of the app canvas's artboard: it goes stale when the state's tree changes
    const source = meta?.role === 'today' ? meta.source : undefined
    if (typeof canvas === 'object') {
      const now = canvas.states.find((candidate) => candidate.id === id)
      if (now === undefined) warnings.push(`${where} is not on the app canvas of ${app}`)
      else if (canvas.platform !== platform) warnings.push(`${where} is not captured on ${platform}`)
      else if (source !== undefined && !sameTreeHash(now.treeHash, source.treeHash)) warnings.push(`${where}: today is stale, the state's tree changed on the app canvas since the copy: run design.mjs today again`)
      continue
    }
    if (source !== undefined) warnings.push(`${where}: ${canvas}`)
    if (!catalogs.has(app)) catalogs.set(app, catalogOf(hub, app))
    const catalog = catalogs.get(app)
    if (typeof catalog === 'string') warnings.push(`${where}: ${catalog}`)
    else if (catalog === undefined || !catalog.has(id)) warnings.push(`${where} is not in the catalog of ${app}`)
    else if (catalog.get(id)?.size !== 0 && !catalog.get(id)?.has(platform)) warnings.push(`${where} is not captured on ${platform}`)
  }
  return warnings
}

/** A phone's artboard is no wider than this: a new screen with no state yet is held to the phones' sizes. */
const PHONE_WIDTH = 500

/** The window each app of the hub is captured in on a phone platform, by `<app>/<platform>`, from one captured tree of each. */
function capturedWindows(hub: string): Map<string, { width: number; height: number }> {
  const windows = new Map<string, { width: number; height: number }>()
  const dirs = captureDirsOf(hub)
  if (typeof dirs === 'string') return windows
  for (const [app, dir] of dirs) {
    const manifest = readJson(join(dir, 'manifest.json')).value
    const stories = isRecord(manifest) && Array.isArray(manifest['stories']) ? manifest['stories'].filter(isRecord) : []
    for (const platform of ['ios', 'android']) {
      const story = stories.find((entry) => entry['platform'] === platform && typeof entry['tree'] === 'string')
      const tree = story === undefined ? null : readJson(join(dir, story['tree'] as string)).value
      const window = isRecord(tree) && isRecord(tree['window']) ? tree['window'] : null
      if (window !== null && typeof window['width'] === 'number' && typeof window['height'] === 'number') windows.set(`${app}/${platform}`, { width: Math.round(window['width']), height: Math.round(window['height']) })
    }
  }
  return windows
}

/** A warning per new or changed phone artboard drawn at a size its app is not captured at. */
function sizeWarnings(index: CanvasIndex, sidecar: Sidecar, hub: string): string[] {
  const windows = capturedWindows(hub)
  const warnings: string[] = []
  for (const file of Object.keys(sidecar.boards).sort()) {
    const meta = sidecar.boards[file]
    const { w, h } = index.boards[file] ?? {}
    if (meta === undefined || meta.role === 'today' || typeof w !== 'number' || typeof h !== 'number') continue
    const ref = meta.state === null || meta.state === undefined ? null : STATE_REF.exec(meta.state)
    const own = ref === null ? undefined : windows.get(`${decodeURIComponent(ref[1] ?? '')}/${ref[2] ?? ''}`)
    const sizes = own !== undefined ? [own] : ref === null && w <= PHONE_WIDTH ? [...windows.values()] : []
    if (sizes.length === 0 || sizes.some((size) => size.width === w && Math.abs(size.height - h) <= 1)) continue
    const at = [...new Set(sizes.map((size) => `${size.width}×${size.height}`))].join(' or ')
    warnings.push(`${file} is drawn at ${w}×${h}, and the app is captured at ${at}: draw it at that size, so the built screen can be compared with it`)
  }
  return warnings
}

/**
 * Check a design folder; `hub` adds the catalog's warnings. The changes canvas inside it (`changes/`)
 * is a design folder of its own: checked as one, its faults and warnings named from the outer folder.
 */
export function checkFolder(folderArg: string, hub: string | null = null): CheckResult {
  const folder = resolve(folderArg)
  if (!existsSync(folder) || !statSync(folder).isDirectory()) return { folder, faults: [`${folder}: not a folder`], warnings: [] }
  const { index, sidecar, faults } = readDesign(folder)
  faults.push(...copyFaults(folder))
  const warnings = hub !== null && sidecar !== null ? [...hubWarnings(sidecar, resolve(hub)), ...(index === null ? [] : sizeWarnings(index, sidecar, resolve(hub)))] : []
  const changes = join(folder, CHANGES_DIR)
  if (existsSync(changes) && statSync(changes).isDirectory()) {
    const inner = checkFolder(changes, hub)
    faults.push(...inner.faults.map((fault) => `${CHANGES_DIR}/${fault}`))
    warnings.push(...inner.warnings.map((warning) => `${CHANGES_DIR}/${warning}`))
  }
  return { folder, faults, warnings }
}
