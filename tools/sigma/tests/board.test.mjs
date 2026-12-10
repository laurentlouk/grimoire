// grimoire · tests for the board of all apps: `sigma build --hub` builds each app's board from its
// capture and writes one page that switches between them, with each app's screens, components and
// design system, and an index for agents where components are keyed by app and source file.
//   Run:  node tools/sigma/tests/board.test.mjs
// The end-to-end build needs Sigma's dependencies (npm ci --prefix tools/sigma) and skips without them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { FIXTURE_APP, NEEDS_DEPS, SIGMA, SITE_DIR, fixtureConfig, sigma, story, testPng } from './support.mjs'

const run = (args) => spawnSync(process.execPath, [SIGMA, ...args], { encoding: 'utf8' })

const component = (file, name) => ({ id: `${file}#${name}`, name, file })

/** Two apps that each have a `Button` in `components/button.tsx`, and a third with no capture yet. */
const APPS = [
  {
    name: 'mobile',
    kind: 'react-native',
    platforms: ['ios', 'android'],
    site: 'mobile/site/index.html',
    catalog: { components: [component('components/button.tsx', 'Button'), component('components/card.tsx', 'Card')], screens: { screens: [{ id: 'app/index.tsx' }] } },
    states: 12,
  },
  {
    name: 'site',
    kind: 'web-next',
    platforms: ['web'],
    site: '../site-captures/site/index.html',
    catalog: { components: [component('components/button.tsx', 'Button')], screens: { screens: [{ id: 'src/app/page.tsx' }, { id: 'src/app/about/page.tsx' }] } },
    states: 4,
  },
]

test("the board's index keys every component by app and source file, so two apps' same-named components never merge", () => {
  assert.deepEqual(sigma.boardIndex(APPS), {
    version: 1,
    apps: [
      { name: 'mobile', kind: 'react-native', platforms: ['ios', 'android'], site: 'mobile/site/index.html', catalog: 'mobile/site/data/catalog.json', states: 12, components: 2, screens: 1 },
      { name: 'site', kind: 'web-next', platforms: ['web'], site: '../site-captures/site/index.html', catalog: '../site-captures/site/data/catalog.json', states: 4, components: 1, screens: 2 },
    ],
    components: [
      { key: 'mobile:components/button.tsx#Button', app: 'mobile', name: 'Button', file: 'components/button.tsx' },
      { key: 'mobile:components/card.tsx#Card', app: 'mobile', name: 'Card', file: 'components/card.tsx' },
      { key: 'site:components/button.tsx#Button', app: 'site', name: 'Button', file: 'components/button.tsx' },
    ],
  })
})

/** The board page in jsdom, opened from disk at `hash`. */
const openBoard = (hash) => {
  const { JSDOM } = createRequire(path.join(SITE_DIR, '..', 'node_modules', 'package.json'))('jsdom')
  const html = sigma.boardHtml({ title: 'Acme', index: sigma.boardIndex(APPS) })
  const dom = new JSDOM(html.replace(/<script src="board.js"><\/script>/, ''), { url: `file:///hub/sigma/captures/index.html${hash}`, runScripts: 'outside-only' })
  dom.window.eval(dom.window.document.querySelector('script').textContent)
  dom.window.eval(readFileSync(path.join(SITE_DIR, 'board.js'), 'utf8'))
  return dom.window
}

test('the board opens on the first app’s design system, one tab per app and one link per section', { skip: NEEDS_DEPS }, () => {
  const win = openBoard('')
  const doc = win.document
  assert.equal(doc.querySelector('title').textContent, 'Acme · Sigma')
  assert.deepEqual([...doc.querySelectorAll('.board-apps button')].map((node) => [node.textContent, node.getAttribute('aria-selected')]), [
    ['mobile iOS · Android', 'true'],
    ['site Web', 'false'],
  ])
  assert.deepEqual([...doc.querySelectorAll('.board-views a')].map((node) => [node.textContent, node.getAttribute('href'), node.getAttribute('aria-current')]), [
    ['Design system', '#/mobile/design-system', 'page'],
    ['Assets', '#/mobile/assets', null],
  ])
  assert.equal(doc.querySelector('iframe').getAttribute('src'), 'mobile/site/index.html#/design-system')
})

