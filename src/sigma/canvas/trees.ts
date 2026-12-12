// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · the trees each frame was drawn from, kept beside the design
// ════════════════════════════════════════════════════════════════════════════
//
//  An update starts from what the canvas stands for, never from a capture folder one machine happens to
//  hold (spec 2026-12-12-sigma-atomic-update D1). So the app's design folder keeps, in git:
//    trees/<state>.json  the captured tree of each state, one element a line, so a git diff reads as
//                        the change does: a colour that changed is one line
//    trees.json          what a capture knows besides: each story's record (what failed, what is
//                        quarantined), each image's copy in the system, and where each state's story
//                        or page lives in the code
//  The writer (writer.ts) writes both from the trees it draws; nothing here is published (publish.ts).
//  A tree reads back as it was, to the last value, so its hash (writer.ts `treeHashOf`) is the same.
//  On the web a component's variant is an instance in a page (spec 2026-12-11-sigma-web-canvas W4):
//  its file names the page and the instance's paths, and its tree is cut from the page's.
//  `keptCapture` writes them back as a capture folder: what `sigma update` selects against and captures
//  over (update.ts).

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Catalog } from '../catalog/types.ts'
import { buildManifest } from '../capture/manifest.ts'
import { createFsStore } from '../capture/store.ts'
import { canonicalJson } from '../data/keys.ts'
import { byCodePoint, type Box, type CollectedTree, type Manifest, type ManifestStory, type Platform, type TreeNode } from '../types.ts'

/** The file of what a capture knows besides its trees, beside `sigma.json`. */
export const KEPT_FILE = 'trees.json'

/** Where a state's tree is kept, relative to the app's design folder. */
export const keptTreeFile = (state: string): string => `trees/${state}.json`

/** Whether a path names a kept tree. */
export const isKeptTree = (file: string): boolean => /^trees\/[^/\\]+\.json$/.test(file)

/**
 * A kept tree: a state's own, or, for a component's variant on the web, where its instance is in its
 * page. `frame`: on a component's story, the box its frame draws, in the tree's points.
 */
export type KeptTree = { tree: CollectedTree; frame?: Box } | { of: string; paths: string[]; frame?: Box }

/** A list as the part it shares with the one above it, then the rest: an element's owners start with its parent's. */
const ktDelta = <T>(list: readonly T[], above: readonly T[]): [number, ...T[]] => {
  let shared = 0
  while (shared < list.length && shared < above.length && list[shared] === above[shared]) shared += 1
  return [shared, ...list.slice(shared)]
}

/** A kept tree as its file's bytes: its head, then an element a line (`[depth, element]`), in document order. */
export function encodeKeptTree(kept: KeptTree): Buffer {
  const frame = kept.frame === undefined ? '' : `,"frame":${canonicalJson(kept.frame)}`
  if (!('tree' in kept)) return Buffer.from(`{"of":${JSON.stringify(kept.of)},"paths":${JSON.stringify(kept.paths)}${frame}}\n`)
  const { root, ...head } = kept.tree
  const lines: string[] = []
  const visit = (node: TreeNode, depth: number, above: Pick<TreeNode, 'owners' | 'ownerKeys'>): void => {
    const { children, owners, ownerKeys, ...own } = node
    lines.push(`[${depth},${canonicalJson({ ...own, owners: ktDelta(owners, above.owners), ...(ownerKeys === undefined ? {} : { ownerKeys: ktDelta(ownerKeys, above.ownerKeys ?? []) }) })}]`)
    for (const child of children) visit(child, depth + 1, node)
  }
  visit(root, 0, { owners: [] })
  return Buffer.from(`{"tree":${canonicalJson(head)}${frame},"elements":[\n${lines.join(',\n')}\n]}\n`)
}

