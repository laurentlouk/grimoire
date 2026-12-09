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
//    - the copy carries no credential of the shapes the run records mask
//      (docs/specs/2026-12-06-secrets-in-run-records-design.md, D4): the build loop's
//      `grimoire:credential-shapes` block, read from workflows/orchestrate-loop.js.
//  Warnings (exit 0), with --hub: a state design.json names that the app's Sigma catalog does not
//  hold, or holds on another platform only (spec: "a design names a state that no longer exists").

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ASSETS_DIR, BLOB_PREFIX, INDEX_FILE, SIDECAR_FILE, STATE_REF, assetFiles, canonicalRef, canvasFiles, isRecord, isTextFile,
  readIndex, readSidecar, references, resolveRef, showsOnCanvas, splitRef,
} from './canvas.ts'
import type { CanvasIndex, Sidecar } from './canvas.ts'

export type CheckResult = { folder: string; faults: string[]; warnings: string[] }

/** The built file's folder: scripts/, beside project-config.mjs, below workflows/. */
const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url))
const ENGINE_FILE = join(SCRIPTS_DIR, '..', 'workflows', 'orchestrate-loop.js')
const PROJECT_CONFIG = join(SCRIPTS_DIR, 'project-config.mjs')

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
    if (sidecar !== null) for (const file of Object.keys(sidecar.assets).sort()) if (!existsSync(join(folder, file))) faults.push(`${SIDECAR_FILE}: assets[${JSON.stringify(file)}]: missing`)
  }
  return { index, sidecar, faults }
}

/** The faults of each asset reference and each credential in the canvas's text files. */
function copyFaults(folder: string): string[] {
  const faults: string[] = []
  const assets = new Set(assetFiles(folder))
  for (const file of canvasFiles(folder).filter(isTextFile)) {
    const text = readFileSync(join(folder, file), 'utf8')
    for (const ref of references(text)) {
      const where = `${file}:${ref.line}`
      if (ref.raw.startsWith(BLOB_PREFIX)) { faults.push(`${where}: ${ref.raw} in git: pull with unpack, which writes it back as a file`); continue }
      const { path } = splitRef(ref.raw)
      const target = resolveRef(file, path)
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
  const run = spawnSync(process.execPath, [PROJECT_CONFIG, '--root', hub], { encoding: 'utf8' })
  if (run.status !== 0) return `the hub's grimoire.config.json does not read: ${run.stderr.trim()}`
  const config: unknown = JSON.parse(run.stdout)
  const block = isRecord(config) ? config['sigma'] : undefined
  const apps = isRecord(block) && Array.isArray(block['apps']) ? block['apps'] : []
  const entry = apps.find((candidate): candidate is Record<string, unknown> => isRecord(candidate) && candidate['name'] === app)
  if (entry === undefined || !isRecord(block)) return `the hub's sigma block has no app ${app}`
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

/** A warning per state design.json names that the hub's catalog does not hold. */
function hubWarnings(sidecar: Sidecar, hub: string): string[] {
  const warnings: string[] = []
  const catalogs = new Map<string, CatalogStates | string>()
  for (const board of Object.keys(sidecar.boards).sort()) {
    const state = sidecar.boards[board]?.state ?? null
    const ref = state === null ? null : STATE_REF.exec(state)
    if (state === null || ref === null) continue
    const [, appRaw = '', platform = '', idRaw = ''] = ref
    const app = decodeURIComponent(appRaw)
    const id = decodeURIComponent(idRaw)
    if (!catalogs.has(app)) catalogs.set(app, catalogOf(hub, app))
    const catalog = catalogs.get(app)
    const where = `${SIDECAR_FILE}: boards[${JSON.stringify(board)}]: ${state}`
    if (typeof catalog === 'string') warnings.push(`${where}: ${catalog}`)
    else if (catalog === undefined || !catalog.has(id)) warnings.push(`${where} is not in the catalog of ${app}`)
    else if (catalog.get(id)?.size !== 0 && !catalog.get(id)?.has(platform)) warnings.push(`${where} is not captured on ${platform}`)
  }
  return warnings
}

/** Check a design folder; `hub` adds the catalog's warnings. */
export function checkFolder(folderArg: string, hub: string | null = null): CheckResult {
  const folder = resolve(folderArg)
  if (!existsSync(folder) || !statSync(folder).isDirectory()) return { folder, faults: [`${folder}: not a folder`], warnings: [] }
  const { sidecar, faults } = readDesign(folder)
  faults.push(...copyFaults(folder))
  const warnings = hub !== null && sidecar !== null ? hubWarnings(sidecar, resolve(hub)) : []
  return { folder, faults, warnings }
}
