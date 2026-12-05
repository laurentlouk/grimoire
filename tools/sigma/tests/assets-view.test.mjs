// grimoire · tests for the assets canvas of the built site: the asset CDN's files, opened in jsdom.
//   Run:  node tools/sigma/tests/assets-view.test.mjs
// Needs Sigma's dependencies (npm ci --prefix tools/sigma); skips without them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalogOf, click, FIXTURE_APP, FIXTURE_MANIFEST, NEEDS_DEPS, openSite as openSiteOn, sigma, texts } from './support.mjs'

const object = (key, size, width, height) => ({ key, folder: key.slice(0, key.lastIndexOf('/')), size, lastModified: '2025-07-04T18:57:23.000Z', etag: `etag-${size}`, width, height })

const SNAPSHOT = {
  version: 1,
  bucket: 'asset-bucket',
  region: 'eu-west-1',
  host: 'asset.example.com',
  listedAt: '2026-12-02T07:56:22.020Z',
  objects: [
    object('levels/lvl-1.png', 90_000, 1148, 860),
    object('levels/lvl-1-small.png', 9_000, 287, 215),
    object('levels-lock/lvl-1.png', 80_000, 1148, 860),
    object('participates/orbitNewbie.png', 70_000, 1181, 877),
    object('boosters/booster-1.png', 60_000, 1148, 860),
    object('boosters/booster-1-small.png', 6_000, 287, 215),
    object('coin/coin.png', 50_000, 1188, 892),
  ],
}

const BUILDERS = [
  {
    id: 'level-atom', symbol: 'getImageUri', file: 'components/atoms/level/level.tsx', line: 22, keys: 'code',
    urls: ['https://asset.example.com/levels/lvl-1.png', 'https://asset.example.com/levels/lvl-1-small.png', 'https://asset.example.com/levels-lock/lvl-1.png', 'https://asset.example.com/levels-lock/mystery.png'],
    calledFrom: ['components/atoms/pill/pill.tsx'], componentIds: ['components/atoms/pill/pill.tsx#Pill'],
  },
  { id: 'trophy-icon', symbol: 'getTrophyIconUrl', file: 'constants/achievements.ts', line: 138, keys: 'backend-catalog', urls: ['https://asset.example.com/participates/orbitNewbie.png'], calledFrom: [], componentIds: [] },
  { id: 'booster-artwork', symbol: 'boosterArtworkUri', file: 'utils/wallet/booster-artwork.ts', line: 38, keys: 'code', urls: ['https://asset.example.com/boosters/booster-1.png'], calledFrom: [], componentIds: [] },
]

let built = null
const catalog = () =>
  (built ??= {
    ...catalogOf({ root: FIXTURE_APP, manifest: FIXTURE_MANIFEST }),
    assets: sigma.buildAssetCatalog({ snapshot: SNAPSHOT, builders: BUILDERS, shownBy: new Map([['levels/lvl-1.png', ['atoms-pill--time']]]) }),
  })

const openSite = (hash) => openSiteOn(catalog(), FIXTURE_MANIFEST, hash)

const frameOf = (doc, id) => {
  const found = doc.querySelector(`.ds-frame[data-id="${id}"]`)
  if (!found) throw new Error(`no frame ${id}`)
  return found
}

test('is a third view in the navigation, and the platform switch is not there: assets have no platform', { skip: NEEDS_DEPS }, () => {
  const doc = openSite('#/assets')
  assert.deepEqual(texts(doc.querySelectorAll('nav.views a')), ['Screens', 'Design system', 'Assets'])
  assert.equal(doc.querySelector('nav.views a[aria-current="page"]')?.textContent, 'Assets')
  assert.equal(doc.querySelector('[aria-label="Platform"]'), null)
})

test("has a section per folder in the order the build config gives, with the counts that matter", { skip: NEEDS_DEPS }, () => {
  const doc = openSite('#/assets')
  assert.deepEqual(texts(doc.querySelectorAll('.ds-level > h2')), [
    'Levels2 assets',
    'Levels locked2 assets, 1 missing',
    'Trophies: participates1 asset',
    'Boosters2 assets, 1 unused',
    'Coin1 asset, 1 unused',
  ])
})

test('shows an art once, its full size and its small twin together, loaded from the asset CDN', { skip: NEEDS_DEPS }, () => {
  const doc = openSite('#/assets')
  const lvl1 = frameOf(doc, 'levels/lvl-1')
  assert.equal(lvl1.querySelector('.frame-title')?.textContent, 'lvl-1')
  assert.deepEqual(
    [...lvl1.querySelectorAll('img')].map((img) => [img.getAttribute('src') ?? img.getAttribute('data-src'), img.getAttribute('alt')]),
    [
      ['https://asset.example.com/levels/lvl-1.png', 'levels/lvl-1.png'],
      ['https://asset.example.com/levels/lvl-1-small.png', 'levels/lvl-1-small.png'],
    ],
  )
  assert.deepEqual(texts(lvl1.querySelectorAll('.variant-label')), ['full · 1148×860', 'small · 287×215'])
})

