// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · the writer: a catalog and its trees in, the app's design files out
// ════════════════════════════════════════════════════════════════════════════
//
//  Pure: it reads nothing and writes nothing (`sigma init`, init.ts, does). For one app and one
//  platform it returns, relative to the app's design folder (`sigma/design/<app>/`):
//    system/project/…   the Design System (system.ts)
//    screens/project/…  the Design canvas (screens.ts), with the system installed: each screen
//                       artboard to draw by a model, from the brief returned beside the files
//                       (brief.ts), or kept as it was when its states' trees did not change
//    sigma.json         per state: its artboard (a screen) or its component and variant, the hash
//                       of its tree, and the file:line of what draws it
//  Every element drawn carries the `sigma://` reference of the tree element it draws (refs.ts).
//  The system's READMEs carry the code-improvement report (improve.ts): flags, never a code change.
//  A state's tree hash covers its tree and the content of each bundled image, asset CDN image and
//  font it names: one replaced under the same name or address changes it (spec, edge cases).
//  Each asset CDN image is copied once into the system, as `assets/cdn/<sha256-16>.<ext>`: the same
//  content is one file, however many addresses and states show it. One not copied (init.ts says
//  why) is drawn as a picture slot and listed under `missingImages`.

import { createHash } from 'node:crypto'
import path from 'node:path'
import type { ComponentEntry } from '../catalog/types.ts'
import { canonicalJson } from '../data/keys.ts'
import { elementRefs } from '../refs.ts'
import { PLATFORMS, byCodePoint, type CollectedTree, type ManifestStory, type TreeNode } from '../types.ts'
import { codeImprovements, renderedLookOf } from './improve.ts'
import { CanvasMarkup } from './markup.ts'
import { drawTree, frameWithoutRefs, instancesOf, type DrawContext, type FrameItem } from './nodes.ts'
import { TO_DRAW_MARK, briefOf, type DrawBrief } from './brief.ts'
import { screensFiles, type ScreenState } from './screens.ts'
import { canvasFaceOf, type CanvasFontFace } from './style.ts'
import { systemFiles, type SystemComponent } from './system.ts'
import type { CanvasDrawing, CanvasFile, CanvasInput, CanvasOutput, CanvasState, CdnMissing } from './types.ts'

/** `mobile-app` → `MobileApp`: the bundle's global, a JS identifier. */
export const namespaceOf = (app: string): string => {
  const words = app.split(/[^A-Za-z0-9]+/).filter((part) => part !== '')
  const name = words.map((part) => (part[0] ?? '').toUpperCase() + part.slice(1)).join('')
  return name === '' || /^[0-9]/.test(name) ? `App${name}` : name
}

/** `Memo(Pill)`, `ForwardRef(Pill)` → `Pill`. */
const dcInnerName = (owner: string): string => /\(([^()]+)\)$/.exec(owner)?.[1] ?? owner

/** A design name: an ASCII identifier, `components/<Comp>` in the system. */
const dcIdentifier = (text: string): string => {
  const name = text.replace(/[^A-Za-z0-9_$]+/g, '')
  return name === '' || /^[0-9]/.test(name) ? `C${name}` : name
}

/** Why a state has no drawing: its manifest record on the platform, or that the capture never took it. */
const dcWhyMissing = (story: ManifestStory | undefined, platform: string): string => {
  if (story === undefined) return `not in the capture on ${platform}`
  if (story.status === 'failed') return `failed on ${platform}${story.failure === null ? '' : ` (${story.failure.class}: ${story.failure.reason})`}`
  if (story.status === 'quarantined') return `quarantined on ${platform}${story.quarantine === null ? '' : ` (${story.quarantine.reason})`}`
  return `captured with no tree on ${platform}`
}

const dcSha256 = (bytes: string | Buffer): string => createHash('sha256').update(bytes).digest('hex')

/** Every node of a tree. */
const dcNodesOf = (node: TreeNode): TreeNode[] => [node, ...node.children.flatMap(dcNodesOf)]

/**
 * A state's tree hash: its tree, canonical, then each bundled image, asset CDN image and font file
 * it names, sorted, with the sha256 of its bytes (`missing` when none was read).
 */
