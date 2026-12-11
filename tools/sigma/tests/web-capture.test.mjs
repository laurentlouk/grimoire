// grimoire · tests for a web capture end to end: the fixture app's dev server started, each page
// opened in Chromium in each locale and viewport, settled, its tree read, the manifest written.
// They need Playwright's Chromium (sigma install-browser --yes): without it they skip, as the
// tests that read a project skip without Sigma's dependencies; under sigma:verify they fail instead.
//   Run:  node tools/sigma/tests/web-capture.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { FIXTURES, SIGMA, needsChromium, sigma } from './support.mjs'

const WEB_APP = path.join(FIXTURES, 'web-app')
const NEEDS_CHROMIUM = needsChromium()

const configFor = (out, serverEnv = {}) => ({
  platform: 'web',
  server: { command: 'node server.mjs', port: null, env: serverEnv, readyPath: '/terms', readyTimeoutMs: 20000 },
  viewports: [
    { width: 390, height: 844, scale: 2 },
    { width: 800, height: 600, scale: 1 },
  ],
  locales: { segment: '[lng]', values: ['en', 'fr'] },
  exclude: ['src/components/story'],
  network: { allow: [], ignore: ['analytics.invalid'] },
  settle: { intervalMs: 100, timeoutMs: 10000, identical: 3 },
  outDir: out,
})

const argsFor = (out) => ({ app: WEB_APP, out: null, only: null, resume: false, again: false, yes: false })

test('a web capture opens every page in each locale and viewport, and writes the manifest, trees and images', { skip: NEEDS_CHROMIUM, timeout: 120000 }, async () => {
  const out = mkdtempSync(path.join(tmpdir(), 'sigma-web-capture-'))
  const lines = []
  const code = await sigma.runWebCapture({ args: argsFor(out), config: configFor(out), log: (line) => lines.push(line), warn: (line) => lines.push(line) })
  assert.equal(code, 0, lines.join('\n'))
  const manifest = JSON.parse(readFileSync(path.join(out, 'manifest.json'), 'utf8'))
  assert.deepEqual(Object.keys(manifest.platforms), ['web'])
  assert.match(manifest.platforms.web.device, /^Chromium \d+\./)
  assert.deepEqual(manifest.platforms.web.counts, { captured: 6, failed: 4, quarantined: 3, rendersNothing: 0, clips: 0, clipFailures: 0 })
  assert.deepEqual(
    manifest.stories.map((story) => [story.id, story.title, story.name, story.level, story.status, story.failure, story.quarantine && { reason: story.quarantine.reason, owner: story.quarantine.owner }]),
    [
      ['en-about--390x844', 'Pages/[lng]/about', 'en · 390×844', 'pages', 'captured', null, null],
      ['en-about--800x600', 'Pages/[lng]/about', 'en · 800×600', 'pages', 'captured', null, null],
      ['en-old--390x844', 'Pages/[lng]/old', 'en · 390×844', 'pages', 'failed', { class: 'redirected', reason: 'the page went to /en instead of /en/old' }, null],
      ['en-old--800x600', 'Pages/[lng]/old', 'en · 800×600', 'pages', 'failed', { class: 'redirected', reason: 'the page went to /en instead of /en/old' }, null],
      ['fr-about--390x844', 'Pages/[lng]/about', 'fr · 390×844', 'pages', 'captured', null, null],
      ['fr-about--800x600', 'Pages/[lng]/about', 'fr · 800×600', 'pages', 'captured', null, null],
      ['fr-old--390x844', 'Pages/[lng]/old', 'fr · 390×844', 'pages', 'failed', { class: 'redirected', reason: 'the page went to /en instead of /fr/old' }, null],
      ['fr-old--800x600', 'Pages/[lng]/old', 'fr · 800×600', 'pages', 'failed', { class: 'redirected', reason: 'the page went to /en instead of /fr/old' }, null],
      ['lng', 'Pages/[lng]', 'not captured', 'pages', 'quarantined', null, { reason: 'reaches src/components/story, left out of the board', owner: 'sigma web driver' }],
      ['lng-news', 'Pages/[lng]/news', 'not captured', 'pages', 'quarantined', null, { reason: 'needs data (no seam): reaches sanity via next-sanity (src/sanity/client.ts)', owner: 'sigma web driver' }],
      ['lng-post-slug', 'Pages/[lng]/post/[slug]', 'not captured', 'pages', 'quarantined', null, { reason: 'needs data: no data scenario names /[lng]/post/[slug] (its path has [slug])', owner: 'sigma web driver' }],
      ['terms--390x844', 'Pages/terms', '390×844', 'pages', 'captured', null, null],
      ['terms--800x600', 'Pages/terms', '800×600', 'pages', 'captured', null, null],
    ],
  )
  for (const story of manifest.stories.filter((entry) => entry.status === 'captured')) assert.ok(existsSync(path.join(out, 'images', `${story.image.hash}.png`)), story.id)

  const phone = JSON.parse(readFileSync(path.join(out, 'trees', 'web', 'en-about--390x844.json'), 'utf8'))
  const nodes = []
  const visit = (node) => {
    nodes.push(node)
    node.children.forEach(visit)
  }
  visit(phone.root)
  const story = manifest.stories.find((entry) => entry.id === 'en-about--390x844')
  assert.deepEqual(phone.window, { width: story.image.width / 2, height: story.image.height / 2, scale: 2, fontScale: 1, viewport: { width: 390, height: 844 } })
  assert.equal(phone.root.type, 'html')
  const join = nodes.find((node) => node.testID === 'join')
  assert.deepEqual({ owners: join.owners, text: join.text, className: join.className, backgroundColor: join.style.backgroundColor, borderRadius: join.style.borderRadius }, {
    owners: ['Layout', 'About', 'Container', 'Button'],
    text: 'Join',
    className: 'primary',
    backgroundColor: 'rgb(17, 24, 39)',
    borderRadius: 8,
  })
  const later = nodes.find((node) => node.text === 'Later')
  assert.notEqual(later.ownerKeys[3], join.ownerKeys[3], 'the two buttons are two instances')
  const heading = nodes.find((node) => node.type === 'h1')
  assert.deepEqual({ owners: heading.owners, fontSize: heading.style.fontSize, fontFamily: heading.style.fontFamily }, { owners: ['Layout', 'About', 'Container', 'Heading'], fontSize: 32, fontFamily: 'Arial' })
  const desktopHeading = (() => {
    const tree = JSON.parse(readFileSync(path.join(out, 'trees', 'web', 'en-about--800x600.json'), 'utf8'))
    const found = []
    const walk = (node) => (node.type === 'h1' ? found.push(node) : node.children.forEach(walk))
    walk(tree.root)
    return found[0]
  })()
  assert.equal(desktopHeading.style.fontSize, 48, 'clamp(32px, 6vw, 72px) at 800 px wide')
  assert.deepEqual(nodes.find((node) => node.className === 'band').gradients.map((gradient) => gradient.stops.map((stop) => stop.color)), [['rgb(17, 24, 39)', 'rgb(250, 250, 250)']])
  assert.ok(lines.some((line) => /^\[1\/\d+\] web en-about--390x844 captured/.test(line)), lines.join('\n'))
})

