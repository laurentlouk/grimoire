// grimoire · tests for finding the pinned simulator and emulator
//   Run:  node tools/sigma/tests/rn-discover.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const { findBootedSimulator, findEmulatorForAvd } = sigma

const SIMCTL = JSON.stringify({
  devices: {
    'com.apple.CoreSimulator.SimRuntime.iOS-27-2': [
      { name: 'iPhone Duo', udid: '6935DAF4', state: 'Booted' },
      { name: 'iPhone 18 Pro', udid: '599CF7D8', state: 'Booted' },
      { name: 'iPhone 18 Pro Max', udid: 'AAAA1111', state: 'Booted' },
      { name: 'iPhone 17', udid: 'BBBB2222', state: 'Shutdown' },
    ],
  },
})

describe('findBootedSimulator', () => {
  it('returns the udid of the booted simulator with that exact name', () => {
    assert.equal(findBootedSimulator(SIMCTL, 'iPhone 18 Pro'), '599CF7D8')
  })

  it('refuses a simulator that is not booted', () => {
    assert.throws(() => findBootedSimulator(SIMCTL, 'iPhone 17'), { message: "No booted simulator named 'iPhone 17', nor with that UDID" })
  })

  it('takes a UDID as well as a name: the one booted simulator with that UDID, whatever it is called', () => {
    assert.equal(findBootedSimulator(SIMCTL, 'AAAA1111'), 'AAAA1111')
    assert.throws(() => findBootedSimulator(SIMCTL, 'BBBB2222'), { message: "No booted simulator named 'BBBB2222', nor with that UDID" })
  })
})

describe('findEmulatorForAvd', () => {
  const ADB_DEVICES =
    'List of devices attached\nR58M123\tdevice\nemulator-5558\toffline\nemulator-5556\tdevice\nemulator-5554\tdevice\n\n'
  /** What `adb -s <serial> emu avd name` prints for each running emulator. */
  const avdNameOf = async (serial) =>
    ({
      'emulator-5558': 'example_api36\nOK\n',
      'emulator-5556': 'Pixel_9_API_35\r\nOK\r\n',
      'emulator-5554': 'example_api36\r\nOK\r\n',
    })[serial] ?? ''

  it('returns the online emulator running that AVD, passing over an online emulator running another one and an offline one', async () => {
    const asked = []
    const serial = await findEmulatorForAvd(
      ADB_DEVICES,
      'example_api36',
      async (s) => {
        asked.push(s)
        return avdNameOf(s)
      },
    )

    assert.deepEqual([serial, asked], [
      'emulator-5554',
      ['emulator-5556', 'emulator-5554'],
    ])
  })

  it('refuses, naming the AVDs it found, when no online emulator runs that AVD', async () => {
    await assert.rejects(findEmulatorForAvd(
        'List of devices attached\nemulator-5556\tdevice\n\n',
        'example_api36',
        avdNameOf,
      ), { message: "No online Android emulator runs AVD 'example_api36' (found: emulator-5556 = Pixel_9_API_35)" })
  })

  it('refuses when no emulator is online', async () => {
    await assert.rejects(findEmulatorForAvd(
        'List of devices attached\n\n',
        'example_api36',
        avdNameOf,
      ), { message: "No online Android emulator runs AVD 'example_api36' (found: none)" })
  })
})
