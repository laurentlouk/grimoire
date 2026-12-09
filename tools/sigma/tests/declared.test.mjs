// grimoire · tests for the states an app's code declares, read without a device (declared.ts): what
// the gate compares a reached state with to tell a new one from a gone one. Every state the board
// holds counts, a page the capture journals as not captured included.
//   Run:  node tools/sigma/tests/declared.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { FIXTURES, sigma } from './support.mjs'

const DATA_APP = path.join(FIXTURES, 'web-data-app')

/** A web app of a hub, its capture config written whole. */
const webApp = () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-declared-'))
  const captureConfig = path.join(hub, 'capture.json')
  writeFileSync(
    captureConfig,
    JSON.stringify({
      platform: 'web',
      server: { command: 'node server.mjs', port: null, env: {}, readyPath: '/en/about', readyTimeoutMs: 20000 },
      viewports: [{ width: 390, height: 844, scale: 2 }],
      locales: { segment: '[lng]', values: ['en'] },
      exclude: [],
      network: { allow: [], ignore: [] },
      settle: { intervalMs: 100, timeoutMs: 10000, identical: 3 },
      outDir: path.join(hub, 'out'),
    }),
  )
  return { hub, app: { name: 'site', kind: 'web-next', root: DATA_APP, buildConfig: path.join(hub, 'build.json'), captureConfig, captureDir: path.join(hub, 'out'), exclude: [] } }
}

test('a web app declares each page state it plans and each page its capture journals as not captured (one that needs data, or a dynamic one no scenario fills)', async () => {
  const { hub, app } = webApp()
  assert.deepEqual(await sigma.declaredStates(app, hub), [
    { id: 'en-about--390x844', file: 'src/app/[lng]/about/page.tsx', kind: 'route' },
    { id: 'lng-guild-slug', file: 'src/app/[lng]/guild/[[...slug]]/page.tsx', kind: 'route' },
    { id: 'lng-news', file: 'src/app/[lng]/news/page.tsx', kind: 'route' },
    { id: 'lng-team-member', file: 'src/app/[lng]/team/[member]/page.tsx', kind: 'route' },
  ])
})

test('an app with no capture config declares nothing: nothing captures it', async () => {
  const { hub, app } = webApp()
  assert.deepEqual(await sigma.declaredStates({ ...app, captureConfig: null }, hub), [])
})
