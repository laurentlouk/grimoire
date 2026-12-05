// grimoire · tests for recording the simulator's and the emulator's screen
//   Run:  node tools/sigma/tests/rn-record.test.mjs
import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const { createAndroidRecorder, createIosRecorder } = sigma

/** What the fakes did, in order. */
const log = []

const fakeProcess = (name) => {
  let finish = () => undefined
  const exited = new Promise ((resolve) => {
    finish = () => {
      log.push(`${name}: exited`)
      resolve()
    }
  })
  return {
    ready: Promise.resolve().then(() => {
      log.push(`${name}: ready`)
    }),
    exited,
    interrupt: () => {
      log.push(`${name}: SIGINT`)
      finish()
    },
    finish,
  }
}

const scratch = (name) => ({
  path: `/scratch/${name}`,
  take: async () => {
    log.push(`take /scratch/${name}`)
    return Buffer.from(`bytes of ${name}`)
  },
})

beforeEach(() => {
  log.length = 0
})

describe('createIosRecorder', () => {
  it('records with simctl once it says it has started, and stops it with SIGINT', async () => {
    const proc = fakeProcess('simctl')
    const spawn = (cmd, args, readyPattern) => {
      log.push(`spawn ${[cmd, ...args].join(' ')} ~ ${String(readyPattern)}`)
      return proc
    }
    const recorder = createIosRecorder({ udid: '599CF7D8' }, spawn, scratch)

    const recording = await recorder.start(3)
    log.push('started')
    const raw = await recording.stop()

    assert.deepEqual(log, [
      'spawn xcrun simctl io 599CF7D8 recordVideo --codec=h264 --force /scratch/clip.mov ~ /Recording started/i',
      'simctl: ready',
      'started',
      'simctl: SIGINT',
      'simctl: exited',
    ])
    assert.equal(raw.path, '/scratch/clip.mov')
  })
})

describe('createAndroidRecorder', () => {
  it('records with screenrecord for the time limit rounded up with the system animation scales on, then puts them back to 0, pulls the file and removes it from the device', async () => {
    let proc = null
    const spawn = (cmd, args) => {
      log.push(`spawn ${[cmd, ...args].join(' ')}`)
      proc = fakeProcess('screenrecord')
      return proc
    }
    const run = async (cmd, args) => {
      log.push(`run ${[cmd, ...args].join(' ')}`)
      return Buffer.from('')
    }
    const sleep = async (ms) => {
      log.push(`sleep ${ms}`)
    }
    const recorder = createAndroidRecorder(
      { serial: 'emulator-5554' },
      spawn,
      run,
      sleep,
      scratch,
    )

    const recording = await recorder.start(3.2)
    log.push('started')
    // The recorder ends itself at its time limit.
    setTimeout(() => proc?.finish(), 5)
    const raw = await recording.stop()

    assert.deepEqual(log, [
      'run adb -s emulator-5554 shell settings put global window_animation_scale 1',
      'run adb -s emulator-5554 shell settings put global transition_animation_scale 1',
      'run adb -s emulator-5554 shell settings put global animator_duration_scale 1',
      'spawn adb -s emulator-5554 shell screenrecord --time-limit 4 /sdcard/sigma-clip.mp4',
      'screenrecord: ready',
      'sleep 400',
      'started',
      'screenrecord: exited',
      'run adb -s emulator-5554 shell settings put global window_animation_scale 0',
      'run adb -s emulator-5554 shell settings put global transition_animation_scale 0',
      'run adb -s emulator-5554 shell settings put global animator_duration_scale 0',
      'run adb -s emulator-5554 pull /sdcard/sigma-clip.mp4 /scratch/clip.mp4',
      'run adb -s emulator-5554 shell rm /sdcard/sigma-clip.mp4',
    ])
    assert.equal(raw.path, '/scratch/clip.mp4')
  })
})
