// ════════════════════════════════════════════════════════════════════════════
//  sigma · web · the states of a web app: each page, in each locale and viewport
// ════════════════════════════════════════════════════════════════════════════
//
//  A state is a page opened at a path, in a viewport: one per locale value when the route has the
//  locale segment (`/[lng]/about` → `/en/about`, `/fr/about`). A page is not captured, and is listed
//  with why, when:
//    • it reaches a folder the board leaves out (creative development, the setup's answer);
//    • its path has another dynamic segment (`[slug]`): filling it needs data, which comes in the
//      next slice;
//    • it reaches a data source (a client or SDK, or a GraphQL endpoint): its content needs data too.
//  What a page reaches is what it and its layouts import (discover.ts `discoverPages`).

import type { WebViewport } from '../../config.ts'
import type { DiscoveredPage } from '../../setup/discover.ts'
import type { DataSource } from '../../setup/types.ts'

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

/** The data source a page reaches, as a reason names it; null when it reaches none. A URL constant read from env (`kind: http` without a client) is a link, not data. */
const dataReached = (page: DiscoveredPage, dataSources: readonly DataSource[]): string | null => {
  for (const source of dataSources) {
    if (source.client === null && source.kind !== 'graphql') continue
    const file = source.files.find((candidate) => page.reaches.includes(candidate))
    if (file !== undefined) return `${source.kind} ${source.client === null ? `endpoint ${source.seam.join(' ')}` : `via ${source.client}`} (${file})`
  }
  return null
}

/** Why `page` is not captured, or null when it is. */
const skipReason = (page: DiscoveredPage, input: PlanInput): string | null => {
  const excluded = input.exclude.find((folder) => page.reaches.some((file) => file === folder || file.startsWith(`${folder}/`)))
  if (excluded !== undefined) return `reaches ${excluded}, left out of the board`
  const dynamic = page.route.split('/').filter((segment) => /^\[.+\]$/.test(segment) && segment !== input.locales?.segment)
  if (dynamic.length > 0) return `needs data (slice 4): its path has ${dynamic.join(' ')}`
  const data = dataReached(page, input.dataSources)
  if (data !== null) return `needs data (slice 4): reaches ${data}`
  return null
}

export type PlanInput = {
  pages: readonly DiscoveredPage[]
  dataSources: readonly DataSource[]
  locales: { segment: string; values: string[] } | null
  viewports: readonly WebViewport[]
  /** Folders of the app left out of the board. */
  exclude: readonly string[]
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
    for (const locale of locales) {
      const path = locale === null || segment === undefined ? page.route : page.route.split('/').map((part) => (part === segment ? locale : part)).join('/')
      for (const viewport of input.viewports) {
        states.push({
          id: `${slugOf(path)}--${viewport.width}x${viewport.height}`,
          title: `Pages${page.route}`,
          name: `${locale === null ? '' : `${locale} · `}${viewport.width}×${viewport.height}`,
          route: page.route,
          path,
          file: page.file,
          locale,
          viewport,
        })
      }
    }
  }
  return { states, skipped }
}
