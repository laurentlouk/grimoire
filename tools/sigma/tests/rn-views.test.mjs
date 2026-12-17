// grimoire · tests for a device view's capture (spec 2026-12-12-sigma-device-views D1, D3, D4): the
// config's views, the lit screen read from devicectl, the screenshot of that screen alone, and a state
// shown in another window failed. No device runs: devicectl's answers are its own, recorded on a
// foldable simulator in both postures.
//   Run:  node tools/sigma/tests/rn-views.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { sigma } from './support.mjs'

const CLOSED = { name: 'duo-closed', label: 'iPhone Duo · closed', device: 'iPhone Duo', screen: { width: 466, height: 678 } }
const OPEN = { name: 'duo-open', label: 'iPhone Duo · open', device: 'iPhone Duo', screen: { width: 951, height: 669 }, statusBar: { x: 875, y: 18, width: 56, height: 84 } }

/** `devicectl device info displays -j`, cut to what Sigma reads: the outer screen, the inner one, and which is lit. */
const displays = (lit) =>
  JSON.stringify({
    info: { outcome: 'success' },
    result: {
      displays: [
        { active: lit === 1, currentOrientation: 'rot0', displayId: 1, name: 'LCD', nativeSize: [1398, 2034], pointScale: 3, type: { integrated: {} } },
        { active: lit === 3, currentOrientation: 'rot90', displayId: 3, name: 'LCD-1', nativeSize: [2007, 2853], pointScale: 3, type: { integrated: {} } },
      ],
    },
  })

const CONFIG = {
  devices: { ios: 'iPhone 18 Pro', android: 'example_api36' },
  app: { bundleId: 'com.example.app', scheme: 'example' },
  metro: { env: {} },
  controlUrl: 'http://localhost:7007',
  settle: { intervalMs: 150, timeoutMs: 10000, identical: 3 },
  treeTimeoutMs: 10000,
  restartEvery: 100,
  quarantineFile: null,
  outDir: 'captures/mobile',
  channel: { assetHosts: [], screenTitles: ['Screens/'], edgeToEdgeTitles: [] },
  assets: null,
}

test('a capture config names its views; each problem in them is named', () => {
  assert.deepEqual(sigma.parseCaptureConfig({ ...CONFIG, views: [CLOSED, OPEN] }, '/hub').views, [CLOSED, OPEN])
  assert.equal('views' in sigma.parseCaptureConfig(CONFIG, '/hub'), false)
  assert.throws(
    () => sigma.parseCaptureConfig({ ...CONFIG, views: [CLOSED, { ...OPEN, name: 'duo-closed' }, { name: 'duo--wide', label: '', device: '', screen: { width: 0, height: 66.5 }, statusBar: { x: 0, y: 0, width: 10 } }] }, '/hub'),
    {
      message: [
        'the capture config is not valid:',
        'views[2].statusBar.height is missing',
        'views[1].name duo-closed is named twice',
        'views[2].name must be letters and digits, with single - or _ between them',
        'views[2].label must not be empty',
        'views[2].device must not be empty',
        'views[2].screen.width must be a whole number of 1 or more',
        'views[2].screen.height must be a whole number of 1 or more',
      ].join('\n  '),
    },
  )
})

test('a view is captured as the config says but on its device, into its own folder', () => {
  const config = sigma.parseCaptureConfig({ ...CONFIG, views: [CLOSED, OPEN] }, '/hub')
  assert.deepEqual(sigma.viewCaptureOf(config, 'duo-open'), {
    view: OPEN,
    config: { ...config, devices: { ios: 'iPhone Duo', android: 'example_api36' }, outDir: '/hub/captures/mobile--duo-open' },
  })
  assert.throws(() => sigma.viewCaptureOf(config, 'ipad'), { message: 'the capture config has no view ipad (it lists: duo-closed, duo-open)' })
  assert.throws(() => sigma.viewCaptureOf(sigma.parseCaptureConfig(CONFIG, '/hub'), 'ipad'), { message: 'the capture config has no view ipad (it lists none)' })
})

