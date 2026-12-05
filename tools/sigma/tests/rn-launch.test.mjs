// grimoire · tests for the commands that (re)start the dev client on Metro
//   Run:  node tools/sigma/tests/rn-launch.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const { launchCommands } = sigma

const APP = { bundleId: 'com.example.app', scheme: 'example' }

describe('launchCommands', () => {
  it('relaunches the iOS app on the Metro server with the dev menu out of the way', () => {
    assert.deepEqual(launchCommands({ platform: 'ios', udid: '599CF7D8' }, 8091, APP), [
      ['xcrun', 'simctl', 'terminate', '599CF7D8', 'com.example.app'],
      [
        'xcrun',
        'simctl',
        'openurl',
        '599CF7D8',
        'example://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8091&__expo_disable_onboarding=1&__expo_disable_fab=1&__expo_disable_auto_launch=1',
      ],
    ])
  })

  it('reaches the host through 10.0.2.2 on Android and quotes the URL for the device shell', () => {
    assert.deepEqual(launchCommands({ platform: 'android', serial: 'emulator-5554' }, 8091, APP), [
      ['adb', '-s', 'emulator-5554', 'shell', 'am', 'force-stop', 'com.example.app'],
      [
        'adb',
        '-s',
        'emulator-5554',
        'shell',
        'am',
        'start',
        '-a',
        'android.intent.action.VIEW',
        '-d',
        "'example://expo-development-client/?url=http%3A%2F%2F10.0.2.2%3A8091&__expo_disable_onboarding=1&__expo_disable_fab=1&__expo_disable_auto_launch=1'",
        'com.example.app',
      ],
    ])
  })

  it("uses the project's bundle id and scheme, not another", () => {
    assert.deepEqual(launchCommands({ platform: 'ios', udid: 'U' }, 9000, { bundleId: 'org.acme.board', scheme: 'acme-dev' }), [
      ['xcrun', 'simctl', 'terminate', 'U', 'org.acme.board'],
      [
        'xcrun',
        'simctl',
        'openurl',
        'U',
        'acme-dev://expo-development-client/?url=http%3A%2F%2Flocalhost%3A9000&__expo_disable_onboarding=1&__expo_disable_fab=1&__expo_disable_auto_launch=1',
      ],
    ])
  })
})

describe('deepLinkCommand: a route opened in the running app', () => {
  it('opens <scheme>://<path> on the simulator, and on the emulator with the URL quoted for its shell', () => {
    assert.deepEqual(
      [
        sigma.deepLinkCommand({ platform: 'ios', udid: 'U' }, APP, '/auth/login'),
        sigma.deepLinkCommand({ platform: 'android', serial: 'emulator-5554' }, APP, '/chat/o%201'),
        sigma.deepLinkCommand({ platform: 'ios', udid: 'U' }, APP, '/'),
      ],
      [
        ['xcrun', 'simctl', 'openurl', 'U', 'example://auth/login'],
        ['adb', '-s', 'emulator-5554', 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', "'example://chat/o%201'", 'com.example.app'],
        ['xcrun', 'simctl', 'openurl', 'U', 'example://'],
      ],
    )
  })
})

describe('reverseCommands: the host ports an emulator reaches as its own', () => {
  it('maps each port through adb reverse on Android; the simulator shares the host and needs none', () => {
    assert.deepEqual(sigma.reverseCommands({ platform: 'android', serial: 'emulator-5554' }, [47000, 47001]), [
      ['adb', '-s', 'emulator-5554', 'reverse', 'tcp:47000', 'tcp:47000'],
      ['adb', '-s', 'emulator-5554', 'reverse', 'tcp:47001', 'tcp:47001'],
    ])
    assert.deepEqual(sigma.reverseCommands({ platform: 'ios', udid: 'U' }, [47000]), [])
  })
})
