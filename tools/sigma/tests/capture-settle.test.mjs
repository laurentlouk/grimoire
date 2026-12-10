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
  /**
   * A clock of its own: each wait is due at a time, and once everything settle runs is waiting, the
   * earliest comes due. So a screenshot and the time left for it race as they would on a device.
   */
  const virtualClock = () => {
    let t = 0
    let due = []
    const tick = () => {
      if (due.length === 0) return
      const next = due.reduce((first, entry) => (entry.at < first.at ? entry : first))
      due = due.filter((entry) => entry !== next)
      t = next.at
      next.resolve()
    }
    const after = (ms) => {
      const entry = { at: t + ms }
      const done = new Promise((resolve) => {
        entry.resolve = resolve
      })
      due.push(entry)
      setImmediate(tick)
      return { done, cancel: () => (due = due.filter((other) => other !== entry)) }
    }
    return { now: () => t, after, pending: () => due.length }
  }

  /**
   * A device whose every screenshot takes `shotMs`, those from `hangsFrom` on never returning, or
   * failing `rejectsAfterMs` later when given: settle with the capture config's 150 ms, 10 s and 3
   * identical. `probe` gets each wait settle set for a screenshot (`timers`), the signal each call
   * was given (`signals`), and how many waits the clock still holds (`pending`).
   */
  const slow = (tags, shotMs, { hangsFrom = Infinity, rejectsAfterMs = null, probe = {} } = {}) => {
    const clock = virtualClock()
    const shots = [...tags]
    let taken = 0
    probe.timers = []
    probe.signals = []
    probe.pending = clock.pending
    return settle({
      screenshot: async (signal) => {
        taken += 1
        probe.signals.push(signal)
        if (taken >= hangsFrom) {
          if (rejectsAfterMs === null) return new Promise(() => {})
          await clock.after(rejectsAfterMs).done
          throw new Error('the device went away')
        }
        await clock.after(shotMs).done
        return png(shots.shift() ?? 'end')
      },
      sleep: (ms) => clock.after(ms).done,
      now: clock.now,
      timer: (ms) => {
        probe.timers.push(ms)
        return clock.after(ms)
      },
      intervalMs: 150,
      timeoutMs: 10000,
      identical: 3,
    })
  }

  it('settles a still screen whose screenshots take 6 s each: three are taken, though the 10 s pass after two', async () => {
    const probe = {}
    assert.deepEqual(await slow(['A', 'A', 'A'], 6000, { probe }), { png: png('A'), hash: imageHash(png('A')), screenshots: 3 })
    // Each wait set for a screenshot that returned in time was cancelled: the clock holds none.
    assert.equal(probe.pending(), 0)
    assert.deepEqual(probe.signals.map((signal) => signal.aborted), [false, false, false])
  })

  it('settles a screen that changes once, then holds, on the same slow device', async () => {
    assert.equal((await slow(['A', 'B', 'B', 'B'], 6000)).screenshots, 4)
  })

  it('still fails a screen that keeps changing, once 5 screenshots (3 identical, and 2 more) were taken past the timeout', async () => {
    // 6 s a screenshot, 150 ms between: the fifth ends at 5 × 6000 + 4 × 150 ms.
    await assert.rejects(slow(['1', '2', '3', '4', '5', '6', '7'], 6000), { message: 'did not settle: 5 screenshots in 30600 ms without 3 identical in a row' })
  })

  it('stops at 6 times the timeout, however few screenshots, a screenshot still running included: a device that slow is not waited for', async () => {
    // 25 s a screenshot: the third, begun at 50 300 ms, would end at 75 300; it is cut at 60 000.
    await assert.rejects(slow(['1', '2', '3', '4'], 25000), { message: 'did not settle: 2 screenshots in 60000 ms without 3 identical in a row' })
  })

  it('fails at 6 times the timeout when a screenshot call never returns, with the same message: the call is left behind, told to stop', async () => {
    const probe = {}
    // 1 s a screenshot; the third never returns. Each is given what is left of the 60 s.
    await assert.rejects(slow(['1', '2'], 1000, { hangsFrom: 3, probe }), { message: 'did not settle: 2 screenshots in 60000 ms without 3 identical in a row' })
    assert.deepEqual(probe.timers, [60000, 58850, 57700])
    assert.deepEqual(probe.signals.map((signal) => signal.aborted), [false, false, true])
  })

  it('fails the same way when a screenshot that hung fails after the limit: its late failure is no unhandled rejection', async () => {
    const unhandled = []
    const onUnhandled = (reason) => unhandled.push(reason)
    process.on('unhandledRejection', onUnhandled)
    try {
      const probe = {}
      // The third hangs, then fails 70 s later, long after settle gave up on it at 60 s.
      await assert.rejects(slow(['1', '2'], 1000, { hangsFrom: 3, rejectsAfterMs: 70000, probe }), { message: 'did not settle: 2 screenshots in 60000 ms without 3 identical in a row' })
      while (probe.pending() > 0) await new Promise((resolve) => setImmediate(resolve))
      for (let turn = 0; turn < 3; turn++) await new Promise((resolve) => setImmediate(resolve))
      assert.deepEqual(unhandled, [])
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  it('fails a fast device on the clock as before: many screenshots, none 3 identical in a row', async () => {
    const changing = Array.from({ length: 100 }, (_, at) => `f${at}`)
    // No time to screenshot: one every 150 ms, the 67th at 9900 ms, the 68th at 10 050 ms.
    await assert.rejects(slow(changing, 0), { message: 'did not settle: 68 screenshots in 10050 ms without 3 identical in a row' })
  })
})