export function treeHashOf(tree: CollectedTree, input: Pick<CanvasInput, 'assets' | 'fonts' | 'cdnImages'>, fonts: readonly CanvasFontFace[]): string {
  const lines = new Set<string>()
  for (const node of dcNodesOf(tree.root)) {
    for (const address of node.images ?? []) {
      const held = input.cdnImages.get(address)
      lines.add(`image ${address} ${held === undefined || typeof held === 'string' ? 'missing' : dcSha256(held.bytes)}`)
    }
    if (node.asset !== undefined) {
      const held = input.assets.get(node.asset.file)
      lines.add(`asset ${node.asset.file} ${held === null || held === undefined ? 'missing' : dcSha256(held.bytes)}`)
    }
    const family = node.style['fontFamily']
    if (typeof family === 'string' && family !== '') {
      const face = canvasFaceOf(fonts, family, Number.parseInt(String(node.style['fontWeight'] ?? '400'), 10) || 400, node.style['fontStyle'] === 'italic')
      if (face !== null) {
        const bytes = input.fonts.get(face.file)
        lines.add(`font ${face.file} ${bytes instanceof Buffer ? dcSha256(bytes) : 'missing'}`)
      }
    }
  }
  return dcSha256(`${canonicalJson(tree)}${[...lines].sort().map((line) => `\n${line}`).join('')}`)
}

