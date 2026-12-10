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
import type { CollectedTree, ManifestStory, NativePlatform } from '../types.ts'
import type { CdnFetch } from './cdn.ts'
import { treeHashInputs } from './hash.ts'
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
export async function canvasInputOf(app: HubApp, input: { platform: NativePlatform; commit: string; at: string; fetch: CdnFetch; limits: CanvasLimits; also?: readonly ManifestStory[] }): Promise<CanvasInput> {
  const config = readBuildConfig(app.buildConfig)
  const manifest = readCaptureManifest(app.captureDir)
  const catalog = await catalogFromCode(app, config)
  const stories = [...manifest.stories.filter((story) => story.platform === input.platform), ...(input.also ?? [])]
  const treeOf = readTreeOf(app.captureDir)
  const trees = new Map<string, CollectedTree>()
  for (const story of stories) {
    if (story.status !== 'captured') continue
    const tree = treeOf(story)
    if (tree !== null) trees.set(story.id, tree)
  }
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
    limits: input.limits,
  }
}
