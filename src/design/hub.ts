// ════════════════════════════════════════════════════════════════════════════
//  design · the hub: its sigma block, and each app's canvas that `sigma init` writes
// ════════════════════════════════════════════════════════════════════════════
//
//  The hub's grimoire.config.json is read through scripts/project-config.mjs, as every script reads it.
//  An app's canvas lives at `<design>/<app>/` (docs/specs/2026-12-10-sigma-canvas-design.md, D3 and D11):
//    sigma.json         per state, its artboard (a screen) or its component, and its tree hash
//    screens/project/   the Design canvas: canvas.json, one artboard per screen, the system under ds/
//  `<design>` is the sigma block's `design`, else `sigma/design`, as sigma's own hub.ts reads it.

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, posix, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isRecord } from './canvas.ts'

/** The built file's folder: scripts/, beside project-config.mjs. */
const PROJECT_CONFIG = join(dirname(fileURLToPath(import.meta.url)), 'project-config.mjs')

/** Where `sigma init` writes the apps' canvases when the sigma block names no folder (sigma's DEFAULT_DESIGN). */
export const DEFAULT_DESIGN = 'sigma/design'

/** The hub's sigma block (an empty one when it has none), or why its config does not read. */
export function sigmaBlock(hub: string): Record<string, unknown> | string {
  const run = spawnSync(process.execPath, [PROJECT_CONFIG, '--root', hub], { encoding: 'utf8' })
  if (run.status !== 0) return `the hub's grimoire.config.json does not read: ${run.stderr.trim()}`
  const config: unknown = JSON.parse(run.stdout)
  const block = isRecord(config) ? config['sigma'] : undefined
  return isRecord(block) ? block : {}
}

/** A state of sigma.json, as the design reads it. */
export type AppState = { id: string; kind: string; artboard: string | null; treeHash: string }

/** An app's canvas: its folder (absolute, and from the hub), its platform, and its states. */
export type AppCanvas = {
  app: string
  dir: string
  rel: string
  platform: string
  screens: string
  states: AppState[]
  uncaptured: { id: string; why: string }[]
}

const toPosix = (path: string): string => path.split(sep).join(posix.sep)

/** The app's canvas in the hub, or why there is none: the message says to run sigma init. */
export function appCanvas(hubArg: string, app: string): AppCanvas | string {
  const hub = resolve(hubArg)
  const block = sigmaBlock(hub)
  if (typeof block === 'string') return block
  const design = typeof block['design'] === 'string' && block['design'] !== '' ? block['design'] : DEFAULT_DESIGN
  const dir = resolve(hub, design, app)
  const rel = toPosix(relative(hub, dir))
  const file = join(dir, 'sigma.json')
  const none = `no app canvas for ${app} at ${rel}/: run sigma init first`
  if (!existsSync(file)) return none
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return `${rel}/sigma.json: not JSON: run sigma init again`
  }
  if (!isRecord(raw) || !Array.isArray(raw['states']) || typeof raw['platform'] !== 'string') return `${rel}/sigma.json: not the shape sigma init writes: run sigma init again`
  const states: AppState[] = []
  for (const state of raw['states']) {
    if (!isRecord(state) || typeof state['id'] !== 'string' || typeof state['treeHash'] !== 'string') continue
    states.push({ id: state['id'], kind: typeof state['kind'] === 'string' ? state['kind'] : '', artboard: typeof state['artboard'] === 'string' ? state['artboard'] : null, treeHash: state['treeHash'] })
  }
  const uncaptured = (Array.isArray(raw['uncaptured']) ? raw['uncaptured'] : [])
    .filter((entry): entry is Record<string, unknown> => isRecord(entry) && typeof entry['id'] === 'string')
    .map((entry) => ({ id: String(entry['id']), why: typeof entry['why'] === 'string' ? entry['why'] : 'not captured' }))
  const screens = typeof raw['screens'] === 'string' ? raw['screens'] : 'screens/project'
  return { app, dir, rel, platform: raw['platform'], screens, states, uncaptured }
}

/**
 * Where each app of the hub's sigma block lands its captures, as Sigma's own hub.ts reads it: its
 * capture config's `outDir`, else `<out>/<name>`, `out` being `sigma/captures` when the block names none.
 * A map by app name, or why the block does not read.
 */
export function captureDirsOf(hubArg: string): Map<string, string> | string {
  const hub = resolve(hubArg)
  const block = sigmaBlock(hub)
  if (typeof block === 'string') return block
  if (!Array.isArray(block['apps'])) return `the hub ${hub} has no sigma block with apps: run sigma setup --hub ${hub} first`
  const out = resolve(hub, typeof block['out'] === 'string' ? block['out'] : 'sigma/captures')
  const dirs = new Map<string, string>()
  for (const entry of block['apps']) {
    if (!isRecord(entry) || typeof entry['name'] !== 'string') continue
    let outDir: string | null = null
    if (typeof entry['capture'] === 'string') {
      try {
        const config: unknown = JSON.parse(readFileSync(resolve(hub, entry['capture']), 'utf8'))
        if (isRecord(config) && typeof config['outDir'] === 'string') outDir = config['outDir']
      } catch {
        // a capture config that does not read: its captures are at the default place
      }
    }
    dirs.set(entry['name'], outDir === null ? join(out, entry['name']) : resolve(hub, outDir))
  }
  return dirs
}
