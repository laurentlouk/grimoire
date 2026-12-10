// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · what a state's tree hash reads: one function for init, the gate and recapture
// ════════════════════════════════════════════════════════════════════════════
//
//  "Changed" means a state's tree hash changed, never its pixels (spec D1). The hash is the
//  writer's (writer.ts `treeHashOf`): the tree, canonical, then a line per bundled image, asset CDN
//  image and font the tree names, with the sha256 of its bytes. So an image or a font replaced under
//  the same name counts as a change. This file reads those bytes, the same way for every caller:
//    • a bundled image the trees name, from the app's assets folder (its size in points too);
//    • a font the catalog declares, from the app root, up to `MAX_FONT_BYTES`;
//    • an asset CDN image the trees load, fetched once each, only from the hosts the capture config
//      names (cdn.ts). A config that does not read names no host: no image is fetched.

import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { bundledImagesIn, textureSizeIn } from '../catalog/texture-size.ts'
import type { FontToken } from '../catalog/token-inventory.ts'
import type { HubApp } from '../hub.ts'
import type { CollectedTree, TreeNode } from '../types.ts'
import { readCdnImages, type CdnFetch } from './cdn.ts'
import type { CanvasFontFace } from './style.ts'
import { MAX_FONT_BYTES, type CanvasInput } from './types.ts'
import { treeHashOf } from './writer.ts'

/** The bytes a state's tree hash reads besides its tree, and the font faces it matches text to. */
export type TreeHashInputs = Pick<CanvasInput, 'assets' | 'fonts' | 'cdnImages'> & { faces: CanvasFontFace[] }

/** Every node of a tree. */
const hashNodes = (node: TreeNode): TreeNode[] => [node, ...node.children.flatMap(hashNodes)]

/** The catalog's fonts as the canvas matches text to them. */
export const canvasFacesOf = (fonts: readonly FontToken[]): CanvasFontFace[] => fonts.map((font) => ({ file: font.file, family: font.family, weight: font.weight, italic: font.italic, registeredAs: font.registeredAs }))

/** The asset CDN's hosts a capture config names, read without checking the rest; none when it does not read. */
function cdnHostsOf(file: string | null): string[] {
  if (file === null) return []
  try {
    const config = JSON.parse(readFileSync(file, 'utf8')) as { channel?: { assetHosts?: unknown }; assets?: { host?: unknown } | null }
    const hosts = Array.isArray(config.channel?.assetHosts) ? config.channel.assetHosts.filter((host): host is string => typeof host === 'string') : []
    const bucket = config.assets?.host
    return [...new Set([...hosts, ...(typeof bucket === 'string' ? [bucket] : [])])]
  } catch {
    return []
  }
}

/**
 * The bytes the tree hashes of `trees` read: the bundled images they name (from `assetsDir` in the
 * app, else where its code loads them from), the fonts the catalog declares (`fonts`), and the asset CDN images they load, fetched once each.
 */
export async function treeHashInputs(app: HubApp, input: { assetsDir: string; fonts: readonly FontToken[]; trees: Iterable<CollectedTree>; fetch: CdnFetch }): Promise<TreeHashInputs> {
  const trees = [...input.trees]
  const sizeOf = textureSizeIn(app.root, input.assetsDir)
  const imageOf = bundledImagesIn(app.root, input.assetsDir)
  const assets = new Map<string, { bytes: Buffer; width: number; height: number; among?: string[] } | null>()
  for (const tree of trees) {
    for (const node of hashNodes(tree.root)) {
      if (node.asset === undefined || assets.has(node.asset.file)) continue
      const found = imageOf(node.asset.file)
      assets.set(node.asset.file, found === null ? null : { bytes: readFileSync(found.file), ...sizeOf(node.asset.file), ...(found.among === undefined ? {} : { among: found.among }) })
    }
  }
  const addresses = trees.flatMap((tree) => hashNodes(tree.root).flatMap((node) => node.images ?? []))
  const cdnImages = await readCdnImages(addresses, cdnHostsOf(app.captureConfig), input.fetch)
  // A font's path is the app config's, from the app root, as the board copies it (generator/site.ts).
  const fonts = new Map<string, Buffer | string>()
  for (const font of input.fonts) {
    const file = path.join(app.root, font.file)
    if (!existsSync(file)) fonts.set(font.file, 'not found in the app')
    else if (statSync(file).size > MAX_FONT_BYTES) fonts.set(font.file, `${statSync(file).size} bytes, past the ${MAX_FONT_BYTES} a font may be`)
    else fonts.set(font.file, readFileSync(file))
  }
  return { assets, fonts, cdnImages, faces: canvasFacesOf(input.fonts) }
}

/** A state's tree hash, as `sigma init` records it in `sigma.json`. */
export const stateTreeHash = (tree: CollectedTree, inputs: TreeHashInputs): string => treeHashOf(tree, inputs, inputs.faces)

/** The tree hash of each tree, by its key. */
export async function treeHashesOf(app: HubApp, input: { assetsDir: string; fonts: readonly FontToken[]; trees: ReadonlyMap<string, CollectedTree>; fetch: CdnFetch }): Promise<Map<string, string>> {
  if (input.trees.size === 0) return new Map()
  const inputs = await treeHashInputs(app, { ...input, trees: input.trees.values() })
  return new Map([...input.trees].map(([key, tree]) => [key, stateTreeHash(tree, inputs)]))
}