test("switching app or section points the frame at that app's board, and the address keeps it", { skip: NEEDS_DEPS }, () => {
  const win = openBoard('#/site/design-system')
  const doc = win.document
  assert.equal(doc.querySelector('iframe').getAttribute('src'), '../site-captures/site/index.html#/design-system')
  // Every app has the same two sections: no Screens or Changed section, a recaptured app's neither.
  assert.deepEqual([...doc.querySelectorAll('.board-views a')].map((node) => node.textContent), ['Design system', 'Assets'])
  assert.deepEqual([...doc.querySelectorAll('.board-apps button')].map((node) => node.getAttribute('aria-selected')), ['false', 'true'])
  doc.querySelector('.board-apps button').dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
  assert.equal(win.location.hash, '#/mobile/design-system')
  win.dispatchEvent(new win.HashChangeEvent('hashchange'))
  assert.equal(doc.querySelector('iframe').getAttribute('src'), 'mobile/site/index.html#/design-system')
  assert.deepEqual([...doc.querySelectorAll('.board-views a')].map((node) => node.textContent), ['Design system', 'Assets'])
  // The retired sections' old addresses, and an unknown app, land on a design system.
  win.location.hash = '#/mobile/changed'
  win.dispatchEvent(new win.HashChangeEvent('hashchange'))
  assert.equal(doc.querySelector('iframe').getAttribute('src'), 'mobile/site/index.html#/design-system')
  win.location.hash = '#/site/screens'
  win.dispatchEvent(new win.HashChangeEvent('hashchange'))
  assert.equal(doc.querySelector('iframe').getAttribute('src'), '../site-captures/site/index.html#/design-system')
  win.location.hash = '#/nobody/assets'
  win.dispatchEvent(new win.HashChangeEvent('hashchange'))
  assert.equal(doc.querySelector('iframe').getAttribute('src'), 'mobile/site/index.html#/design-system')
})

/** A capture of one story of the fixture app, in `dir`. */
function writeCapture(dir) {
  const pill = story('atoms-pill--time', 'Atoms/Pill', 'Time', 'ios', { status: 'captured', hash: 'pillios' })
  pill.image = { hash: 'pillios', width: 4, height: 4 }
  const counts = { captured: 1, failed: 0, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 }
  const manifest = { version: 1, commit: 'c0ffee', treeHash: 'tree1', dirty: false, platforms: { ios: { device: 'iPhone 18 Pro', seconds: 1, clipSeconds: 0, counts } }, stories: [pill] }
  const tree = { storyId: pill.id, platform: 'ios', window: { width: 4, height: 4, scale: 1, fontScale: 1 }, root: { type: 'RCTView', testID: null, className: null, style: {}, text: null, owners: ['Pill'], box: { x: 0, y: 0, width: 4, height: 4 }, children: [] } }
  mkdirSync(path.join(dir, 'trees', 'ios'), { recursive: true })
  mkdirSync(path.join(dir, 'images'), { recursive: true })
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest))
  writeFileSync(path.join(dir, pill.tree), JSON.stringify(tree))
  writeFileSync(path.join(dir, 'images', 'pillios.png'), testPng(4, 4, () => [255, 0, 0, 255]))
}

