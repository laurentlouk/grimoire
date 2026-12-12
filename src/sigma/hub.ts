// ════════════════════════════════════════════════════════════════════════════
//  sigma · the hub: its `sigma` block read into apps with absolute paths
// ════════════════════════════════════════════════════════════════════════════
//
//  The block (written by `sigma setup`, setup/types.ts `SigmaBlock`) lists each app by its repo's
//  name in grimoire.config.json's `repos` (`.` for the hub itself), its build config and capture
//  config (from the hub), the folder captures land in (`out`), and the folder `sigma init` writes each
//  app's Design System and screens canvas in (`design`, tracked by git). The board of all apps, the
//  MCP tools and recapture all start here.

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { readHubConfig } from './setup/discover.ts'
import type { AppKind, PublishTarget } from './setup/types.ts'
import { viewFoldersOf, type ViewFolder } from './views.ts'

/** A preview's settings (spec D12): at most `max` states, on `platform`. */
export type PreviewSettings = { max: number; platform: 'ios' | 'android' }

/** A preview's settings when the block names none. */
export const PREVIEW_DEFAULTS: PreviewSettings = { max: 12, platform: 'ios' }

export type HubApp = {
  name: string
  kind: AppKind
  /** The app's root, absolute. */
  root: string
  buildConfig: string
  /** Null when the app has no capture config yet. */
  captureConfig: string | null
  /** Where its captures land: the capture config's `outDir`, else `<out>/<name>`. */
  captureDir: string
  exclude: string[]
  /** The capture config's device views, each with its capture folder; absent when it names none. */
  views?: ViewFolder[]
}

/** Where `sigma init` writes the apps' design files when the block names no folder (spec D3). */
export const DEFAULT_DESIGN = 'sigma/design'

/** `design`: the folder each app's design files go in (`<design>/<app>/`), absolute. */
export type Hub = { hub: string; out: string; design: string; apps: HubApp[]; publish: PublishTarget; title: string; preview: PreviewSettings }

const objectOf = (value: unknown): Record<string, unknown> | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null)

/** A capture config's settings, read without checking them (the capture does); null when it does not read. */
const captureSettingsOf = (file: string): Record<string, unknown> | null => {
  try {
    return objectOf(JSON.parse(readFileSync(file, 'utf8')))
  } catch {
    return null
  }
}

/** The block's publish target; local when it names none. */
function publishTargetOf(value: unknown, invalid: (why: string) => never): PublishTarget {
  const publish = objectOf(value)
  if (publish === null || publish['target'] === 'local') return { target: 'local' }
  if (publish['target'] === 'vercel' && typeof publish['project'] === 'string' && publish['project'] !== '') return { target: 'vercel', project: publish['project'] }
  if (publish['target'] === 's3' && typeof publish['bucket'] === 'string' && publish['bucket'] !== '' && typeof publish['region'] === 'string' && publish['region'] !== '') {
    return { target: 's3', bucket: publish['bucket'], region: publish['region'] }
  }
  return invalid('publish must be { "target": "local" }, { "target": "vercel", "project": … } or { "target": "s3", "bucket": …, "region": … }')
}

/** The block's preview settings, each with its default when it names none. */
function previewOf(value: unknown, invalid: (why: string) => never): PreviewSettings {
  if (value === undefined) return PREVIEW_DEFAULTS
  const preview = objectOf(value)
  const max = preview?.['max'] ?? PREVIEW_DEFAULTS.max
  const platform = preview?.['platform'] ?? PREVIEW_DEFAULTS.platform
  if (preview === null || typeof max !== 'number' || !Number.isInteger(max) || max < 1 || (platform !== 'ios' && platform !== 'android')) {
    return invalid('preview must be { "max": a whole number from 1, "platform": "ios" or "android" }, each optional')
  }
  return { max, platform }
}

/** The hub's `sigma` block, every path absolute. */
export function readHub(hubDir: string): Hub {
  const hub = path.resolve(hubDir)
  const config = readHubConfig(hub)
  const block = objectOf(config['sigma'])
  if (block === null) throw new Error(`${hub} has no sigma block in grimoire.config.json: run sigma setup --hub ${hub} first`)
  const invalid = (why: string): never => {
    throw new Error(`the sigma block of ${path.join(hub, 'grimoire.config.json')} is not valid: ${why}`)
  }
  const repos = new Map(
    (Array.isArray(config['repos']) ? config['repos'] : []).flatMap((entry) => {
      const repo = objectOf(entry)
      return repo !== null && typeof repo['name'] === 'string' && typeof repo['path'] === 'string' ? [[repo['name'], repo['path']] as const] : []
    }),
  )
  const out = path.resolve(hub, typeof block['out'] === 'string' ? block['out'] : 'sigma/captures')
  if (block['design'] !== undefined && (typeof block['design'] !== 'string' || block['design'] === '')) return invalid('design must be a folder of the hub, as a string')
  const design = path.resolve(hub, typeof block['design'] === 'string' ? block['design'] : DEFAULT_DESIGN)
  if (!Array.isArray(block['apps'])) return invalid('it has no apps list')
  const apps = block['apps'].map((value, index): HubApp => {
    const entry = objectOf(value) ?? {}
    const { name, repo, kind, build, capture } = entry
    if (typeof name !== 'string' || typeof repo !== 'string' || typeof kind !== 'string' || typeof build !== 'string') return invalid(`apps[${index}] needs a name, repo, kind and build`)
    const captureConfig = typeof capture === 'string' ? path.resolve(hub, capture) : null
    const settings = captureConfig === null ? null : captureSettingsOf(captureConfig)
    const outDir = settings?.['outDir']
    const captureDir = typeof outDir === 'string' ? path.resolve(hub, outDir) : path.join(out, name)
    const views = viewFoldersOf(settings, captureDir)
    return {
      name,
      kind: kind as AppKind,
      root: repo === '.' ? hub : path.resolve(hub, repos.get(repo) ?? repo),
      buildConfig: path.resolve(hub, build),
      captureConfig,
      captureDir,
      exclude: Array.isArray(entry['exclude']) ? entry['exclude'].filter((folder): folder is string => typeof folder === 'string') : [],
      ...(views.length === 0 ? {} : { views }),
    }
  })
  if (apps.length === 0) return invalid('it lists no app')
  const title = typeof block['title'] === 'string' && block['title'] !== '' ? block['title'] : path.basename(hub)
  return { hub, out, design, apps, publish: publishTargetOf(block['publish'], invalid), title, preview: previewOf(block['preview'], invalid) }
}

/** The hub's app named `name`. */
export function hubApp(hub: Hub, name: string): HubApp {
  const app = hub.apps.find((entry) => entry.name === name)
  if (app === undefined) throw new Error(`no app ${name} in the sigma block (it lists: ${hub.apps.map((entry) => entry.name).join(', ')})`)
  return app
}
