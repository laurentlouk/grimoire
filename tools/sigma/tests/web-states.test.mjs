// grimoire · tests for the web app's states: its pages and what each reaches, then each page in each
// locale and viewport, or listed with why it is not captured (data, creative development).
//   Run:  node tools/sigma/tests/web-states.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { FIXTURES, sigma } from './support.mjs'

const WEB_APP = path.join(FIXTURES, 'web-app')
const PHONE = { width: 390, height: 844, scale: 2 }
const DESKTOP = { width: 1440, height: 900, scale: 1 }

test('discoverPages lists every page with what it and its layouts import (reaches: transitively, renders: directly), and the data sources', () => {
  const { pages, dataSources } = sigma.discoverPages(WEB_APP)
  const layout = 'src/app/[lng]/layout.tsx'
  const css = 'src/styles/app.css'
  assert.deepEqual(pages, [
    { route: '/[lng]', file: 'src/app/[lng]/page.tsx', reaches: [layout, 'src/app/[lng]/page.tsx', 'src/components/story/stage.tsx', css], renders: [layout, 'src/app/[lng]/page.tsx', 'src/components/story/stage.tsx', css] },
    {
      route: '/[lng]/about',
      file: 'src/app/[lng]/about/page.tsx',
      reaches: ['src/app/[lng]/about/page.tsx', layout, 'src/components/button.tsx', 'src/components/container.tsx', 'src/components/heading.tsx', 'src/components/story/tilt.ts', css],
      renders: ['src/app/[lng]/about/page.tsx', layout, 'src/components/button.tsx', 'src/components/container.tsx', 'src/components/heading.tsx', css],
    },
    { route: '/[lng]/news', file: 'src/app/[lng]/news/page.tsx', reaches: [layout, 'src/app/[lng]/news/page.tsx', 'src/sanity/client.ts', css], renders: [layout, 'src/app/[lng]/news/page.tsx', 'src/sanity/client.ts', css] },
    { route: '/[lng]/old', file: 'src/app/[lng]/old/page.tsx', reaches: [layout, 'src/app/[lng]/old/page.tsx', css], renders: [layout, 'src/app/[lng]/old/page.tsx', css] },
    { route: '/[lng]/post/[slug]', file: 'src/app/[lng]/post/[slug]/page.tsx', reaches: [layout, 'src/app/[lng]/post/[slug]/page.tsx', css], renders: [layout, 'src/app/[lng]/post/[slug]/page.tsx', css] },
    {
      route: '/terms',
      file: 'src/app/(legal)/terms/page.tsx',
      reaches: ['src/app/(legal)/terms/page.tsx', 'src/components/button.tsx', 'src/components/heading.tsx', 'src/components/story/tilt.ts'],
      renders: ['src/app/(legal)/terms/page.tsx', 'src/components/button.tsx', 'src/components/heading.tsx'],
    },
  ])
  assert.deepEqual(dataSources, [{ kind: 'sanity', client: 'next-sanity', seam: ['NEXT_PUBLIC_SANITY_PROJECT_ID'], files: ['src/sanity/client.ts'] }])
})