test('sigma build --hub builds every captured app of the sigma block and the board of them all; an app not captured yet is named and left out', { skip: NEEDS_DEPS }, () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-board-'))
  const writeJson = (file, value) => {
    mkdirSync(path.dirname(path.join(hub, file)), { recursive: true })
    writeFileSync(path.join(hub, file), JSON.stringify(value))
  }
  writeJson('grimoire.config.json', {
    repos: [
      { name: 'first', path: FIXTURE_APP },
      { name: 'second', path: FIXTURE_APP },
      { name: 'third', path: FIXTURE_APP },
    ],
    sigma: {
      apps: ['first', 'second', 'third'].map((name) => ({ name, repo: name, kind: 'react-native', build: `sigma/${name}/build.json`, capture: null, exclude: [] })),
      out: 'sigma/captures',
      publish: { target: 'local' },
    },
  })
  for (const name of ['first', 'second', 'third']) writeJson(`sigma/${name}/build.json`, fixtureConfig({ site: { title: name, sampleText: 'Acme', storiesDir: 'stories', assetFolders: [] } }))
  writeCapture(path.join(hub, 'sigma', 'captures', 'first'))
  writeCapture(path.join(hub, 'sigma', 'captures', 'second'))

  const r = run(['build', '--hub', hub])
  assert.equal(r.status, 0, r.stderr)
  const out = path.join(hub, 'sigma', 'captures')
  assert.equal(r.stdout, `first: ${path.join(out, 'first', 'site', 'index.html')}\nsecond: ${path.join(out, 'second', 'site', 'index.html')}\nthird: not captured yet (no ${path.join(out, 'third', 'manifest.json')})\n${path.join(out, 'index.html')}\n`)
  const index = JSON.parse(readFileSync(path.join(out, 'board.json'), 'utf8'))
  assert.deepEqual(index.apps.map((app) => [app.name, app.site, app.states]), [
    ['first', 'first/site/index.html', 1],
    ['second', 'second/site/index.html', 1],
  ])
  assert.ok(index.components.some((entry) => entry.key === 'first:components/atoms/pill/pill.tsx#Pill'))
  assert.ok(index.components.some((entry) => entry.key === 'second:components/atoms/pill/pill.tsx#Pill'))
  assert.ok(existsSync(path.join(out, 'board.js')))
  // Each app's board carries its name, which its references start with.
  assert.match(readFileSync(path.join(out, 'second', 'site', 'index.html'), 'utf8'), /"app":"second"/)
  // At each build, the other open PRs are listed with gh (none here, tests never reach GitHub), and the board says why not.
  assert.deepEqual(JSON.parse(readFileSync(path.join(out, 'first', 'others.json'), 'utf8')).skipped, ['gh is not installed: other open PRs were not listed'])
})

test('sigma build --hub with no app captured fails, naming each', { skip: NEEDS_DEPS }, () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-board-'))
  mkdirSync(path.join(hub, 'sigma', 'a'), { recursive: true })
  writeFileSync(path.join(hub, 'grimoire.config.json'), JSON.stringify({ sigma: { apps: [{ name: 'a', repo: '.', kind: 'web-next', build: 'sigma/a/build.json', capture: null, exclude: [] }], out: 'sigma/captures', publish: { target: 'local' } } }))
  writeFileSync(path.join(hub, 'sigma', 'a', 'build.json'), JSON.stringify(fixtureConfig()))
  const r = run(['build', '--hub', hub])
  assert.deepEqual({ status: r.status, stderr: r.stderr }, { status: 1, stderr: `sigma build: no app of the sigma block is captured yet: a has no ${path.join(hub, 'sigma', 'captures', 'a', 'manifest.json')}\n` })
})

test('sigma build names its app with --name, else after its build config folder', { skip: NEEDS_DEPS }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-board-'))
  writeCapture(dir)
  mkdirSync(path.join(dir, 'cfg', 'phone'), { recursive: true })
  const config = path.join(dir, 'cfg', 'phone', 'build.json')
  writeFileSync(config, JSON.stringify(fixtureConfig()))
  assert.equal(run(['build', dir, '--app', FIXTURE_APP, '--config', config]).status, 0)
  assert.match(readFileSync(path.join(dir, 'site', 'index.html'), 'utf8'), /"app":"phone"/)
  assert.equal(run(['build', dir, '--app', FIXTURE_APP, '--config', config, '--name', 'handset']).status, 0)
  assert.match(readFileSync(path.join(dir, 'site', 'index.html'), 'utf8'), /"app":"handset"/)
})
