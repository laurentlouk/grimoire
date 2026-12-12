// grimoire · tests for the web capture config: what `sigma capture` reads for a web app, checked whole.
//   Run:  node tools/sigma/tests/web-config.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sigma } from './support.mjs'

const HUB = '/work/hub'

/** A whole web capture config, as a project writes it. */
const CONFIG = {
  $comment: 'the example site',
  platform: 'web',
  server: { command: 'npm run dev', port: null, env: { NEXT_TELEMETRY_DISABLED: '1' }, readyPath: '/', readyTimeoutMs: 120000 },
  viewports: [
    { width: 390, height: 844, scale: 2 },
    { width: 1440, height: 900, scale: 1 },
  ],
  locales: { segment: '[lng]', values: ['en', 'fr'] },
  exclude: ['src/components/story'],
  network: { allow: ['fonts.example.com'], ignore: ['analytics.example.com'] },
  settle: { intervalMs: 200, timeoutMs: 15000, identical: 3 },
  outDir: 'sigma/captures/site',
}

test('parseWebCaptureConfig is the config as written, comments dropped, outDir resolved from the hub', () => {
  assert.deepEqual(sigma.parseWebCaptureConfig(CONFIG, HUB), {
    platform: 'web',
    server: { command: 'npm run dev', port: null, env: { NEXT_TELEMETRY_DISABLED: '1' }, readyPath: '/', readyTimeoutMs: 120000 },
    viewports: [
      { width: 390, height: 844, scale: 2 },
      { width: 1440, height: 900, scale: 1 },
    ],
    locales: { segment: '[lng]', values: ['en', 'fr'] },
    exclude: ['src/components/story'],
    network: { allow: ['fonts.example.com'], ignore: ['analytics.example.com'] },
    settle: { intervalMs: 200, timeoutMs: 15000, identical: 3 },
    outDir: '/work/hub/sigma/captures/site',
  })
})

test('parseWebCaptureConfig takes a fixed port and no locales', () => {
  const parsed = sigma.parseWebCaptureConfig({ ...CONFIG, server: { ...CONFIG.server, port: 4123 }, locales: null }, HUB)
  assert.deepEqual({ port: parsed.server.port, locales: parsed.locales }, { port: 4123, locales: null })
})

test("parseWebCaptureConfig takes a client router's paths, and refuses one that cannot be opened as written", () => {
  assert.deepEqual(sigma.parseWebCaptureConfig({ ...CONFIG, paths: ['/about', '/post/1'] }, HUB).paths, ['/about', '/post/1'])
  assert.throws(() => sigma.parseWebCaptureConfig({ ...CONFIG, paths: ['about', '/post/[id]', '/a?b=1'] }, HUB), {
    message: ['the web capture config is not valid:', ...[0, 1, 2].map((index) => `  paths[${index}] must be a path to open, like '/about': no query, no [segment]`)].join('\n'),
  })
})

test('parseWebCaptureConfig names every problem at once: missing, mistyped, unknown, out of range', () => {
  const { exclude: _exclude, ...withoutExclude } = CONFIG
  const broken = {
    ...withoutExclude,
    platform: 'ios',
    server: { command: '', port: 70000, env: { PORT: 1 }, readyPath: 'health', readyTimeoutMs: 0 },
    viewports: [{ width: 390.5, height: 0, scale: 0 }],
    locales: { segment: 'lng', values: [] },
    settle: { intervalMs: 200, timeoutMs: 15000, identical: 1 },
    browser: 'chromium',
  }
  assert.throws(() => sigma.parseWebCaptureConfig(broken, HUB), {
    message: [
      'the web capture config is not valid:',
      '  server.env.PORT must be a string',
      '  exclude is missing',
      '  browser is not a setting',
      "  platform must be 'web'",
      '  server.command must not be empty',
      '  server.port must be a whole number from 1 to 65535, or null for a free one',
      "  server.readyPath must start with '/'",
      '  server.readyTimeoutMs must be a whole number of 1 or more',
      '  viewports[0].width must be a whole number of 1 or more',
      '  viewports[0].height must be a whole number of 1 or more',
      '  viewports[0].scale must be more than 0',
      "  locales.segment must be a dynamic segment, like '[lng]'",
      '  locales.values must name at least one locale',
      '  settle.identical must be a whole number of 2 or more',
    ].join('\n'),
  })
})

test('parseWebCaptureConfig refuses no viewport, and an excluded folder outside the app', () => {
  assert.throws(() => sigma.parseWebCaptureConfig({ ...CONFIG, viewports: [], exclude: ['../elsewhere', '/abs'] }, HUB), {
    message: [
      'the web capture config is not valid:',
      '  viewports must name at least one viewport',
      '  exclude[0] must be a folder of the app, relative to its root',
      '  exclude[1] must be a folder of the app, relative to its root',
    ].join('\n'),
  })
})

test('isWebCaptureConfig tells a web capture config from a React Native one by its platform', () => {
  assert.deepEqual([sigma.isWebCaptureConfig(CONFIG), sigma.isWebCaptureConfig({ devices: {} }), sigma.isWebCaptureConfig(null)], [true, false, false])
})

test('readWebCaptureConfig reads the file and resolves outDir from the hub it is given', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-web-config-'))
  const file = path.join(dir, 'capture.json')
  writeFileSync(file, JSON.stringify(CONFIG))
  assert.equal(sigma.readWebCaptureConfig(file, '/elsewhere/hub').outDir, '/elsewhere/hub/sigma/captures/site')
})

test('a web capture config may name its data scenarios: each page by route, its dynamic segments given values', () => {
  const data = {
    scenarios: [
      { name: 'filled', pages: [{ route: '/[lng]/guild/[[...slug]]', params: { slug: ['o1'] } }] },
      { name: 'empty', pages: [{ route: '/[lng]/guild/[[...slug]]', params: {} }], $comment: 'the teaser' },
    ],
  }
  assert.deepEqual(sigma.parseWebCaptureConfig({ ...CONFIG, data }, HUB).data, {
    scenarios: [
      { name: 'filled', pages: [{ route: '/[lng]/guild/[[...slug]]', params: { slug: ['o1'] } }] },
      { name: 'empty', pages: [{ route: '/[lng]/guild/[[...slug]]', params: {} }] },
    ],
  })
  // Left out, a config replays nothing.
  assert.equal(sigma.parseWebCaptureConfig(CONFIG, HUB).data, undefined)
  assert.throws(
    () =>
      sigma.parseWebCaptureConfig(
        {
          ...CONFIG,
          data: {
            scenarios: [
              { name: 'filled', pages: [{ route: 'guild', params: { slug: 'o1' } }] },
              { name: 'filled', pages: [] },
              { name: 'Bad name', pages: [{ route: '/x', params: {}, extra: 1 }] },
            ],
          },
        },
        HUB,
      ),
    {
      message: [
        'the web capture config is not valid:',
        '  data.scenarios[0].pages[0].params.slug must be a list of strings',
        '  data.scenarios[2].pages[0].extra is not a setting',
        "  data.scenarios[0].pages[0].route must start with '/'",
        '  data.scenarios[1].name filled is named twice',
        '  data.scenarios[1].pages must name at least one page',
        '  data.scenarios[2].name must be letters, digits, - and _',
      ].join('\n'),
    },
  )
})
