import type TS from 'typescript'
import { assetKeyOf } from '../asset-cdn.ts'
import type { SigmaBuildConfig } from '../config.ts'
import { ROUTE_STATE_PREFIX } from '../drivers/rn/route-states.ts'
import type { Toolchain } from '../toolchain.ts'
import { ts } from '../ts-api.ts'
import { PLATFORMS, type CollectedTree, type Manifest, type ManifestStory, type Platform } from '../types.ts'
import { assetBuilderFacts, type AssetBuilders } from './asset-builders.ts'
import { buildAssetCatalog } from './assets.ts'
import { captureClipOf, windowResolver } from './clip.ts'
import { barrelNameOf, declarationNode, findComponents, type FoundComponent } from './components.ts'
import { cropFileName, cropOf } from './crop.ts'
import { readDeclaredTokens } from './declared-tokens.ts'
import { isStoryFile, isTestFile, openProject, type Project } from './project.ts'
import { buildScreens } from './screens.ts'
import { findStories, type FoundStoryFile } from './stories.ts'
import { textureSizeIn } from './texture-size.ts'
import { buildTokenInventory, ownerResolver } from './token-inventory.ts'
import { tokensOf } from './tokens.ts'
import type { AssetSnapshot, Catalog, CatalogLevel, ComponentEntry, UnmatchedStory, Variant, VariantCapture } from './types.ts'
import { importsByFile } from './usage.ts'

const normalizeName = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '')

const basenameOf = (file: string): string => (file.split('/').pop() ?? file).replace(/\.[^.]+$/, '')

/**
 * The component a stories file documents: the meta's `component`, else its
 * title (`Atoms/Pill` → `Pill`), else its file name (`pill.stories.tsx`).
 * Title and file name only count when exactly one component fits.
 */
const matchStoryFile = (
  storyFile: FoundStoryFile,
  entries: ComponentEntry[],
  byId: Map<ComponentEntry, FoundComponent>,
  componentsDir: string,
): { entry: ComponentEntry | null; reason: string } => {
  if (storyFile.component) {
    const entry = entries.find((e) => byId.get(e)?.symbol === storyFile.component)
    if (entry) return { entry, reason: '' }
  }
  const only = (candidates: ComponentEntry[], level: string | null) => {
    const narrowed = candidates.length > 1 && level ? candidates.filter((c) => c.level === level) : candidates
    return narrowed.length === 1 ? (narrowed[0] ?? null) : null
  }
  if (storyFile.title) {
    const segments = storyFile.title.split('/')
    const level = normalizeName(segments[0] ?? '')
    for (const segment of segments.slice(1).reverse()) {
      const entry = only(
        entries.filter((e) => normalizeName(e.name) === normalizeName(segment)),
        level,
      )
      if (entry) return { entry, reason: '' }
    }
  }
  const stem = normalizeName(basenameOf(storyFile.file).replace(/\.stories$/, ''))
  const level = storyFile.title ? normalizeName(storyFile.title.split('/')[0] ?? '') : null
  const byFile = only(
    entries.filter((e) => normalizeName(basenameOf(e.file)) === stem || normalizeName(e.file.split('/').slice(-2, -1)[0] ?? '') === stem),
    level,
  )
  if (byFile) return { entry: byFile, reason: '' }
  return {
    entry: null,
    reason: storyFile.unresolvedComponent
      ? `its meta's component '${storyFile.unresolvedComponent}' does not resolve (a stale import)`
      : storyFile.component
        ? `its meta's component is not a component of ${componentsDir}/`
        : storyFile.title === null
          ? 'no title and no component in its meta'
          : `its meta names no component of ${componentsDir}/ and neither title nor file name matches one`,
  }
}

const variantCaptureOf = (
  manifest: Manifest | undefined,
  id: string,
  platform: Platform,
  entry: ComponentEntry,
  treeOf: BuildCatalogOptions['treeOf'],
  windowOf: ReturnType<typeof windowResolver>,
): VariantCapture | undefined => {
  const story = manifest?.stories.find((s) => s.id === id && s.platform === platform)
  if (!story) return undefined
  const imageHash = story.status === 'captured' ? (story.image?.hash ?? null) : null
  const tree = imageHash === null ? null : (treeOf?.(story) ?? null)
  const crop = tree === null ? null : cropOf(tree, [entry.name, entry.exportName])
  return {
    status: story.status,
    imageHash,
    crop,
    cropImage: crop === null || imageHash === null ? null : cropFileName(imageHash, crop),
    ...captureClipOf(story, windowOf),
  }
}

/** Story ids by asset object key: the stories whose capture loaded each image from the asset CDN. */
const storiesShowing = (host: string, manifest?: Manifest): Map<string, string[]> => {
  const shown = new Map<string, Set<string>>()
  for (const story of manifest?.stories ?? [])
    for (const uri of story.assetImages ?? []) {
      const key = assetKeyOf(uri, host)
      if (key === null) continue
      shown.set(key, (shown.get(key) ?? new Set<string>()).add(story.id))
    }
  return new Map([...shown].map(([key, ids]) => [key, [...ids]]))
}

