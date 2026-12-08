// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · the app's route states: each route opened by deep link, per scenario
// ════════════════════════════════════════════════════════════════════════════
//
//  A capture of the app's own routes (no Storybook) opens each expo-router route by deep link, once
//  per route scenario of the capture config that names it (spec D3, D7): the scenario fills its
//  dynamic segments, the fixture server answers its data from that scenario, and its `prepare`
//  values go to the hub's project module (a session, say). A route is not captured, and is listed
//  with why, when:
//    • it renders from a folder the board leaves out (creative development, the setup's answer):
//      its file imports that folder directly;
//    • its own file uses the gRPC stream: the stream has no seam a capture can point at its fixture
//      server, so its states come from Storybook stories (the board says so);
//    • no route scenario names it (listed, not journalled: most routes need a session, which only a
//      scenario's `prepare` gives), or a scenario leaves one of its dynamic segments without a value.
//  Unlike a web page, a route is not left out for reaching a data source with no seam: what a route
//  reaches through shared code says little on an app (a query cache, a helper that names the
//  stream's types), and the capture's network guard names any request that leaves for elsewhere.

import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { SigmaRoutesConfig } from '../../config.ts'
import { discoverPages, type DiscoveredPage } from '../../setup/discover.ts'
import type { DataSource } from '../../setup/types.ts'
import { fillRoute } from '../web/states.ts'

/** A route scenario as the capture config names it: the routes it opens, their segments' values, and what the project module prepares. */
export type RouteScenario = { name: string; pages: { route: string; params: Record<string, string[]> }[]; prepare: Record<string, unknown> | null }

export type RouteState = {
  /** `route-<file below the routes folder, as words>--<scenario>`: `route-auth-login--signed-out`. */
  id: string
  /** `Routes<route>`: the board groups a route's states under it. */
  title: string
  /** The scenario's name. */
  name: string
  /** The route as expo-router writes it: `/chat/[id]`. */
  route: string
  /** The path the deep link opens: `/chat/o1`. */
  path: string
  file: string
  scenario: string
  prepare: Record<string, unknown> | null
  /** The component the route file exports by default: the capture checks the app shows it (else it went elsewhere). Null when it has no name. */
  screen: string | null
}

/** A route that is not captured, and why; `journal` when the manifest records it (quarantined), so the board says why. */
export type SkippedRoute = { id: string; title: string; name: string; route: string; file: string; reason: string; journal: boolean }

/** A route file's id words: `app/(app)/(member-profile)/[id].tsx` → `app-member-profile-id` (routes folder `app`). */
const routeWords = (file: string, routesDir: string): string =>
  file
    .slice(routesDir.length + 1)
    .replace(/\.[jt]sx?$/, '')
    .split('/')
    .map((segment) => segment.replace(/[^A-Za-z0-9_-]+/g, ''))
    .filter((segment) => segment !== '')
    .join('-')

/** What every route state's id starts with: a quarantine entry with it is a route capture's. */
export const ROUTE_STATE_PREFIX = 'route-'

/** The id of a route's state: `route-auth-login--signed-out`, or `route-auth-login` for the route itself. The catalog ties a state to its route file through it. */
export const routeStateId = (file: string, routesDir: string, scenario: string | null): string => `${ROUTE_STATE_PREFIX}${routeWords(file, routesDir)}${scenario === null ? '' : `--${scenario}`}`

/** The name a module exports by default (`export default function Settings`, `export default Welcome`), or null when it is anonymous or an expression. */
export const defaultExportName = (text: string): string | null =>
  /^export\s+default\s+(?:async\s+)?(?:function\s*\*?|class)\s+([A-Za-z_$][\w$]*)/m.exec(text)?.[1] ??
  /^export\s+default\s+([A-Za-z_$][\w$]*)\s*;?\s*$/m.exec(text)?.[1] ??
  null

export type RoutePlanInput = {
  pages: readonly DiscoveredPage[]
  routesDir: string
  dataSources: readonly DataSource[]
  scenarios: readonly RouteScenario[]
  /** Folders of the app left out of the board. */
  exclude: readonly string[]
  /** The screen component a route file exports by default. */
  screenOf: (file: string) => string | null
}

/** Every route state to capture, route by route (each scenario naming it, in the config's order), and the routes not captured. */
export function planRouteStates(input: RoutePlanInput): { states: RouteState[]; skipped: SkippedRoute[] } {
  const states: RouteState[] = []
  const skipped: SkippedRoute[] = []
  const streams = input.dataSources.filter((source) => source.kind === 'grpc')
  for (const page of input.pages) {
    const title = `Routes${page.route}`
    const skip = (reason: string, journal: boolean, scenario: string | null = null): void => {
      skipped.push({ id: routeStateId(page.file, input.routesDir, scenario), title, name: scenario ?? 'not captured', route: page.route, file: page.file, reason, journal })
    }
    const excluded = input.exclude.find((folder) => page.renders.some((file) => file === folder || file.startsWith(`${folder}/`)))
    if (excluded !== undefined) {
      skip(`reaches ${excluded}, left out of the board`, true)
      continue
    }
    const stream = streams.find((source) => source.files.includes(page.file))
    if (stream !== undefined) {
      skip(`needs the gRPC stream (${stream.client ?? 'grpc'}), which a capture does not replay (it has no seam): captured from its stories`, true)
      continue
    }
    const naming = input.scenarios.flatMap((scenario) => scenario.pages.filter((named) => named.route === page.route).map((named) => ({ scenario, params: named.params })))
    if (naming.length === 0) {
      skip(`no route scenario names ${page.route}`, false)
      continue
    }
    for (const { scenario, params } of naming) {
      const filled = fillRoute(page.route, undefined, params)
      if ('problem' in filled) {
        skip(`scenario ${scenario.name} ${filled.problem}`, true, scenario.name)
        continue
      }
      states.push({
        id: routeStateId(page.file, input.routesDir, scenario.name),
        title,
        name: scenario.name,
        route: page.route,
        path: filled.path,
        file: page.file,
        scenario: scenario.name,
        prepare: scenario.prepare,
        screen: input.screenOf(page.file),
      })
    }
  }
  return { states, skipped }
}

/**
 * The route plan of the app at `appRoot`, from its code and the capture config's routes block, and
 * the data sources it reaches: what `sigma capture` captures of its routes, and what the gate reads
 * to tell a new route's states from a gone one's.
 */
export function routePlanOf(appRoot: string, routes: Pick<SigmaRoutesConfig, 'scenarios' | 'exclude'>): { plan: { states: RouteState[]; skipped: SkippedRoute[] }; dataSources: DataSource[] } {
  const { pages, dataSources, routesDir } = discoverPages(appRoot)
  const plan = planRouteStates({
    pages,
    routesDir,
    dataSources,
    scenarios: routes.scenarios,
    exclude: routes.exclude ?? [],
    screenOf: (file) => defaultExportName(readFileSync(path.join(appRoot, file), 'utf8')),
  })
  return { plan, dataSources }
}
