// grimoire · tests for what the board shows of a PR (spec D12): the "also changed in #NNN" badges of
// other open PRs on each state and component they reach, with when that was computed. Before and
// after are no longer the board's: the Changed view retired, the changes canvas shows them (D10).
//   Run:  node tools/sigma/tests/gate-board.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { FIXTURE_APP, FIXTURE_MANIFEST, NEEDS_DEPS, SITE_DIR, SITE_SETTINGS, catalogOf, openSite, sigma } from './support.mjs'

const PILL = 'components/atoms/pill/pill.tsx#Pill'
const OTHERS = {
  version: 1,
  app: 'mobile',
  branch: 'current',
  at: '2026-12-04T10:00:00.000Z',
  prs: [
    { number: 12, title: 'Pill padding', url: 'https://github.example/acme/app/pull/12', head: 'pill-padding', files: ['components/atoms/pill/pill.tsx'], states: [{ id: 'atoms-pill--time', platforms: ['ios', 'android'] }], components: [PILL] },
    { number: 15, title: 'Pill colour', url: 'https://github.example/acme/app/pull/15', head: 'pill-colour', files: ['components/atoms/pill/pill.tsx'], states: [{ id: 'atoms-pill--time', platforms: ['android'] }], components: [] },
  ],
  skipped: ['#13 comes from a fork: its changes were not read'],
}
const badgesIn = (node) => [...node.querySelectorAll('a.also-changed')].map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('title')])
const TITLE = (number, title) => `${title}: open PR #${number}, also changing this · computed 2026-12-04 10:00 UTC`

let built = null
const catalog = () => (built ??= catalogOf({ root: FIXTURE_APP, manifest: FIXTURE_MANIFEST }))

test('a state another open PR reaches carries a badge per PR on its story view, linked to the PR, saying when it was computed', { skip: NEEDS_DEPS }, () => {
  const doc = openSite(catalog(), FIXTURE_MANIFEST, '#/story/ios/atoms-pill--time', SITE_SETTINGS, OTHERS)
  // #15 reaches the state on Android only: the iOS view has #12 alone.
  assert.deepEqual(badgesIn(doc.querySelector('.story .bar')), [['also changed in #12', 'https://github.example/acme/app/pull/12', TITLE(12, 'Pill padding')]])
  // A state no PR reaches has none.
  const other = openSite(catalog(), FIXTURE_MANIFEST, '#/story/ios/molecules-toggletabs--first-active', SITE_SETTINGS, OTHERS)
  assert.deepEqual(badgesIn(other.querySelector('.story .bar')), [])
})

test("a component another open PR reaches carries the badge in its panel's head", { skip: NEEDS_DEPS }, () => {
  const doc = openSite(catalog(), FIXTURE_MANIFEST, `#/design-system?focus=${encodeURIComponent(PILL)}&panel=1`, SITE_SETTINGS, OTHERS)
  assert.deepEqual(badgesIn(doc.querySelector('.ds-panel-head')), [['also changed in #12', 'https://github.example/acme/app/pull/12', TITLE(12, 'Pill padding')]])
  const toggle = openSite(catalog(), FIXTURE_MANIFEST, `#/design-system?focus=${encodeURIComponent('components/molecules/toggle-tabs/toggle-tabs.tsx#ToggleTabs')}&panel=1`, SITE_SETTINGS, OTHERS)
  assert.deepEqual(badgesIn(toggle.querySelector('.ds-panel-head')), [])
})

test('a PR whose address is not https is badged without a link: the board never links another scheme', { skip: NEEDS_DEPS }, () => {
  const others = { ...OTHERS, prs: [{ ...OTHERS.prs[0], url: 'javascript:alert(1)' }, { ...OTHERS.prs[0], number: 16, url: 'http://github.example/acme/app/pull/16' }, { ...OTHERS.prs[0], number: 17, url: 'HTTPS://github.example/acme/app/pull/17' }] }
  const doc = openSite(catalog(), FIXTURE_MANIFEST, '#/story/ios/atoms-pill--time', SITE_SETTINGS, others)
  assert.deepEqual(
    [...doc.querySelector('.story .bar').querySelectorAll('.also-changed')].map((node) => [node.tagName, node.textContent, node.getAttribute('href'), node.getAttribute('title')]),
    [
      ['SPAN', 'also changed in #12', null, TITLE(12, 'Pill padding')],
      ['SPAN', 'also changed in #16', null, TITLE(16, 'Pill padding')],
      ['A', 'also changed in #17', 'HTTPS://github.example/acme/app/pull/17', TITLE(17, 'Pill padding')],
    ],
  )
})