/**
 * The catalog's entries for the components `found` in the project: name, import, props, tokens,
 * and what each composes and is used by (from the imports). Variants are left for the caller.
 */
export const componentEntries = (
  project: Project,
  found: FoundComponent[],
  importAlias: string,
  /** The folder the alias maps to (`src` for `@/*` → `./src/*`); the root when empty. */
  aliasTarget = '',
): { entries: ComponentEntry[]; foundOf: Map<ComponentEntry, FoundComponent>; entryOf: Map<TS.Symbol, ComponentEntry> } => {
  const imports = importsByFile(project)
  const underAlias = (file: string): string => (aliasTarget !== '' && file.startsWith(`${aliasTarget}/`) ? file.slice(aliasTarget.length + 1) : file)

  const entries: ComponentEntry[] = found.map((c) => {
    const barrel = barrelNameOf(project, c.file, c.symbol)
    const name = barrel?.name ?? c.declaredName
    const source = project.source(c.file)
    return {
      id: `${c.file}#${c.exportName}`,
      name,
      level: c.level,
      group: c.group,
      file: c.file,
      exportName: c.exportName,
      import: barrel
        ? {
            from: `${importAlias}${underAlias(barrel.from)}`,
            named: barrel.name === 'default' ? null : barrel.name,
          }
        : {
            from: `${importAlias}${underAlias(c.file.replace(/\.tsx?$/, ''))}`,
            named: c.exportName === 'default' ? null : c.exportName,
          },
      description: c.description,
      props: c.props,
      inheritsExternalProps: c.inheritsExternalProps,
      variants: [],
      hasStory: false,
      composes: [],
      usedBy: [],
      tokens: tokensOf(source),
    }
  })
  const foundOf = new Map(entries.map((e, i) => [e, found[i] as FoundComponent]))
  const entryOf = new Map(entries.map((e, i) => [(found[i] as FoundComponent).symbol, e]))
  const entriesIn = (file: string) => entries.filter((e) => e.file === file)

  /** Components referenced under `node`, through imports and same-file references. */
  const referencedIn = (node: TS.Node): Set<ComponentEntry> => {
    const referenced = new Set<ComponentEntry>()
    const visit = (child: TS.Node): void => {
      if (ts.isIdentifier(child)) {
        const symbol = project.checker.getSymbolAtLocation(child)
        if (symbol) {
          const resolved = symbol.flags & ts.SymbolFlags.Alias ? project.checker.getAliasedSymbol(symbol) : symbol
          const entry = entryOf.get(resolved)
          if (entry) referenced.add(entry)
        }
      }
      ts.forEachChild(child, visit)
    }
    visit(node)
    return referenced
  }

  const usedBy = new Map<ComponentEntry, Map<string, Set<string>>>()
  const recordUse = (user: string, by: string | null, entry: ComponentEntry) => {
    const files = usedBy.get(entry) ?? new Map<string, Set<string>>()
    const ids = files.get(user) ?? new Set<string>()
    if (by !== null) ids.add(by)
    files.set(user, ids)
    usedBy.set(entry, files)
  }

  for (const [file, symbols] of imports) {
    const here = entriesIn(file)
    if (here.length === 0) {
      for (const symbol of symbols) {
        const entry = entryOf.get(symbol)
        if (entry) recordUse(file, null, entry)
      }
      continue
    }
    for (const entry of here) {
      // One component in the file: everything the file imports is its
      // (helpers included). Several: only what its own declaration refers to.
      const composed =
        here.length === 1
          ? new Set([...symbols].flatMap((symbol) => entryOf.get(symbol) ?? []))
          : referencedIn(declarationNode(foundOf.get(entry) as FoundComponent))
      composed.delete(entry)
      entry.composes = [...composed].map((c) => c.id)
      for (const c of composed) recordUse(file, entry.id, c)
    }
  }
  for (const [entry, files] of usedBy) {
    entry.usedBy = [...files].map(([file, ids]) => ({
      file,
      componentIds: [...ids].sort(),
    }))
  }

  return { entries, foundOf, entryOf }
}

/** What the catalog reads of the build config: where the project keeps its parts. */
export type CatalogLayout = Pick<SigmaBuildConfig, 'skipAtRoot' | 'components' | 'routes' | 'stories' | 'importAlias' | 'tokens'>

export type BuildCatalogOptions = {
  /** The asset bucket's snapshot; without it the catalog has no `assets`. */
  assets?: AssetSnapshot
  /** The project's code that builds asset addresses; none when absent. */
  assetBuilders?: AssetBuilders
  /** The app root: the library, the routes and the stories live under it. */
  root: string
  layout: CatalogLayout
  /** The app's own Tailwind and colour parser. */
  toolchain: Toolchain
  /** The capture whose images and statuses the variants point at. */
  manifest?: Manifest
  /** The element tree of a captured story, to crop its screenshot to the component. */
  treeOf?: (story: ManifestStory) => CollectedTree | null
}

