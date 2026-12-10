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

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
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
import { listOpenPrs, othersFor, type GhRunner, type ListedPrs } from './gate/others.ts'
import { repoState } from './gate/repo.ts'
import { readHub, type HubApp } from './hub.ts'
import { loadToolchain } from './toolchain.ts'
import { PLATFORMS } from './types.ts'

/** The bytes of a picture the capture folder keeps, null when it keeps none (main keeps none, spec D1). */
const keptPictureOf = (dir: string) => (hash: string): Buffer | null => {
  const file = path.join(dir, 'images', `${hash}.png`)
  return existsSync(file) ? readFileSync(file) : null
}

export type BuildResult = {
  catalog: Catalog
  /** `<capture>/site/index.html`. */
  index: string
  crops: { written: number; existing: number; bytes: number }
}

/** What the other open PRs are, for a built catalog: the record `<capture>/others.json` holds (gate/others.ts). */
type OthersOf = (catalog: Catalog) => Promise<unknown>

/**
 * Builds the board of the capture at `captureDir`, from the app at `appRoot`, as `config` lays it
 * out. `othersOf`, when given, says which other open PRs reach the catalog: written to
 * `<capture>/others.json` before the site, which badges them.
 */
export async function runBuild({
  captureDir,
  appRoot,
  config,
  name,
  log = () => {},
  othersOf,
}: {
  captureDir: string
  appRoot: string
  config: SigmaBuildConfig
  name?: string
  log?: (line: string) => void
  othersOf?: OthersOf
}): Promise<BuildResult> {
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
      imageOf: keptPictureOf(dir),
    })
    if (othersOf !== undefined) writeOthers(dir, await othersOf(catalog))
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
  if (othersOf !== undefined) writeOthers(dir, await othersOf(catalog))
  writeSite(dir, catalog, { settings, app: { root, assetsDir: config.tokens.assetsDir, skipAtRoot: config.skipAtRoot } })
  const crops = writeCrops(dir, catalog)
  return { catalog, index: path.join(dir, 'site', 'index.html'), crops }
}

/**
 * The catalog of the app as its code is now, built without a device and written nowhere: what a
 * preview places changed files with (spec D12), when the board's saved one may be older than the code.
 */
export async function catalogFromCode(app: HubApp, config: SigmaBuildConfig): Promise<Catalog> {
  await loadTypeScript()
  const dir = app.captureDir
  const manifest = readCaptureManifest(dir)
  if (manifest.platforms.web !== undefined) {
    return buildWebCatalog({ root: app.root, layout: config, toolchain: await loadWebToolchain(app.root, config.tokens.themeCss ?? []), manifest, treeOf: readTreeOf(dir), imageOf: keptPictureOf(dir) })
  }
  return buildCatalog({ root: app.root, layout: config, toolchain: loadToolchain(app.root), manifest, treeOf: readTreeOf(dir) })
}

/** A recapture record a gate wrote against main's baseline (recapture.ts `baseline`). */
const isGatedRecord = (value: unknown): boolean => typeof value === 'object' && value !== null && typeof (value as Record<string, unknown>)['baseline'] === 'object' && (value as Record<string, unknown>)['baseline'] !== null

const writeOthers = (dir: string, record: unknown): void => writeFileSync(path.join(dir, 'others.json'), `${JSON.stringify(record, null, 2)}\n`)

/** Lists the other open PRs at a build: gh, and the clock that says when. */
export type HubBuildOthers = { gh: GhRunner; now: () => Date }

/** The other open PRs of an app's repo (listed once per repo), mapped to its catalog. */
function othersOfApp(app: HubApp, others: HubBuildOthers, listedByRepo: Map<string, Promise<ListedPrs>>): OthersOf {
  return async (catalog) => {
    const at = others.now().toISOString()
    let repo
    try {
      repo = repoState(app.root)
    } catch (error) {
      return { version: 1, app: app.name, branch: null, at, prs: [], skipped: [`${error instanceof Error ? error.message : String(error)}: other open PRs were not listed`] }
    }
    const listed = listedByRepo.get(repo.top) ?? listOpenPrs({ gh: others.gh, cwd: repo.top, branch: repo.branch })
    listedByRepo.set(repo.top, listed)
    const manifest = readCaptureManifest(app.captureDir)
    return othersFor({ app: app.name, root: app.root, prefix: repo.prefix, layout: readBuildConfig(app.buildConfig), catalog, manifest, listed: await listed, branch: repo.branch, at })
  }
}

export type HubBuildResult = {
  /** Each app of the block, in its order: its board, or why it has none yet. */
  apps: ({ name: string; index: string } | { name: string; missing: string })[]
  /** The board of them all, `<out>/index.html`. */
  board: string
}

/**
 * Builds every captured app of the hub's `sigma` block (or only those `only` names: the others keep
 * the board they have), then the board of them all in the block's `out`. With `others`, each app
 * built lists the other open PRs of its repo and badges what they reach.
 */
export async function runHubBuild({ hub: hubDir, only, log = () => {}, others }: { hub: string; only?: readonly string[]; log?: (line: string) => void; others?: HubBuildOthers }): Promise<HubBuildResult> {
  const hub = readHub(hubDir)
  const listedByRepo = new Map<string, Promise<ListedPrs>>()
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
        : await runBuild({
            captureDir: app.captureDir,
            appRoot: app.root,
            config: readBuildConfig(app.buildConfig),
            name: app.name,
            log: (line) => log(`${app.name}: ${line}`),
            ...(others === undefined ? {} : { othersOf: othersOfApp(app, others, listedByRepo) }),
          })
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
  return { apps, board: writeBoard(hub.out, hub.title, shown) }
}