/** The app's design files, from its catalog and the trees of one capture on one platform. */
export function writeCanvas(input: CanvasInput): CanvasOutput {
  const { catalog, platform } = input
  const namespace = namespaceOf(input.app)
  const folder = namespace.toLowerCase()
  const systemTitle = `${input.app} components`
  const notes: string[] = []

  // The components, in the code's order: level, then folder, then name; each a unique identifier.
  const levelRank = (level: string): number => (input.levels.includes(level) ? input.levels.indexOf(level) : input.levels.length)
  const ordered = [...catalog.components].sort((a, b) => levelRank(a.level) - levelRank(b.level) || byCodePoint(a.level, b.level) || byCodePoint(a.group, b.group) || byCodePoint(a.name, b.name) || byCodePoint(a.id, b.id))
  const designNames = new Map<string, string>()
  const taken = new Set(['Cover'])
  for (const entry of ordered) {
    const plain = dcIdentifier(entry.name)
    let name = taken.has(plain) ? dcIdentifier(`${entry.name}_${entry.level}_${entry.group}`) : plain
    for (let suffix = 2; taken.has(name); suffix++) name = `${plain}${suffix}`
    taken.add(name)
    designNames.set(entry.id, name)
  }
  const designName = (id: string): string => designNames.get(id) ?? dcIdentifier(id)
  const byName = new Map<string, ComponentEntry>()
  for (const entry of catalog.components) {
    if (!byName.has(entry.name)) byName.set(entry.name, entry)
    if (entry.exportName !== 'default' && !byName.has(entry.exportName)) byName.set(entry.exportName, entry)
  }

  // Fonts and bundled images, copied once each.
  const fonts: CanvasFontFace[] = catalog.tokens.fonts.map((font) => ({ file: font.file, family: font.family, weight: font.weight, italic: font.italic, registeredAs: font.registeredAs }))
  const fontNames = new Set<string>()
  const systemFonts = catalog.tokens.fonts.flatMap((font) => {
    const bytes = input.fonts.get(font.file)
    if (!(bytes instanceof Buffer)) return []
    let name = path.posix.basename(font.file)
    for (let suffix = 2; fontNames.has(name); suffix++) name = `${path.posix.basename(font.file, path.posix.extname(font.file))}-${suffix}${path.posix.extname(font.file)}`
    fontNames.add(name)
    return [{ family: font.family, file: `fonts/${name}`, weight: font.weight, italic: font.italic, bytes }]
  })
  const fontsLeftOut = catalog.tokens.fonts.flatMap((font) => {
    const why = input.fonts.get(font.file)
    return typeof why === 'string' ? [`${font.file}: ${why}`] : why === undefined ? [`${font.file}: not read`] : []
  })
  const images = [...input.assets].flatMap(([name, held]) => (held === null ? [] : [{ name, ...held }])).sort((a, b) => byCodePoint(a.name, b.name))
  // The asset CDN's images: one file per content, named by its hash; the rest, picture slots.
  const cdnFiles = new Map<string, Buffer>()
  const cdnPaths = new Map<string, string>()
  const cdnWhy = new Map<string, string>()
  for (const [address, held] of [...input.cdnImages].sort(([a], [b]) => byCodePoint(a, b))) {
    if (typeof held === 'string') {
      cdnWhy.set(address, held)
      continue
    }
    const name = `${dcSha256(held.bytes).slice(0, 16)}.${held.ext}`
    cdnFiles.set(name, held.bytes)
    cdnPaths.set(address, `assets/cdn/${name}`)
  }
  const cdn = [...cdnFiles].map(([name, bytes]) => ({ name, bytes })).sort((a, b) => byCodePoint(a.name, b.name))
  const context: DrawContext = {
    fonts,
    componentNamed: (owner) => byName.get(dcInnerName(owner)) ?? null,
    designName,
    asset: (file) => {
      const held = input.assets.get(file)
      return held === null || held === undefined ? null : { src: `assets/Images/${file}`, width: held.width, height: held.height }
    },
    image: (address) => cdnPaths.get(address) ?? null,
    notes,
  }
  // Each tree drawn with its elements' references: what a copy from the canvas resolves (refs.ts).
  const contextOf = (storyId: string, tree: CollectedTree): DrawContext => {
    const refs = elementRefs(input.app, platform, storyId, tree)
    return { ...context, refOf: (node) => refs.get(node) }
  }
  const storyOf = (id: string): ManifestStory | undefined => input.stories.find((story) => story.id === id)
  const states: CanvasState[] = []
  const hashOf = (tree: CollectedTree): string => treeHashOf(tree, input, fonts)

  // The system's components: each story a variant, drawn from the instances its tree shows.
  const components: SystemComponent[] = ordered.map((entry) => {
    const name = designName(entry.id)
    const variants: SystemComponent['variants'] = []
    const missing: SystemComponent['missing'] = []
    const before = notes.length
    let frame: FrameItem[] | null = null
    let look: string | null = null
    let fromDefault = false
    for (const variant of entry.variants) {
      const own = notes.length
      const tree = input.trees.get(variant.storyId)
      if (tree === undefined) {
        missing.push({ name: variant.name, why: dcWhyMissing(storyOf(variant.storyId), platform) })
        continue
      }
      const drawn = drawTree(tree.root, contextOf(variant.storyId, tree))
      // The story mounts the component as an artboard would; a story that never shows it is drawn whole.
      const found = instancesOf(drawn, entry.id)
      const markup = new CanvasMarkup(namespace, designName, '../../')
      if (found.length === 0) markup.element(drawn, 0)
      for (const { node, at } of found) markup.instance(node, at, 0)
      const mounted = markup.mounted.find((mount) => mount.component === entry.id)?.frame
      // Its reference story gives its default boxes, and what the report compares: the story named
      // Default, else the first that mounts it.
      const isDefault = variant.exportName === 'Default' || variant.name.toLowerCase() === 'default'
      if ((frame === null || (isDefault && !fromDefault)) && mounted !== undefined && found[0] !== undefined) {
        frame = frameWithoutRefs(mounted)
        look = renderedLookOf(found[0], designName)
        fromDefault = isDefault
      }
      const height = found.length === 0 ? (drawn.measured?.height ?? 0) : found.reduce((sum, { node }) => sum + (node.measured?.height ?? 0), 0)
      variants.push({ name: variant.name, storyId: variant.storyId, lines: markup.lines, values: markup.values, assetRules: markup.assetRules, height })
      states.push({ id: variant.storyId, kind: 'component', component: name, variant: variant.name, source: input.sources.get(entry.id) ?? null, treeHash: hashOf(tree), notes: [...new Set(notes.slice(own))] })
    }
    const own = [...new Set(notes.slice(before).filter((note) => note.startsWith(`${name}: `)).map((note) => note.slice(name.length + 2)))]
    return { name, entry, group: entry.group === '' ? entry.level : `${entry.level}/${entry.group}`, variants, frame, look, missing, source: input.sources.get(entry.id) ?? null, notes: own }
  })

  // The screens: one state per captured screen story or route state.
  const screenStates: ScreenState[] = []
  const missingScreens: { title: string; folder: string; why: string }[] = []
  for (const screen of catalog.screens.screens) {
    const section = path.posix.dirname(screen.file)
    for (const variant of screen.variants) {
      const title = `${screen.route} · ${variant.name}`
      const tree = input.trees.get(variant.storyId)
      if (tree === undefined) {
        missingScreens.push({ title, folder: section, why: dcWhyMissing(storyOf(variant.storyId), platform) })
        continue
      }
      screenStates.push({ id: variant.storyId, title, folder: section, width: tree.window.width, height: tree.window.height })
    }
  }

  // The code-improvement report: flags on the components, never a change to the code (spec D9).
  const improvements = codeImprovements(components, { levels: input.levels, routesDir: input.routesDir })
  const system = systemFiles({ app: input.app, title: systemTitle, namespace, commit: input.commit, platform, at: input.at, tokens: catalog.tokens, components, fonts: systemFonts, fontsLeftOut, images, cdn, improvements })
  if (system.length > input.limits.systemFiles) throw new Error(`the system would hold ${system.length} files, past the ${input.limits.systemFiles} a Design System holds`)
  const bundle = system.find((file) => file.path === 'components/bundle.js')
  if (bundle !== undefined && bundle.bytes.length > 6 * 1024 * 1024) throw new Error(`the system's bundle would be ${bundle.bytes.length} bytes, past the 6 MB a bundle holds`)
  const installed = new Set(['tokens.json', 'tokens.css', 'components/bundle.js'])
  const install = system.filter((file) => installed.has(file.path) || file.path.startsWith('fonts/') || ((file.path.startsWith('assets/Images/') || file.path.startsWith('assets/cdn/')) && !file.path.endsWith('.md')))
  // An artboard keeps what it holds when it draws the same states as before, none of whose trees
  // changed; failing that, it gets back what a model drew of those same trees in the hub's history.
  const screenHashes = new Map(screenStates.map((state) => [state.id, hashOf(input.trees.get(state.id) as CollectedTree)]))
  const drawnAs = (drawing: CanvasDrawing, file: string, ids: readonly string[]): Buffer | null => {
    const same = ids.every((id) => {
      const was = drawing.states.get(id)
      return was !== undefined && was.treeHash === screenHashes.get(id) && was.artboard === `screens/project/${file}`
    })
    const sharing = [...drawing.states].filter(([, was]) => was.artboard === `screens/project/${file}`).length
    return same && sharing === ids.length ? drawing.artboard(file) : null
  }
  const keep = (file: string, ids: readonly string[]): Buffer | null => {
    const now = input.previous === undefined ? null : drawnAs(input.previous, file, ids)
    if (now !== null || input.earlier === undefined) return now
    for (const drawing of input.earlier()) {
      const bytes = drawnAs(drawing, file, ids)
      if (bytes !== null && !bytes.includes(TO_DRAW_MARK)) return bytes
    }
    return null
  }
  const screens = screensFiles({ title: `${input.app} screens`, systemTitle, namespace, folder, at: input.at, routesDir: input.routesDir, states: screenStates, missing: missingScreens, install, limits: input.limits, keep })
  for (const state of screenStates) {
    const screen = catalog.screens.screens.find((entry) => entry.variants.some((variant) => variant.storyId === state.id))
    states.push({ id: state.id, kind: 'screen', artboard: `screens/project/${screens.artboards.get(state.id) ?? ''}`, source: screen === undefined ? null : input.sources.get(screen.file) ?? null, treeHash: screenHashes.get(state.id) ?? '', notes: [] })
  }
  // A brief for each frame to draw: its tree with references and sources, and the system as the artboard links it.
  const base = `ds/${folder}/`
  const briefFonts = systemFonts.map((font) => ({ family: font.family, weight: font.weight, italic: font.italic, file: `${base}${font.file}` }))
  const briefImages = [...images.map((image) => `${base}assets/Images/${image.name}`), ...cdn.map((image) => `${base}assets/cdn/${image.name}`)]
  const briefs: DrawBrief[] = screens.toDraw.map((id) => {
    const state = screenStates.find((entry) => entry.id === id) as ScreenState
    return briefOf({
      app: input.app,
      platform,
      state: id,
      title: state.title,
      artboard: `screens/project/${screens.artboards.get(id) ?? ''}`,
      tree: input.trees.get(id) as CollectedTree,
      base,
      fonts: briefFonts,
      images: briefImages,
      declared: input.declared,
      excerpts: input.excerpts,
      cdn: (address) => {
        const file = cdnPaths.get(address)
        return file === undefined ? { why: cdnWhy.get(address) ?? 'not read' } : { file }
      },
      asset: (name) => {
        const held = input.assets.get(name)
        return held === null || held === undefined ? null : `assets/Images/${name}`
      },
    })
  })

  // A captured state neither a component's nor a screen's is drawn nowhere: said so.
  const drawnIds = new Set(states.map((state) => state.id))
  const unplaced = input.stories.filter((story) => story.status === 'captured' && input.trees.has(story.id) && !drawnIds.has(story.id)).map((story) => story.id)
  if (unplaced.length > 0) notes.push(`captured, but tied to no component or screen, so drawn nowhere: ${unplaced.join(', ')}`)
  const uncaptured = input.stories.filter((story) => story.status !== 'captured').map((story) => ({ id: story.id, why: dcWhyMissing(story, platform) }))

  states.sort((a, b) => byCodePoint(a.id, b.id))
  // Each image not copied: why, and the drawn states that show it.
  const missingImages: CdnMissing[] = []
  const shown = new Map<string, Set<string>>()
  for (const state of states) for (const node of dcNodesOf((input.trees.get(state.id) as CollectedTree).root)) for (const address of node.images ?? []) shown.set(address, (shown.get(address) ?? new Set<string>()).add(state.id))
  for (const [address, ids] of [...shown].sort(([a], [b]) => byCodePoint(a, b))) {
    if (cdnPaths.has(address)) continue
    missingImages.push({ address, why: cdnWhy.get(address) ?? 'not read', states: [...ids].sort(byCodePoint) })
  }
  const sidecar = {
    version: 1,
    app: input.app,
    platform,
    commit: input.commit,
    at: input.at,
    system: 'system/project',
    screens: 'screens/project',
    pages: screens.pages,
    states,
    uncaptured,
    ...(screens.merged.length === 0 ? {} : { merged: screens.merged }),
    ...(screens.sheets.length === 0 ? {} : { sheets: screens.sheets }),
    ...(missingImages.length === 0 ? {} : { missingImages }),
  }
  const files: CanvasFile[] = [
    ...system.map((file) => ({ path: `system/project/${file.path}`, bytes: file.bytes })),
    ...screens.files.map((file) => ({ path: `screens/project/${file.path}`, bytes: file.bytes })),
    { path: 'sigma.json', bytes: Buffer.from(`${JSON.stringify(sidecar, null, 2)}\n`) },
  ]
  return {
    files,
    report: {
      components: components.length,
      artboards: new Set(screens.artboards.values()).size,
      pages: screens.pages.length,
      merged: screens.merged,
      sheets: screens.sheets,
      notes: [...new Set([...screens.notes, ...notes])],
      cdn: { files: cdn.length, bytes: cdn.reduce((sum, image) => sum + image.bytes.length, 0), missing: missingImages },
      toDraw: screens.toDraw,
    },
    briefs,
  }
}

/** The platform a canvas draws: the first native one the capture took a state on. */
export const canvasPlatformOf = (stories: readonly ManifestStory[]): 'ios' | 'android' | null =>
  (PLATFORMS.filter((platform): platform is 'ios' | 'android' => platform !== 'web').find((platform) => stories.some((story) => story.platform === platform && story.status === 'captured')) ?? null)