/** A kept tree read back; null when the bytes are no kept tree's. */
export function decodeKeptTree(bytes: Buffer): KeptTree | null {
  try {
    const value = JSON.parse(bytes.toString('utf8')) as { of?: string; paths?: string[]; frame?: Box; tree?: Omit<CollectedTree, 'root'>; elements?: [number, Record<string, unknown>][] }
    const frame = value.frame === undefined ? {} : { frame: value.frame }
    if (typeof value.of === 'string' && Array.isArray(value.paths)) return { of: value.of, paths: value.paths, ...frame }
    if (value.tree === undefined || !Array.isArray(value.elements)) return null
    const above: TreeNode[] = []
    let root: TreeNode | null = null
    const whole = <T>(delta: unknown, from: readonly T[]): T[] => {
      const [shared = 0, ...rest] = delta as [number, ...T[]]
      return [...from.slice(0, shared), ...rest]
    }
    for (const [depth, { owners, ownerKeys, ...own }] of value.elements) {
      const parent = depth === 0 ? null : (above[depth - 1] ?? null)
      if ((parent === null) !== (root === null)) return null
      const node = { ...own, owners: whole(owners, parent?.owners ?? []), ...(ownerKeys === undefined ? {} : { ownerKeys: whole(ownerKeys, parent?.ownerKeys ?? []) }), children: [] } as unknown as TreeNode
      if (parent === null) root = node
      else parent.children.push(node)
      above[depth] = node
      above.length = depth + 1
    }
    return root === null ? null : { tree: { ...value.tree, root }, ...frame }
  } catch {
    return null
  }
}

/** A story's record as it is kept: what the code and the capture say of it, less what a run alone makes (its time, its picture). */
export type KeptStory = Omit<ManifestStory, 'platform' | 'durationMs' | 'image' | 'tree' | 'clip' | 'clipMs'>

/** Where the code holds each state: what selects the states a change reaches (reach.ts). */
export type KeptCatalog = {
  components: { id: string; name: string; file: string; variants: { storyId: string; storyFile: string }[] }[]
  screens: { screens: { file: string; variants: { storyId: string; storyFile: string; mappedBy: string }[] }[] }
  unmatchedStories: { storyId: string; storyFile: string }[]
}

/** `trees.json`. `images`: each asset CDN address the trees show, by its copy in the system. */
export type KeptIndex = { version: 1; app: string; platform: Platform; device: string; images: Record<string, string>; stories: KeptStory[]; catalog: KeptCatalog }

/** What is kept of a catalog: the components and the screens that show a state, each state's file. */
export const keptCatalogOf = (catalog: Pick<Catalog, 'components' | 'screens' | 'unmatchedStories'>): KeptCatalog => ({
  components: catalog.components.filter((entry) => entry.variants.length > 0).map(({ id, name, file, variants }) => ({ id, name, file, variants: variants.map(({ storyId, storyFile }) => ({ storyId, storyFile })) })),
  screens: { screens: catalog.screens.screens.filter((entry) => entry.variants.length > 0).map(({ file, variants }) => ({ file, variants: variants.map(({ storyId, storyFile, mappedBy }) => ({ storyId, storyFile, mappedBy })) })) },
  unmatchedStories: catalog.unmatchedStories.map(({ storyId, storyFile }) => ({ storyId, storyFile })),
})

/** What is kept of a story's record. */
export const keptStoryOf = ({ platform: _platform, durationMs: _durationMs, image: _image, tree: _tree, clip: _clip, clipMs: _clipMs, ...story }: ManifestStory): KeptStory => story

/** `trees.json`'s bytes: a story a line, a component a line, a screen a line. */
export function encodeKeptIndex(index: KeptIndex): Buffer {
  const list = (values: readonly unknown[]): string => (values.length === 0 ? '[]' : `[\n${values.map((value) => canonicalJson(value)).join(',\n')}\n]`)
  const images = Object.entries(index.images).sort(([a], [b]) => byCodePoint(a, b)).map(([address, file]) => `${JSON.stringify(address)}:${JSON.stringify(file)}`)
  return Buffer.from(
    `{"version":1,"app":${JSON.stringify(index.app)},"platform":"${index.platform}","device":${JSON.stringify(index.device)},\n"images":{${images.length === 0 ? '' : `\n${images.join(',\n')}\n`}},\n"stories":${list([...index.stories].sort((a, b) => byCodePoint(a.id, b.id)))},\n"catalog":{"components":${list(index.catalog.components)},\n"screens":{"screens":${list(index.catalog.screens.screens)}},\n"unmatchedStories":${list(index.catalog.unmatchedStories)}}}\n`,
  )
}

