// grimoire · tests for pinning the simulator's and the emulator's status bar and animations
//   Run:  node tools/sigma/tests/rn-prepare-device.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const { prepareAndroid, prepareIos } = sigma

const recorder = (answers = {}) => {
  const commands = []
  const run = async (cmd, args) => {
    commands.push([cmd, ...args])
    return Buffer.from(answers[args.join(' ')] ?? '')
  }
  return { commands, run }
}

describe('prepareIos', () => {
  it('pins the status bar after the simulator has booted, and clears it on restore', async () => {
    const { commands, run } = recorder()

    const restore = await prepareIos('599CF7D8', run)

    assert.deepEqual(commands, [
      ['xcrun', 'simctl', 'bootstatus', '599CF7D8'],
      [
        'xcrun',
        'simctl',
        'status_bar',
        '599CF7D8',
        'override',
        '--time',
        '09:41',
        '--dataNetwork',
        'wifi',
        '--wifiMode',
        'active',
        '--wifiBars',
        '3',
        '--cellularMode',
        'active',
        '--cellularBars',
        '4',
        '--batteryState',
        'charged',
        '--batteryLevel',
        '100',
      ],
    ])

    commands.length = 0
    await restore()
    assert.deepEqual(commands, [
      ['xcrun', 'simctl', 'status_bar', '599CF7D8', 'clear'],
    ])
  })
})

describe('prepareAndroid', () => {
  const adb = (...args) => [
    'adb',
    '-s',
    'emulator-5554',
    'shell',
    ...args,
  ]
  const demo = (...args) =>
    adb(
      'am',
      'broadcast',
      '-a',
      'com.android.systemui.demo',
      '-e',
      'command',
      ...args,
    )

  it('turns on demo mode and the animation scales to 0, then restores what it found', async () => {
    const { commands, run } = recorder({
      '-s emulator-5554 shell settings get global window_animation_scale':
        '1.0\n',
      '-s emulator-5554 shell settings get global transition_animation_scale':
        '0.5\n',
      '-s emulator-5554 shell settings get global animator_duration_scale':
        'null\n',
    })

    const restore = await prepareAndroid('emulator-5554', run)

    assert.deepEqual(commands, [
      adb('settings', 'get', 'global', 'window_animation_scale'),
      adb('settings', 'get', 'global', 'transition_animation_scale'),
      adb('settings', 'get', 'global', 'animator_duration_scale'),
      adb('settings', 'put', 'global', 'window_animation_scale', '0'),
      adb('settings', 'put', 'global', 'transition_animation_scale', '0'),
      adb('settings', 'put', 'global', 'animator_duration_scale', '0'),
      adb('settings', 'put', 'global', 'sysui_demo_allowed', '1'),
      demo('enter'),
      demo('clock', '-e', 'hhmm', '0941'),
      demo('battery', '-e', 'level', '100', '-e', 'plugged', 'false'),
      demo(
        'network',
        '-e',
        'wifi',
        'show',
        '-e',
        'level',
        '4',
        '-e',
        'fully',
        'true',
      ),
      demo('network', '-e', 'mobile', 'hide'),
      demo('notifications', '-e', 'visible', 'false'),
    ])

    commands.length = 0
    await restore()
    assert.deepEqual(commands, [
      demo('exit'),
      adb('settings', 'put', 'global', 'window_animation_scale', '1.0'),
      adb('settings', 'put', 'global', 'transition_animation_scale', '0.5'),
      adb('settings', 'delete', 'global', 'animator_duration_scale'),
    ])
  })
})