const BASELINE_RECORD = {
  version: 1,
  at: '2026-12-04T11:00:00.000Z',
  since: '0123456789abcdef0123456789abcdef01234567',
  baseline: { ref: 'main', commit: '0123456789abcdef0123456789abcdef01234567', at: '2026-12-03T09:30:00.000Z' },
  files: ['components/atoms/pill/pill.tsx'],
  states: [{ id: 'atoms-pill--time', platform: 'ios', title: 'Atoms/Pill', name: 'Time', via: ['components/atoms/pill/pill.tsx'], before: { hash: 'b1', width: 4, height: 4 }, after: { hash: 'a1', width: 4, height: 4 }, status: 'captured', changed: true }],
}

test('a story whose picture the capture folder does not keep says so, not a broken image', { skip: NEEDS_DEPS }, async () => {
  // The browser fires error on an image whose file is not there: jsdom loads none, so it is fired here.
  const story = openSite(catalog(), FIXTURE_MANIFEST, '#/story/ios/atoms-pill--time', SITE_SETTINGS)
  const window = { width: 4, height: 4, scale: 1, fontScale: 1 }
  const root = { type: 'RCTView', testID: null, className: null, style: {}, text: null, owners: [], box: { x: 0, y: 0, width: 4, height: 4 }, children: [] }
  story.defaultView.CANVAS_STORY('ios/atoms-pill--time', { id: 'atoms-pill--time', title: 'Atoms/Pill', name: 'Time', platform: 'ios', device: 'iPhone 18 Pro', image: { url: '../images/gone.png', width: 4, height: 4 }, window, nodes: sigma.flattenTree({ storyId: 'atoms-pill--time', platform: 'ios', window, root }), sources: {} })
  await new Promise((resolve) => setImmediate(resolve))
  const img = story.querySelector('#frame img')
  img.dispatchEvent(new story.defaultView.Event('error'))
  assert.equal(story.querySelector('#frame img'), null)
  assert.equal(story.querySelector('#frame .no-picture').textContent, 'No picture kept: see the app canvas')
})

test('the site carries the other open PRs when the capture holds others.json; a gated recapture adds no Changed view, the changes canvas shows before and after', { skip: NEEDS_DEPS }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-others-site-'))
  // No story to draw: only the page and its data are looked at here.
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ ...FIXTURE_MANIFEST, stories: [] }))
  writeFileSync(path.join(dir, 'others.json'), JSON.stringify(OTHERS))
  mkdirSync(path.join(dir, 'recaptures'), { recursive: true })
  writeFileSync(path.join(dir, 'recaptures', 'latest.json'), JSON.stringify(BASELINE_RECORD))
  sigma.writeSite(dir, catalog(), { settings: SITE_SETTINGS })
  const html = readFileSync(path.join(dir, 'site', 'index.html'), 'utf8')
  assert.match(html, /<script src="data\/others.js"><\/script>\n<script src="site.js"><\/script>/)
  assert.equal(readFileSync(path.join(dir, 'site', 'data', 'others.js'), 'utf8'), `window.SIGMA_OTHERS=${JSON.stringify(OTHERS)};\n`)
  assert.deepEqual(['changed.js', 'screens.js', path.join('data', 'changed.js')].filter((file) => existsSync(path.join(dir, 'site', file))), [])
})

test('the board of all apps opens on the first app’s design system, a gated app too: it has no Changed section', { skip: NEEDS_DEPS }, () => {
  const apps = [
    { name: 'mobile', kind: 'react-native', platforms: ['ios'], site: 'mobile/site/index.html', catalog: { components: [], screens: { screens: [] } }, states: 2 },
    { name: 'site', kind: 'web-next', platforms: ['web'], site: 'site/site/index.html', catalog: { components: [], screens: { screens: [] } }, states: 4 },
  ]
  assert.deepEqual(Object.keys(sigma.boardIndex(apps).apps[0]), ['name', 'kind', 'platforms', 'site', 'catalog', 'states', 'components', 'screens'])
  const { JSDOM } = createRequire(path.join(SITE_DIR, '..', 'node_modules', 'package.json'))('jsdom')
  const html = sigma.boardHtml({ title: 'Acme', index: sigma.boardIndex(apps) })
  const dom = new JSDOM(html.replace(/<script src="board.js"><\/script>/, ''), { url: 'file:///hub/sigma/captures/index.html#/site/changed', runScripts: 'outside-only' })
  dom.window.eval(dom.window.document.querySelector('script').textContent)
  dom.window.eval(readFileSync(path.join(SITE_DIR, 'board.js'), 'utf8'))
  const doc = dom.window.document
  // An old address to the Changed view lands on that app's design system.
  assert.equal(doc.querySelector('iframe').getAttribute('src'), 'site/site/index.html#/design-system')
  assert.deepEqual([...doc.querySelectorAll('.board-views a')].map((node) => [node.textContent, node.getAttribute('aria-current')]), [
    ['Design system', 'page'],
    ['Assets', null],
  ])
})
