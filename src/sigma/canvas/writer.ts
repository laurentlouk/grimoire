// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · the writer: a catalog and its trees in, the app's design files out
// ════════════════════════════════════════════════════════════════════════════
//
//  Pure: it reads nothing and writes nothing (`sigma init`, init.ts, does). For one app and one
//  platform it returns, relative to the app's design folder (`sigma/design/<app>/`):
//    system/project/…   the Design System (system.ts)
//    screens/project/…  the Design canvas (screens.ts), with the system installed
//    sigma.json         per state: its artboard (a screen) or its component and variant, the hash
//                       of its tree, and the file:line of what draws it
//    trees/, trees.json the tree of each state, and what an update starts from (trees.ts)
//  The code draws no element (issue #283). Every captured state is a frame, a screen's in its
//  artboard, a component story's in its preview: kept as a model drew it when its tree did not
//  change (now, or in one of the hub's last commits of the folder), else written to draw, with the
//  brief a model draws it from returned beside the files (brief.ts). A model's drawing carries the
//  `sigma://` reference of each tree element it draws (refs.ts). A frame to draw again that the
//  canvas holds drawn is returned with its old tree and its new one (`redraws`): the change may be
//  corrected in the drawing, with no model (atomic.ts), and is then given back here (`patched`).
//  A kept drawing keeps its look when the app's tokens change: one it names that went, or has another
//  value, is written as what it stood for (patch.ts `healTokens`).
//  A screen is drawn at its own size, then at each of the app's device views (views.ts), beside it:
//  from the view's capture of the screen as it is now, its brief seeded by the screen's drawing; with
//  no such capture, what the canvas holds of it is kept, with the images it shows.
//  The system's READMEs carry the code-improvement report (improve.ts): flags, never a code change.
//  A state's tree hash covers its tree and the content of each bundled image, asset CDN image and
//  font it names: one replaced under the same name or address changes it (spec, edge cases).
//  Each asset CDN image is copied once into the system, as `assets/cdn/<sha256-16>.<ext>`: the same
//  content is one file, however many addresses and states show it. One not copied (init.ts says
//  why) is named in the briefs with why, and listed under `missingImages`.

import { createHash } from 'node:crypto'
import path from 'node:path'
import type { ComponentEntry } from '../catalog/types.ts'
import { parseCssColor } from '../css-color.ts'
import { canonicalJson } from '../data/keys.ts'
import { elementRefs, formatRef, resolveElementPath } from '../refs.ts'
import { PLATFORMS, byCodePoint, type Box, type CollectedTree, type ManifestStory, type Platform, type TreeNode } from '../types.ts'
import { viewStateId } from '../views.ts'
import { briefOf, type DrawBrief } from './brief.ts'
import { frameOf, frameToDraw, toDrawFrame } from './frames.ts'
import { codeImprovements, instancesIn, renderedLookOf, styledBoxOf, type LookContext } from './improve.ts'
import { healTokens, tokensOfCss, type PatchSide, type TokenValues } from './patch.ts'
import { screensFiles, type ScreenState } from './screens.ts'
import { canvasEscape, canvasFaceOf, type CanvasFontFace } from './style.ts'
import { systemFiles, systemTokensCss, type SystemComponent } from './system.ts'
import { sameTreeHash } from './tree-hash.ts'
import { KEPT_FILE, decodeKeptTree, encodeKeptIndex, encodeKeptTree, keptCatalogOf, keptStoryOf, keptTreeFile, readKeptIndex, type KeptTree } from './trees.ts'
import { COVER_FOLDER, TOKENS_FILE, frameKey, type CanvasDrawing, type CanvasFile, type CanvasInput, type CanvasOutput, type CanvasRedraw, type CanvasState, type CdnMissing } from './types.ts'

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

