// grimoire · tests for the capture config: the project's values a capture run reads, checked whole.
//   Run:  node tools/sigma/tests/capture-config.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sigma } from './support.mjs'

const HUB = '/work/hub'

/** A whole capture config, as a project writes it. */
const CONFIG = {
  $comment: 'the example project',
  devices: { ios: 'iPhone 18 Pro', android: 'example_api36' },
  app: { bundleId: 'com.example.app', scheme: 'example' },
  metro: { env: { EXPO_PUBLIC_STORYBOOK_ENABLED: 'true' } },
  controlUrl: 'http://localhost:7007',
  settle: { intervalMs: 150, timeoutMs: 10000, identical: 3 },
  treeTimeoutMs: 10000,
  restartEvery: 100,
  quarantineFile: 'app/sigma/quarantine.json',
  outDir: 'captures',
  channel: { assetHosts: ['asset.example.com'], screenTitles: ['Screens/'], edgeToEdgeTitles: ['Templates/'] },
  assets: { bucket: 'example-assets', region: 'eu-west-1', host: 'asset.example.com', snapshot: 'sigma/assets.json' },
}

test('parseCaptureConfig is the config as written, comments dropped, its paths resolved from the hub', () => {
  assert.deepEqual(sigma.parseCaptureConfig(CONFIG, HUB), {
    devices: { ios: 'iPhone 18 Pro', android: 'example_api36' },
    app: { bundleId: 'com.example.app', scheme: 'example' },
    metro: { env: { EXPO_PUBLIC_STORYBOOK_ENABLED: 'true' } },
    controlUrl: 'http://localhost:7007',
    settle: { intervalMs: 150, timeoutMs: 10000, identical: 3 },
    treeTimeoutMs: 10000,
    restartEvery: 100,
    quarantineFile: '/work/hub/app/sigma/quarantine.json',
    outDir: '/work/hub/captures',
    channel: { assetHosts: ['asset.example.com'], screenTitles: ['Screens/'], edgeToEdgeTitles: ['Templates/'] },
    assets: { bucket: 'example-assets', region: 'eu-west-1', host: 'asset.example.com', snapshot: '/work/hub/sigma/assets.json' },
  })
})

test('parseCaptureConfig keeps an absolute path, and takes null for no quarantine file and no asset bucket', () => {
  const parsed = sigma.parseCaptureConfig({ ...CONFIG, quarantineFile: null, outDir: '/var/captures', assets: null }, HUB)
  assert.deepEqual({ quarantineFile: parsed.quarantineFile, outDir: parsed.outDir, assets: parsed.assets }, { quarantineFile: null, outDir: '/var/captures', assets: null })
})

test('parseCaptureConfig names every problem at once: missing, mistyped, unknown, out of range', () => {
  const { controlUrl: _controlUrl, ...withoutUrl } = CONFIG
  const broken = {
    ...withoutUrl,
    devices: { ios: 'iPhone 18 Pro', android: 36 },
    metro: { env: { STORYBOOK: true } },
    settle: { intervalMs: -1, timeoutMs: 10000, identical: 1 },
    treeTimeoutMs: 0,
    restartEvery: 2.5,
    channel: { assetHosts: 'asset.example.com', screenTitles: [], edgeToEdgeTitles: [] },
    bundle: 'com.example.app',
  }
  assert.throws(() => sigma.parseCaptureConfig(broken, HUB), {
    message: [
      'the capture config is not valid:',
      '  devices.android must be a string',
      '  metro.env.STORYBOOK must be a string',
      '  controlUrl is missing',
      '  channel.assetHosts must be a list of strings',
      '  bundle is not a setting',
      '  settle.intervalMs must be a whole number of 0 or more',
      '  settle.identical must be a whole number of 2 or more',
      '  treeTimeoutMs must be a whole number of 1 or more',
      '  restartEvery must be a whole number of 0 or more',
    ].join('\n'),
  })
})

test('parseCaptureConfig refuses a control URL that is not http(s)', () => {
  assert.throws(() => sigma.parseCaptureConfig({ ...CONFIG, controlUrl: 'localhost:7007' }, HUB), {
    message: 'the capture config is not valid:\n  controlUrl must be an http:// or https:// address',
  })
})

test('readCaptureConfig reads the file and resolves its paths from the hub it is given', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-capture-config-'))
  const file = path.join(dir, 'capture.json')
  writeFileSync(file, JSON.stringify(CONFIG))
  assert.deepEqual(
    { quarantineFile: sigma.readCaptureConfig(file, '/elsewhere/hub').quarantineFile, outDir: sigma.readCaptureConfig(file, '/elsewhere/hub').outDir },
    { quarantineFile: '/elsewhere/hub/app/sigma/quarantine.json', outDir: '/elsewhere/hub/captures' },
  )
})

test('readCaptureConfig names a file it cannot read', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-capture-config-'))
  const file = path.join(dir, 'capture.json')
  writeFileSync(file, '{ not json')
  assert.throws(() => sigma.readCaptureConfig(file, HUB), (error) => error.message.startsWith(`cannot read the capture config ${file}: `))
})

/** The routes block: a capture of the app's own routes, no Storybook (spec D3, D7). */
const ROUTES = {
  metro: { env: { EXPO_PUBLIC_STORYBOOK_ENABLED: 'false' } },
  project: 'sigma/app/routes.project.js',
  exclude: ['components/canvas'],
  scenarios: [
    { name: 'signed-out', pages: [{ route: '/auth', params: {} }], prepare: null },
    { $comment: 'a session through the project module', name: 'filled', pages: [{ route: '/chat/[id]', params: { id: ['o1'] } }], prepare: { session: 'story-user', unread: 2 } },
  ],
}

test('parseCaptureConfig reads a routes block: its project module resolved from the hub, the prepare values kept as written', () => {
  const parsed = sigma.parseCaptureConfig({ ...CONFIG, routes: ROUTES }, HUB)
  assert.deepEqual(parsed.routes, {
    metro: { env: { EXPO_PUBLIC_STORYBOOK_ENABLED: 'false' } },
    project: '/work/hub/sigma/app/routes.project.js',
    exclude: ['components/canvas'],
    scenarios: [
      { name: 'signed-out', pages: [{ route: '/auth', params: {} }], prepare: null },
      { name: 'filled', pages: [{ route: '/chat/[id]', params: { id: ['o1'] } }], prepare: { session: 'story-user', unread: 2 } },
    ],
  })
  assert.equal(sigma.parseCaptureConfig(CONFIG, HUB).routes, undefined)
  assert.equal(sigma.parseCaptureConfig({ ...CONFIG, routes: { ...ROUTES, project: null } }, HUB).routes.project, null)
})

test('parseCaptureConfig names what is wrong in a routes block', () => {
  const routes = {
    metro: { env: {} },
    project: 3,
    exclude: ['../outside'],
    scenarios: [
      { name: 'a', pages: [{ route: 'auth', params: {} }], prepare: ['not', 'an', 'object'] },
      { name: 'a', pages: [], prepare: null },
    ],
  }
  assert.throws(() => sigma.parseCaptureConfig({ ...CONFIG, routes }, HUB), {
    message: [
      'the capture config is not valid:',
      '  routes.project must be a string',
      '  routes.scenarios[0].prepare must be an object',
      '  routes.exclude[0] must be a folder of the app, relative to its root',
      "  routes.scenarios[0].pages[0].route must start with '/'",
      '  routes.scenarios[1].name a is named twice',
      '  routes.scenarios[1].pages must name at least one route',
    ].join('\n'),
  })
})
