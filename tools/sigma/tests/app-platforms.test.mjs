// grimoire · tests for an app captured on one platform: its capture config pins one device, and every
// command takes that platform alone: the capture, the gate, the refresh, a full capture. What main's
// board holds of the other platform leaves the board at the next gate or refresh.
//   Run:  node tools/sigma/tests/app-platforms.test.mjs
// The capture and gh are fakes: no device, no Metro, no GitHub.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { NEEDS_DEPS, sigma } from './support.mjs'
import { appRepo, fakeCapture, fakeGh, git, hubOver, readJson, rounderPill, STORY_IDS, stoppingCapture, writeCapture } from './gate-support.mjs'

const PILL_ID = 'atoms-pill--time'
const MAIN_AT = new Date('2026-12-16T09:30:00.000Z')
const AT = new Date('2026-12-18T10:00:00.000Z')

/** A capture config as a project writes it, its devices `devices`. */
const configWith = (devices) => ({
  devices,
  app: { bundleId: 'com.example.app', scheme: 'example' },
  metro: { env: {} },
  controlUrl: 'http://localhost:7007',
  settle: { intervalMs: 150, timeoutMs: 10000, identical: 3 },
  treeTimeoutMs: 10000,
  restartEvery: 100,
  quarantineFile: null,
  outDir: 'captures',
  channel: { assetHosts: [], screenTitles: ['Screens/'], edgeToEdgeTitles: [] },
  assets: null,
})

/** Pins the app's capture config to iOS alone, as a hub that drops its Android device writes it. */
const pinIos = (hub) => {
  const file = path.join(hub, 'sigma', 'mobile', 'capture.json')
  const config = readJson(file)
  writeFileSync(file, JSON.stringify({ ...config, devices: { ios: config.devices.ios } }))
}

/** main captured on iOS and Android, built and baselined; the config then pinned to iOS; then a branch that makes `change`, committed. */
async function iosOnlyPr(change) {
  const app = appRepo()
  const { hub, dir, out } = hubOver(app)
  writeCapture(dir, app, { android: STORY_IDS })
  await sigma.runHubBuild({ hub })
  await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => MAIN_AT })
  pinIos(hub)
  git(app, 'checkout', '-qb', 'work')
  change(app)
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'the change')
  return { app, hub, dir, out }
}

const options = (overrides) => ({
  app: null,
  ref: 'main',
  lockWait: 0,
  lockDir: path.join(mkdtempSync(path.join(tmpdir(), 'sigma-platforms-lock-')), 'gate.lock'),
  pid: process.pid,
  gh: fakeGh([]),
  exec: async () => assert.fail('nothing is published for a local target'),
  now: () => AT,
  log: () => {},
  ...overrides,
})
const gate = (hub, capture, overrides = {}) => sigma.runGate({ hub, ...options({ capture, ...overrides }) })
/** What each call of the capture was asked for, past the app and its config. */
const askedOf = (calls) => calls.filter((call) => typeof call !== 'string').map((call) => call.slice(call.indexOf('--config') + 2))
/** The platforms a manifest lists, and those its stories are on. */
const platformsOf = (manifest) => [Object.keys(manifest.platforms), [...new Set(manifest.stories.map((story) => story.platform))]]

// ── the config, and the capture ──

test('a capture config may pin one device: the app is captured on that platform alone; one that pins none is refused', () => {
  assert.deepEqual(sigma.parseCaptureConfig(configWith({ ios: 'iPhone 18 Pro' }), '/hub').devices, { ios: 'iPhone 18 Pro' })
  assert.deepEqual(sigma.parseCaptureConfig(configWith({ android: 'example_api36' }), '/hub').devices, { android: 'example_api36' })
  assert.throws(() => sigma.parseCaptureConfig(configWith({}), '/hub'), { message: 'the capture config is not valid:\n  devices pins no device: give ios, android or both' })
})

