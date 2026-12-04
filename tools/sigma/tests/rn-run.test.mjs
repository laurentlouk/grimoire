// grimoire · tests for a capture run's own steps: the command line, the app (re)launched and
// configured, the quarantine file kept out of the version key, the configure handshake.
//   Run:  node tools/sigma/tests/rn-run.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { sigma, SIGMA } from './support.mjs'

const { createLauncher, createWsTreeSource, parseCaptureArgs, quarantineExclusion } = sigma

describe('parseCaptureArgs', () => {
  it('reads every option, with both platforms and no switch by default', () => {
    assert.deepEqual(
      [
        parseCaptureArgs(['--hub', '/hub', '--app', '/app', '--config', '/hub/capture.json']),
        parseCaptureArgs(['--hub', '/hub', '--app', '/app', '--config', 'c.json', '--platform', 'android', '--resume', '--again', '--only', '^atoms-', '--out', 'shots', '--source', 'routes']),
      ],
      [
        { hub: '/hub', app: '/app', config: '/hub/capture.json', platforms: ['ios', 'android'], resume: false, again: false, only: null, out: null, source: 'all' },
        { hub: '/hub', app: '/app', config: 'c.json', platforms: ['android'], resume: true, again: true, only: '^atoms-', out: 'shots', source: 'routes' },
      ],
    )
  })

  it('takes ios, android or both as the platform', () => {
    assert.deepEqual(
      ['ios', 'android', 'both'].map((platform) => parseCaptureArgs(['--hub', 'h', '--app', 'a', '--config', 'c', '--platform', platform]).platforms),
      [['ios'], ['android'], ['ios', 'android']],
    )
  })

  for (const [argv, message] of [
    [['--app', 'a', '--config', 'c'], '--hub is required'],
    [['--hub', 'h', '--config', 'c'], '--app is required'],
    [['--hub', 'h', '--app', 'a'], '--config is required'],
    [['--hub', 'h', '--app', 'a', '--config', 'c', '--platform', 'web'], '--platform must be ios, android or both'],
    [['--hub', 'h', '--app', 'a', '--config', 'c', '--only', '(unclosed'], '--only is not a regular expression: (unclosed'],
    [['--hub', 'h', '--app', 'a', '--config', 'c', 'extra'], 'unexpected argument extra'],
    [['--hub', 'h', '--app', 'a', '--config', 'c', '--source', 'pages'], '--source must be stories, routes or all'],
    [['--hub', 'h', '--app', 'a', '--config', 'c', '--clear'], "Unknown option '--clear'"],
  ]) {
    it(`refuses ${argv.join(' ')}: ${message}`, () => {
      assert.throws(() => parseCaptureArgs(argv), (error) => error.message.startsWith(message))
    })
  }
})

describe('sigma capture, called wrong', () => {
  it('prints its usage and exits 2', () => {
    const result = spawnSync(process.execPath, [SIGMA, 'capture', '--hub', '/hub'], { encoding: 'utf8' })
    assert.deepEqual(
      { status: result.status, stdout: result.stdout, stderr: result.stderr },
      {
        status: 2,
        stdout: '',
        stderr: 'sigma capture: --app is required\nusage: sigma capture --hub <dir> --app <app root> --config <capture config> [--platform ios|android|both] [--source stories|routes|all] [--resume] [--again] [--only <regex>] [--out <dir>]\n',
      },
    )
  })
})

describe('quarantineExclusion', () => {
  it('is the quarantine file relative to the app when the app holds it, null otherwise', () => {
    assert.deepEqual(
      [
        quarantineExclusion('/work/app', '/work/app/sigma/quarantine.json'),
        quarantineExclusion('/work/app', '/work/hub/quarantine.json'),
        quarantineExclusion('/work/app', null),
      ],
      ['sigma/quarantine.json', null, null],
    )
  })
})

const CHANNEL = { assetHosts: ['asset.example.com'], screenTitles: ['Screens/'], edgeToEdgeTitles: ['Templates/'] }

/** A launcher over fakes that log every step: `selectFails` selects fail before the app answers. */
const launcherWith = ({ selectFails = 0, configure = async () => undefined, launchFails = false } = {}) => {
  const steps = []
  let selects = 0
  const launch = createLauncher({
    run: async (cmd, args) => {
      steps.push(`run ${[cmd, ...args].join(' ')}`)
      if (launchFails) throw new Error('the app was not running')
      return Buffer.alloc(0)
    },
    commands: [
      ['xcrun', 'simctl', 'terminate', 'UDID', 'com.example.app'],
      ['xcrun', 'simctl', 'openurl', 'UDID', 'example://expo-development-client/'],
    ],
    control: {
      listStories: async () => [],
      selectStory: async (id) => {
        selects += 1
        steps.push(`select ${id}`)
        if (selects <= selectFails) throw new Error('select-story-sync failed (503): no app connected')
      },
    },
    channel: {
      configure: async (values) => {
        steps.push(`configure ${JSON.stringify(values)}`)
        await configure()
      },
    },
    values: CHANNEL,
    firstStoryId: 'atoms-pill--time',
    sleep: async (ms) => {
      steps.push(`sleep ${ms}`)
    },
  })
  return { launch, steps }
}

