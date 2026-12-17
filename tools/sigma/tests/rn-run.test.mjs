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
        parseCaptureArgs(['--hub', '/hub', '--app', '/app', '--config', 'c.json', '--full']),
      ],
      [
        { hub: '/hub', app: '/app', config: '/hub/capture.json', platforms: ['ios', 'android'], resume: false, again: false, only: null, full: false, out: null, source: 'all' },
        { hub: '/hub', app: '/app', config: 'c.json', platforms: ['android'], resume: true, again: true, only: '^atoms-', full: false, out: 'shots', source: 'routes' },
        { hub: '/hub', app: '/app', config: 'c.json', platforms: ['ios', 'android'], resume: false, again: false, only: null, full: true, out: null, source: 'all' },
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
    [['--hub', 'h', '--app', 'a', '--config', 'c', '--full', '--only', '^atoms-'], '--full captures every story: it takes no --only'],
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
        stderr: 'sigma capture: --app is required\nusage: sigma capture --hub <dir> --app <app root> --config <capture config> [--platform ios|android|both] [--view <name>] [--source stories|routes|all] (--only <regex> | --full) [--resume] [--again] [--out <dir>]\n',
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

/**
 * A launcher over fakes that log every step: `selectFails` selects fail before the app answers;
 * `coldFor` selects time out (408) as the control server answers before the app first connects, its
 * bundle still building; `coldEach` selects after every launch time out the same way, as a
 * relaunched app loads its bundle again (the control server answers it as it answers a hung one).
 */
const launcherWith = ({ selectFails = 0, configure = async () => undefined, launchFails = false, unrendered = [], connectAfter = 0, coldFor = 0, coldEach = 0 } = {}) => {
  const steps = []
  let selects = 0
  // Selects since the app was last launched: the first `connectAfter` find no app connected yet.
  let sinceLaunch = 0
  let hung = false
  const launch = createLauncher({
    run: async (cmd, args) => {
      steps.push(`run ${[cmd, ...args].join(' ')}`)
      hung = false
      sinceLaunch = 0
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
        sinceLaunch += 1
        if (selects <= selectFails || sinceLaunch <= connectAfter) throw new Error('select-story-sync failed (503): no app connected')
        if (selects <= coldFor || sinceLaunch <= connectAfter + coldEach) throw new Error(`select-story-sync '${id}' failed (408): Story "${id}" did not render in time`)
        // A story that never renders leaves the app hung until it is launched again.
        if (unrendered.includes(id)) hung = true
        if (hung) throw new Error(`select-story-sync '${id}' failed (408): Story "${id}" did not render in time`)
      },
    },
    channel: {
      configure: async (values) => {
        steps.push(`configure ${JSON.stringify(values)}`)
        await configure()
      },
    },
    values: CHANNEL,
    probeIds: ['atoms-pill--time', 'atoms-badge--default'],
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

  it('relaunches an app that showed a story before and probes the next story when the probe story does not render (408) in 60 s: the run is not ended by it', async () => {
    const unrendered = []
    const { launch, steps } = launcherWith({ unrendered })
    // The first launch: the app shows its probe story.
    await launch()
    steps.length = 0
    unrendered.push('atoms-pill--time')
    await launch()
    const launchSteps = ['run xcrun simctl terminate UDID com.example.app', 'run xcrun simctl openurl UDID example://expo-development-client/']
    // 12 time-outs of the probe, 5 s apart (11 waits), then the app launched again and the next probe asked.
    const waited = Array.from({ length: 11 }, () => ['select atoms-pill--time', 'sleep 5000']).flat()
    assert.deepEqual(steps, [...launchSteps, ...waited, 'select atoms-pill--time', ...launchSteps, 'select atoms-badge--default', `configure ${JSON.stringify(CHANNEL)}`])
  })

  it('waits for a relaunched app to load its bundle: once the app showed a story, the time-outs (408) after a relaunch are the cold app, not a hang', async () => {
    // Every launch, the first 3 selects time out while the app loads its bundle again.
    const { launch, steps } = launcherWith({ coldEach: 3 })
    await launch()
    steps.length = 0
    // The capture loop's restart (restartEvery): the app showed stories, and is launched again.
    await launch()
    assert.deepEqual(steps, [
      'run xcrun simctl terminate UDID com.example.app',
      'run xcrun simctl openurl UDID example://expo-development-client/',
      'select atoms-pill--time',
      'sleep 5000',
      'select atoms-pill--time',
      'sleep 5000',
      'select atoms-pill--time',
      'sleep 5000',
      'select atoms-pill--time',
      `configure ${JSON.stringify(CHANNEL)}`,
    ])
  })

  it('gives up after 3 relaunches when no probe story renders, saying so', async () => {
    const unrendered = []
    const { launch, steps } = launcherWith({ unrendered })
    await launch()
    steps.length = 0
    unrendered.push('atoms-pill--time', 'atoms-badge--default')
    await assert.rejects(launch(), {
      message: `The app rendered no story after 3 relaunches, each waited 60 s: each probe story timed out (last: select-story-sync 'atoms-badge--default' failed (408): Story "atoms-badge--default" did not render in time)`,
    })
    // 4 launches, each asking its probe 12 times: the probes rotate.
    const twelve = (id) => Array.from({ length: 12 }, () => `select ${id}`)
    assert.deepEqual(
      steps.filter((step) => step.startsWith('select')),
      [...twelve('atoms-pill--time'), ...twelve('atoms-badge--default'), ...twelve('atoms-pill--time'), ...twelve('atoms-badge--default')],
    )
    assert.equal(steps.filter((step) => step.includes('terminate')).length, 4)
  })

  it('waits for a cold app: before the app first showed a story, a time-out (408) is waited for, 60 s a launch, never a relaunch within them', async () => {
    // The bundle builds for 10 tries: each select times out, as the control server answers with no app.
    const { launch, steps } = launcherWith({ coldFor: 10 })
    await launch()
    assert.equal(steps.filter((step) => step.includes('terminate')).length, 1)
    assert.equal(steps.filter((step) => step === 'sleep 5000').length, 10)
    assert.deepEqual(steps.slice(-2), ['select atoms-pill--time', `configure ${JSON.stringify(CHANNEL)}`])
    // A bundle that builds for 100 s: the launch waits 60 s, then the app is launched again and asked the next probe.
    const slow = launcherWith({ coldFor: 20 })
    await slow.launch()
    assert.equal(slow.steps.filter((step) => step.includes('terminate')).length, 2)
    assert.equal(slow.steps.filter((step) => step === 'sleep 5000').length, 11 + 8)
    assert.deepEqual(slow.steps.slice(-2), ['select atoms-badge--default', `configure ${JSON.stringify(CHANNEL)}`])
  })

  it('relaunches an app hung on its first story: the control server answers a hung app as it answers none, so after 60 s the app is launched again and asked the next probe', async () => {
    // The app connects at once, but the first probe story never renders: its 408s look like a cold app's.
    const { launch, steps } = launcherWith({ unrendered: ['atoms-pill--time'] })
    await launch()
    assert.equal(steps.filter((step) => step.includes('terminate')).length, 2)
    assert.equal(steps.filter((step) => step === 'select atoms-pill--time').length, 12)
    assert.deepEqual(steps.slice(-2), ['select atoms-badge--default', `configure ${JSON.stringify(CHANNEL)}`])
    // One that shows no story on any launch fails after 3 relaunches, each launch waited 60 s, the probes rotated.
    const never = launcherWith({ coldFor: 1000 })
    await assert.rejects(never.launch(), {
      message: `The app showed no story on 4 launches, each waited 60 s and asked another probe story: its bundle may not build, the app may not open, or each probe hangs it (last: select-story-sync 'atoms-badge--default' failed (408): Story "atoms-badge--default" did not render in time)`,
    })
    assert.equal(never.steps.filter((step) => step.includes('terminate')).length, 4)
    assert.deepEqual([...new Set(never.steps.filter((step) => step.startsWith('select')))], ['select atoms-pill--time', 'select atoms-badge--default'])
  })

  it('gives a relaunched app all 30 tries to connect and 60 s to show its probe: the two waits are counted apart', async () => {
    // 29 tries before the app connects, on each launch. Once it showed a story, the first probe of a relaunch does not render.
    const unrendered = []
    const { launch, steps } = launcherWith({ connectAfter: 29, unrendered })
    await launch()
    steps.length = 0
    unrendered.push('atoms-pill--time')
    await launch()
    assert.equal(steps.filter((step) => step.includes('terminate')).length, 2)
    // 29 waits to connect and 11 between the probe's 12 time-outs, then 29 waits to connect again.
    assert.equal(steps.filter((step) => step === 'sleep 5000').length, 29 + 11 + 29)
    assert.equal(steps.filter((step) => step === 'select atoms-pill--time').length, 29 + 12)
    assert.deepEqual(steps.slice(-2), ['select atoms-badge--default', `configure ${JSON.stringify(CHANNEL)}`])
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
