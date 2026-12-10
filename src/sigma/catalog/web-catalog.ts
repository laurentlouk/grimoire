// ════════════════════════════════════════════════════════════════════════════
//  sigma · a web app's catalog: components extracted from its pages
// ════════════════════════════════════════════════════════════════════════════
//
//  A web app has no stories: its components are found in what its pages drew. The project's code
//  says what the components are (the TypeScript project, as for React Native: the library folder,
//  and the components a route folder keeps beside its page), and each captured page says how they
//  looked there:
//    • every element carries its owners with an instance key; the elements one instance of a
//      component draws are read together from the page's screenshot, while the capture keeps it;
//    • an owner is tied to a component by name, and to the one the page reaches through its imports
//      when several components share the name, so components are keyed by file, never by name alone;
//    • the looks are deduplicated by the instance's pixels and its tree (positions left out):
//      each distinct look is a variant, with every state it is seen in, and how many times;
//    • the routes are the screens, their states the variants (each locale and viewport); a page that
//      is not captured is there with its quarantined state, which says why.
//  A folder the board leaves out (creative development) gives no component.
//  The token inventory is the React Native one, fed the web's trees, the app's @theme as its names,
//  its Tailwind's palette and scales, and the fluid tokens resolved at each captured viewport.

import { createHash } from 'node:crypto'
import path from 'node:path'
import type { SigmaBuildConfig } from '../config.ts'
import { cropRaster, decodePng, type Raster } from '../png.ts'
import { aliasOf, discoverPages } from '../setup/discover.ts'
import { byCodePoint, type Box, type CollectedTree, type Manifest, type ManifestStory, type TreeNode } from '../types.ts'
import { storyArea } from '../visible-content.ts'
import { componentEntries, type CatalogLayout } from './build-catalog.ts'
import { findComponents, type FoundComponent } from './components.ts'
import { readDeclaredTokens } from './declared-tokens.ts'
import { isStoryFile, isTestFile, openProject } from './project.ts'
import { buildTokenInventory, ownerResolver } from './token-inventory.ts'
import { tokensOf } from './tokens.ts'
import type { Catalog, ComponentEntry, ScreenEntry, ScreenVariant, Variant } from './types.ts'
import { importsByFile } from './usage.ts'
import { fluidTokens, type WebToolchain } from './web-theme.ts'

/** Files of a route folder that are the router's own, not components: the page, its layouts, its boundaries. */
const ROUTER_FILE = /^(page|layout|template|not-found|error|global-error|loading|default|route)\.[jt]sx?$/

/** The level of the components a route folder keeps beside its page. */
const ROUTE_LEVEL = 'routes'

export type WebCatalogOptions = {
  root: string
  layout: CatalogLayout & Pick<SigmaBuildConfig, 'exclude'>
  toolchain: WebToolchain
  manifest: Manifest
  treeOf: (story: ManifestStory) => CollectedTree | null
  /** The bytes of `images/<hash>.png`; null when the capture folder keeps no such picture (main keeps none, spec D1). */
  imageOf: (hash: string) => Buffer | null
}

/** One instance of a component on a page: the elements it drew. */
type Instance = { entry: ComponentEntry; nodes: TreeNode[] }

/** What a look is made of, positions left out: two instances alike in it, and in pixels, are one variant. */
const lookOf = (node: TreeNode): unknown => ({
  type: node.type,
  className: node.className,
  style: node.style,
  text: node.text,
  images: node.images ?? [],
  size: node.box === null ? null : [node.box.width, node.box.height],
  children: node.children.map(lookOf),
})

const sha = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex').slice(0, 16)

/** Space kept around an instance, so shadows and glows count in its pixels. */
const MARGIN = 8
/** An instance this large (of the story area) is a screen: its pixels are the whole story area's. */
const FULL_SCREEN_RATIO = 0.5

/** The box holding every box of `boxes`. */
const unionOf = (boxes: readonly Box[]): Box => {
  const left = Math.min(...boxes.map((b) => b.x))
  const top = Math.min(...boxes.map((b) => b.y))
  return { x: left, y: top, width: Math.max(...boxes.map((b) => b.x + b.width)) - left, height: Math.max(...boxes.map((b) => b.y + b.height)) - top }
}