/** A file's name as a drawing's address writes it, decoded; as written when it does not decode. */
const dcDecoded = (name: string): string => {
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

/** Every node of a tree. */
const dcNodesOf = (node: TreeNode): TreeNode[] => [node, ...node.children.flatMap(dcNodesOf)]

/** A design name in kebab case, the part of a web variant's state id after its page's: `GlassCard` → `glass-card`. */
const dcKebab = (name: string): string =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()

/** A node and every node in it with its box moved by `-at`: an instance in its own frame's points. */
const dcShifted = (node: TreeNode, at: Box): TreeNode => ({
  ...node,
  box: node.box === null ? null : { ...node.box, x: node.box.x - at.x, y: node.box.y - at.y },
  children: node.children.map((child) => dcShifted(child, at)),
})

/** The node whose children hold `node`, in the tree under `root`; null at the root. */
const dcParentOf = (root: TreeNode, node: TreeNode): TreeNode | null => {
  for (const child of root.children) {
    if (child === node) return root
    const found = dcParentOf(child, node)
    if (found !== null) return found
  }
  return null
}

/**
 * A web variant's instance in its page (spec 2026-12-11-sigma-web-canvas W4): the top nodes its
 * paths name, and the root its frame draws. That is its one top node, or, for a component that
 * renders several, its tops' parent holding them alone (`stands`: the node whose reference the root
 * carries). Null when a path names no node of the page.
 */
function dcWebInstanceOf(page: CollectedTree, paths: readonly string[]): { root: TreeNode; tops: TreeNode[]; stands: TreeNode } | null {
  const tops = paths.map((at) => resolveElementPath(page, at))
  if (tops.length === 0 || tops.some((top) => top === null)) return null
  const found = tops as TreeNode[]
  const [first] = found as [TreeNode]
  if (found.length === 1) return { root: first, tops: found, stands: first }
  const parent = dcParentOf(page.root, first)
  if (parent === null || !found.every((top) => parent.children.includes(top))) return null
  return { root: { ...parent, children: found }, tops: found, stands: parent }
}

/** The opaque fill a page draws behind one of its nodes: its nearest ancestor's that has one, as the tree writes it; null when none does. */
function dcBackdropOf(page: CollectedTree, node: TreeNode): string | null {
  const visit = (at: TreeNode, behind: string | null): string | null | undefined => {
    if (at === node) return behind
    const fill = at.style['backgroundColor']
    const opaque = typeof fill === 'string' && ((parseCssColor(fill) ?? 0) & 0xff) === 0xff ? fill : behind
    for (const child of at.children) {
      const found = visit(child, opaque)
      if (found !== undefined) return found
    }
    return undefined
  }
  return visit(page.root, null) ?? null
}

/** A tree without what its svg elements draw: a tree as Sigma read it before it recorded that. */
const unmarked = ({ svg: _svg, children, ...node }: TreeNode): TreeNode => ({ ...node, children: children.map(unmarked) })

/**
 * A state's tree hash: its tree, canonical, then each bundled image, asset CDN image and font file
 * it names, sorted, with the sha256 of its bytes (`missing` when none was read). What its svg elements
 * draw is hashed apart, after a `+`, so a tree captured before Sigma recorded it still compares
 * (tree-hash.ts `sameTreeHash`).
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
  const marks = dcNodesOf(tree.root).map((node) => node.svg ?? null)
  const held = marks.some((mark) => mark !== null)
  const hash = dcSha256(`${canonicalJson(held ? { ...tree, root: unmarked(tree.root) } : tree)}${[...lines].sort().map((line) => `\n${line}`).join('')}`)
  return held ? `${hash}+${dcSha256(canonicalJson(marks)).slice(0, 16)}` : hash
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
  const taken = new Set([COVER_FOLDER])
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
  const lookContext: LookContext = { componentNamed: (owner) => byName.get(dcInnerName(owner)) ?? null, designName, web: platform === 'web' }

  // Fonts and bundled images, copied once each.
  const fonts: CanvasFontFace[] = catalog.tokens.fonts.map((font) => ({ file: font.file, family: font.family, weight: font.weight, italic: font.italic, registeredAs: font.registeredAs }))
  // One copy per file: the faces of a variable font share theirs.
  const fontNames = new Set<string>()
  const fontNameOf = new Map<string, string>()
  const systemFonts = catalog.tokens.fonts.flatMap((font) => {
    const bytes = input.fonts.get(font.file)
    if (!(bytes instanceof Buffer)) return []
    let name = fontNameOf.get(font.file) ?? path.posix.basename(font.file)
    if (!fontNameOf.has(font.file)) {
      for (let suffix = 2; fontNames.has(name); suffix++) name = `${path.posix.basename(font.file, path.posix.extname(font.file))}-${suffix}${path.posix.extname(font.file)}`
      fontNames.add(name)
      fontNameOf.set(font.file, name)
    }
    return [{ family: font.family, file: `fonts/${name}`, weight: font.weight, italic: font.italic, bytes }]
  })
  const fontsLeftOut = [
    ...new Set(
      catalog.tokens.fonts.flatMap((font) => {
        const why = input.fonts.get(font.file)
        return typeof why === 'string' ? [`${font.file}: ${why}`] : why === undefined ? [`${font.file}: not read`] : []
      }),
    ),
  ]
  const imageFiles = new Map([...input.assets].flatMap(([name, held]) => (held === null ? [] : [[name, held.bytes] as const])))
  // The asset CDN's images: one file per content, named by its hash; the rest are named with why.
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
  const storyOf = (id: string): ManifestStory | undefined => input.stories.find((story) => story.id === id)
  const states: CanvasState[] = []
  // A web variant's state: the tree its hash reads (its instance, in its own frame's points), and the
  // one its brief draws (its instance, in the page's points). A state of the capture has one tree.
  const variantHashed = new Map<string, CollectedTree>()
  const variantTrees = new Map<string, CollectedTree>()
  // A device view's state: its tree, when the view captured the screen as it is now.
  const viewTrees = new Map<string, CollectedTree>()
  /** A state's tree; null for a view's state carried from the canvas, whose capture is not at hand. */
  const treeOfState = (id: string): CollectedTree | null => variantTrees.get(id) ?? viewTrees.get(id) ?? input.trees.get(id) ?? null
  const hashes = new Map<string, string>()
  const hashOf = (id: string): string => {
    const known = hashes.get(id)
    if (known !== undefined) return known
    const hash = treeHashOf(variantHashed.get(id) ?? viewTrees.get(id) ?? (input.trees.get(id) as CollectedTree), input, fonts)
    hashes.set(id, hash)
    return hash
  }

  // What a model drew, frame by frame: the folder as it is now, then the hub's history, read once
  // and only when the folder cannot keep a frame.
  let history: CanvasDrawing[] | null = null
  const drawings = function* (): Generator<CanvasDrawing> {
    if (input.previous !== undefined) yield input.previous
    if (input.earlier === undefined) return
    history ??= [...input.earlier()]
    yield* history
  }
  // The tokens its links say now; a drawing made when one said another thing is read saying what it meant.
  const tokensNow = tokensOfCss(systemTokensCss({ title: systemTitle, tokens: catalog.tokens, fonts: systemFonts }))
  const tokensThen = new Map<CanvasDrawing, TokenValues>()
  const tokensIn = (drawing: CanvasDrawing): TokenValues => {
    const known = tokensThen.get(drawing) ?? tokensOfCss(drawing.file(TOKENS_FILE)?.toString('utf8') ?? '')
    tokensThen.set(drawing, known)
    return known
  }
  const texts = new Map<CanvasDrawing, Map<string, string | null>>()
  const fileOf = (drawing: CanvasDrawing, file: string): string | null => {
    const read = texts.get(drawing) ?? new Map<string, string | null>()
    texts.set(drawing, read)
    if (!read.has(file)) {
      const html = drawing.file(file)?.toString('utf8') ?? null
      read.set(file, html === null ? null : healTokens(html, tokensIn(drawing), tokensNow))
    }
    return read.get(file) ?? null
  }
  /**
   * The frame a drawing holds of a state, when a model drew it; with `same`, only from the same tree.
   * A component's is the one in its preview, a screen's the one in its artboard: each links the system
   * from where it is, so neither is ever written in the other's file (`sigma twins` makes that copy).
   */
  const drawnIn = (drawing: CanvasDrawing, id: string, kind: CanvasState['kind'], same: boolean): string | null => {
    const was = drawing.states.get(id)
    if (was === undefined || (same && !sameTreeHash(was.treeHash, hashOf(id)))) return null
    const file = kind === 'component' ? was.preview : was.artboard === was.preview ? undefined : was.artboard
    const html = file === undefined ? null : fileOf(drawing, file)
    const frame = html === null ? null : frameOf(html, id)
    return frame === null || frameToDraw(frame, id) ? null : frame
  }
  /** A state's frame as a model drew it from this same tree, now or in the hub's history; null when none did. */
  const keptFrame = (id: string, kind: CanvasState['kind']): string | null => {
    for (const drawing of drawings()) {
      const frame = drawnIn(drawing, id, kind, true)
      if (frame !== null) return frame
    }
    return null
  }
  /** A state's frame as it is drawn now: kept from the same tree, else corrected to the new one (atomic.ts). */
  const drawnFrame = (id: string, kind: CanvasState['kind']): string | null => keptFrame(id, kind) ?? input.patched?.get(frameKey(kind, id)) ?? null
  /** The last frame a model drew of a state whose tree has since changed: the seed of its brief. */
  const seedOf = (id: string, kind: CanvasState['kind']): string | null => {
    const corrected = input.seeds?.get(frameKey(kind, id))
    if (corrected !== undefined) return corrected
    for (const drawing of drawings()) {
      const frame = drawnIn(drawing, id, kind, false) ?? drawnIn(drawing, id, kind === 'component' ? 'screen' : 'component', false)
      if (frame !== null) return frame
    }
    return null
  }

  // Each screen at each device view: drawn from the view's capture of it, else carried as the canvas
  // holds it, its hash and its screen's as they were recorded, with the images its frame shows.
  type Viewed = { id: string; view: string; of: string; title: string; base: string; width: number; height: number; statusBar: Box | null }
  const missingScreens: { title: string; folder: string; why: string }[] = []
  const missingViews: { id: string; why: string }[] = []
  const notCapturedOn = new Map<string, number>()
  /** The system's images a carried frame shows, from the canvas as it is, when no tree names them now. */
  const carryImages = (html: string, id: string): void => {
    for (const [, kind = '', written = ''] of (frameOf(html, id) ?? '').matchAll(/\bassets\/(cdn|Images)\/([^"'()&?#<>/]+)/g)) {
      const name = dcDecoded(written)
      const files = kind === 'cdn' ? cdnFiles : imageFiles
      const bytes = files.has(name) ? null : (input.previous?.image?.(`system/project/assets/${kind}/${name}`) ?? null)
      if (bytes !== null) files.set(name, bytes)
    }
  }
  const viewedOf = (of: string, title: string, folder: string): Viewed[] =>
    (input.views ?? []).flatMap((view): Viewed[] => {
      const id = viewStateId(of, view.name)
      if (input.trees.has(id) || storyOf(id) !== undefined) throw new Error(`${id} is the view ${view.name} of ${of}, and a state of the app too: name the view otherwise`)
      const at = { id, view: view.name, of, title: `${title} · ${view.label}`, width: view.width, height: view.height, statusBar: view.statusBar ?? null }
      const failed = view.stories.find((entry) => entry.id === of && entry.status !== 'captured')
      const tree = view.trees.get(of)
      if (tree !== undefined) {
        viewTrees.set(id, tree)
        return [{ ...at, base: hashOf(of) }]
      }
      const was = input.previous?.states.get(id)
      if (input.previous !== undefined && was?.base !== undefined) {
        hashes.set(id, was.treeHash)
        carryImages(fileOf(input.previous, was.artboard) ?? '', id)
        // A capture that failed takes no drawing away.
        if (failed !== undefined) notes.push(`${id}: ${dcWhyMissing(failed, platform)}: its frame is kept as it is`)
        return [{ ...at, ...(was.window ?? {}), base: was.base }]
      }
      // Why it was not captured holds while its screen is the one it failed beside.
      const same = sameTreeHash(input.previous?.states.get(of)?.treeHash ?? null, hashOf(of))
      const why = failed !== undefined ? dcWhyMissing(failed, platform) : same ? input.previous?.uncaptured?.get(id) : undefined
      if (why === undefined) notCapturedOn.set(view.name, (notCapturedOn.get(view.name) ?? 0) + 1)
      else {
        missingScreens.push({ title: at.title, folder, why })
        missingViews.push({ id, why })
      }
      return []
    })

  // The system's components: each captured story a frame of its preview, the size the story shows it at.
  type Framed = { id: string; title: string; artboard: string; tree: CollectedTree; box: Box; base: string; refs?: ReadonlyMap<TreeNode, string>; capturedIn?: string; backdrop?: string | null }
  const componentFrames: Framed[] = []
  // The trees an update starts from (trees.ts): each captured state's, and where each web variant is in its page.
  const keptTrees = new Map<string, KeptTree>()
  // A web variant's id is its own (spec W3): never a state of the capture's, nor another variant's.
  const usedIds = new Set([...input.trees.keys(), ...input.stories.map((story) => story.id)])
  const pageRefs = new Map<string, Map<TreeNode, string>>()
  const components: SystemComponent[] = ordered.map((entry) => {
    const name = designName(entry.id)
    const artboard = `system/project/components/${name}/preview.html`
    const variants: SystemComponent['variants'] = []
    const missing: SystemComponent['missing'] = []
    let styled = false
    let look: string | null = null
    let fromDefault = false
    const onPage = new Map<string, number>()
    for (const variant of entry.variants) {
      const page = input.trees.get(variant.storyId)
      if (page === undefined) {
        missing.push({ name: variant.name, why: dcWhyMissing(storyOf(variant.storyId), platform) })
        continue
      }
      // On the web, a variant is its first instance, in the page it was first seen on (spec W3, W4).
      const instance = platform === 'web' ? dcWebInstanceOf(page, variant.paths ?? []) : null
      if (platform === 'web' && instance === null) {
        missing.push({ name: variant.name, why: `its instance is not in ${variant.storyId}'s tree: capture the page again` })
        continue
      }
      let id = variant.storyId
      let tree = page
      let refs: ReadonlyMap<TreeNode, string> | undefined
      if (instance !== null) {
        const nth = (onPage.get(variant.storyId) ?? 0) + 1
        onPage.set(variant.storyId, nth)
        const base = `${variant.storyId}--${dcKebab(name)}`
        id = nth > 1 ? `${base}-${nth}` : base
        for (let more = nth + 1; usedIds.has(id); more++) id = `${base}-${more}`
        usedIds.add(id)
        tree = { ...page, root: instance.root }
        const inPage = pageRefs.get(variant.storyId) ?? elementRefs(input.app, platform, variant.storyId, page)
        pageRefs.set(variant.storyId, inPage)
        const own = new Map(inPage)
        own.set(instance.root, inPage.get(instance.stands) ?? '')
        refs = own
      }
      // The story mounts the component as an artboard would; a story that never shows it is drawn whole.
      const found = instancesIn(tree.root, entry.id, lookContext)
      const box = dcFrameBox((instance?.tops ?? found.map((at) => at.node)).flatMap((node) => (node.box === null ? [] : [node.box])), tree)
      if (instance !== null) {
        variantTrees.set(id, tree)
        variantHashed.set(id, { storyId: id, platform, window: { width: box.width, height: box.height, scale: page.window.scale, fontScale: page.window.fontScale }, root: dcShifted(instance.root, box) })
      }
      // Its reference story gives what the report compares: the story named Default, else the first that shows it.
      const isDefault = variant.exportName === 'Default' || variant.name.toLowerCase() === 'default'
      const [first] = found
      if (first !== undefined && (look === null || (isDefault && !fromDefault))) {
        styled = styledBoxOf(first, lookContext)
        look = renderedLookOf(first, lookContext)
        fromDefault = isDefault
      }
      keptTrees.set(id, instance === null ? { tree, frame: box } : { of: variant.storyId, paths: [...(variant.paths ?? [])], frame: box })
      const frame = drawnFrame(id, 'component') ?? toDrawFrame(id, `${name} · ${variant.name}`, box.width, box.height)
      variants.push({ name: variant.name, storyId: id, frame, width: box.width, height: box.height })
      states.push({ id, kind: 'component', component: name, variant: variant.name, source: input.sources.get(entry.id) ?? null, treeHash: hashOf(id) })
      componentFrames.push({ id, title: `${name} · ${variant.name}`, artboard, tree, box, base: '../../', ...(refs === undefined || instance === null ? {} : { refs, capturedIn: variant.storyId, backdrop: dcBackdropOf(page, instance.stands) }) })
    }
    return { name, entry, group: entry.group === '' ? entry.level : `${entry.level}/${entry.group}`, variants, styled, look, missing, source: input.sources.get(entry.id) ?? null }
  })

  // The screens: one state per captured screen story or route state, then its device views.
  const screenStates: ScreenState[] = []
  const viewed = new Map<string, Viewed>()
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
      for (const at of viewedOf(variant.storyId, title, section)) {
        viewed.set(at.id, at)
        screenStates.push({ id: at.id, title: at.title, folder: section, width: at.width, height: at.height, of: at.of })
      }
    }
  }
  for (const [view, count] of notCapturedOn) notes.push(`${count} ${count === 1 ? 'screen is' : 'screens are'} not captured on the view ${view} yet: sigma views --capture ${view}`)
  const images = [...imageFiles].map(([name, bytes]) => ({ name, bytes })).sort((a, b) => byCodePoint(a.name, b.name))
  const cdn = [...cdnFiles].map(([name, bytes]) => ({ name, bytes })).sort((a, b) => byCodePoint(a.name, b.name))

  // The code-improvement report: flags on the components, never a change to the code (spec D9).
  const improvements = codeImprovements(components, { levels: input.levels, routesDir: input.routesDir })
  const system = systemFiles({ app: input.app, title: systemTitle, namespace, commit: input.commit, platform, at: input.at, tokens: catalog.tokens, components, fonts: systemFonts, fontsLeftOut, images, cdn, improvements })
  if (system.length > input.limits.systemFiles) throw new Error(`the system would hold ${system.length} files, past the ${input.limits.systemFiles} a Design System holds`)
  const bundle = system.find((file) => file.path === 'components/bundle.js')
  if (bundle !== undefined && bundle.bytes.length > 6 * 1024 * 1024) throw new Error(`the system's bundle would be ${bundle.bytes.length} bytes, past the 6 MB a bundle holds`)
  const installed = new Set(['tokens.json', 'tokens.css', 'components/bundle.js'])
  const install = system.filter((file) => installed.has(file.path) || file.path.startsWith('fonts/') || ((file.path.startsWith('assets/Images/') || file.path.startsWith('assets/cdn/')) && !file.path.endsWith('.md')))
  // An artboard keeps its bytes when it draws the same states as when they were written, none of
  // whose trees changed: from the folder now, or one the hub's history holds drawn whole. Failing
  // that, it is written again, each frame kept as a model drew it or to draw.
  const wholeFrom = (drawing: CanvasDrawing, file: string, ids: readonly string[]): string | null => {
    const at = `screens/project/${file}`
    const same = ids.every((id) => sameTreeHash(drawing.states.get(id)?.treeHash ?? null, hashOf(id)) && drawing.states.get(id)?.artboard === at)
    const sharing = [...drawing.states.values()].filter((was) => was.artboard === at).length
    const html = same && sharing === ids.length ? fileOf(drawing, at) : null
    return html !== null && ids.every((id) => frameOf(html, id) !== null) ? html : null
  }
  const keep = (file: string, ids: readonly string[]): Buffer | null => {
    for (const drawing of drawings()) {
      const html = wholeFrom(drawing, file, ids)
      // From the history, only a drawing with no frame left to draw.
      if (html !== null && (drawing === input.previous || ids.every((id) => !frameToDraw(html, id)))) return Buffer.from(html)
    }
    return null
  }
  const screens = screensFiles({ title: `${input.app} screens`, systemTitle, namespace, folder, at: input.at, routesDir: input.routesDir, states: screenStates, missing: missingScreens, install, limits: input.limits, keep, frame: (id) => drawnFrame(id, 'screen') })
  const screenFrames: Framed[] = []
  for (const state of screenStates) {
    const onView = viewed.get(state.id)
    const screen = catalog.screens.screens.find((entry) => entry.variants.some((variant) => variant.storyId === (onView?.of ?? state.id)))
    const artboard = `screens/project/${screens.artboards.get(state.id) ?? ''}`
    states.push({
      id: state.id,
      kind: 'screen',
      artboard,
      source: screen === undefined ? null : input.sources.get(screen.file) ?? null,
      treeHash: hashOf(state.id),
      ...(onView === undefined ? {} : { view: onView.view, of: onView.of, base: onView.base, window: { width: onView.width, height: onView.height } }),
    })
    const tree = treeOfState(state.id)
    // A carried state has no tree at hand: its frame stays as it is, with no brief.
    if (tree === null) continue
    screenFrames.push({ id: state.id, title: state.title, artboard, tree, box: { x: 0, y: 0, width: tree.window.width, height: tree.window.height }, base: `ds/${folder}/` })
  }

  /** What a brief starts from: the state's own last drawing, else, on a device view, its screen's drawing with the state and the references made the view's. */
  const seedsOf = (id: string, kind: CanvasState['kind']): { seed: string | null; seedOf?: string } => {
    const own = seedOf(id, kind)
    const of = viewed.get(id)?.of
    const drawn = own !== null || of === undefined ? null : keptFrame(of, 'screen')
    if (drawn === null || of === undefined) return { seed: own }
    const refsOf = (state: string): string => formatRef({ app: input.app, platform, state, path: '' })
    const named = (state: string): string => `data-sigma-state="${canvasEscape(state)}"`
    return { seed: drawn.replaceAll(refsOf(of), refsOf(id)).replace(named(of), () => named(id)), seedOf: of }
  }

  // A brief for each frame to draw: its tree with references and sources, and the system as its artboard links it.
  const toDrawComponents = components.flatMap((component) => component.variants.filter((variant) => frameToDraw(variant.frame, variant.storyId)).map((variant) => variant.storyId))
  const toDraw = new Set([...screens.toDraw, ...toDrawComponents])
  const briefs: DrawBrief[] = [...screenFrames, ...componentFrames]
    .filter((framed) => toDraw.has(framed.id))
    .map((framed) =>
      briefOf({
        app: input.app,
        platform,
        state: framed.id,
        kind: framed.base === '../../' ? 'component' : 'screen',
        title: framed.title,
        artboard: framed.artboard,
        tree: framed.tree,
        frame: framed.box,
        base: framed.base,
        fonts: systemFonts.map((font) => ({ family: font.family, weight: font.weight, italic: font.italic, file: `${framed.base}${font.file}` })),
        images: [...images.map((image) => `${framed.base}assets/Images/${image.name}`), ...cdn.map((image) => `${framed.base}assets/cdn/${image.name}`)],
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
        ...seedsOf(framed.id, framed.base === '../../' ? 'component' : 'screen'),
        statusBar: viewed.get(framed.id)?.statusBar ?? null,
        ...(framed.refs === undefined ? {} : { refs: framed.refs }),
        ...(framed.capturedIn === undefined ? {} : { capturedIn: framed.capturedIn }),
        ...(framed.backdrop === undefined || framed.backdrop === null ? {} : { backdrop: framed.backdrop }),
      }),
    )

  // The frames to draw again that the canvas holds drawn, each with the tree it was drawn from.
  const before = input.previous
  const indexBefore = readKeptIndex(before?.file(KEPT_FILE) ?? null)
  const keptIn = (id: string): KeptTree | null => {
    const bytes = before?.file(keptTreeFile(id)) ?? null
    return bytes === null ? null : decodeKeptTree(bytes)
  }
  /** The side of a change the canvas stands for now: the tree a drawing was made from, as it was kept. */
  const sideBefore = (id: string, kind: CanvasState['kind']): PatchSide | null => {
    const kept = keptIn(id)
    if (kept === null) return null
    const image = (address: string): string | null => indexBefore?.images[address] ?? null
    const asset = (file: string): string | null => (before?.image?.(`system/project/assets/Images/${file}`) === null ? null : `assets/Images/${file}`)
    if ('tree' in kept) {
      const { tree } = kept
      if (kind === 'component' && kept.frame === undefined) return null
      return { tree, refs: elementRefs(input.app, platform, id, tree), frame: kind === 'component' && kept.frame !== undefined ? kept.frame : { x: 0, y: 0, width: tree.window.width, height: tree.window.height }, image, asset }
    }
    const page = keptIn(kept.of)
    const instance = page === null || !('tree' in page) ? null : dcWebInstanceOf(page.tree, kept.paths)
    if (page === null || !('tree' in page) || instance === null || kept.frame === undefined) return null
    const refs = new Map(elementRefs(input.app, platform, kept.of, page.tree))
    refs.set(instance.root, refs.get(instance.stands) ?? '')
    return { tree: { ...page.tree, root: instance.root }, refs, frame: kept.frame, image, asset }
  }
  const redraws: CanvasRedraw[] = [...screenFrames, ...componentFrames].flatMap((framed): CanvasRedraw[] => {
    if (before === undefined || !toDraw.has(framed.id)) return []
    const kind = framed.base === '../../' ? 'component' : 'screen'
    const drawn = drawnIn(before, framed.id, kind, false)
    const was = drawn === null ? null : sideBefore(framed.id, kind)
    if (drawn === null || was === null || drawnFrame(framed.id, kind) !== null) return []
    const is: PatchSide = {
      tree: framed.tree,
      refs: framed.refs ?? elementRefs(input.app, platform, framed.id, framed.tree),
      frame: framed.box,
      image: (address) => cdnPaths.get(address) ?? null,
      asset: (file) => (imageFiles.has(file) ? `assets/Images/${file}` : null),
    }
    return [{ id: framed.id, kind, drawn, file: framed.artboard, was, is, shot: framed.capturedIn ?? framed.id, statusBar: viewed.get(framed.id)?.statusBar ?? null }]
  })

  // A captured state neither a component's nor a screen's is drawn nowhere: said so.
  const drawnIds = new Set(states.map((state) => state.id))
  const unplaced = input.stories.filter((story) => story.status === 'captured' && input.trees.has(story.id) && !drawnIds.has(story.id)).map((story) => story.id)
  if (unplaced.length > 0) notes.push(`captured, but tied to no component or screen, so drawn nowhere: ${unplaced.join(', ')}`)
  const uncaptured = [...input.stories.filter((story) => story.status !== 'captured').map((story) => ({ id: story.id, why: dcWhyMissing(story, platform) })), ...missingViews]
  // A bundled image the app does not hold: the briefs name it with no file.
  for (const [name, held] of [...input.assets].sort(([a], [b]) => byCodePoint(a, b))) {
    if (held === null) notes.push(`${name}: a bundled image the app does not hold: no copy in the system`)
    // Several files of one name, none the code loads by its exact path alone: the copy may be the wrong one.
    else if (held.among !== undefined) notes.push(`${name}: the app holds ${held.among.length} files of this name (${held.among.join(', ')}): the system copies ${held.among[0]}, the first by path`)
  }

  states.sort((a, b) => byCodePoint(a.id, b.id))
  // Each image not copied: why, and the drawn states that show it.
  const missingImages: CdnMissing[] = []
  const shown = new Map<string, Set<string>>()
  const carriedWhy = new Map<string, string>()
  for (const state of states) {
    const tree = treeOfState(state.id)
    for (const address of tree === null ? [] : dcNodesOf(tree.root).flatMap((node) => node.images ?? [])) shown.set(address, (shown.get(address) ?? new Set<string>()).add(state.id))
    for (const missing of tree === null ? (input.previous?.missingImages ?? []) : []) {
      if (!missing.states.includes(state.id)) continue
      carriedWhy.set(missing.address, missing.why)
      shown.set(missing.address, (shown.get(missing.address) ?? new Set<string>()).add(state.id))
    }
  }
  for (const [address, ids] of [...shown].sort(([a], [b]) => byCodePoint(a, b))) {
    if (cdnPaths.has(address)) continue
    missingImages.push({ address, why: cdnWhy.get(address) ?? carriedWhy.get(address) ?? 'not read', states: [...ids].sort(byCodePoint) })
  }
  const sidecar = {
    version: 1,
    app: input.app,
    platform,
    commit: input.commit,
    at: input.at,
    ...(input.upTo === undefined || input.upTo === input.commit ? {} : { upTo: input.upTo }),
    system: 'system/project',
    screens: 'screens/project',
    pages: screens.pages,
    states,
    uncaptured,
    ...(screens.merged.length === 0 ? {} : { merged: screens.merged }),
    ...(screens.sheets.length === 0 ? {} : { sheets: screens.sheets }),
    ...(missingImages.length === 0 ? {} : { missingImages }),
  }
  // What an update starts from: the tree of every state captured, drawn or not, a device view's kept as it was when it is carried.
  for (const [id, tree] of input.trees) if (!keptTrees.has(id)) keptTrees.set(id, { tree })
  for (const [id, tree] of viewTrees) keptTrees.set(id, { tree })
  const carried = [...viewed.keys()].filter((id) => !keptTrees.has(id)).flatMap((id) => {
    const bytes = before?.file(keptTreeFile(id)) ?? null
    return bytes === null ? [] : [{ path: keptTreeFile(id), bytes }]
  })
  const copied = new Map(Object.entries(indexBefore?.images ?? {}).filter(([, file]) => cdnFiles.has(file.slice('assets/cdn/'.length))))
  const kept: CanvasFile[] = [
    ...[...keptTrees].map(([id, tree]) => ({ path: keptTreeFile(id), bytes: encodeKeptTree(tree) })),
    ...carried,
    { path: KEPT_FILE, bytes: encodeKeptIndex({ version: 1, app: input.app, platform, device: input.device ?? '', images: Object.fromEntries([...copied, ...cdnPaths]), stories: input.stories.map(keptStoryOf), catalog: keptCatalogOf(catalog) }) },
  ]
  const files: CanvasFile[] = [
    ...system.map((file) => ({ path: `system/project/${file.path}`, bytes: file.bytes })),
    ...screens.files.map((file) => ({ path: `screens/project/${file.path}`, bytes: file.bytes })),
    ...kept,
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
      toDraw: [...toDraw].sort(byCodePoint),
    },
    briefs,
    redraws,
  }
}

