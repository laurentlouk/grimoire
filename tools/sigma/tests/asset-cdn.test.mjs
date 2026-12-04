// grimoire · tests for addresses on a project's asset CDN: which ones are on its host, and their object keys.
//   Run:  node tools/sigma/tests/asset-cdn.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const HOST = 'asset.example.com'

for (const uri of ['https://asset.example.com/levels/lvl-1.png', 'https://ASSET.example.com/levels/lvl-1.png', 'https://asset.example.com/levels/lvl-1.png?v=2', 'https://asset.example.com']) {
  test(`isAssetCdnUri allows ${uri}`, () => {
    assert.equal(sigma.isAssetCdnUri(uri, HOST), true)
  })
}

for (const uri of [
  'http://asset.example.com/levels/lvl-1.png',
  'https://cdn.example.com/orbits/a.jpg',
  'https://asset.example.com.evil.example/levels/lvl-1.png',
  'https://asset.example.com@evil.example/levels/lvl-1.png',
  'https://evil.example/https://asset.example.com/levels/lvl-1.png',
  'https://xasset.example.com/levels/lvl-1.png',
  'https://asset.example.com:8443/levels/lvl-1.png',
  'https://assetxexample.com/levels/lvl-1.png',
  'file:///asset.example.com/a.png',
  '',
]) {
  test(`isAssetCdnUri does not allow ${JSON.stringify(uri)}`, () => {
    assert.equal(sigma.isAssetCdnUri(uri, HOST), false)
  })
}

test('isAssetCdnUri is on the host the project gives, not another', () => {
  assert.deepEqual(
    [sigma.isAssetCdnUri('https://static.acme.test/a.png', 'static.acme.test'), sigma.isAssetCdnUri('https://asset.example.com/a.png', 'static.acme.test')],
    [true, false],
  )
})

test('assetKeyOf is the object key in the bucket, without query or hash', () => {
  assert.equal(sigma.assetKeyOf('https://asset.example.com/levels-lock/lvl-10-small.png?v=3#x', HOST), 'levels-lock/lvl-10-small.png')
})

test('assetKeyOf is null for an address that is not on the asset CDN', () => {
  assert.equal(sigma.assetKeyOf('https://cdn.example.com/levels/lvl-1.png', HOST), null)
})
