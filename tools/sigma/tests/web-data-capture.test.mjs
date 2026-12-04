// grimoire · tests for a web capture with replayed data (spec D7), end to end: the fixture server
// started, the app's dev server started with its seam (API_GRAPHQL_URL) pointed there, each page that
// needs data opened once per scenario, the scenario selected before the page asks, and a request no
// recording answers failing its state, named. They need Playwright's Chromium, as web-capture's do.
//   Run:  node tools/sigma/tests/web-data-capture.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { FIXTURES, HAS_DEPS, sigma } from './support.mjs'

const DATA_APP = path.join(FIXTURES, 'web-data-app')
const HAS_CHROMIUM = HAS_DEPS && sigma.installedChromium(await sigma.loadPlaywright({ install: false })) !== null
const NEEDS_CHROMIUM = HAS_CHROMIUM ? false : "needs Playwright's Chromium: node tools/sigma/sigma.mjs install-browser --yes"

const ORBIT = (id) => ({ operation: 'Orbit', variables: { id } })

/** The recorded answers of the API: an orbit by default, none when empty, a failure in error, and a scenario that holds nothing of its own. */
const writeStore = (store) => {
  const write = (scenario, value) => {
    mkdirSync(path.join(store, scenario), { recursive: true })
    writeFileSync(path.join(store, scenario, 'answers.json'), JSON.stringify(value))
  }
  write('default', { answers: [{ request: ORBIT('o1'), response: { status: 200, json: { data: { orbit: { name: 'Sunset walk', participantCount: 3 } } } } }] })
  write('empty', { answers: [{ request: ORBIT('o1'), response: { status: 200, json: { data: { orbit: null } } } }] })
  write('error', { answers: [{ request: ORBIT('o1'), response: { status: 500, text: 'down' } }] })
  write('stale', { answers: [] })
}

const configFor = (out, scenarios) => ({
  platform: 'web',
  server: { command: 'node server.mjs', port: null, env: {}, readyPath: '/en/about', readyTimeoutMs: 20000 },
  viewports: [{ width: 390, height: 844, scale: 2 }],
  locales: { segment: '[lng]', values: ['en'] },
  exclude: [],
  network: { allow: [], ignore: [] },
  settle: { intervalMs: 100, timeoutMs: 10000, identical: 3 },
  outDir: out,
  ...(scenarios === undefined ? {} : { data: { scenarios } }),
})

const SCENARIOS = [
  { name: 'filled', pages: [{ route: '/[lng]/orbit/[[...slug]]', params: { slug: ['o1'] } }, { route: '/[lng]/team/[member]', params: { member: ['ada'] } }] },
  { name: 'empty', pages: [{ route: '/[lng]/orbit/[[...slug]]', params: { slug: ['o1'] } }] },
  { name: 'error', pages: [{ route: '/[lng]/orbit/[[...slug]]', params: { slug: ['o1'] } }] },
  { name: 'stale', pages: [{ route: '/[lng]/orbit/[[...slug]]', params: { slug: ['o2'] } }] },
]

const ENTRY = (store) => ({ kind: 'graphql', seam: 'API_GRAPHQL_URL', consent: true, from: null, store, include: true, devHosts: [], redact: [] })

const capture = async (config, data) => {
  const lines = []
  const code = await sigma.runWebCapture({ args: { app: DATA_APP, out: null, only: null, resume: false, again: false, yes: false }, config, data, log: (line) => lines.push(line), warn: (line) => lines.push(line) })
  assert.equal(code, 0, lines.join('\n'))
  return { manifest: JSON.parse(readFileSync(path.join(config.outDir, 'manifest.json'), 'utf8')), lines }
}

/** Every text a state's tree holds, in order. */
const textsOf = (out, id) => {
  const texts = []
  const visit = (node) => {
    if (node.text) texts.push(node.text)
    node.children.forEach(visit)
  }
  visit(JSON.parse(readFileSync(path.join(out, 'trees', 'web', `${id}.json`), 'utf8')).root)
  return texts
}