test('a web capture keeps the font and the same-origin image a page drew, by content, and its tree names them', { skip: NEEDS_CHROMIUM, timeout: 120000 }, async () => {
  const out = mkdtempSync(path.join(tmpdir(), 'sigma-web-capture-'))
  const lines = []
  const config = { ...configFor(out), viewports: [{ width: 390, height: 844, scale: 2 }], locales: { segment: '[lng]', values: ['en'] } }
  const code = await sigma.runWebCapture({ args: { ...argsFor(out), only: 'about|terms' }, config, log: (line) => lines.push(line), warn: (line) => lines.push(line) })
  assert.equal(code, 0, lines.join('\n'))
  const font = readFileSync(path.join(WEB_APP, 'public', 'fonts', 'fixture.ttf'))
  const logo = readFileSync(path.join(WEB_APP, 'public', 'images', 'logo.svg'))
  const fontFile = `fonts/${createHash('sha256').update(font).digest('hex').slice(0, 16)}.ttf`
  const logoFile = `assets/${createHash('sha256').update(logo).digest('hex').slice(0, 16)}.svg`
  const about = JSON.parse(readFileSync(path.join(out, 'trees', 'web', 'en-about--390x844.json'), 'utf8'))
  assert.deepEqual(about.web, { images: { '/images/logo.svg': { file: logoFile } }, fonts: [{ family: 'Fixture', weight: 400, italic: false, file: fontFile }] })
  assert.deepEqual(readFileSync(path.join(out, fontFile)), font)
  assert.deepEqual(readFileSync(path.join(out, logoFile)), logo)
  // A page that loads no font of its own and draws no image of its own keeps nothing; the image of another host is not its own.
  const terms = JSON.parse(readFileSync(path.join(out, 'trees', 'web', 'terms--390x844.json'), 'utf8'))
  assert.deepEqual(terms.web, { images: {}, fonts: [] })
})

test('a web capture refuses a production build: the run stops and names it', { skip: NEEDS_CHROMIUM, timeout: 120000 }, async () => {
  const out = mkdtempSync(path.join(tmpdir(), 'sigma-web-capture-'))
  await assert.rejects(sigma.runWebCapture({ args: { ...argsFor(out), only: 'about' }, config: configFor(out, { FIXTURE_BUNDLE_TYPE: '0' }), log: () => undefined, warn: () => undefined }), {
    message: '/en/about was drawn by a production build of React: component names are minified there, so Sigma captures a development build only (the dev server)',
  })
})

test('Ctrl-C while the dev server is still starting stops it, what it started included, and ends the run with 130', { skip: NEEDS_CHROMIUM, timeout: 60000 }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-web-interrupt-'))
  const pids = path.join(dir, 'pids')
  // A server that starts a child and never answers its ready path.
  const command = `node -e "setInterval(() => {}, 1000)" & echo $! > ${pids}; node -e "setInterval(() => {}, 1000)"`
  const config = { ...configFor(path.join(dir, 'out')), server: { command, port: null, env: {}, readyPath: '/terms', readyTimeoutMs: 50000 } }
  const script = `import * as sigma from ${JSON.stringify(SIGMA)}
await sigma.runWebCapture({ args: ${JSON.stringify(argsFor(path.join(dir, 'out')))}, config: ${JSON.stringify(config)}, log: () => undefined, warn: () => undefined })`
  const run = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: 'ignore' })
  const exited = new Promise((resolve) => run.once('exit', (code) => resolve(code)))
  const until = Date.now() + 30000
  while (!(existsSync(pids) && readFileSync(pids, 'utf8').trim() !== '')) {
    if (Date.now() > until) assert.fail('the dev server never started')
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  const child = Number(readFileSync(pids, 'utf8').trim())
  run.kill('SIGINT')
  assert.equal(await exited, 130)
  const gone = Date.now() + 10000
  for (;;) {
    try {
      process.kill(child, 0)
    } catch {
      break
    }
    if (Date.now() > gone) assert.fail(`the dev server's child ${child} is still running`)
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
})
