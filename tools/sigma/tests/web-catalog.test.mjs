// grimoire · tests for a web app's catalog: components extracted from the captured pages (each
// instance an owner key, variants deduplicated by image and tree, where and when each is seen),
// the routes as screens, and the tokens named after the app's @theme, fluid ones per viewport.
//   Run:  node tools/sigma/tests/web-catalog.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { FIXTURES, NEEDS_DEPS, openSite, sigma, testPng, texts } from './support.mjs'

const WEB_APP = path.join(FIXTURES, 'web-app')

/** The fixture web app's layout, as its build config says it. */
const LAYOUT = {
  skipAtRoot: [],
  components: { dir: 'src/components', levels: [] },
  routes: { dir: 'src/app' },
  stories: { dir: '.storybook', screensTitle: 'Screens' },
  importAlias: '@/',
  tokens: { textStyles: null, appConfig: null, rootLayout: null, tailwindConfig: null, constantsDir: null, assetsDir: 'public', rem: 16, themeCss: ['src/styles/app.css'] },
  exclude: ['src/components/story'],
}

const INK = [17, 24, 39, 255]
const WHITE = [250, 250, 250, 255]
const RED = [200, 0, 0, 255]

/** A 40×60 page: white, with a button drawn at each box given. */
const pagePng = (buttons) =>
  testPng(40, 60, (x, y) => {
    const hit = buttons.find((box) => x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height)
    return hit ? hit.color : WHITE
  })

const node = (type, owners, keys, box, extra = {}) => ({ type, testID: null, className: null, style: {}, text: null, owners, ownerKeys: keys, box, children: [], ...extra })

const JOIN_BOX = { x: 2, y: 10, width: 16, height: 8 }
const LATER_BOX = { x: 26, y: 10, width: 12, height: 8 }

/** A button of the page, owned by `owners` (keys given), saying `text`. */
const button = (owners, keys, box, text) => node('button', owners, keys, box, { text, className: 'rounded-lg bg-ink', style: { backgroundColor: 'rgb(17, 24, 39)', borderRadius: 8, color: 'rgb(250, 250, 250)', fontSize: 16, fontWeight: '400' } })

const treeOf = (storyId, body) => ({
  storyId,
  platform: 'web',
  window: { width: 40, height: 60, scale: 1, fontScale: 1, viewport: { width: 40, height: 60 } },
  root: node('html', [], [], { x: 0, y: 0, width: 40, height: 60 }, { children: [node('body', [], [], { x: 0, y: 0, width: 40, height: 60 }, { children: body })] }),
})

const STATES = {
  'en-about--40x60': {
    title: 'Pages/[lng]/about',
    name: 'en · 40×60',
    tree: treeOf('en-about--40x60', [
      node('main', ['About'], [1], { x: 0, y: 0, width: 40, height: 60 }, {
        children: [
          node('div', ['About', 'Container'], [1, 2], { x: 0, y: 0, width: 40, height: 40 }, {
            children: [
              node('h1', ['About', 'Container', 'Heading'], [1, 2, 3], { x: 2, y: 2, width: 36, height: 6 }, { text: 'About us', style: { color: 'rgb(17, 24, 39)', fontSize: 32, fontWeight: '700' } }),
              button(['About', 'Container', 'Button'], [1, 2, 4], JOIN_BOX, 'Join'),
              button(['About', 'Container', 'Button'], [1, 2, 5], LATER_BOX, 'Later'),
            ],
          }),
        ],
      }),
    ]),
    png: pagePng([
      { ...JOIN_BOX, color: INK },
      { ...LATER_BOX, color: RED },
    ]),
  },
  'terms--40x60': {
    title: 'Pages/terms',
    name: '40×60',
    tree: treeOf('terms--40x60', [node('main', ['Terms'], [7], { x: 0, y: 0, width: 40, height: 60 }, { children: [button(['Terms', 'Button'], [7, 8], JOIN_BOX, 'Join')] })]),
    png: pagePng([{ ...JOIN_BOX, color: INK }]),
  },
}

const hashOf = (id) => sigma.imageHash(STATES[id].png)

