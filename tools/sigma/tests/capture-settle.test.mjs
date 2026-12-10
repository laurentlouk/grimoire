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

describe('settle on a slow device: by the screenshots taken, not by the clock alone', () => {
  /** A device whose every screenshot takes `shotMs`: settle with the capture config's 150 ms, 10 s and 3 identical. */
  const slow = (tags, shotMs) => {
    let t = 0
    const shots = [...tags]
    return settle({
      screenshot: async () => {
        t += shotMs
        return png(shots.shift() ?? 'end')
      },
      sleep: async (ms) => {
        t += ms
      },
      now: () => t,
      intervalMs: 150,
      timeoutMs: 10000,
      identical: 3,
    })
  }

  it('settles a still screen whose screenshots take 6 s each: three are taken, though the 10 s pass after two', async () => {
    assert.deepEqual(await slow(['A', 'A', 'A'], 6000), { png: png('A'), hash: imageHash(png('A')), screenshots: 3 })
  })

  it('settles a screen that changes once, then holds, on the same slow device', async () => {
    assert.equal((await slow(['A', 'B', 'B', 'B'], 6000)).screenshots, 4)
  })

  it('still fails a screen that keeps changing, once 5 screenshots (3 identical, and 2 more) were taken past the timeout', async () => {
    // 6 s a screenshot, 150 ms between: the fifth ends at 5 × 6000 + 4 × 150 ms.
    await assert.rejects(slow(['1', '2', '3', '4', '5', '6', '7'], 6000), { message: 'did not settle: 5 screenshots in 30600 ms without 3 identical in a row' })
  })

  it('stops at 6 times the timeout, however few screenshots: a device that slow is not waited for', async () => {
    // 25 s a screenshot: the third ends at 75 300 ms, past 60 000.
    await assert.rejects(slow(['1', '2', '3', '4'], 25000), { message: 'did not settle: 3 screenshots in 75300 ms without 3 identical in a row' })
  })

  it('fails a fast device on the clock as before: many screenshots, none 3 identical in a row', async () => {
    const changing = Array.from({ length: 100 }, (_, at) => `f${at}`)
    // No time to screenshot: one every 150 ms, the 67th at 9900 ms, the 68th at 10 050 ms.
    await assert.rejects(slow(changing, 0), { message: 'did not settle: 68 screenshots in 10050 ms without 3 identical in a row' })
  })
})