test('planWebStates captures each page without data in each locale and viewport (a page whose shared UI borrows from a left-out folder included), and lists the rest with why', () => {
  const { pages, dataSources } = sigma.discoverPages(WEB_APP)
  const plan = sigma.planWebStates({ pages, dataSources, locales: { segment: '[lng]', values: ['en', 'fr'] }, viewports: [PHONE, DESKTOP], exclude: ['src/components/story'] })
  const state = (route, file, locale, viewport) => {
    const path = route.replace('[lng]', locale ?? '')
    const slug = path === '/' ? 'index' : path.slice(1).replace(/\//g, '-')
    const size = `${viewport.width}x${viewport.height}`
    return {
      id: `${slug}--${size}`,
      title: `Pages${route}`,
      name: `${locale === null ? '' : `${locale} · `}${viewport.width}×${viewport.height}`,
      route,
      path,
      file,
      locale,
      viewport,
      scenario: null,
    }
  }
  assert.deepEqual(plan, {
    states: [
      state('/[lng]/about', 'src/app/[lng]/about/page.tsx', 'en', PHONE),
      state('/[lng]/about', 'src/app/[lng]/about/page.tsx', 'en', DESKTOP),
      state('/[lng]/about', 'src/app/[lng]/about/page.tsx', 'fr', PHONE),
      state('/[lng]/about', 'src/app/[lng]/about/page.tsx', 'fr', DESKTOP),
      state('/[lng]/old', 'src/app/[lng]/old/page.tsx', 'en', PHONE),
      state('/[lng]/old', 'src/app/[lng]/old/page.tsx', 'en', DESKTOP),
      state('/[lng]/old', 'src/app/[lng]/old/page.tsx', 'fr', PHONE),
      state('/[lng]/old', 'src/app/[lng]/old/page.tsx', 'fr', DESKTOP),
      state('/terms', 'src/app/(legal)/terms/page.tsx', null, PHONE),
      state('/terms', 'src/app/(legal)/terms/page.tsx', null, DESKTOP),
    ],
    skipped: [
      { id: 'lng', title: 'Pages/[lng]', name: 'not captured', route: '/[lng]', file: 'src/app/[lng]/page.tsx', reason: 'reaches src/components/story, left out of the board' },
      {
        id: 'lng-news',
        title: 'Pages/[lng]/news',
        name: 'not captured',
        route: '/[lng]/news',
        file: 'src/app/[lng]/news/page.tsx',
        reason: 'needs data (no seam): reaches sanity via next-sanity (src/sanity/client.ts)',
      },
      { id: 'lng-post-slug', title: 'Pages/[lng]/post/[slug]', name: 'not captured', route: '/[lng]/post/[slug]', file: 'src/app/[lng]/post/[slug]/page.tsx', reason: 'needs data: no data scenario names /[lng]/post/[slug] (its path has [slug])' },
    ],
  })
})

test('planWebStates lists a page with a locale segment as not captured when the config names no locales', () => {
  const plan = sigma.planWebStates({
    pages: [{ route: '/[lng]/about', file: 'src/app/[lng]/about/page.tsx', reaches: ['src/app/[lng]/about/page.tsx'], renders: ['src/app/[lng]/about/page.tsx'] }],
    dataSources: [],
    locales: null,
    viewports: [PHONE],
    exclude: [],
  })
  assert.deepEqual(plan.skipped.map((skipped) => skipped.reason), ['needs data: no data scenario names /[lng]/about (its path has [lng])'])
})

test("a client router's paths, named in the config, are pages drawn by the app's entry; one a file already declares is listed once", () => {
  const home = { route: '/', file: 'src/main.tsx', reaches: ['src/Home.tsx', 'src/main.tsx'], renders: ['src/main.tsx'] }
  const pages = sigma.withPaths([home], ['/post/1', '/', '/about'])
  assert.deepEqual(pages, [home, { ...home, route: '/about' }, { ...home, route: '/post/1' }])
  const plan = sigma.planWebStates({ pages, dataSources: [], locales: null, viewports: [PHONE], exclude: [] })
  assert.deepEqual(plan.states.map((state) => [state.id, state.title, state.path, state.file]), [
    ['index--390x844', 'Pages/', '/', 'src/main.tsx'],
    ['about--390x844', 'Pages/about', '/about', 'src/main.tsx'],
    ['post-1--390x844', 'Pages/post/1', '/post/1', 'src/main.tsx'],
  ])
  // With no page at /, nothing says what draws a path.
  assert.throws(() => sigma.withPaths([], ['/about']), /^Error: paths names \/about, and the app has no page at \/ to draw it$/)
})

const DATA_APP = path.join(FIXTURES, 'web-data-app')

/** The data scenarios of the data fixture: the guild page filled and empty, a team member filled, and one scenario that leaves a member out. */
const SCENARIOS = [
  {
    name: 'filled',
    pages: [
      { route: '/[lng]/guild/[[...slug]]', params: { slug: ['o1'] } },
      { route: '/[lng]/team/[member]', params: { member: ['ada lovelace'] } },
    ],
  },
  {
    name: 'empty',
    pages: [
      { route: '/[lng]/guild/[[...slug]]', params: { slug: ['o1'] } },
      { route: '/[lng]/team/[member]', params: {} },
    ],
  },
  { name: 'teaser', pages: [{ route: '/[lng]/guild/[[...slug]]', params: {} }] },
]

test('a page that needs data is captured once per scenario that names it, its dynamic segments filled from the scenario', () => {
  const { pages, dataSources } = sigma.discoverPages(DATA_APP)
  const plan = sigma.planWebStates({ pages, dataSources, locales: { segment: '[lng]', values: ['en'] }, viewports: [PHONE], exclude: [], replay: { sources: ['api-graphql'], scenarios: SCENARIOS } })
  const state = (route, file, path, scenario, id) => ({
    id,
    title: `Pages${route}`,
    name: `${scenario === null ? '' : `${scenario} · `}en · 390×844`,
    route,
    path,
    file,
    locale: 'en',
    viewport: PHONE,
    scenario,
  })
  const guild = 'src/app/[lng]/guild/[[...slug]]/page.tsx'
  assert.deepEqual(plan, {
    states: [
      state('/[lng]/about', 'src/app/[lng]/about/page.tsx', '/en/about', null, 'en-about--390x844'),
      state('/[lng]/guild/[[...slug]]', guild, '/en/guild/o1', 'filled', 'en-guild-o1--filled--390x844'),
      state('/[lng]/guild/[[...slug]]', guild, '/en/guild/o1', 'empty', 'en-guild-o1--empty--390x844'),
      state('/[lng]/guild/[[...slug]]', guild, '/en/guild', 'teaser', 'en-guild--teaser--390x844'),
      state('/[lng]/team/[member]', 'src/app/[lng]/team/[member]/page.tsx', '/en/team/ada%20lovelace', 'filled', 'en-team-ada20lovelace--filled--390x844'),
    ],
    skipped: [
      { id: 'lng-news', title: 'Pages/[lng]/news', name: 'not captured', route: '/[lng]/news', file: 'src/app/[lng]/news/page.tsx', reason: 'needs data (no seam): reaches sanity via next-sanity (src/sanity/client.ts)' },
      { id: 'lng-team-member--empty', title: 'Pages/[lng]/team/[member]', name: 'empty', route: '/[lng]/team/[member]', file: 'src/app/[lng]/team/[member]/page.tsx', reason: 'scenario empty gives no member for /[lng]/team/[member]' },
    ],
  })
})

test('a page reaching a source captures do not replay, or named by no scenario, is listed with why', () => {
  const { pages, dataSources } = sigma.discoverPages(DATA_APP)
  const base = { pages, dataSources, locales: { segment: '[lng]', values: ['en'] }, viewports: [PHONE], exclude: [] }
  const reasons = (replay) => Object.fromEntries(sigma.planWebStates({ ...base, replay }).skipped.map((skipped) => [skipped.id, skipped.reason]))
  assert.deepEqual(reasons(null), {
    'lng-news': 'needs data (no seam): reaches sanity via next-sanity (src/sanity/client.ts)',
    'lng-guild-slug': 'needs data: reaches graphql endpoint API_GRAPHQL_URL (src/server/graphql.ts), which captures do not replay (sigma setup asks)',
    'lng-team-member': 'needs data: no data scenario names /[lng]/team/[member] (its path has [member])',
  })
  assert.deepEqual(reasons({ sources: ['api-graphql'], scenarios: [] }), {
    'lng-news': 'needs data (no seam): reaches sanity via next-sanity (src/sanity/client.ts)',
    'lng-guild-slug': 'needs data: no data scenario names /[lng]/guild/[[...slug]] (it reaches graphql endpoint API_GRAPHQL_URL (src/server/graphql.ts))',
    'lng-team-member': 'needs data: no data scenario names /[lng]/team/[member] (its path has [member])',
  })
  // A catch-all takes one value or more; a single segment exactly one.
  const plan = sigma.planWebStates({
    ...base,
    pages: [
      { route: '/docs/[...path]', file: 'src/app/docs/[...path]/page.tsx', reaches: [], renders: [] },
      { route: '/u/[id]', file: 'src/app/u/[id]/page.tsx', reaches: [], renders: [] },
    ],
    replay: { sources: [], scenarios: [{ name: 'filled', pages: [{ route: '/docs/[...path]', params: { path: ['a', 'b c'] } }, { route: '/u/[id]', params: { id: ['1', '2'] } }] }, { name: 'none', pages: [{ route: '/docs/[...path]', params: { path: [] } }] }] },
  })
  assert.deepEqual(plan.states.map((state) => [state.id, state.path]), [['docs-a-b20c--filled--390x844', '/docs/a/b%20c']])
  assert.deepEqual(plan.skipped.map((skipped) => [skipped.id, skipped.reason]), [
    ['docs-path--none', 'scenario none gives no path for /docs/[...path]'],
    ['u-id--filled', 'scenario filled gives 2 values for [id] of /u/[id], which takes one'],
  ])
})

test('discoverPages lists the pages in code-point order of their routes, the same on every platform (no locale-aware compare)', () => {
  const routes = sigma.discoverPages(path.join(FIXTURES, 'web-data-app')).pages.map((page) => page.route)
  assert.deepEqual(routes, ['/[lng]/about', '/[lng]/guild/[[...slug]]', '/[lng]/news', '/[lng]/team/[member]'])
  // An inline comparator on purpose: it must not share the code under test.
  assert.deepEqual(routes, [...routes].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)))
})