const MANIFEST = {
  version: 1,
  commit: 'c0ffee',
  treeHash: 'tree1',
  dirty: false,
  platforms: { web: { device: 'Chromium 159.0', seconds: 2, clipSeconds: 0, counts: { captured: 2, failed: 0, quarantined: 1, rendersNothing: 0, clips: 0, clipFailures: 0 } } },
  stories: [
    ...Object.entries(STATES).map(([id, state]) => ({
      id,
      title: state.title,
      name: state.name,
      level: 'pages',
      platform: 'web',
      status: 'captured',
      durationMs: 1000,
      image: { hash: hashOf(id), width: 40, height: 60 },
      tree: `trees/web/${id}.json`,
      clip: null,
      failure: null,
      quarantine: null,
    })),
    { id: 'lng', title: 'Pages/[lng]', name: 'not captured', level: 'pages', platform: 'web', status: 'quarantined', durationMs: 0, image: null, tree: null, clip: null, failure: null, quarantine: { reason: 'reaches src/components/story, left out of the board', date: '2026-12-04', owner: 'sigma web driver' } },
  ],
}

const build = async () =>
  sigma.buildWebCatalog({
    root: WEB_APP,
    layout: LAYOUT,
    toolchain: await sigma.loadWebToolchain(WEB_APP, LAYOUT.tokens.themeCss),
    manifest: MANIFEST,
    treeOf: (story) => STATES[story.id]?.tree ?? null,
    imageOf: (hash) => Object.values(STATES).find((state) => sigma.imageHash(state.png) === hash).png,
  })

test('the web catalog extracts components from the pages: one variant per look, deduplicated by image and tree, with where it is seen', { skip: NEEDS_DEPS }, async () => {
  const catalog = await build()
  assert.deepEqual(
    catalog.components.map((component) => [component.id, component.level, component.hasStory, component.variants.length]),
    [
      ['src/components/button.tsx#Button', 'other', true, 2],
      ['src/components/container.tsx#Container', 'other', true, 1],
      ['src/components/heading.tsx#Heading', 'other', true, 1],
    ],
    'the story folder is left out',
  )
  assert.deepEqual(catalog.components[0].import, { from: '@/components/button', named: 'Button' }, 'the alias maps to src/')
  const [join, later] = catalog.components[0].variants
  assert.deepEqual(join, {
    storyId: 'en-about--40x60',
    name: '/[lng]/about · en · 40×60',
    exportName: 'Button',
    storyFile: 'src/app/[lng]/about/page.tsx',
    args: {},
    captures: { web: { status: 'captured', imageHash: hashOf('en-about--40x60') } },
    seenIn: [
      { storyId: 'en-about--40x60', count: 1 },
      { storyId: 'terms--40x60', count: 1 },
    ],
  })
  // The second button looks different (its pixels and its tree): its own variant, with no crop either.
  assert.deepEqual({ name: later.name, seenIn: later.seenIn, captures: later.captures }, {
    name: '/[lng]/about · en · 40×60 (2)',
    seenIn: [{ storyId: 'en-about--40x60', count: 1 }],
    captures: { web: { status: 'captured', imageHash: hashOf('en-about--40x60') } },
  })
  assert.deepEqual(catalog.summary, { components: 3, withStory: 3, withoutStory: 0, stories: 3, unmatchedStories: 0, byLevel: { other: { components: 3, withStory: 3 } } })
})

test('the web catalog shows every route as a screen, its states as variants, the ones not captured with them', { skip: NEEDS_DEPS }, async () => {
  const { screens } = await build()
  assert.deepEqual(
    screens.screens.map((screen) => [screen.route, screen.area, screen.groups, screen.variants.map((variant) => [variant.storyId, variant.mappedBy, variant.captures.web.status, variant.captures.web.window]), screen.imports, screen.components]),
    [
      ['/[lng]', 'standalone', [], [['lng', 'route', 'quarantined', null]], [], []],
      ['/[lng]/about', 'standalone', [], [['en-about--40x60', 'route', 'captured', { width: 40, height: 60 }]], ['src/components/button.tsx#Button', 'src/components/container.tsx#Container', 'src/components/heading.tsx#Heading'], ['src/components/button.tsx#Button', 'src/components/container.tsx#Container', 'src/components/heading.tsx#Heading']],
      ['/[lng]/news', 'standalone', [], [], [], []],
      ['/[lng]/old', 'standalone', [], [], [], []],
      ['/[lng]/post/[slug]', 'standalone', [], [], [], []],
      ['/terms', 'standalone', ['legal'], [['terms--40x60', 'route', 'captured', { width: 40, height: 60 }]], ['src/components/button.tsx#Button', 'src/components/heading.tsx#Heading'], ['src/components/button.tsx#Button', 'src/components/heading.tsx#Heading']],
    ],
  )
  assert.deepEqual(screens.summary, { screens: 6, withStory: 3, withoutStory: 3, modalRoutes: 0, variants: 3, unmatchedStories: 0 })
})

