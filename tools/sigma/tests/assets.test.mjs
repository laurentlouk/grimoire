// grimoire · tests for `sigma build`'s asset catalog: the bucket's snapshot joined with the code that
// builds asset addresses and the stories that showed each image.
//   Run:  node tools/sigma/tests/assets.test.mjs
// Pure data in, data out: no project is read, no dependency needed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const { buildAssetCatalog } = sigma

const object = (key, size, width, height) => ({
  key,
  folder: key.slice(0, key.lastIndexOf('/')),
  size,
  lastModified: '2025-07-04T18:57:23.000Z',
  etag: `etag-${size}`,
  width,
  height,
})

const SNAPSHOT = {
  version: 1,
  bucket: 'asset-bucket',
  region: 'eu-west-1',
  host: 'asset.example.com',
  listedAt: '2026-12-02T07:56:22.020Z',
  objects: [
    object('boosters/booster-1-small.png', 100, 287, 215),
    object('boosters/booster-1.png', 900, 1148, 860),
    object('coin/coin.png', 50, 64, 64),
    object('levels/lvl-1.png', 400, 512, 512),
    object('levels/lvl-10.png', 410, 512, 512),
    object('levels/lvl-2.png', 420, 512, 512),
  ],
}

const BUILDERS = [
  {
    id: 'level-atom',
    symbol: 'getImageUri',
    file: 'components/atoms/level/level.tsx',
    line: 22,
    keys: 'code',
    urls: [
      'https://asset.example.com/levels/lvl-1.png',
      'https://asset.example.com/levels/lvl-2.png',
      'https://asset.example.com/levels/lvl-10.png',
      'https://asset.example.com/levels-lock/mystery.png',
    ],
    calledFrom: [],
    componentIds: ['components/atoms/level/level.tsx#Level'],
  },
  {
    id: 'booster-artwork',
    symbol: 'boosterArtworkUri',
    file: 'utils/wallet/booster-artwork.ts',
    line: 38,
    keys: 'code',
    urls: ['https://asset.example.com/boosters/booster-1.png'],
    calledFrom: ['app/(app)/admin/entitlements/boosters.tsx'],
    componentIds: ['components/atoms/booster-artwork/booster-artwork.tsx#BoosterArtwork'],
  },
]

const build = () =>
  buildAssetCatalog({
    snapshot: SNAPSHOT,
    builders: BUILDERS,
    shownBy: new Map([
      ['levels/lvl-1.png', ['atoms-level--default', 'organisms-badge--one']],
      ['boosters/booster-1.png', ['atoms-booster--one']],
    ]),
  })

test('is one entry per bucket object and per address the code builds that the bucket lacks, in folder then natural key order', () => {
  assert.deepEqual(
    build().assets.map((a) => [a.key, a.status]),
    [
      ['boosters/booster-1.png', 'referenced'],
      ['boosters/booster-1-small.png', 'unused'],
      ['coin/coin.png', 'unused'],
      ['levels/lvl-1.png', 'referenced'],
      ['levels/lvl-2.png', 'referenced'],
      ['levels/lvl-10.png', 'referenced'],
      ['levels-lock/mystery.png', 'missing'],
    ],
  )
})

test('describes an asset in the bucket with its object, what builds it and what shows it', () => {
  assert.deepEqual(
    build().assets.find((a) => a.key === 'levels/lvl-1.png'),
    {
      key: 'levels/lvl-1.png',
      url: 'https://asset.example.com/levels/lvl-1.png',
      folder: 'levels',
      name: 'lvl-1',
      variant: 'full',
      pair: null,
      inBucket: true,
      object: { size: 400, lastModified: '2025-07-04T18:57:23.000Z', etag: 'etag-400', width: 512, height: 512 },
      status: 'referenced',
      builtBy: ['level-atom'],
      componentIds: ['components/atoms/level/level.tsx#Level'],
      storyIds: ['atoms-level--default', 'organisms-badge--one'],
    },
  )
})