/** Scans the app's components, stories and imports into the catalog. */
export const buildCatalog = ({ root, layout, toolchain, manifest, treeOf, assets, assetBuilders }: BuildCatalogOptions): Catalog => {
  const project = openProject(root, {
    skipAtRoot: layout.skipAtRoot,
    importAlias: layout.importAlias,
  })
  const found = findComponents(project, layout.components)
  const windowOf = windowResolver(manifest, treeOf)
  const { entries, foundOf, entryOf } = componentEntries(project, found, layout.importAlias)

  const unmatched: UnmatchedStory[] = []
  const seenStories = new Set<string>()
  const storyFiles = findStories(project)
  for (const storyFile of storyFiles) {
    for (const story of storyFile.stories) seenStories.add(story.storyId)
    const { entry, reason } = matchStoryFile(storyFile, entries, foundOf, layout.components.dir)
    for (const story of storyFile.stories) {
      if (!entry) {
        unmatched.push({
          storyId: story.storyId,
          title: storyFile.title ?? '',
          storyFile: storyFile.file,
          reason,
        })
        continue
      }
      const captures: Variant['captures'] = {}
      for (const platform of PLATFORMS) {
        const capture = variantCaptureOf(manifest, story.storyId, platform, entry, treeOf, windowOf)
        if (capture) captures[platform] = capture
      }
      const name = manifest?.stories.find((s) => s.id === story.storyId)?.name ?? story.name
      entry.variants.push({
        storyId: story.storyId,
        name,
        exportName: story.exportName,
        storyFile: storyFile.file,
        args: story.args,
        captures,
      })
    }
  }
  const titles = new Map<string, string>()
  // A route state (the app's own route, captured without Storybook) is a screen's: catalog/screens.ts.
  for (const story of manifest?.stories ?? []) if (!seenStories.has(story.id) && !titles.has(story.id) && !story.id.startsWith(ROUTE_STATE_PREFIX)) titles.set(story.id, story.title)
  for (const [id, title] of titles)
    unmatched.push({
      storyId: id,
      title,
      storyFile: '',
      reason: 'in the capture, but no story of that id was found in the source',
    })

  for (const entry of entries) entry.hasStory = entry.variants.length > 0

  // The library's levels in the config's order, then `other`.
  const levelOrder: CatalogLevel[] = [...layout.components.levels, 'other']
  const rank = (level: CatalogLevel) => levelOrder.indexOf(level)
  entries.sort((a, b) => rank(a.level) - rank(b.level) || a.file.localeCompare(b.file) || a.name.localeCompare(b.name))
  unmatched.sort((a, b) => a.storyId.localeCompare(b.storyId))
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
  const withStory = entries.filter((e) => e.hasStory).length
  return {
    version: 1,
    capture: manifest
      ? {
          commit: manifest.commit,
          treeHash: manifest.treeHash,
          dirty: manifest.dirty,
        }
      : null,
    summary: {
      components: entries.length,
      withStory,
      withoutStory: entries.length - withStory,
      stories: seenStories.size,
      unmatchedStories: unmatched.length,
      byLevel,
    },
    components: entries,
    unmatchedStories: unmatched,
    screens: buildScreens({
      project,
      entries,
      entryOf,
      storyFiles,
      manifest,
      treeOf,
      windowOf,
      routesDir: layout.routes.dir,
      screensTitle: layout.stories.screensTitle,
      componentsDir: layout.components.dir,
    }),
    assets: assets
      ? buildAssetCatalog({
          snapshot: assets,
          builders: assetBuilders ? assetBuilderFacts({ project, snapshot: assets, entries, builders: assetBuilders }) : [],
          shownBy: storiesShowing(assets.host, manifest),
        })
      : null,
    tokens: buildTokenInventory({
      trees: (manifest?.stories ?? []).flatMap((story) => {
        if (story.status !== 'captured' || !treeOf) return []
        const tree = treeOf(story)
        return tree ? [{ storyId: story.id, platform: story.platform, tree }] : []
      }),
      declared: readDeclaredTokens(root, layout.tokens),
      componentOf: ownerResolver(entries),
      palette: toolchain.palette,
      staticColors: project.files
        // The app's own source: not tests, stories, nor the story tooling's own setup.
        .filter((file) => !isTestFile(file) && !isStoryFile(file) && !file.startsWith(`${layout.stories.dir}/`))
        .map((file) => ({ file, colors: tokensOf(project.source(file)).colors }))
        .filter((entry) => entry.colors.length > 0),
      textureSize: textureSizeIn(root, layout.tokens.assetsDir),
      scales: toolchain.scales(layout.tokens.rem),
      normalizeColor: toolchain.normalizeColor,
    }),
  }
}