/**
 * The frame of a component's story: the box its instances fill in the window, out to whole points,
 * else the story's whole window. A model draws the component at that size; the compare crops the
 * screenshot to it.
 */
function dcFrameBox(boxes: readonly Box[], tree: CollectedTree): Box {
  const { width, height } = tree.window
  const drawn = boxes.filter((box) => box.width > 0 && box.height > 0)
  if (drawn.length === 0) return { x: 0, y: 0, width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) }
  const x0 = Math.max(0, Math.floor(Math.min(...drawn.map((box) => box.x))))
  const y0 = Math.max(0, Math.floor(Math.min(...drawn.map((box) => box.y))))
  const x1 = Math.min(Math.ceil(width), Math.ceil(Math.max(...drawn.map((box) => box.x + box.width))))
  const y1 = Math.min(Math.ceil(height), Math.ceil(Math.max(...drawn.map((box) => box.y + box.height))))
  return { x: x0, y: y0, width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) }
}

/**
 * The platform a canvas draws: `web` for a web capture (it has no other), else the first native one
 * the capture took a state on.
 */
export const canvasPlatformOf = (stories: readonly ManifestStory[]): Platform | null =>
  [...PLATFORMS].sort((a, b) => Number(b === 'web') - Number(a === 'web')).find((platform) => stories.some((story) => story.platform === platform && story.status === 'captured')) ?? null
