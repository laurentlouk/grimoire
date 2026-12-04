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

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { loadAssetBuilders } from './catalog/asset-builders.ts'
import { buildCatalog } from './catalog/build-catalog.ts'
import { buildWebCatalog } from './catalog/web-catalog.ts'
import { loadWebToolchain } from './catalog/web-theme.ts'
import type { AssetSnapshot, Catalog } from './catalog/types.ts'
import type { SigmaBuildConfig } from './config.ts'
import { loadTypeScript } from './deps.ts'
import { readCaptureManifest, readTreeOf, writeCrops, writeSite } from './generator/site.ts'
import { loadToolchain } from './toolchain.ts'

export type BuildResult = {
  catalog: Catalog
  /** `<capture>/site/index.html`. */
  index: string
  crops: { written: number; existing: number; bytes: number }
}

/** Builds the board of the capture at `captureDir`, from the app at `appRoot`, as `config` lays it out. */
export async function runBuild({ captureDir, appRoot, config, log = () => {} }: { captureDir: string; appRoot: string; config: SigmaBuildConfig; log?: (line: string) => void }): Promise<BuildResult> {
  const dir = path.resolve(captureDir)
  const root = path.resolve(appRoot)
  if (!existsSync(path.join(dir, 'manifest.json'))) throw new Error(`no manifest.json in ${dir}`)
  if (!existsSync(root)) throw new Error(`no app at ${root}: --app names the app root`)
  await loadTypeScript({ log })
  const manifest = readCaptureManifest(dir)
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
    writeSite(dir, catalog, { settings: { ...config.site, rem: config.tokens.rem }, app: { root, assetsDir: config.tokens.assetsDir } })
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
  writeSite(dir, catalog, { settings: { ...config.site, rem: config.tokens.rem }, app: { root, assetsDir: config.tokens.assetsDir } })
  const crops = writeCrops(dir, catalog)
  return { catalog, index: path.join(dir, 'site', 'index.html'), crops }
}
