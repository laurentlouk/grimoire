// grimoire · tests for recording the clip of an animated story
//   Run:  node tools/sigma/tests/capture-clip.test.mjs
import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { sigma } from './support.mjs'

const { createClipRecording } = sigma

const log = []

const rawFile = {
  path: '/scratch/raw.mov',
  take: async () => Buffer.from(''),
}

const MP4 = Buffer.from('an h264 clip')
const TRANSCODED = {
  mp4: MP4,
  duration: 3,
  width: 602,
  height: 1310,
}

const setup = (
  options

    = {},
) => {
  const recorder = {
    start: async (seconds) => {
      log.push(`start ${seconds}`)
      return {
        stop: async () => {
          log.push('stop')
          if (options.stopFails) throw new Error('recorder died')
          return rawFile
        },
      }
    },
  }
  return createClipRecording({
    recorder,
    trees: {
      motion: async (storyId, on) => {
        log.push(`motion ${storyId} ${on ? 'on' : 'off'}`)
        if (options.motionFails === (on ? 'on' : 'off')) {
          throw new Error(`app did not answer motion ${on ? 'on' : 'off'}`)
        }
      },
    },
    transcode: async (raw, motion) => {
      log.push(`transcode ${raw.path} ${motion.duration}`)
      if (options.transcodeFails) throw new Error('ffmpeg exited 1')
      return TRANSCODED
    },
    store: {
      writeClip: (hash, mp4) => {
        log.push(`write ${hash} ${mp4.length}`)
      },
    },
    sleep: async (ms) => {
      log.push(`sleep ${ms}`)
    },
  })
}

beforeEach(() => {
  log.length = 0
})

const MOTION = { duration: 3, trigger: 'mount' }

describe('createClipRecording', () => {
  it('starts recording before the story is mounted again, records for its duration, then puts reduced motion back', async () => {
    const info = await setup().record('organisms-x--y', MOTION)

    assert.deepEqual(log, [
      'start 4.5',
      'motion organisms-x--y on',
      'sleep 3300',
      'stop',
      'motion organisms-x--y off',
      'transcode /scratch/raw.mov 3',
      `write ${createHash('sha256').update(MP4).digest('hex').slice(0, 16)} ${MP4.length}`,
    ])
    assert.deepEqual(info, {
      hash: createHash('sha256').update(MP4).digest('hex').slice(0, 16),
      duration: 3,
      width: 602,
      height: 1310,
      bytes: MP4.length,
    })
  })

  it('stops the recording and puts reduced motion back when the app does not answer, then fails with that error', async () => {
    await assert.rejects(setup({ motionFails: 'on' }).record('organisms-x--y', MOTION), { message: 'app did not answer motion on' })

    assert.deepEqual(log, [
      'start 4.5',
      'motion organisms-x--y on',
      'stop',
      'motion organisms-x--y off',
    ])
  })

  it('still tells the app to put reduced motion back when the recorder dies', async () => {
    await assert.rejects(setup({ stopFails: true }).record('organisms-x--y', MOTION), { message: 'recorder died' })

    assert.deepEqual(log.slice(-2), ['stop', 'motion organisms-x--y off'])
  })

  it('fails when reduced motion cannot be put back, keeping nothing', async () => {
    await assert.rejects(setup({ motionFails: 'off' }).record('organisms-x--y', MOTION), { message: 'app did not answer motion off' })

    assert.equal(log.some((line) => line.startsWith('write')), false)
  })

  it('writes nothing when the video cannot be encoded', async () => {
    await assert.rejects(setup({ transcodeFails: true }).record('organisms-x--y', MOTION), { message: 'ffmpeg exited 1' })

    assert.equal(log.some((line) => line.startsWith('write')), false)
  })
})
