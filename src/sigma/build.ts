// ════════════════════════════════════════════════════════════════════════════
//  sigma build — a capture folder and the project's code into the board
// ════════════════════════════════════════════════════════════════════════════
//
//  Reads the capture (manifest, trees, images), scans the project's components, routes, stories
//  and tokens into the catalog, and writes `<capture>/site/`: plain static files that open from
//  disk, the catalog at `site/data/catalog.json` for agents, and each variant's component crop
//  under `site/crops/`. The asset view comes from the project's bucket snapshot, read from disk:
//  a build needs no access to the bucket. A web app's capture (platform `web`) is catalogued from
//  its pages instead of its stories (catalog/web-catalog.ts), and its tokens read from its @theme.
//
//  With a hub, every captured app of its `sigma` block is built so, then the board of them all
//  (generator/board.ts) is written in the block's `out` folder.

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { loadAssetBuilders } from './catalog/asset-builders.ts'
import { buildCatalog } from './catalog/build-catalog.ts'
import { buildWebCatalog } from './catalog/web-catalog.ts'
import { loadWebToolchain } from './catalog/web-theme.ts'
import type { AssetSnapshot, Catalog } from './catalog/types.ts'
import { readBuildConfig, type SigmaBuildConfig } from './config.ts'
import { loadTypeScript } from './deps.ts'
import { writeBoard, type BoardApp } from './generator/board.ts'
import { readCaptureManifest, readTreeOf, writeCrops, writeSite } from './generator/site.ts'
import { readHub } from './hub.ts'
import { loadToolchain } from './toolchain.ts'
import { PLATFORMS } from './types.ts'

export type BuildResult = {
  catalog: Catalog
  /** `<capture>/site/index.html`. */
  index: string
  crops: { written: number; existing: number; bytes: number }
}

/** Builds the board of the capture at `captureDir`, from the app at `appRoot`, as `config` lays it out. */
export async function runBuild({ captureDir, appRoot, config, name, log = () => {} }: { captureDir: string; appRoot: string; config: SigmaBuildConfig; name?: string; log?: (line: string) => void }): Promise<BuildResult> {
  const dir = path.resolve(captureDir)
  const root = path.resolve(appRoot)
  if (!existsSync(path.join(dir, 'manifest.json'))) throw new Error(`no manifest.json in ${dir}`)
  if (!existsSync(root)) throw new Error(`no app at ${root}: --app names the app root`)
  await loadTypeScript({ log })
  const manifest = readCaptureManifest(dir)
  // The app's name is what its references start with (refs.ts).
  const settings = { ...config.site, rem: config.tokens.rem, ...(name === undefined ? {} : { app: name }) }
  if (manifest.platforms.web !== undefined) {
    // A web app's capture: its components come from its pages, its tokens from its @theme.
    const catalog = buildWebCatalog({
      root,
      layout: config,
      toolchain: await loadWebToolchain(root, config.tokens.themeCss ?? []),
      manifest,
      treeOf: readTreeOf(dir),
      imageOf: (hash) => readFileSync(path.join(dir, 'images', `${hash}.png`)),
    })
    writeSite(dir, catalog, { settings, app: { root, assetsDir: config.tokens.assetsDir, skipAtRoot: config.skipAtRoot } })
    const crops = writeCrops(dir, catalog)
    return { catalog, index: path.join(dir, 'site', 'index.html'), crops }
  }
  const toolchain = loadToolchain(root)
  const assets = config.assets
  if (assets && !existsSync(assets.snapshot)) throw new Error(`the asset snapshot ${assets.snapshot} does not exist`)
  const catalog = buildCatalog({
    root,
    layout: config,
    toolchain,
    manifest,
    treeOf: readTreeOf(dir),
    ...(assets ? { assets: JSON.parse(readFileSync(assets.snapshot, 'utf8')) as AssetSnapshot } : {}),
    ...(assets?.builders ? { assetBuilders: await loadAssetBuilders(assets.builders) } : {}),
  })
  writeSite(dir, catalog, { settings, app: { root, assetsDir: config.tokens.assetsDir, skipAtRoot: config.skipAtRoot } })
  const crops = writeCrops(dir, catalog)
  return { catalog, index: path.join(dir, 'site', 'index.html'), crops }
}

/** A recapture record a gate wrote against main's baseline (recapture.ts `baseline`). */
const isGatedRecord = (value: unknown): boolean => typeof value === 'object' && value !== null && typeof (value as Record<string, unknown>)['baseline'] === 'object' && (value as Record<string, unknown>)['baseline'] !== null

export type HubBuildResult = {
  /** Each app of the block, in its order: its board, or why it has none yet. */
  apps: ({ name: string; index: string } | { name: string; missing: string })[]
  /** The board of them all, `<out>/index.html`. */
  board: string
}

/**
 * Builds every captured app of the hub's `sigma` block (or only those `only` names: the others keep
 * the board they have), then the board of them all in the block's `out`.
 */
export async function runHubBuild({ hub: hubDir, only, log = () => {} }: { hub: string; only?: readonly string[]; log?: (line: string) => void }): Promise<HubBuildResult> {
  const hub = readHub(hubDir)
  const apps: HubBuildResult['apps'] = []
  const shown: BoardApp[] = []
  for (const app of hub.apps) {
    const manifestFile = path.join(app.captureDir, 'manifest.json')
    if (!existsSync(manifestFile)) {
      apps.push({ name: app.name, missing: manifestFile })
      continue
    }
    const builtIndex = path.join(app.captureDir, 'site', 'index.html')
    const builtCatalog = path.join(app.captureDir, 'site', 'data', 'catalog.json')
    const { catalog, index } =
      only !== undefined && !only.includes(app.name) && existsSync(builtIndex) && existsSync(builtCatalog)
        ? { catalog: JSON.parse(readFileSync(builtCatalog, 'utf8')) as Catalog, index: builtIndex }
        : await runBuild({ captureDir: app.captureDir, appRoot: app.root, config: readBuildConfig(app.buildConfig), name: app.name, log: (line) => log(`${app.name}: ${line}`) })
    const manifest = readCaptureManifest(app.captureDir)
    const recaptureFile = path.join(app.captureDir, 'recaptures', 'latest.json')
    apps.push({ name: app.name, index })
    shown.push({
      name: app.name,
      kind: app.kind,
      platforms: PLATFORMS.filter((platform) => manifest.platforms[platform] !== undefined),
      site: path.relative(hub.out, index).split(path.sep).join('/'),
      catalog,
      states: manifest.stories.filter((story) => story.status === 'captured').length,
      changed: existsSync(recaptureFile),
      pr: existsSync(recaptureFile) && isGatedRecord(JSON.parse(readFileSync(recaptureFile, 'utf8'))),
    })
  }
  if (shown.length === 0) {
    throw new Error(`no app of the sigma block is captured yet: ${apps.map((app) => ('missing' in app ? `${app.name} has no ${app.missing}` : '')).filter(Boolean).join('; ')}`)
  }
  return { apps, board: writeBoard(hub.out, path.basename(hub.hub), shown) }
}