test('the web catalog names colours after the @theme, and resolves fluid tokens at each captured viewport', { skip: NEEDS_DEPS }, async () => {
  const { tokens } = await build()
  const ink = tokens.colors.find((color) => color.id === '#111827ff')
  assert.deepEqual({ names: ink.names, roles: ink.roles, components: ink.use.components }, {
    names: [{ name: 'ink', source: 'tailwind-config', file: 'src/styles/app.css' }, { name: 'gray-900', source: 'tailwind-palette', file: null }],
    roles: ['background', 'text'],
    components: ['src/components/button.tsx#Button', 'src/components/heading.tsx#Heading'],
  })
  assert.deepEqual(tokens.textStyles.map((style) => [style.id, style.use.count]), [
    ['|16|400||', { web: 3 }],
    ['|32|700||', { web: 1 }],
  ])
  assert.deepEqual(tokens.fluid, [{ name: '--text-hero', formula: 'clamp(32px, 6vw, 72px)', file: 'src/styles/app.css', values: [{ viewport: '40×60', px: 32 }] }])
  assert.deepEqual(tokens.radii.map((radius) => [radius.value, radius.onScale]), [[8, true]])
})

test('sigma build of a web capture writes the board: the catalog and the story data, no crops', { skip: NEEDS_DEPS }, async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-web-build-'))
  mkdirSync(path.join(dir, 'trees', 'web'), { recursive: true })
  mkdirSync(path.join(dir, 'images'), { recursive: true })
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(MANIFEST))
  for (const [id, state] of Object.entries(STATES)) {
    writeFileSync(path.join(dir, 'trees', 'web', `${id}.json`), JSON.stringify(state.tree))
    writeFileSync(path.join(dir, 'images', `${hashOf(id)}.png`), state.png)
  }
  const { tokens, exclude, ...rest } = LAYOUT
  const config = sigma.parseBuildConfig({ ...rest, tokens, exclude, assets: null, site: { title: 'Site · Sigma', sampleText: 'Site', storiesDir: '.storybook/stories', assetFolders: [] } }, dir)
  const result = await sigma.runBuild({ captureDir: dir, appRoot: WEB_APP, config })
  const catalog = JSON.parse(readFileSync(path.join(dir, 'site', 'data', 'catalog.json'), 'utf8'))
  assert.deepEqual(
    { components: catalog.components.map((component) => component.name), crops: existsSync(path.join(dir, 'site', 'crops')), index: result.index, story: existsSync(path.join(dir, 'site', 'data', 'story', 'web', 'en-about--40x60.js')) },
    { components: ['Button', 'Container', 'Heading'], crops: false, index: path.join(dir, 'site', 'index.html'), story: true },
  )
})

test('the pixels a look is read from: the instance with a margin on the pixel grid, the whole story area past half of it, clamped to the area and the screenshot', () => {
  const frame = { x: 0, y: 0, width: 400, height: 800 }
  // 20 x 10 points at (100, 100), 8 points of margin each side, at 2 pixels a point.
  assert.deepEqual(sigma.pixelsAround({ x: 100, y: 100, width: 20, height: 10 }, frame, 2, { width: 800, height: 1600 }), { x: 184, y: 184, width: 72, height: 52 })
  // 400 x 500 of a 400 x 800 area is past half of it: the whole area.
  assert.deepEqual(sigma.pixelsAround({ x: 0, y: 0, width: 400, height: 500 }, frame, 2, { width: 800, height: 1600 }), { x: 0, y: 0, width: 800, height: 1600 })
  // At the area's corner the margin stops at its edge, and a screenshot narrower than the area cuts the width.
  assert.deepEqual(sigma.pixelsAround({ x: 2, y: 2, width: 10, height: 10 }, frame, 3, { width: 50, height: 2400 }), { x: 0, y: 0, width: 50, height: 60 })
})