describe('createLauncher', () => {
  it('relaunches the app, waits until it shows a story, then sends it the project values', async () => {
    const { launch, steps } = launcherWith({ selectFails: 2 })
    await launch()
    assert.deepEqual(steps, [
      'run xcrun simctl terminate UDID com.example.app',
      'run xcrun simctl openurl UDID example://expo-development-client/',
      'select atoms-pill--time',
      'sleep 5000',
      'select atoms-pill--time',
      'sleep 5000',
      'select atoms-pill--time',
      `configure ${JSON.stringify(CHANNEL)}`,
    ])
  })

  it('carries on when a launch command fails (the app was not running to be stopped)', async () => {
    const { launch, steps } = launcherWith({ launchFails: true })
    await launch()
    assert.deepEqual(steps, [
      'run xcrun simctl terminate UDID com.example.app',
      'run xcrun simctl openurl UDID example://expo-development-client/',
      'select atoms-pill--time',
      `configure ${JSON.stringify(CHANNEL)}`,
    ])
  })

  it('gives up after 30 tries when the app never shows a story', async () => {
    const { launch, steps } = launcherWith({ selectFails: 100 })
    await assert.rejects(launch(), { message: 'select-story-sync failed (503): no app connected' })
    assert.deepEqual(
      { selects: steps.filter((step) => step.startsWith('select')).length, configured: steps.some((step) => step.startsWith('configure')) },
      { selects: 30, configured: false },
    )
  })

  it('sends the project values again until the app takes them: a relaunched app can show a story before its runtime listens', async () => {
    let calls = 0
    const { launch, steps } = launcherWith({
      configure: async () => {
        calls += 1
        if (calls <= 2) throw new Error('no answer within 10000 ms')
      },
    })
    await launch()
    assert.deepEqual(steps, [
      'run xcrun simctl terminate UDID com.example.app',
      'run xcrun simctl openurl UDID example://expo-development-client/',
      'select atoms-pill--time',
      `configure ${JSON.stringify(CHANNEL)}`,
      'sleep 5000',
      `configure ${JSON.stringify(CHANNEL)}`,
      'sleep 5000',
      `configure ${JSON.stringify(CHANNEL)}`,
    ])
  })

  it("fails the first launch, with the channel's own reason (the missing hook), after 6 tries", async () => {
    const { launch, steps } = launcherWith({ configure: async () => Promise.reject(new Error('no hook')) })
    await assert.rejects(launch(), { message: 'no hook' })
    assert.equal(steps.filter((step) => step.startsWith('configure')).length, 6)
  })

  it('fails a relaunch of an app that took the values before as stuck, not as missing its hook', async () => {
    let fail = false
    const { launch } = launcherWith({
      configure: async () => {
        if (fail) throw new Error('no hook')
      },
    })
    await launch()
    fail = true
    await assert.rejects(launch(), {
      message: 'After a relaunch the app showed a story but did not take the project values in 6 tries: it answered them before, so it is still loading or stuck, not missing its Sigma hook (last: no hook)',
    })
  })
})

class FakeSocket {
  static sockets = []
  sent = []
  closed = false
  onopen = null
  onmessage = null
  onerror = null
  constructor(url) {
    this.url = url
    FakeSocket.sockets.push(this)
  }
  send(data) {
    this.sent.push(data)
  }
  close() {
    this.closed = true
  }
  receive(message) {
    this.onmessage?.({ data: JSON.stringify(message) })
  }
}

const sourceFor = (platform, timeoutMs = 1000) =>
  createWsTreeSource({ url: 'ws://localhost:7007', platform, WebSocketImpl: FakeSocket, timeoutMs, newRequestId: () => 'req-9' })

describe('configure over the channel', () => {
  it('sends sigma/configure with the values and resolves on this platform app answer, not another one', async () => {
    const pending = sourceFor('android').configure(CHANNEL)
    const socket = FakeSocket.sockets.at(-1)
    socket.onopen?.()
    assert.deepEqual(
      socket.sent.map((message) => JSON.parse(message)),
      [{ type: 'sigma/configure', args: [{ requestId: 'req-9', ...CHANNEL }], from: 'sigma-runner' }],
    )
    socket.receive({ type: 'sigma/configured', args: [{ requestId: 'req-9', platform: 'ios' }] })
    assert.equal(socket.closed, false)
    socket.receive({ type: 'sigma/configured', args: [{ requestId: 'other', platform: 'android' }] })
    assert.equal(socket.closed, false)
    socket.receive({ type: 'sigma/configured', args: [{ requestId: 'req-9', platform: 'android' }] })
    assert.equal(await pending, undefined)
    assert.equal(socket.closed, true)
  })

  it('names the missing hook, with the lines to add, when no app answers in time', async () => {
    const pending = sourceFor('ios', 5).configure(CHANNEL)
    FakeSocket.sockets.at(-1).onopen?.()
    await assert.rejects(pending, {
      message: [
        'The ios app did not answer sigma/configure within 5 ms: its Storybook preview has no Sigma hook.',
        'Add to .storybook/preview (tools/sigma/app/CONTRACT.md, "The hook"):',
        '  let sigma = null;',
        '  try { sigma = require("@grimoire/sigma-runtime"); } catch {}',
        'and, last in its decorators: ...(sigma ? [sigma.decorator] : [])',
      ].join('\n'),
    })
  })
})
