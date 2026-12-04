// grimoire · tests for `sigma build`'s catalog `assets`: the bucket snapshot joined with the builders
// the project's own module names (located in the code: line, callers, components around them) and
// the stories whose capture loaded each image.
//   Run:  node tools/sigma/tests/catalog-assets.test.mjs
// Reads tests/fixtures/app with the TypeScript compiler API: skipped without Sigma's dependencies
// (npm ci --prefix tools/sigma).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { catalogOf, FIXTURE_APP, FIXTURE_MANIFEST, NEEDS_DEPS, sigma, story } from './support.mjs'

const SNAPSHOT = {
  version: 1,
  bucket: 'asset-bucket',
  region: 'eu-west-1',
  host: 'asset.example.com',
  listedAt: '2026-12-02T00:00:00.000Z',
  objects: [
    { key: 'levels/lvl-1.png', folder: 'levels', size: 10, lastModified: '2025-07-04T18:57:23.000Z', etag: 'e', width: 512, height: 512 },
    { key: 'coin/coin.png', folder: 'coin', size: 5, lastModified: '2025-07-04T18:57:23.000Z', etag: 'f', width: 64, height: 64 },
  ],
}

/** The fixture app's builders, as a project's module names them: the keys come from the code's union type. */
const fixtureBuilders = ({ origin, unionLiterals }) => {
  const levels = unionLiterals('utils/level-art.ts', 'LevelType')
  return [
    {
      id: 'level-art',
      symbol: 'levelArtUrl',
      file: 'utils/level-art.ts',
      keys: 'code',
      urls: levels.flatMap((level) => [false, true].map((locked) => `${origin}/${locked ? 'levels-lock' : 'levels'}/${level === 'mystery' ? 'mystery' : `lvl-${level}`}.png`)),
    },
    { id: 'pill-badge', symbol: 'Pill', file: 'components/atoms/pill/pill.tsx', keys: 'backend-catalog', urls: [`${origin}/levels/lvl-1.png`, `${origin}/levels/lvl-1.png`] },
  ]
}

const shown = {
  ...FIXTURE_MANIFEST,
  stories: [
    { ...story('atoms-level--one', 'Atoms/Level', 'One', 'ios', { status: 'captured', hash: 'h1' }), assetImages: ['https://asset.example.com/levels/lvl-1.png'] },
    { ...story('atoms-level--one', 'Atoms/Level', 'One', 'android', { status: 'captured', hash: 'h2' }), assetImages: ['https://asset.example.com/levels/lvl-1.png'] },
  ],
}

test('has none without a snapshot', { skip: NEEDS_DEPS }, () => {
  assert.equal(catalogOf({ root: FIXTURE_APP, manifest: FIXTURE_MANIFEST }).assets, null)
})

test("joins the snapshot with the project's address builders and the stories that loaded each image", { skip: NEEDS_DEPS }, () => {
  const assets = catalogOf({ root: FIXTURE_APP, manifest: shown, assets: SNAPSHOT, assetBuilders: fixtureBuilders }).assets

  assert.deepEqual(
    assets.assets.map((a) => [a.key, a.status, a.builtBy, a.storyIds]),
    [
      ['coin/coin.png', 'unused', [], []],
      ['levels/lvl-1.png', 'referenced', ['level-art', 'pill-badge'], ['atoms-level--one']],
      ['levels/lvl-2.png', 'missing', ['level-art'], []],
      ['levels/mystery.png', 'missing', ['level-art'], []],
      ['levels-lock/lvl-1.png', 'missing', ['level-art'], []],
      ['levels-lock/lvl-2.png', 'missing', ['level-art'], []],
      ['levels-lock/mystery.png', 'missing', ['level-art'], []],
    ],
  )
  assert.deepEqual(assets.bucket, { name: 'asset-bucket', region: 'eu-west-1', host: 'asset.example.com', listedAt: '2026-12-02T00:00:00.000Z' })
})

test('locates each builder in the code: its line, the files that call it, the components around it', { skip: NEEDS_DEPS }, () => {
  const assets = catalogOf({ root: FIXTURE_APP, manifest: shown, assets: SNAPSHOT, assetBuilders: fixtureBuilders }).assets
  assert.deepEqual(assets.builders, [
    { id: 'level-art', symbol: 'levelArtUrl', file: 'utils/level-art.ts', line: 7, keys: 'code', calledFrom: [], componentIds: [] },
    {
      id: 'pill-badge',
      symbol: 'Pill',
      file: 'components/atoms/pill/pill.tsx',
      line: 14,
      keys: 'backend-catalog',
      calledFrom: ['app/home.tsx', 'components/molecules/toggle-tabs/toggle-tabs.tsx', 'components/organisms/feed/feed.tsx'],
      componentIds: [
        'components/atoms/pill/pill.tsx#Pill',
        'components/molecules/toggle-tabs/toggle-tabs.tsx#ToggleTabs',
        'components/organisms/feed/feed.tsx#Feed',
        'components/organisms/feed/feed.tsx#FeedItem',
      ],
    },
  ])
})

test('lists the snapshot with no builder when the project names none', { skip: NEEDS_DEPS }, () => {
  const assets = catalogOf({ root: FIXTURE_APP, manifest: shown, assets: SNAPSHOT }).assets
  assert.deepEqual(assets.builders, [])
  assert.deepEqual(
    assets.assets.map((a) => [a.key, a.status, a.storyIds]),
    [
      ['coin/coin.png', 'unused', []],
      ['levels/lvl-1.png', 'unused', ['atoms-level--one']],
    ],
  )
})

test("loads the builders from the project's module, and refuses one that exports no assetBuilders", { skip: NEEDS_DEPS }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-builders-'))
  const good = path.join(dir, 'good.mjs')
  writeFileSync(good, "export function assetBuilders({ origin }) { return [{ id: 'a', symbol: 's', file: 'f', keys: 'code', urls: [origin + '/x.png'] }] }\n")
  const loaded = await sigma.loadAssetBuilders(good)
  assert.deepEqual(loaded({ root: '/', snapshot: SNAPSHOT, origin: 'https://asset.example.com', unionLiterals: () => [] }), [
    { id: 'a', symbol: 's', file: 'f', keys: 'code', urls: ['https://asset.example.com/x.png'] },
  ])
  const bad = path.join(dir, 'bad.mjs')
  writeFileSync(bad, 'export const nothing = 1\n')
  await assert.rejects(sigma.loadAssetBuilders(bad), { message: `${bad} exports no function assetBuilders(input)` })
})