test('the capture takes the platforms its config pins a device for; asked for one it pins none for, it refuses before anything starts', () => {
  const ios = { ios: 'iPhone 18 Pro' }
  assert.deepEqual(
    [sigma.capturedOn(['ios', 'android'], ios), sigma.capturedOn(['ios'], ios), sigma.capturedOn(['ios', 'android'], { ios: 'iPhone 18 Pro', android: 'example_api36' })],
    [['ios'], ['ios'], ['ios', 'android']],
  )
  assert.throws(() => sigma.capturedOn(['android'], ios), { message: 'the capture config pins no android device (devices.android): this app is captured on ios' })
})

// ── the gate, the refresh ──

test('the gate of an app pinned to iOS asks the capture for iOS alone; the board it leaves holds iOS alone, though main’s holds Android too', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await iosOnlyPr(rounderPill)
  const calls = []
  const report = await gate(hub, stoppingCapture(dir, app, calls, { suffix: 'main' }))
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(askedOf(calls), [['--only', `^(?:${PILL_ID})$`, '--platform', 'ios']])
  assert.deepEqual(platformsOf(readJson(path.join(dir, 'manifest.json'))), [['ios'], ['ios']])
  assert.deepEqual(
    readJson(path.join(dir, 'recaptures', 'latest.json')).states.map((state) => `${state.platform}/${state.id}`),
    [`ios/${PILL_ID}`],
  )
})

test('a PR that reaches no state of an app pinned to iOS captures nothing, and the board it stamps holds iOS alone', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await iosOnlyPr((root) => writeFileSync(path.join(root, 'NOTES.md'), 'notes\n'))
  const report = await gate(hub, async () => assert.fail('nothing is captured'))
  assert.equal(report.status, 'stamped', report.message)
  const board = readJson(path.join(dir, 'manifest.json'))
  assert.deepEqual([platformsOf(board), board.commit], [[['ios'], ['ios']], git(app, 'rev-parse', 'HEAD')])
})

test('a full capture of an app pinned to iOS, asked for with --full, is taken on iOS alone and stamped', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await iosOnlyPr(rounderPill)
  const calls = []
  const report = await gate(hub, fakeCapture(dir, app, calls), { full: true })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(askedOf(calls), [['--full', '--platform', 'ios']])
  assert.deepEqual(platformsOf(readJson(path.join(dir, 'manifest.json'))), [['ios'], ['ios']])
  assert.equal(report.notes.some((note) => note.includes('android')), false, report.notes.join('\n'))
})

test('the refresh of a merge that reaches no state of an app pinned to iOS captures nothing, and the baseline it records holds iOS alone', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, out } = await iosOnlyPr((root) => writeFileSync(path.join(root, 'NOTES.md'), 'notes\n'))
  git(app, 'checkout', '-q', 'main')
  git(app, 'merge', '-q', '--ff-only', 'work')
  const report = await sigma.runBaselineRefresh({ hub, ...options({ capture: async () => assert.fail('nothing is captured') }) })
  assert.equal(report.status, 'done', report.message)
  const baseline = readJson(path.join(out, 'baseline', 'mobile', 'manifest.json'))
  assert.deepEqual([platformsOf(baseline), baseline.commit], [[['ios'], ['ios']], git(app, 'rev-parse', 'HEAD')])
})

test('the refresh of an app pinned to iOS takes iOS alone, and the baseline it records holds iOS alone', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, out } = await iosOnlyPr(rounderPill)
  git(app, 'checkout', '-q', 'main')
  git(app, 'merge', '-q', '--ff-only', 'work')
  const calls = []
  const report = await sigma.runBaselineRefresh({ hub, ...options({ capture: stoppingCapture(dir, app, calls, { suffix: 'main2' }) }) })
  assert.equal(report.status, 'done', report.message)
  assert.deepEqual(askedOf(calls), [['--only', `^(?:${PILL_ID})$`, '--platform', 'ios']])
  assert.deepEqual(platformsOf(readJson(path.join(out, 'baseline', 'mobile', 'manifest.json'))), [['ios'], ['ios']])
})
