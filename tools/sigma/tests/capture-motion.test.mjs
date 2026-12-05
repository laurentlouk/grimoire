// grimoire · tests for what a story says about its motion
//   Run:  node tools/sigma/tests/capture-motion.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const { parseMotion } = sigma

describe('parseMotion', () => {
  it('is no motion when the story declares none', () => {
    assert.deepEqual(parseMotion(undefined), { ok: true, motion: null })
  })

  it('reads a duration, with the mount trigger by default', () => {
    assert.deepEqual(parseMotion({ duration: 3.5 }), {
      ok: true,
      motion: { duration: 3.5, trigger: 'mount' },
    })
  })

  it('reads an explicit mount trigger', () => {
    assert.deepEqual(parseMotion({ duration: 8, trigger: 'mount' }), {
      ok: true,
      motion: { duration: 8, trigger: 'mount' },
    })
  })

  for (const [_label, raw, error] of [
    ['a bare flag', true, 'designCanvas.motion must be { duration, trigger? }, got true'],
    ['null', null, 'designCanvas.motion must be { duration, trigger? }, got null'],
    [
      'a missing duration',
      {},
      'designCanvas.motion.duration must be a number of seconds, got undefined',
    ],
    [
      'a duration in text',
      { duration: '3' },
      'designCanvas.motion.duration must be a number of seconds, got "3"',
    ],
    [
      'a zero duration',
      { duration: 0 },
      'designCanvas.motion.duration must be above 0 and at most 8 seconds, got 0',
    ],
    [
      'a duration over the cap',
      { duration: 8.5 },
      'designCanvas.motion.duration must be above 0 and at most 8 seconds, got 8.5',
    ],
    [
      'an infinite duration',
      { duration: Infinity },
      'designCanvas.motion.duration must be above 0 and at most 8 seconds, got Infinity',
    ],
    [
      'an unknown trigger',
      { duration: 2, trigger: 'press' },
      'designCanvas.motion.trigger must be "mount", got "press"',
    ],
    [
      'an unknown key',
      { duration: 2, durration: 3 },
      'designCanvas.motion has an unknown key "durration" (known: duration, trigger)',
    ],
  ]) {
    it(`fails ${_label}`, () => {
      assert.deepEqual(parseMotion(raw), { ok: false, error })
    })
  }
})
