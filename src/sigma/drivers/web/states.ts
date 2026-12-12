// ════════════════════════════════════════════════════════════════════════════
//  sigma · web · the states of a web app: each page, in each locale and viewport
// ════════════════════════════════════════════════════════════════════════════
//
//  A state is a page opened at a path, in a viewport: one per locale value when the route has the
//  locale segment (`/[lng]/about` → `/en/about`, `/fr/about`). A page that needs data (it reaches a
//  data source, or its path has another dynamic segment) is captured once per data scenario that
//  names it (spec D7): the scenario fills its dynamic segments (`/[lng]/guild/[[...slug]]` with
//  `slug: ['o1']` → `/en/guild/o1`) and the fixture server answers its data from that scenario. A
//  page is not captured, and is listed with why, when:
//    • it renders from a folder the board leaves out (creative development, the setup's answer): it,
//      or one of its layouts, imports that folder directly. Shared UI borrowing a helper from it does not count;
//    • it reaches a data source captures do not replay: one with no seam, or one the owner has not
//      said yes to;
//    • no scenario names it, or a scenario leaves one of its dynamic segments without a value.
//  What a page reaches is what it and its layouts import, transitively; what it renders is what they
//  import directly (discover.ts `discoverPages`).

import type { SigmaWebCaptureConfig, WebViewport } from '../../config.ts'
import { type DataInput, dataSourceId, isDataSource, redirectSeamOf, replayedSources, type ReplayedSource } from '../../data/data-config.ts'
import { discoverPages, withPaths, type DiscoveredPage } from '../../setup/discover.ts'
import type { DataSource } from '../../setup/types.ts'

/** A data scenario as the capture config names it: the pages it is captured on, each with the values of its dynamic segments. */
export type WebScenario = { name: string; pages: { route: string; params: Record<string, string[]> }[] }

/** What a capture replays: the sources (by name) its fixture server answers, and the scenarios. */
export type WebReplay = { sources: string[]; scenarios: WebScenario[] }

export type WebState = {
  /** `<path as words>--<width>x<height>`: `en-about--390x844`, `index--1440x900`. */
  id: string
  /** `Pages<route>`: the board groups a page's states under it. */
  title: string
  /** `en · 390×844`. */
  name: string
  /** The route as the router writes it: `/[lng]/about`. */
  route: string
  /** The path opened: `/en/about`. */
  path: string
  /** The page's file. */
  file: string
  locale: string | null
  viewport: WebViewport
  /** The data scenario the fixture server answers from; null for a page that needs no data. */
  scenario: string | null
}

/** A page that is not captured, and why. */
export type SkippedPage = { id: string; title: string; name: string; route: string; file: string; reason: string }

export type WebStatePlan = { states: WebState[]; skipped: SkippedPage[] }

/** A path as the words of an id: `/en/about` → `en-about`, `/` → `index`, `/[lng]/post/[slug]` → `lng-post-slug`. */
const slugOf = (path: string): string => {
  const words = path
    .split('/')
    .filter((segment) => segment !== '')
    .map((segment) => segment.replace(/[^A-Za-z0-9_-]+/g, ''))
    .filter((segment) => segment !== '')
    .join('-')
  return words === '' ? 'index' : words
}

/** The data sources a page reaches, each with the first of its files the page reaches. A URL constant read from env (`kind: http` without a client) is a link, not data. */
const dataReached = (page: DiscoveredPage, dataSources: readonly DataSource[]): { source: DataSource; file: string }[] =>
  dataSources.flatMap((source) => {
    const file = isDataSource(source) ? source.files.find((candidate) => page.reaches.includes(candidate)) : undefined
    return file === undefined ? [] : [{ source, file }]
  })

/** A reached source as a reason names it: `graphql endpoint API_GRAPHQL_URL (src/server/graphql.ts)`. */
const describeReached = ({ source, file }: { source: DataSource; file: string }): string =>
  `${source.kind} ${source.client === null ? `endpoint ${source.seam.join(' ')}` : `via ${source.client}`} (${file})`

/** A route's dynamic segments other than the locale's: `[slug]`, `[...path]`, `[[...slug]]`. */
const routeParamSegments = (route: string, locale: string | undefined): string[] => route.split('/').filter((segment) => /^\[.+\]$/.test(segment) && segment !== locale)

/** Why `page` is not captured at all, or null when it is (in no scenario, or in those naming it). */
const skipReason = (page: DiscoveredPage, input: PlanInput): string | null => {
  const excluded = input.exclude.find((folder) => page.renders.some((file) => file === folder || file.startsWith(`${folder}/`)))
  if (excluded !== undefined) return `reaches ${excluded}, left out of the board`
  const reached = dataReached(page, input.dataSources)
  const replayed = new Set(input.replay?.sources ?? [])
  const unreplayed = reached.find((hit) => !replayed.has(dataSourceId(hit.source)))
  if (unreplayed !== undefined) {
    return redirectSeamOf(unreplayed.source) === null
      ? `needs data (no seam): reaches ${describeReached(unreplayed)}`
      : `needs data: reaches ${describeReached(unreplayed)}, which captures do not replay (sigma setup asks)`
  }
  const dynamic = routeParamSegments(page.route, input.locales?.segment)
  if (reached.length === 0 && dynamic.length === 0) return null
  if (scenariosOf(page, input).length > 0) return null
  const why = reached.length > 0 ? `it reaches ${reached.map(describeReached).join(', ')}` : `its path has ${dynamic.join(' ')}`
  return `needs data: no data scenario names ${page.route} (${why})`
}

