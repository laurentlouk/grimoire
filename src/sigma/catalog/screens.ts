import type TS from 'typescript'
import { byCodePoint, PLATFORMS, type CollectedTree, type Manifest, type ManifestStory, type Platform } from '../types.ts'
import { captureClipOf, type windowResolver } from './clip.ts'
import type { Project } from './project.ts'
import { areaCandidateOf, groupsOf, isRouteFile, presentationsOf, routePathOf } from './routes.ts'
import type { FoundStoryFile } from './stories.ts'
import type { ComponentEntry, ScreenCapture, ScreenCatalog, ScreenEntry, ScreenModal, ScreenVariant, UnmatchedStory } from './types.ts'
import { routeStateId } from '../drivers/rn/route-states.ts'
import { valueImports } from './usage.ts'

/** A component is a modal or a sheet when its name says so. */
const MODAL_NAME = /(Modal|Sheets?|Dialog|Popup)$/

export type ScreensInput = {
  project: Project
  entries: ComponentEntry[]
  /** The catalog component each symbol declares. */
  entryOf: Map<TS.Symbol, ComponentEntry>
  storyFiles: FoundStoryFile[]
  manifest?: Manifest
  treeOf?: (story: ManifestStory) => CollectedTree | null
  windowOf: ReturnType<typeof windowResolver>
  /** The file-based router's folder (`app`). */
  routesDir: string
  /** The first title segment that makes a story a screen story (`Screens`). */
  screensTitle: string
  /** The component library's folder, as a reason names it. */
  componentsDir: string
}

const screenCaptureOf = (
  { manifest, treeOf, windowOf }: Pick<ScreensInput, 'manifest' | 'treeOf' | 'windowOf'>,
  id: string,
  platform: Platform,
): ScreenCapture | undefined => {
  const story = manifest?.stories.find((s) => s.id === id && s.platform === platform)
  if (!story) return undefined
  const imageHash = story.status === 'captured' ? (story.image?.hash ?? null) : null
  const tree = imageHash === null ? null : (treeOf?.(story) ?? null)
  return {
    status: story.status,
    imageHash,
    window: tree ? { width: tree.window.width, height: tree.window.height } : null,
    ...captureClipOf(story, windowOf),
  }
}

/**
 * The last resort between routes that reach exactly as much: the story's title
 * names one of them (`Screens/OrbitDetail` and `/orbit`).
 */
