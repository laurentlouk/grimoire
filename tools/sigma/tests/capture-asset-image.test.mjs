// grimoire · tests for an asset image that did not load, as the app reports it over the channel.
// (Loading the images is the app's: tools/sigma/app/asset-images.ts, tested under the app's Jest.)
//   Run:  node tools/sigma/tests/capture-asset-image.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const { AssetImageError, parseAssetImageError } = sigma

describe('AssetImageError', () => {
  it('names the address and the reason, as the app writes it', () => {
    const error = new AssetImageError('https://asset.example.com/a.png', 'HTTP 404')
    assert.deepEqual(
      { name: error.name, message: error.message, uri: error.uri, reason: error.reason },
      { name: 'AssetImageError', message: 'asset image did not load: https://asset.example.com/a.png (HTTP 404)', uri: 'https://asset.example.com/a.png', reason: 'HTTP 404' },
    )
  })
})

describe('parseAssetImageError', () => {
  it('recovers the error from the text the app sends over the channel', () => {
    const sent = new AssetImageError('https://asset.example.com/a.png', 'HTTP 404').message
    assert.deepEqual(parseAssetImageError(`App could not collect the tree: ${sent}`), new AssetImageError('https://asset.example.com/a.png', 'HTTP 404'))
  })

  it('keeps a reason that holds parentheses whole', () => {
    const parsed = parseAssetImageError('asset image did not load: https://asset.example.com/slow.png (not loaded after 6000 ms (timeout))')
    assert.deepEqual({ uri: parsed?.uri, reason: parsed?.reason }, { uri: 'https://asset.example.com/slow.png', reason: 'not loaded after 6000 ms (timeout)' })
  })

  it('is null for any other message', () => {
    assert.equal(parseAssetImageError('boom'), null)
  })
})