test('flags what the code builds and the bucket lacks, and what the bucket has and nothing builds', { skip: NEEDS_DEPS }, () => {
  const doc = openSite('#/assets')
  const missing = frameOf(doc, 'levels-lock/mystery')
  assert.deepEqual(texts(missing.querySelectorAll('.badge')), ['missing'])
  assert.equal(missing.querySelector('img'), null)
  assert.equal(missing.querySelector('.variant-missing')?.textContent, 'Not in the bucket: levels-lock/mystery.png')
  assert.deepEqual(texts(frameOf(doc, 'coin/coin').querySelectorAll('.badge')), ['unused'])
  // The small twin of the booster art is the one nothing builds.
  const booster = frameOf(doc, 'boosters/booster-1')
  assert.deepEqual(
    [...booster.querySelectorAll('.variant')].map((v) => texts(v.querySelectorAll('.variant-label, .badge'))),
    [['full · 1148×860'], ['small · 287×215', 'unused']],
  )
  assert.deepEqual(texts(frameOf(doc, 'levels/lvl-1').querySelectorAll('.badge')), [])
})

test('opens a side panel on a frame title: URL, size, dimensions, the code that builds it, its components and its stories', { skip: NEEDS_DEPS }, () => {
  const doc = openSite('#/assets')
  click(doc, frameOf(doc, 'levels/lvl-1').querySelector('.frame-title'))
  const panel = doc.querySelector('.ds-panel')
  assert.equal(panel.hidden, false)
  assert.equal(panel.querySelector('h2')?.textContent, 'lvl-1')
  assert.deepEqual(texts(panel.querySelectorAll('.kv code')), [
    'https://asset.example.com/levels/lvl-1.png',
    'levels/lvl-1.png',
    '87.9 KB',
    '1148 × 860 px',
    '2025-07-04',
    'https://asset.example.com/levels/lvl-1-small.png',
    'levels/lvl-1-small.png',
    '8.8 KB',
    '287 × 215 px',
    '2025-07-04',
  ])
  assert.deepEqual(texts(panel.querySelectorAll('.builders li')), ['getImageUri components/atoms/level/level.tsx:22 keys from the code'])
  assert.deepEqual(texts(panel.querySelectorAll('.asset-components a')), ['Pill'])
  assert.deepEqual(
    [...panel.querySelectorAll('.asset-stories a')].map((a) => [a.textContent, a.getAttribute('href')]),
    [['atoms-pill--time', '#/story/ios/atoms-pill--time']],
  )
})

test('says in the panel that a missing asset is not in the bucket, and that an unused one has no builder', { skip: NEEDS_DEPS }, () => {
  const missing = openSite('#/assets?focus=levels-lock%2Fmystery&panel=1')
  assert.ok(missing.querySelector('.ds-panel').textContent.includes('Not in the bucket: the code builds this address, and the bucket has no such file.'))
  const unused = openSite('#/assets?focus=coin%2Fcoin&panel=1')
  const text = unused.querySelector('.ds-panel').textContent
  assert.ok(text.includes('Unused: no code builds this address.'))
  assert.ok(text.includes('No story showed it in the capture.'))
})

test('marks what matches the search, by name, key, builder or story', { skip: NEEDS_DEPS }, () => {
  const doc = openSite('#/assets')
  const search = doc.querySelector('input[type="search"]')
  for (const [query, expected] of [
    ['orbitnewbie', ['participates/orbitNewbie']],
    ['getimageuri', ['levels/lvl-1', 'levels-lock/lvl-1', 'levels-lock/mystery']],
    ['atoms-pill--time', ['levels/lvl-1']],
  ]) {
    search.value = query
    search.dispatchEvent(new doc.defaultView.Event('input'))
    assert.deepEqual([...doc.querySelectorAll('.ds-frame.match')].map((n) => n.getAttribute('data-id')), expected)
  }
})

test('says so when there is no snapshot, and where the build config names one', { skip: NEEDS_DEPS }, () => {
  const doc = openSiteOn({ ...catalog(), assets: null }, FIXTURE_MANIFEST, '#/assets')
  assert.equal(doc.querySelector('.ds-level'), null)
  assert.equal(
    doc.querySelector('.asset-empty')?.textContent,
    'No asset snapshot: the build config names none (assets.snapshot). List the asset bucket into a snapshot, name it there, then build again.',
  )
})
