// grimoire · tests for screenshots of the simulator and the emulator
//   Run:  node tools/sigma/tests/rn-devices.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const { createAndroidDevice, createIosDevice } = sigma

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47])

describe('createIosDevice', () => {
  it('screenshots the simulator through simctl', async () => {
    const commands = []
    const device = createIosDevice(
      { udid: '599CF7D8', label: 'iPhone 18 Pro' },
      async (cmd, args) => {
        commands.push([cmd, ...args])
        return Buffer.alloc(0)
      },
      () => ({ path: '/scratch/shot.png', take: async () => PNG }),
    )

    assert.equal(device.platform, 'ios')
    assert.equal(device.label, 'iPhone 18 Pro')
    assert.deepEqual(await device.screenshot(), PNG)
    assert.deepEqual(commands, [
      [
        'xcrun',
        'simctl',
        'io',
        '599CF7D8',
        'screenshot',
        '--type=png',
        '/scratch/shot.png',
      ],
    ])
  })
})

describe('createAndroidDevice', () => {
  it('screenshots the emulator through adb exec-out', async () => {
    const commands = []
    const device = createAndroidDevice(
      { serial: 'emulator-5554', label: 'example_api36' },
      async (cmd, args) => {
        commands.push([cmd, ...args])
        return PNG
      },
    )

    assert.equal(device.platform, 'android')
    assert.equal(device.label, 'example_api36')
    assert.deepEqual(await device.screenshot(), PNG)
    assert.deepEqual(commands, [
      ['adb', '-s', 'emulator-5554', 'exec-out', 'screencap', '-p'],
    ])
  })
})
