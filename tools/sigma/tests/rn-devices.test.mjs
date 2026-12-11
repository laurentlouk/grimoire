// grimoire · tests for screenshots of the simulator and the emulator
//   Run:  node tools/sigma/tests/rn-devices.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { sigma } from './support.mjs'

const { commandRunner, createAndroidDevice, createIosDevice, removeLeftScratch, scratchFile } = sigma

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

describe('a screenshot that hangs', () => {
  it('runs simctl bounded by the limit it is given, and stops it, its scratch folder removed, when settle gives up on it', async () => {
    const runs = []
    let discarded = 0
    const device = createIosDevice(
      { udid: '599CF7D8', label: 'iPhone 18 Pro' },
      (cmd, args, options) => {
        runs.push(options)
        // simctl hangs until it is stopped, as execFile stops it: the call then fails.
        return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(new Error('killed'))))
      },
      () => ({ path: '/scratch/shot.png', take: async () => PNG, discard: () => (discarded += 1) }),
      60000,
    )
    const stop = new AbortController()
    const shot = device.screenshot(stop.signal)
    stop.abort()
    await assert.rejects(shot, { message: 'killed' })
    assert.deepEqual(runs.map((options) => [options.timeoutMs, options.signal === stop.signal]), [[60000, true]])
    assert.equal(discarded, 1)
  })

  it('runs adb bounded by the limit it is given, stopped with the signal settle gives it', async () => {
    const runs = []
    const device = createAndroidDevice({ serial: 'emulator-5554', label: 'example_api36' }, async (cmd, args, options) => {
      runs.push(options)
      return PNG
    }, 60000)
    const stop = new AbortController()
    assert.deepEqual(await device.screenshot(stop.signal), PNG)
    assert.deepEqual(runs.map((options) => [options.timeoutMs, options.signal === stop.signal]), [[60000, true]])
  })

  it('kills a command past its time limit, or once told to stop: neither is left running', async () => {
    const run = commandRunner(process.cwd())
    const hang = ['-e', 'setTimeout(() => {}, 30000)']
    const started = Date.now()
    await assert.rejects(run(process.execPath, hang, { timeoutMs: 200 }), (error) => error.killed === true)
    const stop = new AbortController()
    const stopped = run(process.execPath, hang, { signal: stop.signal })
    setTimeout(() => stop.abort(), 100)
    await assert.rejects(stopped, (error) => error.name === 'AbortError')
    assert.ok(Date.now() - started < 10000)
  })

  it('removes a scratch folder left behind when the process exits: a screenshot that ended late never took it', () => {
    const file = scratchFile()
    assert.ok(existsSync(path.dirname(file.path)))
    removeLeftScratch()
    assert.equal(existsSync(path.dirname(file.path)), false)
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

describe('a screenshot command the device fails', () => {
  const failing = (fails, commands) => async (cmd, args, options) => {
    commands.push(options?.signal?.aborted ?? false)
    if (commands.length <= fails) throw new Error(`Command failed: ${cmd} ${args.join(' ')}`)
    return PNG
  }

  it('is tried again: an emulator under load that fails one screencap does not stop the run', async () => {
    const commands = []
    const device = createAndroidDevice({ serial: 'emulator-5554', label: 'example_api36' }, failing(2, commands), 60000)
    assert.deepEqual(await device.screenshot(), PNG)
    assert.equal(commands.length, 3)
  })

  it('fails once it failed 3 times in a row, with the last failure', async () => {
    const commands = []
    const device = createAndroidDevice({ serial: 'emulator-5554', label: 'example_api36' }, failing(5, commands), 60000)
    await assert.rejects(device.screenshot(), { message: 'Command failed: adb -s emulator-5554 exec-out screencap -p' })
    assert.equal(commands.length, 3)
  })

  it('is not tried again once settle told it to stop', async () => {
    const commands = []
    const device = createAndroidDevice({ serial: 'emulator-5554', label: 'example_api36' }, failing(5, commands), 60000)
    const stop = new AbortController()
    stop.abort()
    await assert.rejects(device.screenshot(stop.signal))
    assert.equal(commands.length, 1)
  })

  it('on the simulator, each try takes a new scratch file, the failed one removed', async () => {
    const files = []
    let tries = 0
    const device = createIosDevice(
      { udid: '599CF7D8', label: 'iPhone 18 Pro' },
      async () => {
        tries += 1
        if (tries === 1) throw new Error('Command failed: xcrun simctl io')
        return Buffer.alloc(0)
      },
      () => {
        const file = { path: `/scratch/shot-${files.length}.png`, discarded: false, take: async () => PNG, discard: () => (file.discarded = true) }
        files.push(file)
        return file
      },
      60000,
    )
    assert.deepEqual(await device.screenshot(), PNG)
    assert.deepEqual(files.map((file) => [file.path, file.discarded]), [['/scratch/shot-0.png', true], ['/scratch/shot-1.png', false]])
  })
})