test('sigma capture --view takes the view on iOS alone', () => {
  const args = ['--hub', 'h', '--app', 'a', '--config', 'c', '--view', 'duo-open']
  assert.deepEqual(sigma.parseCaptureArgs(args), { hub: 'h', app: 'a', config: 'c', platforms: ['ios'], resume: false, again: false, only: null, full: false, out: null, source: 'all', view: 'duo-open' })
  assert.deepEqual(sigma.parseCaptureArgs([...args, '--platform', 'ios']).platforms, ['ios'])
  assert.throws(() => sigma.parseCaptureArgs([...args, '--platform', 'android']), { message: '--view is captured on iOS: --platform cannot be android' })
})

test('the lit screen is the active one: its id, and its size in points, its sides swapped when it is turned', () => {
  assert.deepEqual(sigma.litDisplayOf(displays(1)), { id: 1, width: 466, height: 678 })
  assert.deepEqual(sigma.litDisplayOf(displays(3)), { id: 3, width: 951, height: 669 })
  assert.throws(() => sigma.litDisplayOf(displays(0)), { message: "no screen of the simulator is lit: is it booted and awake?" })
  assert.throws(() => sigma.litDisplayOf('not json'), { message: 'devicectl did not say which screen of the simulator is lit: Xcode 27 or later says it' })
})

/** xcrun as it answers for a booted foldable simulator, `lit` its lit screen; the commands asked, in `asked`. */
const xcrun = (lit, asked) => async (cmd, args) => {
  asked.push([cmd, ...args])
  if (args[0] === 'simctl') return Buffer.from(JSON.stringify({ devices: { 'iOS 27.2': [{ name: 'iPhone Duo', udid: '4F52', state: 'Booted' }] } }))
  writeFileSync(args[args.indexOf('-j') + 1], displays(lit))
  return Buffer.alloc(0)
}

test('a view is captured only on its lit screen: another posture is refused, naming the view and both sizes', async () => {
  const asked = []
  assert.deepEqual(await sigma.viewTargetOf(OPEN, xcrun(3, asked)), { view: OPEN, udid: '4F52', display: 3 })
  assert.deepEqual(asked.map((command) => command.slice(0, 8)), [
    ['xcrun', 'simctl', 'list', 'devices', '-j'],
    ['xcrun', 'devicectl', 'device', 'info', 'displays', '-d', '4F52', '-q'],
  ])
  await assert.rejects(sigma.viewTargetOf(OPEN, xcrun(1, [])), {
    message: 'the view duo-open is iPhone Duo · open, 951 × 669 pt, and the lit screen of iPhone Duo is 466 × 678 pt: fold, unfold or turn the device to that size, then run again',
  })
})

test('a screenshot of a view names its screen: simctl cannot choose between two', async () => {
  const commands = []
  const device = sigma.createIosDevice(
    { udid: '4F52', label: 'iPhone Duo', display: 3 },
    async (cmd, args) => {
      commands.push([cmd, ...args])
      return Buffer.alloc(0)
    },
    () => ({ path: '/scratch/shot.png', take: async () => Buffer.from([1]) }),
  )
  await device.screenshot()
  assert.deepEqual(commands, [['xcrun', 'simctl', 'io', '4F52', 'screenshot', '--type=png', '--display=3', '/scratch/shot.png']])
})

test("a view's states are stills, each in the view's window: one shown in another fails, with both sizes", async () => {
  const collected = (width, height) => ({ tree: { window: { width, height, scale: 3, fontScale: 1 } }, issues: { network: [], remoteImages: [], threw: null } })
  const answers = { right: collected(951, 669), folded: collected(466, 678), threw: { tree: null, issues: { network: [], remoteImages: [], threw: 'boom' } } }
  const trees = sigma.treesInView({ collect: async (id) => answers[id], parameters: async () => ({ expectEmpty: 'on purpose', motion: { seconds: 2 } }), motion: async () => undefined }, OPEN)
  assert.equal(await trees.collect('right'), answers.right)
  assert.equal(await trees.collect('threw'), answers.threw)
  await assert.rejects(trees.collect('folded'), (error) => {
    assert.deepEqual([error.name, error.failureClass, error.message], ['StateFailedError', 'window', 'shown in a window of 466 × 678 pt, not the 951 × 669 pt of iPhone Duo · open: was the device folded, unfolded or turned, or is the app letterboxed?'])
    return true
  })
  assert.deepEqual(await trees.parameters('right'), { expectEmpty: 'on purpose' })
})