const titleNames = (title: string | null, route: string): boolean => {
  const squashed = (title ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
  return route
    .split('/')
    .filter((segment) => segment !== '' && !segment.startsWith('['))
    .some((segment) => squashed.includes(segment.replace(/[^a-z0-9]/g, '')))
}

/** Where a symbol is declared, as a repo-relative path. */
const declaredIn = (project: Project, symbol: TS.Symbol): string[] => (symbol.declarations ?? []).map((d) => project.relative(d.getSourceFile()))

/**
 * Every route of `app/` as a screen: the stories that render it, the modals
 * and sheets it reaches, the components it is made of.
 */
export const buildScreens = (input: ScreensInput): ScreenCatalog => {
  const { project, entries, entryOf, storyFiles, manifest, routesDir, screensTitle, componentsDir } = input
  const routeOf = (file: string) => routePathOf(file, routesDir)
  const byId = new Map(entries.map((e) => [e.id, e]))
  const routeFiles = project.files.filter((file) => isRouteFile(file, routesDir))
  const presentations = presentationsOf(project, routeFiles, routesDir)

  const importsOf = (file: string): ComponentEntry[] => {
    const found = new Set<ComponentEntry>()
    for (const symbol of valueImports(project, file)) {
      const entry = entryOf.get(symbol)
      if (entry) found.add(entry)
    }
    return [...found]
  }

  /** Every component reached from `roots`, through composition. */
  const reach = (roots: ComponentEntry[]): Set<ComponentEntry> => {
    const reached = new Set<ComponentEntry>()
    const pending = [...roots]
    for (let next = pending.pop(); next; next = pending.pop()) {
      if (reached.has(next)) continue
      reached.add(next)
      for (const id of next.composes) {
        const composed = byId.get(id)
        if (composed) pending.push(composed)
      }
    }
    return reached
  }

  const candidates = routeFiles.map((file) => areaCandidateOf(file, routesDir))
  const areaSize = new Map<string, number>()
  for (const area of candidates) areaSize.set(area, (areaSize.get(area) ?? 0) + 1)

  const screens: ScreenEntry[] = routeFiles.map((file, index) => {
    const imports = importsOf(file)
    const reached = reach(imports)
    const candidate = candidates[index] as string
    const modals = [...reached].filter((e) => MODAL_NAME.test(e.name))
    const partOfAnother = new Set(
      modals.flatMap((m) =>
        m.composes.flatMap((id) => {
          const composed = byId.get(id)
          return composed && modals.includes(composed) ? [composed] : []
        }),
      ),
    )
    const presentation = presentations.get(file) ?? null
    return {
      id: file,
      route: routeOf(file),
      file,
      groups: groupsOf(file, routesDir),
      area: candidate !== 'standalone' && (areaSize.get(candidate) ?? 0) < 2 ? 'standalone' : candidate,
      presentation,
      variants: [],
      modals: modals
        .filter((m) => !partOfAnother.has(m))
        .map((m): ScreenModal => ({
          componentId: m.id,
          name: m.name,
          file: m.file,
          storyIds: m.variants.map((v) => v.storyId),
        }))
        .sort((a, b) => byCodePoint(a.componentId, b.componentId)),
      imports: imports.map((e) => e.id).sort(),
      components: [...reached].map((e) => e.id).sort(),
      hasStory: false,
    }
  })
  const screenOf = new Map(screens.map((s) => [s.file, s]))

  const unmatched: UnmatchedStory[] = []
  const seen = new Set<string>()
  for (const storyFile of storyFiles) {
    const importedSymbols = valueImports(project, storyFile.file)
    const routesImported = new Set<string>()
    for (const symbol of importedSymbols) for (const file of declaredIn(project, symbol)) if (screenOf.has(file)) routesImported.add(file)
    const isScreenStory = storyFile.title?.split('/')[0] === screensTitle || routesImported.size > 0
    if (!isScreenStory) continue
    for (const story of storyFile.stories) seen.add(story.storyId)

    let screen: ScreenEntry | null = null
    let mappedBy: ScreenVariant['mappedBy'] = 'imports-route'
    let reason = ''
    if (routesImported.size === 1) {
      screen = screenOf.get([...routesImported][0] as string) ?? null
    } else if (routesImported.size > 1) {
      reason = `its file imports several routes: ${[...routesImported].map(routeOf).sort().join(', ')}`
    } else {
      mappedBy = 'shares-components'
      const own = new Set([...importedSymbols].flatMap((s) => entryOf.get(s) ?? []))
      if (own.size === 0) {
        reason = `its file imports no route and no component of ${componentsDir}/`
      } else {
        const scored = screens
          .map((s) => ({
            screen: s,
            score: s.components.filter((id) => {
              const entry = byId.get(id)
              return entry !== undefined && own.has(entry)
            }).length,
          }))
          .filter((s) => s.score > 0)
          .sort((a, b) => b.score - a.score || a.screen.components.length - b.screen.components.length)
        const top = scored.filter((s) => s.score === scored[0]?.score && s.screen.components.length === scored[0]?.screen.components.length)
        const named = top.length > 1 ? top.filter((s) => titleNames(storyFile.title, s.screen.route)) : top
        if (scored.length === 0) {
          reason = 'no route reaches any of the components its file imports'
        } else if (named.length === 1) {
          screen = named[0]?.screen ?? null
        } else {
          const tied = top.map((s) => s.screen.route).sort()
          reason = `${tied.slice(0, -1).join(', ')} and ${tied[tied.length - 1]} reach as much of the components its file imports: no route stands out`
        }
      }
    }

    for (const story of storyFile.stories) {
      if (!screen) {
        unmatched.push({
          storyId: story.storyId,
          title: storyFile.title ?? '',
          storyFile: storyFile.file,
          reason,
        })
        continue
      }
      const captures: ScreenVariant['captures'] = {}
      for (const platform of PLATFORMS) {
        const capture = screenCaptureOf(input, story.storyId, platform)
        if (capture) captures[platform] = capture
      }
      screen.variants.push({
        storyId: story.storyId,
        name: manifest?.stories.find((s) => s.id === story.storyId)?.name ?? story.name,
        exportName: story.exportName,
        storyFile: storyFile.file,
        mappedBy,
        captures,
      })
    }
  }

  // A screen story captured but gone from the source.
  const gone = new Map<string, string>()
  for (const story of manifest?.stories ?? [])
    if (
      story.title.split('/')[0] === screensTitle &&
      !seen.has(story.id) &&
      !gone.has(story.id) &&
      !storyFiles.some((f) => f.stories.some((s) => s.storyId === story.id))
    )
      gone.set(story.id, story.title)
  for (const [storyId, title] of gone)
    unmatched.push({
      storyId,
      title,
      storyFile: '',
      reason: 'in the capture, but no story of that id was found in the source',
    })

  // The states captured from the app's own routes (no Storybook): each is its route, by id.
  for (const screen of screens) {
    const own = routeStateId(screen.file, routesDir, null)
    const states = new Map<string, ManifestStory[]>()
    for (const story of manifest?.stories ?? []) {
      if (story.id === own || story.id.startsWith(`${own}--`)) states.set(story.id, [...(states.get(story.id) ?? []), story])
    }
    for (const [storyId, captured] of [...states].sort(([a], [b]) => byCodePoint(a, b))) {
      const captures: ScreenVariant['captures'] = {}
      for (const platform of PLATFORMS) {
        const capture = screenCaptureOf(input, storyId, platform)
        if (capture) captures[platform] = capture
      }
      screen.variants.push({ storyId, name: captured[0]?.name ?? storyId, exportName: '', storyFile: screen.file, mappedBy: 'route', captures })
    }
  }

  for (const screen of screens) screen.hasStory = screen.variants.length > 0
  const rank = (area: string): number => (area === 'tabs' ? 0 : area === 'standalone' ? 1 : 2)
  screens.sort((a, b) => rank(a.area) - rank(b.area) || byCodePoint(a.area, b.area) || byCodePoint(a.route, b.route) || byCodePoint(a.file, b.file))
  unmatched.sort((a, b) => byCodePoint(a.storyId, b.storyId))

  const withStory = screens.filter((s) => s.hasStory).length
  return {
    summary: {
      screens: screens.length,
      withStory,
      withoutStory: screens.length - withStory,
      modalRoutes: screens.filter((s) => s.presentation !== null).length,
      variants: screens.reduce((n, s) => n + s.variants.length, 0),
      unmatchedStories: unmatched.length,
    },
    screens,
    unmatchedStories: unmatched,
  }
}
