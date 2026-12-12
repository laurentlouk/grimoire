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
//  A web page's trees name what the page drew from the app's own server, kept by content in the
//  capture folder (types.ts `WebFiles`): its fonts are those, not the catalog's, and each of its
//  same-origin images is read from there, never fetched.

import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { bundledImagesIn, textureSizeIn } from '../catalog/texture-size.ts'
import type { FontToken } from '../catalog/token-inventory.ts'
import type { HubApp } from '../hub.ts'
import type { CollectedTree, TreeNode } from '../types.ts'
import { cdnExtensionOf, readCdnImages, type CdnFetch } from './cdn.ts'
import type { CanvasFontFace } from './style.ts'
import { MAX_CDN_IMAGE_BYTES, MAX_FONT_BYTES, type CanvasInput, type CdnImage } from './types.ts'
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
 * The font faces web pages loaded, one per file, in the catalog's shape: the canvas copies and
 * matches them as it does an app's declared fonts. `use` counts the text elements set in each.
 */
export function webFontsOf(trees: Iterable<CollectedTree>): FontToken[] {
  const fonts = new Map<string, FontToken>()
  for (const tree of trees) {
    for (const font of tree.web?.fonts ?? []) {
      // One token per face the page loaded: a variable font's one file is several faces, one per weight.
      const key = `${font.family}\n${font.weight}\n${font.italic}\n${font.file}`
      const token = fonts.get(key) ?? { file: font.file, family: font.family, weight: font.weight, italic: font.italic, registeredAs: [], use: { count: {}, components: [], stories: [] } }
      fonts.set(key, token)
      const set = hashNodes(tree.root).filter((node) => node.text !== null && node.style['fontFamily'] === font.family && Number.parseInt(String(node.style['fontWeight'] ?? '400'), 10) === font.weight && (node.style['fontStyle'] === 'italic') === font.italic).length
      if (set === 0) continue
      token.use.count['web'] = (token.use.count['web'] ?? 0) + set
      if (!token.use.stories.includes(tree.storyId)) token.use.stories = [...token.use.stories, tree.storyId].sort()
    }
  }
  return [...fonts.values()].sort((a, b) => (a.family < b.family ? -1 : a.family > b.family ? 1 : a.italic !== b.italic ? Number(a.italic) - Number(b.italic) : a.weight - b.weight || (a.file < b.file ? -1 : 1)))
}

/**
 * The same-origin images web pages drew, as the capture folder keeps them: each address's bytes and
 * extension, or why there are none. Read once each, never fetched; past `MAX_CDN_IMAGE_BYTES`, or not
 * an image the canvas draws, it is not copied.
 */
function webImagesOf(captureDir: string, trees: readonly CollectedTree[]): Map<string, CdnImage | string> {
  const images = new Map<string, CdnImage | string>()
  const folder = path.join(path.resolve(captureDir), 'assets') + path.sep
  for (const tree of trees) {
    for (const [address, held] of Object.entries(tree.web?.images ?? {})) {
      if (images.has(address)) continue
      if ('why' in held) {
        images.set(address, held.why)
        continue
      }
      const file = path.resolve(captureDir, held.file)
      if (!file.startsWith(folder) || !existsSync(file)) images.set(address, `not in the capture folder (${held.file}): capture the app again`)
      else if (statSync(file).size > MAX_CDN_IMAGE_BYTES) images.set(address, `larger than the ${MAX_CDN_IMAGE_BYTES} bytes an image may be`)
      else {
        const bytes = readFileSync(file)
        const ext = cdnExtensionOf(bytes)
        images.set(address, ext === null ? 'not a PNG, JPEG, GIF, WebP or SVG' : { bytes, ext })
      }
    }
  }
  return images
}

/**
 * The bytes the tree hashes of `trees` read: the bundled images they name (from `assetsDir` in the
 * app, else where its code loads them from), the fonts the catalog declares (`fonts`), and the asset
 * CDN images they load, fetched once each, but those `read` already holds. Web trees name their own fonts and same-origin images,
 * read from the capture folder.
 */
export async function treeHashInputs(app: HubApp, input: { assetsDir: string; fonts: readonly FontToken[]; trees: Iterable<CollectedTree>; fetch: CdnFetch; read?: ReadonlyMap<string, CdnImage | string> }): Promise<TreeHashInputs> {
  const trees = [...input.trees]
  const web = trees.some((tree) => tree.web !== undefined)
  const declared = web ? webFontsOf(trees) : input.fonts
  // A face the capture did not keep: its URL, with why.
  const webFontWhy = new Map(trees.flatMap((tree) => (tree.web?.fonts ?? []).flatMap((font) => (font.why === undefined ? [] : [[font.file, font.why] as const]))))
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
  const own = webImagesOf(app.captureDir, trees)
  const addresses = trees.flatMap((tree) => hashNodes(tree.root).flatMap((node) => node.images ?? [])).filter((address) => !own.has(address) && input.read?.has(address) !== true)
  const cdnImages = new Map([...own, ...(await readCdnImages(addresses, cdnHostsOf(app.captureConfig), input.fetch))])
  // A font's path is the app config's, from the app root, as the board copies it (generator/site.ts);
  // a web page's is the capture folder's.
  const fonts = new Map<string, Buffer | string>()
  for (const font of declared) {
    const why = web ? webFontWhy.get(font.file) : undefined
    const file = path.join(web ? app.captureDir : app.root, font.file)
    if (why !== undefined) fonts.set(font.file, why)
    else if (!existsSync(file)) fonts.set(font.file, web ? 'not in the capture folder: capture the app again' : 'not found in the app')
    else if (statSync(file).size > MAX_FONT_BYTES) fonts.set(font.file, `${statSync(file).size} bytes, past the ${MAX_FONT_BYTES} a font may be`)
    else fonts.set(font.file, readFileSync(file))
  }
  return { assets, fonts, cdnImages, faces: canvasFacesOf(declared) }
}

/** A state's tree hash, as `sigma init` records it in `sigma.json`. */
export const stateTreeHash = (tree: CollectedTree, inputs: TreeHashInputs): string => treeHashOf(tree, inputs, inputs.faces)

/** The tree hash of each tree, by its key. */
export async function treeHashesOf(app: HubApp, input: { assetsDir: string; fonts: readonly FontToken[]; trees: ReadonlyMap<string, CollectedTree>; fetch: CdnFetch }): Promise<Map<string, string>> {
  if (input.trees.size === 0) return new Map()
  const inputs = await treeHashInputs(app, { ...input, trees: input.trees.values() })
  return new Map([...input.trees].map(([key, tree]) => [key, stateTreeHash(tree, inputs)]))
}
