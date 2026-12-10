// grimoire · tests for the site `sigma build` writes: the page, the story index, one data script per
// captured story, the catalog twice (JSON for agents, a script for the views), the token assets, and the
// build config's settings as the views read them.
//   Run:  node tools/sigma/tests/site.test.mjs
// Each test writes a small capture folder into a temp dir; nothing here touches the repository. The test
// that opens the views needs Sigma's dependencies (npm ci --prefix tools/sigma) and skips without them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { catalogOf, FIXTURE_APP, FIXTURE_MANIFEST, NEEDS_DEPS, openSite, sigma, SITE_SETTINGS, texts } from './support.mjs'

const { indexHtml, storyDataScript, writeSite } = sigma

const TREE = {
  storyId: 'atoms-pill--time',
  platform: 'ios',
  window: { width: 402, height: 874, scale: 3, fontScale: 1 },
  root: { type: 'RCTView', testID: 'design-canvas-root', className: null, style: { flex: 1 }, text: '</script>', owners: [], box: { x: 0, y: 0, width: 402, height: 874 }, children: [] },
}

const fixture = () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-site-'))
  mkdirSync(path.join(dir, 'trees', 'ios'), { recursive: true })
  writeFileSync(path.join(dir, 'trees', 'ios', 'atoms-pill--time.json'), JSON.stringify(TREE))
  const manifest = {
    version: 1,
    commit: 'c0ffee',
    treeHash: 't',
    dirty: false,
    platforms: { ios: { device: 'iPhone 18 Pro', seconds: 1, clipSeconds: 0, counts: { captured: 1, failed: 1, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 } } },
    stories: [
      {
        id: 'atoms-pill--time', title: 'Atoms/Pill', name: 'Time', level: 'atoms', platform: 'ios', status: 'captured', durationMs: 1000,
        image: { hash: 'h1', width: 1206, height: 2622 }, tree: 'trees/ios/atoms-pill--time.json', clip: null, failure: null, quarantine: null,
      },
      {
        id: 'atoms-pill--xp', title: 'Atoms/Pill', name: 'XP', level: 'atoms', platform: 'ios', status: 'failed', durationMs: 1000,
        image: null, tree: null, clip: null, failure: { class: 'timeout', reason: 'did not settle' }, quarantine: null,
      },
    ],
  }
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest))
  return dir
}

const CATALOG = {
  version: 1,
  capture: { commit: 'c0ffee', treeHash: 't', dirty: false },
  summary: { components: 1, withStory: 1, withoutStory: 0, stories: 1, unmatchedStories: 0, byLevel: { atoms: { components: 1, withStory: 1 } } },
  components: [
    {
      id: 'components/atoms/pill/pill.tsx#Pill', name: 'Pill', level: 'atoms', group: 'pill', file: 'components/atoms/pill/pill.tsx', exportName: 'Pill',
      import: { from: '@/components/atoms/pill', named: 'Pill' }, description: '</script> a label', props: [], inheritsExternalProps: false,
      variants: [
        {
          storyId: 'atoms-pill--time', name: 'Time', exportName: 'Time', storyFile: '.storybook/stories/atoms/pill.stories.tsx', args: {},
          captures: { ios: { status: 'captured', imageHash: 'h1' } },
        },
      ],
      hasStory: true, composes: [], usedBy: [], tokens: { classes: [], styles: [], colors: [] },
    },
  ],
  unmatchedStories: [],
  screens: { summary: { screens: 0, withStory: 0, withoutStory: 0, modalRoutes: 0, variants: 0, unmatchedStories: 0 }, screens: [], unmatchedStories: [] },
  assets: null,
  tokens: { fonts: [], textStyles: [], colors: [], paints: [], radii: [], spacing: [], borderWidths: [], divergences: [] },
}