test('a build config without the web settings still reads (a React Native app has none)', () => {
  const { tokens, exclude: _exclude, ...rest } = LAYOUT
  const { themeCss: _themeCss, ...nativeTokens } = tokens
  const config = sigma.parseBuildConfig({ ...rest, tokens: nativeTokens, assets: null, site: { title: 't', sampleText: 's', storiesDir: 'd', assetFolders: [] } }, '/x')
  assert.deepEqual([config.exclude, config.tokens.themeCss], [undefined, undefined])
  assert.throws(() => sigma.parseBuildConfig({ ...rest, tokens: { ...nativeTokens, themeCss: 'app.css' }, exclude: [1], assets: null, site: { title: 't', sampleText: 's', storiesDir: 'd', assetFolders: [] } }, '/x'), {
    message: 'the build config is not valid:\n  tokens.themeCss must be a list of strings\n  exclude must be a list of strings',
  })
})

/** The site of the web capture, opened at `hash`. */
const openWebSite = async (hash) => openSite(await build(), MANIFEST, hash, { title: 'Site · Sigma', sampleText: 'Site', storiesDir: '.storybook/stories', assetFolders: [], rem: 16 })

test('the board opens a web state: the Web tab, sizes in CSS pixels, classes', { skip: NEEDS_DEPS }, async () => {
  const doc = await openWebSite('#/story/web/en-about--40x60')
  assert.equal(doc.querySelector('.bar h1')?.textContent, 'Pages/[lng]/about / en · 40×60')
  assert.deepEqual(texts(doc.querySelectorAll('[role=tab]')), ['Web'])
  const node = { id: 0, parent: null, label: 'button', type: 'button', testID: null, className: 'rounded-lg bg-ink', text: 'Join', owners: ['About', 'Button'], box: { x: 2, y: 10, width: 16, height: 8 }, pixels: { left: 2, top: 10, width: 16, height: 8 }, style: {}, spacing: { padding: { top: null, right: null, bottom: null, left: null }, margin: { top: null, right: null, bottom: null, left: null } }, borderWidth: null, borderRadius: 8, colors: { background: null, text: null, border: null }, font: { family: null, size: null, weight: null, lineHeight: null, letterSpacing: null } }
  doc.defaultView.CANVAS_STORY('web/en-about--40x60', { id: 'en-about--40x60', title: 'Pages/[lng]/about', name: 'en · 40×60', platform: 'web', device: 'Chromium 159.0', image: { url: '../images/x.png', width: 40, height: 60 }, window: { width: 40, height: 60, scale: 1, fontScale: 1 }, nodes: [node] })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(doc.querySelector('.bar .muted')?.textContent, 'Chromium 159.0 · 40×60 px · 40×60 px @1x')
  doc.querySelector('#frame').dispatchEvent(new doc.defaultView.MouseEvent('click', { clientX: 0, clientY: 0, bubbles: true }))
  const headings = texts(doc.querySelectorAll('#panel h3'))
  assert.ok(headings.includes('Classes') && !headings.includes('NativeWind classes'), headings.join(', '))
  assert.ok(texts(doc.querySelectorAll('#panel .row')).includes('Size16 × 8 px'))
})

test('the board says where a web variant is seen, and shows the fluid tokens per viewport', { skip: NEEDS_DEPS }, async () => {
  const doc = await openWebSite('#/design-system?focus=' + encodeURIComponent('src/components/button.tsx#Button') + '&panel=1')
  assert.deepEqual(texts(doc.querySelectorAll('.variant-row .seen-in')), ['seen in 2 states', 'seen in 1 state'])
  const fluid = [...doc.querySelectorAll('.tk-group')].find((group) => group.querySelector('h3')?.textContent.startsWith('Fluid'))
  assert.deepEqual(texts(fluid.querySelectorAll('.tk-fluid')), ['--text-hero clamp(32px, 6vw, 72px) 40×60: 32 px'])
})
