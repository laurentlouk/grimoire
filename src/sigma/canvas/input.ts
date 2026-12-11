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
import { readBuildConfig } from '../config.ts'
import { readCaptureManifest, readTreeOf } from '../generator/site.ts'
import type { HubApp } from '../hub.ts'
import { findDeclarations } from '../sources.ts'
import type { CollectedTree, ManifestStory, Platform, TreeNode } from '../types.ts'
import { excerptOf } from './brief.ts'
import type { CdnFetch } from './cdn.ts'
import { treeHashInputs, webFontsOf } from './hash.ts'
import type { CanvasInput, CanvasLimits } from './types.ts'

/** The 1-based line of a route file's `export default`, else 1. */
const initDefaultLine = (text: string): number => {
  const at = text.split('\n').findIndex((line) => /^\s*export\s+default\b/.test(line))
  return at < 0 ? 1 : at + 1
}

/**
 * What the writer draws an app from, its capture folder as it stands: the catalog from the code, the
 * trees of `platform`, the bytes their tree hashes read (hash.ts), and where each component and screen
 * is declared. `commit` and `at` are what the files say they were written from, and when. `also`:
 * states to draw beside the manifest's, from the capture's journal (rewrite.ts).
 */
export async function canvasInputOf(app: HubApp, input: { platform: Platform; commit: string; at: string; fetch: CdnFetch; limits: CanvasLimits; also?: readonly ManifestStory[] }): Promise<CanvasInput> {
  const config = readBuildConfig(app.buildConfig)
  const manifest = readCaptureManifest(app.captureDir)
  const code = await catalogFromCode(app, config)
  const stories = [...manifest.stories.filter((story) => story.platform === input.platform), ...(input.also ?? [])]
  const treeOf = readTreeOf(app.captureDir)
  const trees = new Map<string, CollectedTree>()
  for (const story of stories) {
    if (story.status !== 'captured') continue
    const tree = treeOf(story)
    if (tree !== null) trees.set(story.id, tree)
  }
  // A web app's fonts are those its pages loaded (hash.ts `webFontsOf`), and its pages are its
  // screens: its components are not drawn yet.
  const catalog = input.platform === 'web' ? { ...code, components: [], tokens: { ...code.tokens, fonts: webFontsOf(trees.values()) } } : code
  // The bundled images the trees name, the fonts the code declares, the asset CDN images: their bytes.
  const { assets, fonts, cdnImages } = await treeHashInputs(app, { assetsDir: config.tokens.assetsDir, fonts: catalog.tokens.fonts, trees: trees.values(), fetch: input.fetch })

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
  for (const tree of trees.values()) visit(tree.root)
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
    sources,
    declared: declaredAt,
    excerpts,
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
