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

test('discoverPages lists every page with what it and its layouts import, and the data sources', () => {
  const { pages, dataSources } = sigma.discoverPages(WEB_APP)
  assert.deepEqual(pages, [
    { route: '/[lng]', file: 'src/app/[lng]/page.tsx', reaches: ['src/app/[lng]/layout.tsx', 'src/app/[lng]/page.tsx', 'src/components/story/stage.tsx', 'src/styles/app.css'] },
    {
      route: '/[lng]/about',
      file: 'src/app/[lng]/about/page.tsx',
      reaches: ['src/app/[lng]/about/page.tsx', 'src/app/[lng]/layout.tsx', 'src/components/button.tsx', 'src/components/container.tsx', 'src/components/heading.tsx', 'src/styles/app.css'],
    },
    { route: '/[lng]/news', file: 'src/app/[lng]/news/page.tsx', reaches: ['src/app/[lng]/layout.tsx', 'src/app/[lng]/news/page.tsx', 'src/sanity/client.ts', 'src/styles/app.css'] },
    { route: '/[lng]/old', file: 'src/app/[lng]/old/page.tsx', reaches: ['src/app/[lng]/layout.tsx', 'src/app/[lng]/old/page.tsx', 'src/styles/app.css'] },
    { route: '/[lng]/post/[slug]', file: 'src/app/[lng]/post/[slug]/page.tsx', reaches: ['src/app/[lng]/layout.tsx', 'src/app/[lng]/post/[slug]/page.tsx', 'src/styles/app.css'] },
    { route: '/terms', file: 'src/app/(legal)/terms/page.tsx', reaches: ['src/app/(legal)/terms/page.tsx', 'src/components/button.tsx', 'src/components/heading.tsx'] },
  ])
  assert.deepEqual(dataSources, [{ kind: 'sanity', client: 'next-sanity', seam: ['NEXT_PUBLIC_SANITY_PROJECT_ID'], files: ['src/sanity/client.ts'] }])
})

test('planWebStates captures each page without data in each locale and viewport, and lists the rest with why', () => {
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
        reason: 'needs data (slice 4): reaches sanity via next-sanity (src/sanity/client.ts)',
      },
      { id: 'lng-post-slug', title: 'Pages/[lng]/post/[slug]', name: 'not captured', route: '/[lng]/post/[slug]', file: 'src/app/[lng]/post/[slug]/page.tsx', reason: 'needs data (slice 4): its path has [slug]' },
    ],
  })
})

test('planWebStates lists a page with a locale segment as not captured when the config names no locales', () => {
  const plan = sigma.planWebStates({
    pages: [{ route: '/[lng]/about', file: 'src/app/[lng]/about/page.tsx', reaches: ['src/app/[lng]/about/page.tsx'] }],
    dataSources: [],
    locales: null,
    viewports: [PHONE],
    exclude: [],
  })
  assert.deepEqual(plan.skipped.map((skipped) => skipped.reason), ['needs data (slice 4): its path has [lng]'])
})
