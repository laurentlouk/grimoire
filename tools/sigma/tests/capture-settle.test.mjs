// grimoire · tests for settling a screen: identical screenshots in a row
//   Run:  node tools/sigma/tests/capture-settle.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const { SettleTimeoutError, imageHash, settle } = sigma

const png = (tag) => Buffer.from(`png:${tag}`)

const run = (tags, timeoutMs = 5000) => {
  let t = 0
  const shots = [...tags]
  return settle({
    screenshot: async () => png(shots.shift() ?? 'end'),
    sleep: async (ms) => {
      t += ms
    },
    now: () => t,
    intervalMs: 1000,
    timeoutMs,
    identical: 3,
  })
}

describe('imageHash', () => {
  it('names bytes by their content', () => {
    assert.equal(imageHash(Buffer.from('abc')), 'ba7816bf8f01cfea')
    assert.notEqual(imageHash(Buffer.from('abd')), imageHash(Buffer.from('abc')))
  })
})

describe('settle', () => {
  it('returns the screenshot once three in a row are identical', async () => {
    const result = await run(['A', 'B', 'B', 'C', 'C', 'C', 'D'], 60000)

    assert.deepEqual(result, {
      png: png('C'),
      hash: imageHash(png('C')),
      screenshots: 6,
    })
  })

  it('takes three screenshots for a story that is already still', async () => {
    assert.equal((await run(['A', 'A', 'A'])).screenshots, 3)
  })

  it('fails with a named timeout when the screen never stops changing', async () => {
    await assert.rejects(run(['1', '2', '3', '4', '5', '6', '7'], 5000), new SettleTimeoutError(6, 5000, 3))
    await assert.rejects(run(['1', '2', '3', '4', '5', '6', '7'], 5000), { message: 'did not settle: 6 screenshots in 5000 ms without 3 identical in a row' })
  })
})