/** `trees.json` read; null when there is none, or it is not one this Sigma reads. */
export function readKeptIndex(bytes: Buffer | null): KeptIndex | null {
  if (bytes === null) return null
  try {
    const index = JSON.parse(bytes.toString('utf8')) as KeptIndex
    return index.version === 1 && Array.isArray(index.stories) ? index : null
  } catch {
    return null
  }
}

/** The kept trees and index of the app's design folder `dir`, when it keeps them. */
export const keptIndexIn = (dir: string): KeptIndex | null => {
  const file = path.join(dir, KEPT_FILE)
  return existsSync(file) ? readKeptIndex(readFileSync(file)) : null
}

/**
 * Writes the design folder `dir`'s kept trees into `into` as a capture folder: its journal, its trees,
 * its manifest standing for `commit`, its catalog, and, on the web, the images and fonts its pages drew,
 * from the system's copies. Null when the folder keeps none. A device view's state is no state of it:
 * its view has a folder of its own (views.ts). `pictured`: a capture folder that may still hold the
 * very trees, its screenshots then the states': what a frame still to draw is drawn from.
 */
export function keptCapture(dir: string, into: string, commit: string, pictured?: string): Manifest | null {
  const index = keptIndexIn(dir)
  if (index === null) return null
  const store = createFsStore(into)
  const held = new Map((pictured === undefined || pictured === into ? [] : createFsStore(pictured).list(index.platform)).map((result) => [result.id, result]))
  /** The screenshot of a state whose tree there is the one kept here. */
  const pictureOf = (id: string, tree: CollectedTree): ManifestStory['image'] => {
    const result = held.get(id)
    if (pictured === undefined || result === undefined || result.image === null || typeof result.tree !== 'string') return null
    try {
      return canonicalJson(JSON.parse(readFileSync(path.join(pictured, result.tree), 'utf8'))) === canonicalJson(tree) ? result.image : null
    } catch {
      return null
    }
  }
  for (const story of index.stories) {
    const file = path.join(dir, keptTreeFile(story.id))
    const kept = existsSync(file) ? decodeKeptTree(readFileSync(file)) : null
    const tree = kept !== null && 'tree' in kept ? store.writeTree(index.platform, story.id, kept.tree) : null
    // A captured story whose tree is gone from the folder is captured again: no state is made up.
    if (story.status === 'captured' && tree === null) continue
    store.write({ ...story, platform: index.platform, durationMs: 0, image: kept !== null && 'tree' in kept ? pictureOf(story.id, kept.tree) : null, tree, clip: null, versionKey: 'kept' })
  }
  if (index.platform === 'web') {
    for (const [from, to] of [['system/project/assets/cdn', 'assets'], ['system/project/fonts', 'fonts']] as const) {
      const folder = path.join(dir, from)
      if (!existsSync(folder)) continue
      mkdirSync(path.join(into, to), { recursive: true })
      for (const name of readdirSync(folder).filter((name) => !name.startsWith('.'))) copyFileSync(path.join(folder, name), path.join(into, to, name))
    }
  }
  const manifest = buildManifest({ git: { commit, treeHash: '', dirty: false, versionKey: 'kept' }, devices: { [index.platform]: index.device }, results: store.list(index.platform) })
  writeFileSync(path.join(into, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  // The board's own catalog says which components a screen reaches; kept, only where each state lives.
  const screens = index.catalog.screens.screens.map((screen) => ({ ...screen, components: [] }))
  writeFileSync(path.join(into, 'catalog.json'), `${JSON.stringify({ ...index.catalog, screens: { screens } })}\n`)
  return manifest
}
