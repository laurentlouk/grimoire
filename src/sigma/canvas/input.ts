// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · what the writer draws an app from: its capture folder, its code, its bytes
// ════════════════════════════════════════════════════════════════════════════
//
//  One input for `sigma init` (init.ts), which writes the app's design files whole, and for a
//  recapture's rewrite (rewrite.ts), which writes only the files that differ. Both draw the same
//  capture folder the same way, so a state no change reaches comes out byte for byte as it was.

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { catalogFromCode } from '../build.ts'
import { readBuildConfig, viewsProblemsOf } from '../config.ts'
import { readCaptureManifest, readTreeOf } from '../generator/site.ts'
import type { HubApp } from '../hub.ts'
import { findDeclarations } from '../sources.ts'
import { viewStateId } from '../views.ts'
import type { CollectedTree, ManifestStory, Platform, TreeNode } from '../types.ts'
import { excerptOf } from './brief.ts'
import type { CdnFetch } from './cdn.ts'
import { stateTreeHash, treeHashInputs, webFontsOf } from './hash.ts'
import { sameTreeHash } from './tree-hash.ts'
import type { CanvasDrawing, CanvasInput, CanvasLimits, CanvasView } from './types.ts'
import { heldOnView } from './view-folder.ts'

/** The 1-based line of a route file's `export default`, else 1. */
const initDefaultLine = (text: string): number => {
  const at = text.split('\n').findIndex((line) => /^\s*export\s+default\b/.test(line))
  return at < 0 ? 1 : at + 1
}

/**
 * Why the canvas cannot be written: its capture config names views that are not valid, or cannot be
 * read while the canvas draws some. Written anyway, a view the config lost by a slip would leave the
 * canvas with every frame drawn of it. Null when nothing stops it.
 */
export function viewsGuard(app: HubApp, platform: Platform, drawn: CanvasDrawing | null): string | null {
  if (platform !== 'ios' || app.captureConfig === null) return null
  const left = `${app.name}'s canvas is left as it is: `
  try {
    const problems = viewsProblemsOf(app.captureConfig)
    return problems.length === 0 ? null : `${left}the device views its capture config names are not valid: ${problems.join('; ')}`
  } catch (error) {
    const draws = drawn !== null && [...drawn.states.values()].some((state) => state.base !== undefined)
    return draws ? `${left}it draws device views, and its capture config cannot be read: ${error instanceof Error ? error.message : String(error)}` : null
  }
}

/**
 * What the writer draws an app from, its capture folder as it stands: the catalog from the code, the
 * trees of `platform`, the bytes their tree hashes read (hash.ts), and where each component and screen
 * is declared. `commit` and `at` are what the files say they were written from, and when. `also`:
 * states to draw beside the manifest's, from the capture's journal (rewrite.ts). `previous`: the canvas
 * as it is, whose frames the writer keeps.
 *
 * An iOS app's device views are read too, each from its folder: only the states captured beside their
 * screen as it is now (view-folder.ts). The writer carries the rest from `previous`.
 */