/**
 * The screenshot pixels an instance covers (`area`, in points, inside `frame`, the story area): with a
 * margin, on the pixel grid, clamped to the frame and the screenshot; the whole frame when the area
 * covers half of it or more. What its look's pixels are read from.
 */
export const pixelsAround = (area: Box, frame: Box, scale: number, image: { width: number; height: number }): Box => {
  const frameRight = frame.x + frame.width
  const frameBottom = frame.y + frame.height
  const left = Math.max(frame.x, area.x)
  const top = Math.max(frame.y, area.y)
  const right = Math.min(frameRight, area.x + area.width)
  const bottom = Math.min(frameBottom, area.y + area.height)
  const whole = (right - left) * (bottom - top) >= FULL_SCREEN_RATIO * frame.width * frame.height
  const snapDown = (v: number) => Math.floor(v * scale + 1e-6) / scale
  const snapUp = (v: number) => Math.ceil(v * scale - 1e-6) / scale
  const x0 = whole ? frame.x : snapDown(Math.max(frame.x, left - MARGIN))
  const y0 = whole ? frame.y : snapDown(Math.max(frame.y, top - MARGIN))
  const x1 = whole ? frameRight : snapUp(Math.min(frameRight, right + MARGIN))
  const y1 = whole ? frameBottom : snapUp(Math.min(frameBottom, bottom + MARGIN))
  // CSS pixels times a fractional scale can round one row or column past the screenshot's edge.
  const x = Math.min(Math.max(Math.round(x0 * scale), 0), image.width)
  const y = Math.min(Math.max(Math.round(y0 * scale), 0), image.height)
  return { x, y, width: Math.min(Math.round((x1 - x0) * scale), image.width - x), height: Math.min(Math.round((y1 - y0) * scale), image.height - y) }
}

/** The section of a route: its first route group, else its first static segment past the locale; one alone in its section is `standalone`. */
const sectionCandidate = (route: string, groups: string[]): string => groups[0] ?? route.split('/').find((segment) => segment !== '' && !/^\[.*\]$/.test(segment)) ?? 'standalone'

/** The route groups of a page file (`src/app/(legal)/terms/page.tsx` → `legal`). */
const groupsIn = (file: string, routesDir: string): string[] =>
  file
    .slice(routesDir.length + 1)
    .split('/')
    .flatMap((segment) => (/^\(.+\)$/.test(segment) ? [segment.slice(1, -1)] : []))