test('pairs a -small file with its full-size twin, both ways', () => {
  assert.deepEqual(
    build()
      .assets.filter((a) => a.folder === 'boosters')
      .map((a) => [a.key, a.variant, a.pair, a.name]),
    [
      ['boosters/booster-1.png', 'full', 'boosters/booster-1-small.png', 'booster-1'],
      ['boosters/booster-1-small.png', 'small', 'boosters/booster-1.png', 'booster-1'],
    ],
  )
})

test('flags an address the code can build that the bucket does not have, with no object', () => {
  assert.deepEqual(
    build().assets.find((a) => a.key === 'levels-lock/mystery.png'),
    {
      key: 'levels-lock/mystery.png',
      url: 'https://asset.example.com/levels-lock/mystery.png',
      folder: 'levels-lock',
      name: 'mystery',
      variant: 'full',
      pair: null,
      inBucket: false,
      object: null,
      status: 'missing',
      builtBy: ['level-atom'],
      componentIds: ['components/atoms/level/level.tsx#Level'],
      storyIds: [],
    },
  )
})

test('ignores an address off the asset CDN host', () => {
  const catalog = buildAssetCatalog({
    snapshot: SNAPSHOT,
    builders: [{ ...BUILDERS[1], urls: ['https://asset.example.com.evil.test/boosters/booster-1.png', 'https://cdn.example.com/boosters/booster-1.png'] }],
    shownBy: new Map(),
  })
  assert.deepEqual(
    catalog.assets.map((a) => [a.key, a.status, a.builtBy]),
    [
      ['boosters/booster-1.png', 'unused', []],
      ['boosters/booster-1-small.png', 'unused', []],
      ['coin/coin.png', 'unused', []],
      ['levels/lvl-1.png', 'unused', []],
      ['levels/lvl-2.png', 'unused', []],
      ['levels/lvl-10.png', 'unused', []],
    ],
  )
})

test('flags a bucket file nothing builds as unused, and still lists the stories that show it', () => {
  const catalog = buildAssetCatalog({ snapshot: SNAPSHOT, builders: BUILDERS, shownBy: new Map([['coin/coin.png', ['atoms-coin--a']]]) })
  const coin = catalog.assets.find((a) => a.key === 'coin/coin.png')
  // The original matched these fields only (toMatchObject).
  assert.deepEqual({ status: coin.status, builtBy: coin.builtBy, componentIds: coin.componentIds, storyIds: coin.storyIds }, { status: 'unused', builtBy: [], componentIds: [], storyIds: ['atoms-coin--a'] })
})

test('summarises totals and per-folder counts, and carries the bucket and the builders', () => {
  const catalog = build()
  assert.deepEqual(catalog.summary, {
    total: 7,
    inBucket: 6,
    referenced: 4,
    unused: 2,
    missing: 1,
    byFolder: {
      boosters: { total: 2, unused: 1, missing: 0 },
      coin: { total: 1, unused: 1, missing: 0 },
      levels: { total: 3, unused: 0, missing: 0 },
      'levels-lock': { total: 1, unused: 0, missing: 1 },
    },
  })
  assert.deepEqual(catalog.bucket, { name: 'asset-bucket', region: 'eu-west-1', host: 'asset.example.com', listedAt: '2026-12-02T07:56:22.020Z' })
  assert.deepEqual(catalog.builders, [
    {
      id: 'level-atom',
      symbol: 'getImageUri',
      file: 'components/atoms/level/level.tsx',
      line: 22,
      keys: 'code',
      calledFrom: [],
      componentIds: ['components/atoms/level/level.tsx#Level'],
    },
    {
      id: 'booster-artwork',
      symbol: 'boosterArtworkUri',
      file: 'utils/wallet/booster-artwork.ts',
      line: 38,
      keys: 'code',
      calledFrom: ['app/(app)/admin/entitlements/boosters.tsx'],
      componentIds: ['components/atoms/booster-artwork/booster-artwork.tsx#BoosterArtwork'],
    },
  ])
})