/** The page, as the build writes it for `settings`. */
const expectedIndex = (settings) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${settings.title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')}</title>
<link rel="stylesheet" href="site.css">
</head>
<body>
<div id="app"></div>
<script>window.SIGMA_SITE=${JSON.stringify(settings).replace(/</g, '\\u003c')};</script>
<script src="data/stories.js"></script>
<script src="data/catalog.js"></script>
<script src="motion.js"></script>
<script src="canvas.js"></script>
<script src="tokens.js"></script>
<script src="design-system.js"></script>
<script src="assets.js"></script>
<script src="site.js"></script>
</body>
</html>
`

const listFiles = (dir, prefix = '') =>
  readdirSync(path.join(dir, prefix), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? listFiles(dir, path.posix.join(prefix, entry.name)) : [path.posix.join(prefix, entry.name)]))

test("storyDataScript registers one story's inspect data, safe inside a script tag's file", () => {
  assert.equal(
    storyDataScript('ios/atoms-pill--time', { hello: '</script><!--' }),
    'window.CANVAS_STORY("ios/atoms-pill--time",{"hello":"\\u003c/script>\\u003c!--"});\n',
  )
})

test("the page carries the project's title, escaped, and its settings inline, safe inside the script tag", () => {
  const settings = { ...SITE_SETTINGS, title: 'Acme <board> & "co"', sampleText: '</script>' }
  const html = indexHtml(settings)
  assert.equal(html, expectedIndex(settings))
  assert.ok(html.includes('<title>Acme &lt;board&gt; &amp; &quot;co&quot;</title>'))
  assert.ok(html.includes('"sampleText":"\\u003c/script>"'))
})

test('writeSite writes the page, the story index and one data file per captured story', () => {
  const dir = fixture()
  writeSite(dir, CATALOG, { settings: SITE_SETTINGS })

  assert.deepEqual(listFiles(path.join(dir, 'site')).sort(), [
    'assets.js',
    'canvas.js',
    'data/catalog.js',
    'data/catalog.json',
    'data/stories.js',
    'data/story/ios/atoms-pill--time.js',
    'design-system.js',
    'index.html',
    'motion.js',
    'site.css',
    'site.js',
    'tokens.js',
  ])
  const index = readFileSync(path.join(dir, 'site', 'data', 'stories.js'), 'utf8')
  assert.equal(index, `window.CANVAS_STORIES=${JSON.stringify(sigma.buildStoryIndex(sigma.readCaptureManifest(dir))).replace(/</g, '\\u003c')};\n`)
  assert.ok(index.includes('"data":"data/story/ios/atoms-pill--time.js"'))
  assert.ok(index.includes('"class":"timeout"'))
  const story = readFileSync(path.join(dir, 'site', 'data', 'story', 'ios', 'atoms-pill--time.js'), 'utf8')
  assert.equal(
    story,
    storyDataScript('ios/atoms-pill--time', {
      id: 'atoms-pill--time',
      title: 'Atoms/Pill',
      name: 'Time',
      platform: 'ios',
      device: 'iPhone 18 Pro',
      image: { url: '../images/h1.png', width: 1206, height: 2622 },
      window: TREE.window,
      nodes: sigma.flattenTree(TREE),
      sources: {},
    }),
  )
  assert.ok(story.includes('"label":"design-canvas-root"'))
  assert.ok(!story.includes('</script>'))
  assert.equal(readFileSync(path.join(dir, 'site', 'index.html'), 'utf8'), expectedIndex(SITE_SETTINGS))
})

test('writeSite over a site an older Sigma built removes its retired picture pages: the crops, the screens and Changed views and their data', () => {
  const dir = fixture()
  const old = ['crops/pillios-0x0x4x4.png', 'screens.js', 'changed.js', 'data/changed.js']
  for (const file of old) {
    mkdirSync(path.dirname(path.join(dir, 'site', file)), { recursive: true })
    writeFileSync(path.join(dir, 'site', file), 'old')
  }
  writeSite(dir, CATALOG, { settings: SITE_SETTINGS })
  const files = listFiles(path.join(dir, 'site'))
  assert.deepEqual(old.filter((file) => files.includes(file)), [])
  assert.equal(files.some((file) => file.startsWith('crops')), false)
  assert.ok(files.includes('index.html'))
})

test("a story's data names where each owner component is declared, the catalog's file first, so the panel can say file:line", () => {
  const dir = fixture()
  const tree = { ...TREE, root: { ...TREE.root, owners: ['Pill'], children: [{ ...TREE.root, testID: null, owners: ['Pill', 'Text'], children: [] }, { ...TREE.root, testID: null, owners: ['Pill', 'Animated(Anonymous)'], children: [] }] } }
  writeFileSync(path.join(dir, 'trees', 'ios', 'atoms-pill--time.json'), JSON.stringify(tree))
  writeSite(dir, CATALOG, { settings: SITE_SETTINGS, app: { root: FIXTURE_APP, assetsDir: 'assets' } })
  const story = readFileSync(path.join(dir, 'site', 'data', 'story', 'ios', 'atoms-pill--time.js'), 'utf8')
  const data = JSON.parse(story.slice(story.indexOf(',') + 1, -3))
  assert.deepEqual(data.sources, { 'Animated(Anonymous)': null, Pill: 'components/atoms/pill/pill.tsx:14', Text: 'components/atoms/text/text.tsx:8' })
  assert.deepEqual(data.nodes.map((node) => node.path), ['@design-canvas-root', '@design-canvas-root/Text:RCTView', '@design-canvas-root/Animated(Anonymous):RCTView'])
})

test('writeSite writes the catalog as JSON for agents and as a script for the views', () => {
  const dir = fixture()
  writeSite(dir, CATALOG, { settings: SITE_SETTINGS })

  const json = readFileSync(path.join(dir, 'site', 'data', 'catalog.json'), 'utf8')
  assert.equal(json, `${JSON.stringify(CATALOG, null, 2)}\n`)
  const script = readFileSync(path.join(dir, 'site', 'data', 'catalog.js'), 'utf8')
  assert.equal(script, `window.CANVAS_CATALOG=${JSON.stringify(CATALOG).replace(/</g, '\\u003c')};\n`)
  assert.ok(!script.includes('</script>'))
})

test('writeSite copies the fonts the tokens list and the textures their paints draw beside the page, so specimens and swatches draw as on device', () => {
  const dir = fixture()
  const appRoot = mkdtempSync(path.join(tmpdir(), 'sigma-app-'))
  // The bundled images live where the build config's tokens.assetsDir says: not `assets` here.
  mkdirSync(path.join(appRoot, 'static', 'fonts'), { recursive: true })
  mkdirSync(path.join(appRoot, 'static', 'images'), { recursive: true })
  writeFileSync(path.join(appRoot, 'static', 'fonts', 'Brand-Bold.ttf'), 'font')
  writeFileSync(path.join(appRoot, 'static', 'images', 'noise.png'), 'png')
  const use = { count: { ios: 1 }, components: [], stories: [] }

  writeSite(
    dir,
    {
      ...CATALOG,
      tokens: {
        ...CATALOG.tokens,
        fonts: [{ file: 'static/fonts/Brand-Bold.ttf', family: 'Brand', weight: 700, italic: false, registeredAs: [], use }],
        paints: [
          {
            id: 'p1', role: 'fill', box: { width: 10, height: 10 },
            layers: [{ kind: 'texture', file: 'noise.png', resizeMode: 'repeat', width: 100, height: 100, opacity: 0.25 }],
            names: [], use,
          },
        ],
      },
    },
    { settings: SITE_SETTINGS, app: { root: appRoot, assetsDir: 'static' } },
  )

  assert.deepEqual(
    [readFileSync(path.join(dir, 'site', 'fonts', 'Brand-Bold.ttf'), 'utf8'), readFileSync(path.join(dir, 'site', 'textures', 'noise.png'), 'utf8')],
    ['font', 'png'],
  )
})

test("the views say what the build config's site settings say: the title, the asset folders and their order, where stories go", { skip: NEEDS_DEPS }, () => {
  const settings = {
    title: 'Acme board',
    sampleText: 'Acme',
    storiesDir: 'src/stories',
    assetFolders: [
      { folder: 'coin', label: 'Coins' },
      { folder: 'bonuses', label: 'Bonuses' },
    ],
    rem: 16,
  }
  const object = (key) => ({ key, folder: key.slice(0, key.lastIndexOf('/')), size: 1000, lastModified: '2025-07-04T18:57:23.000Z', etag: 'e', width: 10, height: 10 })
  const catalog = {
    ...catalogOf({ root: FIXTURE_APP, manifest: FIXTURE_MANIFEST }),
    assets: sigma.buildAssetCatalog({
      snapshot: { version: 1, bucket: 'asset-bucket', region: 'eu-west-1', host: 'asset.example.com', listedAt: '2026-12-02T07:56:22.020Z', objects: ['bonuses/bonus-1.png', 'coin/coin.png', 'art/zebra.png'].map(object) },
      builders: [],
      shownBy: new Map(),
    }),
  }

  const assets = openSite(catalog, FIXTURE_MANIFEST, '#/assets', settings)
  assert.equal(assets.querySelector('header.bar h1')?.textContent, 'Acme board')
  // The configured folders first, in the config's order with its labels; any other by name after.
  assert.deepEqual(texts(assets.querySelectorAll('.ds-level > h2')), ['Coins1 asset, 1 unused', 'Bonuses1 asset, 1 unused', 'art1 asset, 1 unused'])

  const orphan = openSite(catalog, FIXTURE_MANIFEST, `#/design-system?focus=${encodeURIComponent('components/molecules/orphan/orphan.tsx#Orphan')}&panel=1`, settings)
  assert.ok(
    texts(orphan.querySelectorAll('.ds-panel p.muted')).includes('No story. A new variant enters the design system as a story in src/stories and shows here after the next capture.'),
  )
})