/** Builds the catalog of a web app's capture. */
export const buildWebCatalog = (options: WebCatalogOptions): Catalog => {
  const { root, layout, toolchain, manifest, treeOf } = options
  const excluded = (file: string): boolean => (layout.exclude ?? []).some((folder) => file === folder || file.startsWith(`${folder}/`))
  const project = openProject(root, { skipAtRoot: layout.skipAtRoot, importAlias: layout.importAlias })
  const found: FoundComponent[] = [
    ...findComponents(project, layout.components),
    ...findComponents(project, { dir: layout.routes.dir, levels: [] })
      .filter((component) => !ROUTER_FILE.test(path.posix.basename(component.file)))
      .map((component) => ({ ...component, level: ROUTE_LEVEL, group: path.posix.dirname(component.file).slice(layout.routes.dir.length + 1) })),
  ].filter((component) => !excluded(component.file))
  const { entries, foundOf } = componentEntries(project, found, layout.importAlias, aliasOf(root)?.target ?? '')
  const { pages } = discoverPages(root)
  const pageByTitle = new Map(pages.map((page) => [`Pages${page.route}`, page]))

  // Every name an owner may carry, to its components (several apps' worth of names can clash).
  const byName = new Map<string, ComponentEntry[]>()
  const nameIt = (name: string, entry: ComponentEntry) => {
    const list = byName.get(name) ?? []
    if (!list.includes(entry)) list.push(entry)
    byName.set(name, list)
  }
  for (const entry of entries) {
    nameIt(entry.name, entry)
    if (entry.exportName !== 'default') nameIt(entry.exportName, entry)
    nameIt((foundOf.get(entry) as FoundComponent).declaredName, entry)
  }
  const resolve = (name: string, reaches: ReadonlySet<string>): ComponentEntry | null => {
    const candidates = byName.get(name) ?? []
    if (candidates.length <= 1) return candidates[0] ?? null
    const reached = candidates.filter((entry) => reaches.has(entry.file))
    return reached[0] ?? candidates[0] ?? null
  }

  const captured = manifest.stories.filter((story) => story.platform === 'web' && story.status === 'captured' && story.image !== null).sort((a, b) => byCodePoint(a.id, b.id))
  const rasters = new Map<string, Raster | null>()
  const rasterOf = (hash: string): Raster | null => {
    let raster = rasters.get(hash)
    if (raster === undefined) {
      const bytes = options.imageOf(hash)
      raster = bytes === null ? null : decodePng(bytes)
      rasters.set(hash, raster)
    }
    return raster
  }

  type Look = { key: string; variant: Variant; seen: Map<string, number> }
  const looks = new Map<ComponentEntry, Look[]>()
  const trees: { storyId: string; tree: CollectedTree }[] = []
  for (const story of captured) {
    const tree = treeOf(story)
    if (tree === null || story.image === null) continue
    trees.push({ storyId: story.id, tree })
    const page = pageByTitle.get(story.title)
    const reaches = new Set(page?.reaches ?? [])
    const instances = new Map<string, Instance>()
    const visit = (node: TreeNode): void => {
      node.owners.forEach((owner, index) => {
        const entry = resolve(owner, reaches)
        const key = node.ownerKeys?.[index]
        if (entry === null || key === undefined) return
        const id = `${entry.id}@${key}`
        const instance = instances.get(id) ?? { entry, nodes: [] }
        instance.nodes.push(node)
        instances.set(id, instance)
      })
      node.children.forEach(visit)
    }
    visit(tree.root)
    const frame = storyArea(tree)
    const perState = new Map<ComponentEntry, Look[]>()
    for (const { entry, nodes } of instances.values()) {
      const inside = new Set(nodes)
      const tops = nodes.filter((node) => !nodes.some((other) => other !== node && other.children.includes(node)))
      const boxes = nodes.flatMap((node): Box[] => (node.box !== null && node.box.width > 0 && node.box.height > 0 ? [node.box] : []))
      if (boxes.length === 0 || inside.size === 0) continue
      // No picture kept: the look alone tells variants apart.
      const raster = rasterOf(story.image.hash)
      const pixels = raster === null ? 'no picture' : sha(Buffer.from(cropRaster(raster, pixelsAround(unionOf(boxes), frame, tree.window.scale, raster)).rgba))
      const key = `${pixels}:${sha(JSON.stringify(tops.map(lookOf)))}`
      const known = looks.get(entry) ?? []
      let look = known.find((candidate) => candidate.key === key)
      if (look === undefined) {
        const inThisState = (perState.get(entry) ?? []).length
        look = {
          key,
          seen: new Map(),
          variant: {
            storyId: story.id,
            name: `${story.title.slice('Pages'.length) || '/'} · ${story.name}${inThisState > 0 ? ` (${inThisState + 1})` : ''}`,
            exportName: entry.exportName,
            storyFile: page?.file ?? '',
            args: {},
            captures: { web: { status: 'captured', imageHash: story.image.hash } },
          },
        }
        known.push(look)
        looks.set(entry, known)
        perState.set(entry, [...(perState.get(entry) ?? []), look])
      }
      look.seen.set(story.id, (look.seen.get(story.id) ?? 0) + 1)
    }
  }
  for (const [entry, list] of looks) {
    entry.variants = list.map((look) => ({ ...look.variant, seenIn: [...look.seen].map(([storyId, count]) => ({ storyId, count })).sort((a, b) => byCodePoint(a.storyId, b.storyId)) }))
    entry.hasStory = entry.variants.length > 0
  }

  const levelOrder = [...layout.components.levels, 'other', ROUTE_LEVEL]
  entries.sort((a, b) => levelOrder.indexOf(a.level) - levelOrder.indexOf(b.level) || a.file.localeCompare(b.file) || a.name.localeCompare(b.name))
  for (const entry of entries) {
    entry.composes.sort()
    entry.usedBy.sort((a, b) => a.file.localeCompare(b.file))
  }
  const byLevel: Catalog['summary']['byLevel'] = {}
  for (const entry of entries) {
    const level = (byLevel[entry.level] ??= { components: 0, withStory: 0 })
    level.components += 1
    if (entry.hasStory) level.withStory += 1
  }

  // The routes, as screens.
  const imports = importsByFile(project)
  const entryOfSymbol = new Map(entries.map((entry) => [(foundOf.get(entry) as FoundComponent).symbol, entry]))
  const candidates = pages.map((page) => sectionCandidate(page.route, groupsIn(page.file, layout.routes.dir)))
  const sectionSize = new Map<string, number>()
  for (const candidate of candidates) sectionSize.set(candidate, (sectionSize.get(candidate) ?? 0) + 1)
  const screens: ScreenEntry[] = pages.map((page, index) => {
    const candidate = candidates[index] as string
    const variants: ScreenVariant[] = manifest.stories
      .filter((story) => story.platform === 'web' && story.title === `Pages${page.route}`)
      .sort((a, b) => byCodePoint(a.id, b.id))
      .map((story) => {
        const tree = story.status === 'captured' ? treeOf(story) : null
        return {
          storyId: story.id,
          name: story.name,
          exportName: '',
          storyFile: page.file,
          mappedBy: 'route',
          captures: { web: { status: story.status, imageHash: story.status === 'captured' ? (story.image?.hash ?? null) : null, window: tree === null ? null : { width: tree.window.width, height: tree.window.height } } },
        }
      })
    const reached = new Set(page.reaches)
    return {
      id: page.file,
      route: page.route,
      file: page.file,
      groups: groupsIn(page.file, layout.routes.dir),
      area: candidate !== 'standalone' && (sectionSize.get(candidate) ?? 0) < 2 ? 'standalone' : candidate,
      presentation: null,
      variants,
      modals: [],
      imports: [...new Set([...(imports.get(page.file) ?? [])].flatMap((symbol) => entryOfSymbol.get(symbol) ?? []))].map((entry) => entry.id).sort(),
      components: entries.filter((entry) => reached.has(entry.file)).map((entry) => entry.id).sort(),
      hasStory: variants.length > 0,
    }
  })
  const rank = (area: string): number => (area === 'standalone' ? 1 : 2)
  screens.sort((a, b) => rank(a.area) - rank(b.area) || byCodePoint(a.area, b.area) || byCodePoint(a.route, b.route) || byCodePoint(a.file, b.file))

  const declared = readDeclaredTokens(root, layout.tokens)
  const themeColors = toolchain.declared.filter((token) => token.name.startsWith('--color-')).map((token) => ({ name: token.name.slice('--color-'.length), value: token.value, file: token.file }))
  const viewports = [...new Map(trees.flatMap(({ tree }) => (tree.window.viewport ? [[`${tree.window.viewport.width}x${tree.window.viewport.height}`, tree.window.viewport]] : []))).values()].sort((a, b) => a.width - b.width || a.height - b.height)
  const tokens = buildTokenInventory({
    trees: trees.map(({ storyId, tree }) => ({ storyId, platform: 'web', tree })),
    declared: { ...declared, tailwindColors: [...themeColors, ...declared.tailwindColors] },
    componentOf: ownerResolver(entries),
    palette: toolchain.palette,
    staticColors: project.files
      .filter((file) => !isTestFile(file) && !isStoryFile(file) && !excluded(file))
      .map((file) => ({ file, colors: tokensOf(project.source(file)).colors }))
      .filter((entry) => entry.colors.length > 0),
    textureSize: () => ({ width: 0, height: 0 }),
    scales: toolchain.scales(layout.tokens.rem),
    normalizeColor: toolchain.normalizeColor,
  })

  const withStory = entries.filter((entry) => entry.hasStory).length
  const screenWithStory = screens.filter((screen) => screen.hasStory).length
  return {
    version: 1,
    capture: { commit: manifest.commit, treeHash: manifest.treeHash, dirty: manifest.dirty },
    summary: {
      components: entries.length,
      withStory,
      withoutStory: entries.length - withStory,
      stories: manifest.stories.filter((story) => story.platform === 'web').length,
      unmatchedStories: 0,
      byLevel,
    },
    components: entries,
    unmatchedStories: [],
    screens: {
      summary: { screens: screens.length, withStory: screenWithStory, withoutStory: screens.length - screenWithStory, modalRoutes: 0, variants: screens.reduce((sum, screen) => sum + screen.variants.length, 0), unmatchedStories: 0 },
      screens,
      unmatchedStories: [],
    },
    assets: null,
    tokens: { ...tokens, fluid: fluidTokens(toolchain.declared, viewports, layout.tokens.rem) },
  }
}