/** The scenarios naming `page`, with their values for its segments; none for a page that needs no data. */
const scenariosOf = (page: DiscoveredPage, input: PlanInput): { name: string; params: Record<string, string[]> }[] =>
  (input.replay?.scenarios ?? []).flatMap((scenario) => scenario.pages.filter((named) => named.route === page.route).map((named) => ({ name: scenario.name, params: named.params })))

/** `route` with its dynamic segments filled from `params`, or why it cannot be. */
export const fillRoute = (route: string, locale: string | undefined, params: Record<string, string[]>): { path: string } | { problem: string } => {
  const parts: string[] = []
  for (const segment of route.split('/')) {
    const match = /^\[(\[)?(\.\.\.)?([^\]]+)\]?\]$/.exec(segment)
    if (match === null || segment === locale) {
      parts.push(segment)
      continue
    }
    const [, optional, catchAll, name = ''] = match
    const values = params[name] ?? []
    if (values.length === 0 && optional === undefined) return { problem: `gives no ${name} for ${route}` }
    if (catchAll === undefined && values.length > 1) return { problem: `gives ${values.length} values for ${segment} of ${route}, which takes one` }
    parts.push(...values.map((value) => encodeURIComponent(value)))
  }
  return { path: parts.join('/') || '/' }
}

export type PlanInput = {
  pages: readonly DiscoveredPage[]
  dataSources: readonly DataSource[]
  locales: { segment: string; values: string[] } | null
  viewports: readonly WebViewport[]
  /** Folders of the app left out of the board. */
  exclude: readonly string[]
  /** What the capture replays; null (or left out) when it replays nothing. */
  replay?: WebReplay | null
}

/** Every state to capture, page by page (each locale, then each viewport, in the config's order), and the pages left out. */
export function planWebStates(input: PlanInput): WebStatePlan {
  const states: WebState[] = []
  const skipped: SkippedPage[] = []
  for (const page of input.pages) {
    const reason = skipReason(page, input)
    if (reason !== null) {
      skipped.push({ id: slugOf(page.route), title: `Pages${page.route}`, name: 'not captured', route: page.route, file: page.file, reason })
      continue
    }
    const segment = input.locales?.segment
    const locales = segment !== undefined && page.route.split('/').includes(segment) ? (input.locales?.values ?? []) : [null]
    const needsData = dataReached(page, input.dataSources).length > 0 || routeParamSegments(page.route, segment).length > 0
    const runs: { scenario: string | null; route: string }[] = []
    for (const scenario of needsData ? scenariosOf(page, input) : [{ name: null, params: {} }]) {
      const filled = fillRoute(page.route, segment, scenario.params)
      if ('problem' in filled) {
        skipped.push({ id: `${slugOf(page.route)}--${scenario.name ?? ''}`, title: `Pages${page.route}`, name: scenario.name ?? 'not captured', route: page.route, file: page.file, reason: `scenario ${scenario.name ?? ''} ${filled.problem}` })
      } else runs.push({ scenario: scenario.name, route: filled.path })
    }
    for (const { scenario, route } of runs) {
      for (const locale of locales) {
        const path = locale === null || segment === undefined ? route : route.split('/').map((part) => (part === segment ? locale : part)).join('/')
        for (const viewport of input.viewports) {
          states.push({
            id: `${slugOf(path)}--${scenario === null ? '' : `${scenario}--`}${viewport.width}x${viewport.height}`,
            title: `Pages${page.route}`,
            name: `${scenario === null ? '' : `${scenario} · `}${locale === null ? '' : `${locale} · `}${viewport.width}×${viewport.height}`,
            route: page.route,
            path,
            file: page.file,
            locale,
            viewport,
            scenario,
          })
        }
      }
    }
  }
  return { states, skipped }
}

/**
 * The plan of a capture of the web app at `appRoot`, from its code and capture config, and the data
 * sources it replays: what `sigma capture` captures, and what the gate reads to tell a new page's
 * states from a gone one's.
 */
export function webPlanOf(appRoot: string, config: Pick<SigmaWebCaptureConfig, 'locales' | 'viewports' | 'exclude' | 'data' | 'paths'>, data: DataInput | null, warn: (line: string) => void): { plan: WebStatePlan; replayed: ReplayedSource[] } {
  const { pages, dataSources, router } = discoverPages(appRoot)
  if (router !== 'vite-html' && (config.paths ?? []).length > 0) throw new Error("the capture config's paths are for a Vite app's client router: this app's pages are its files")
  const replayed = replayedSources(dataSources, data, warn)
  const replay = { sources: replayed.map((source) => source.id), scenarios: config.data?.scenarios ?? [] }
  return { plan: planWebStates({ pages: withPaths(pages, config.paths ?? []), dataSources, locales: config.locales, viewports: config.viewports, exclude: config.exclude, replay }), replayed }
}