test('each page that needs data is captured in each scenario from the recorded answers, and a request no recording answers fails its state', { skip: NEEDS_CHROMIUM, timeout: 120000 }, async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'sigma-web-data-'))
  writeStore(path.join(root, 'store'))
  const out = path.join(root, 'out')
  const { manifest, lines } = await capture(configFor(out, SCENARIOS), { hub: root, entries: { 'api-graphql': ENTRY('store') } })
  assert.ok(lines.some((line) => /^replaying api-graphql: API_GRAPHQL_URL=http:\/\/127\.0\.0\.1:\d+\/api-graphql \(.+\/store\)$/.test(line)), lines.join('\n'))
  // A scenario with no folder of its own is answered by the default set, and the log says so.
  assert.deepEqual(lines.filter((line) => line.includes('has no answers of its own')), ["  scenario filled has no answers of its own: each source's default set answers it"])
  assert.deepEqual(
    manifest.stories.map((story) => [story.id, story.name, story.status, story.failure, story.quarantine && story.quarantine.reason]),
    [
      ['en-about--390x844', 'en · 390×844', 'captured', null, null],
      ['en-orbit-o1--empty--390x844', 'empty · en · 390×844', 'captured', null, null],
      ['en-orbit-o1--error--390x844', 'error · en · 390×844', 'captured', null, null],
      ['en-orbit-o1--filled--390x844', 'filled · en · 390×844', 'captured', null, null],
      ['en-orbit-o2--stale--390x844', 'stale · en · 390×844', 'failed', { class: 'replay-miss', reason: 'no recorded answer for graphql Orbit {"id":"o2"} (api-graphql, scenario stale)' }, null],
      ['en-team-ada--filled--390x844', 'filled · en · 390×844', 'captured', null, null],
      ['lng-news', 'not captured', 'quarantined', null, 'needs data (no seam): reaches sanity via next-sanity (src/sanity/client.ts)'],
    ],
  )
  // Each scenario's answers drew its page.
  assert.deepEqual(textsOf(out, 'en-orbit-o1--filled--390x844'), ['Sunset walk', '3 going'])
  assert.deepEqual(textsOf(out, 'en-orbit-o1--empty--390x844'), ['This orbit is not here'])
  assert.deepEqual(textsOf(out, 'en-orbit-o1--error--390x844'), ['Something went wrong'])
  assert.deepEqual(textsOf(out, 'en-team-ada--filled--390x844'), ['ada'])
  // The same request, three scenarios, three images.
  const hashes = manifest.stories.filter((story) => story.id.startsWith('en-orbit-o1--')).map((story) => story.image.hash)
  assert.equal(new Set(hashes).size, 3)
})

test('without the owner’s yes in the hub, nothing is replayed: the pages that need data are listed, the seam is not touched', { skip: NEEDS_CHROMIUM, timeout: 120000 }, async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'sigma-web-data-none-'))
  const out = path.join(root, 'out')
  const { manifest } = await capture(configFor(out, SCENARIOS), { hub: root, entries: { 'api-graphql': { ...ENTRY('store'), consent: false, include: false } } })
  assert.deepEqual(
    manifest.stories.map((story) => [story.id, story.status, story.quarantine && story.quarantine.reason]),
    [
      ['en-about--390x844', 'captured', null],
      ['en-team-ada--filled--390x844', 'captured', null],
      ['lng-news', 'quarantined', 'needs data (no seam): reaches sanity via next-sanity (src/sanity/client.ts)'],
      ['lng-orbit-slug', 'quarantined', 'needs data: reaches graphql endpoint API_GRAPHQL_URL (src/server/graphql.ts), which captures do not replay (sigma setup asks)'],
    ],
  )
})

test('sigma capture reads the owner’s data decisions from the hub’s sigma block entry that names its config', { skip: NEEDS_CHROMIUM, timeout: 120000 }, async () => {
  const { spawnSync } = await import('node:child_process')
  const { SIGMA } = await import('./support.mjs')
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-web-data-hub-'))
  writeStore(path.join(hub, 'sigma', 'site', 'data', 'api-graphql'))
  const config = { ...configFor('sigma/captures/site', [SCENARIOS[0]]), viewports: [{ width: 390, height: 844, scale: 1 }] }
  writeFileSync(path.join(hub, 'sigma', 'site', 'capture.json'), JSON.stringify(config))
  const block = { apps: [{ name: 'site', repo: 'site', kind: 'web-next', build: 'sigma/site/build.json', capture: 'sigma/site/capture.json', exclude: [], data: { 'api-graphql': ENTRY('sigma/site/data/api-graphql') } }], out: 'sigma/captures', publish: { target: 'local' } }
  writeFileSync(path.join(hub, 'grimoire.config.json'), JSON.stringify({ sigma: block }))
  const result = spawnSync(process.execPath, [SIGMA, 'capture', '--hub', hub, '--app', DATA_APP, '--config', path.join(hub, 'sigma', 'site', 'capture.json'), '--only', 'orbit'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  const manifest = JSON.parse(readFileSync(path.join(hub, 'sigma', 'captures', 'site', 'manifest.json'), 'utf8'))
  assert.deepEqual(manifest.stories.map((story) => [story.id, story.status]), [['en-orbit-o1--filled--390x844', 'captured']])
  assert.deepEqual(textsOf(path.join(hub, 'sigma', 'captures', 'site'), 'en-orbit-o1--filled--390x844'), ['Sunset walk', '3 going'])
})