export async function canvasInputOf(app: HubApp, input: { platform: Platform; commit: string; at: string; fetch: CdnFetch; limits: CanvasLimits; also?: readonly ManifestStory[]; previous?: CanvasDrawing | null }): Promise<CanvasInput> {
  const guarded = viewsGuard(app, input.platform, input.previous ?? null)
  if (guarded !== null) throw new Error(guarded)
  const config = readBuildConfig(app.buildConfig)
  const manifest = readCaptureManifest(app.captureDir)
  const code = await catalogFromCode(app, config, input.platform === 'web' ? (input.also ?? []) : [], input.platform)
  const stories = [...manifest.stories.filter((story) => story.platform === input.platform), ...(input.also ?? [])]
  const treeOf = readTreeOf(app.captureDir)
  const trees = new Map<string, CollectedTree>()
  for (const story of stories) {
    if (story.status !== 'captured') continue
    const tree = treeOf(story)
    if (tree !== null) trees.set(story.id, tree)
  }
  // A web app's fonts are those its pages loaded (hash.ts `webFontsOf`).
  const catalog = input.platform === 'web' ? { ...code, tokens: { ...code.tokens, fonts: webFontsOf(trees.values()) } } : code
  // The bundled images the trees name, the fonts the code declares, the asset CDN images: their bytes.
  const read = { assetsDir: config.tokens.assetsDir, fonts: catalog.tokens.fonts, fetch: input.fetch }
  const screens = await treeHashInputs(app, { ...read, trees: trees.values() })
  const views = input.platform !== 'ios' || app.views === undefined ? undefined : app.views.map((view): CanvasView => {
    const held = heldOnView(view)
    const fresh = held.filter(({ story, base }) => {
      const screen = trees.get(story.id)
      return screen !== undefined && sameTreeHash(base, stateTreeHash(screen, screens))
    })
    return {
      name: view.name,
      label: view.label,
      width: view.screen.width,
      height: view.screen.height,
      ...(view.statusBar === undefined ? {} : { statusBar: view.statusBar }),
      stories: fresh.map(({ story }) => story),
      trees: new Map(fresh.flatMap(({ story, tree }) => (tree === null ? [] : [[story.id, tree] as const]))),
    }
  })
  // What the views' trees name besides: an asset CDN image already read is not read again.
  const viewTrees = (views ?? []).flatMap((view) => [...view.trees.values()])
  const onViews = viewTrees.length === 0 ? null : await treeHashInputs(app, { ...read, trees: viewTrees, read: screens.cdnImages })
  const assets = onViews === null ? screens.assets : new Map([...onViews.assets, ...screens.assets])
  const cdnImages = onViews === null ? screens.cdnImages : new Map([...onViews.cdnImages, ...screens.cdnImages])
  const { fonts } = screens

  // Where each component and each screen is declared.
  const sources = new Map<string, string>()
  const declared = findDeclarations(app.root, catalog.components.map((entry) => entry.name), { prefer: new Map(catalog.components.map((entry) => [entry.name, entry.file])), skipAtRoot: config.skipAtRoot })
  for (const entry of catalog.components) {
    const found = declared.get(entry.name)
    sources.set(entry.id, found === null || found === undefined || found.file !== entry.file ? `${entry.file}:1` : `${found.file}:${found.line}`)
  }
  for (const screen of catalog.screens.screens) {
    const file = path.join(app.root, screen.file)
    sources.set(screen.file, `${screen.file}:${existsSync(file) ? initDefaultLine(readFileSync(file, 'utf8')) : 1}`)
  }
  // The briefs' sources: where the app declares each owner a captured tree names, and the code there.
  const owners = new Set<string>()
  const visit = (node: TreeNode): void => {
    for (const owner of node.owners) owners.add(owner)
    node.children.forEach(visit)
  }
  for (const tree of [...trees.values(), ...viewTrees]) visit(tree.root)
  const found = findDeclarations(app.root, owners, { prefer: new Map(catalog.components.map((entry) => [entry.name, entry.file])), skipAtRoot: config.skipAtRoot })
  const declaredAt = new Map<string, string | null>()
  const excerpts = new Map<string, string>()
  for (const [name, at] of found) {
    declaredAt.set(name, at === null ? null : `${at.file}:${at.line}`)
    if (at === null || excerpts.has(`${at.file}:${at.line}`)) continue
    try {
      excerpts.set(`${at.file}:${at.line}`, excerptOf(readFileSync(path.join(app.root, at.file), 'utf8'), at.line))
    } catch {
      // A file that cannot be read gives the brief its file:line alone.
    }
  }
  return {
    app: app.name,
    platform: input.platform,
    commit: input.commit,
    at: input.at,
    catalog,
    stories,
    trees,
    routesDir: config.routes.dir.replace(/\/+$/, ''),
    levels: config.components.levels,
    assets,
    fonts,
    cdnImages,
    ...(manifest.platforms[input.platform]?.device === undefined ? {} : { device: manifest.platforms[input.platform]?.device as string }),
    sources,
    declared: declaredAt,
    excerpts,
    ...(views === undefined ? {} : { views }),
    ...(input.previous === undefined || input.previous === null ? {} : { previous: input.previous }),
    limits: input.limits,
  }
}

/** Each captured state's screenshot in the capture folder, by state id, when the folder still holds it. */
export function screenshotsOf(captureDir: string, stories: readonly ManifestStory[]): Map<string, string> {
  const shots = new Map<string, string>()
  for (const story of stories) {
    if (story.status !== 'captured' || story.image === null || !/^[A-Za-z0-9_-]+$/.test(story.image.hash)) continue
    const file = path.join(captureDir, 'images', `${story.image.hash}.png`)
    if (existsSync(file)) shots.set(story.id, file)
  }
  return shots
}

/** Each drawn state's screenshot, by state id: the app's captures, then each view's, under the view's state. */
export function canvasScreenshotsOf(app: HubApp, input: CanvasInput): Map<string, string> {
  const shots = screenshotsOf(app.captureDir, input.stories)
  for (const view of input.views ?? []) {
    const dir = app.views?.find((entry) => entry.name === view.name)?.dir
    if (dir === undefined) continue
    for (const [state, file] of screenshotsOf(dir, view.stories)) shots.set(viewStateId(state, view.name), file)
  }
  return shots
}
