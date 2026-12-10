// grimoire · tests for the design system canvas of the built site, opened in jsdom on the fixture app's catalog.
//   Run:  node tools/sigma/tests/design-system-view.test.mjs
// Needs Sigma's dependencies (npm ci --prefix tools/sigma); skips without them.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { button, catalogOf, click, FIXTURE_APP, FIXTURE_MANIFEST, NEEDS_DEPS, openSite as openSiteOn, texts } from './support.mjs'

const box = (x, y, width, height) => ({ x, y, width, height })

/** A story whose one painted node, owned by `owner`, sits at `at` in a 400x800 window. */
const treeOf = (owner, at) => ({
  storyId: 's',
  platform: 'ios',
  window: { width: 400, height: 800, scale: 2, fontScale: 1 },
  root: {
    type: 'RCTView', testID: null, className: null, style: {}, text: null, owners: [], box: box(0, 0, 400, 800),
    children: [{ type: 'RCTText', testID: null, className: null, style: {}, text: 'x', owners: [owner], box: at, children: [] }],
  },
})

let built = null
const catalog = () =>
  (built ??= catalogOf({
    root: FIXTURE_APP,
    manifest: FIXTURE_MANIFEST,
    treeOf: (story) => (story.id.startsWith('atoms-pill') ? treeOf('Pill', box(100, 300, 60, 20)) : treeOf('ToggleTabs', box(40, 100, 300, 50))),
  }))

const PILL = 'components/atoms/pill/pill.tsx#Pill'
const TOGGLE = 'components/molecules/toggle-tabs/toggle-tabs.tsx#ToggleTabs'

const openSite = (hash) => openSiteOn(catalog(), FIXTURE_MANIFEST, hash)

const frame = (doc, name) => {
  const found = [...doc.querySelectorAll('.ds-frame')].find((node) => node.querySelector('.frame-title')?.textContent === name)
  if (!found) throw new Error(`no frame for ${name}`)
  return found
}

describe('design system canvas', { skip: NEEDS_DEPS }, () => {
  test('has a panel per level, a frame per component with a story, and the others by name', () => {
    const doc = openSite('#/design-system')
    assert.deepEqual(texts(doc.querySelectorAll('.ds-level > h2')), [
      "Tokenswhat the captures draw, named after the token the code declares for it; orange is off-token. 1 colours, 1 text styles (1 off-token), 0 paints",
      'Atoms3 components, 0 without a story',
      'Molecules2 components, 1 without a story',
      'Organisms2 components, 2 without a story',
      'Other1 components, 1 without a story',
      'Stories no component claims3 stories',
    ])
    const framed = (level) => texts(doc.querySelectorAll(`#ds-level-${level} .ds-column .frame-title`)).sort()
    assert.deepEqual(framed('atoms'), ['Pill', 'Star', 'Text'])
    assert.deepEqual(framed('molecules'), ['ToggleTabs'])
    assert.deepEqual(framed('organisms'), [])
    assert.deepEqual(texts(doc.querySelectorAll('#ds-level-organisms .ds-nostory a')), ['Feed', 'FeedItem'])
    assert.deepEqual(texts(doc.querySelectorAll('#ds-level-molecules .ds-nostory h3')), ['No story yet (1)'])
  })

  test("stacks every variant in the component's frame, a captured one linking to its inspect view: no picture is cut for it", () => {
    const doc = openSite('#/design-system')
    const pill = frame(doc, 'Pill')
    assert.deepEqual(texts(pill.querySelectorAll('.variant-label')), ['Time', 'Experience'])
    // The app's Design System canvas draws the component (sigma init): the board cuts no crop.
    assert.equal(pill.querySelector('img'), null)
    const inspect = pill.querySelector('a.variant-inspect')
    assert.deepEqual([inspect?.textContent, inspect?.getAttribute('href')], ['Inspect on iOS', '#/story/ios/atoms-pill--time'])
    assert.equal(pill.querySelector('.variant-missing')?.textContent, 'Not captured: quarantined')
  })

  test('switches platform: a variant shows what that platform captured, or why not', () => {
    const doc = openSite('#/design-system')
    click(doc, button(doc, 'Android'))
    const pill = frame(doc, 'Pill')
    assert.equal(pill.querySelector('img'), null)
    assert.deepEqual(texts(pill.querySelectorAll('.variant-missing')), ['Not captured: failed', 'Not in this capture on Android'])
    assert.equal(button(doc, 'Android').getAttribute('aria-pressed'), 'true')
  })

  test('opens a side panel on a frame title, with import, props, composition, usage and tokens', () => {
    const doc = openSite('#/design-system')
    click(doc, frame(doc, 'Pill').querySelector('.frame-title'))
    const panel = doc.querySelector('.ds-panel')
    assert.equal(panel.hidden, false)
    assert.equal(panel.querySelector('h2')?.textContent, 'Pill')
    assert.deepEqual(texts(panel.querySelectorAll('.kv code')), ['components/atoms/pill/pill.tsx', 'import { Pill } from "@/components/atoms/pill";', 'Pill'])
    assert.deepEqual(
      [...panel.querySelectorAll('table tbody tr')].map((row) => texts(row.querySelectorAll('td'))),
      [
        ['label required', 'string', '', 'What the pill says.'],
        ['variant', '"time" | "XP"', '"time"', ''],
        ['size', 'number', '12', ''],
        ['tone', '"warm" | "cool"', '"warm"', ''],
        ['className', 'string', '', ''],
        ['onPress required', '(label: string) => void', '', ''],
      ],
    )
    assert.deepEqual(
      [...panel.querySelectorAll('.variant-row')].map((row) => texts(row.querySelectorAll('a, span, summary'))),
      [
        ['Time', '3 args'],
        ['Experience (quarantined)', '3 args'],
      ],
    )
    const chipsIn = (title) => texts([...panel.querySelectorAll('.ds-section')].find((node) => node.querySelector('h2')?.textContent === title)?.querySelectorAll('.chips .chip') ?? [])
    // Its text is drawn with no font of the app's: the system font, off-token.
    assert.deepEqual(chipsIn('Off-token values it draws'), ['system font · 14 · 400'])
    assert.deepEqual(chipsIn('Tokens it uses'), ['flex', 'font-bold', 'rounded-full', 'text-black', 'borderRadius: 9999', 'opacity: 0.5'])
    assert.equal(frame(doc, 'Pill').classList.contains('selected'), true)
  })

  test("links what a component composes and what uses it to that component's panel", () => {
    const doc = openSite(`#/design-system?focus=${encodeURIComponent(TOGGLE)}&panel=1`)
    const panel = doc.querySelector('.ds-panel')
    const linksIn = (title) => {
      const section = [...panel.querySelectorAll('.ds-section')].find((node) => node.querySelector('h2')?.textContent?.startsWith(title))
      return [...(section?.querySelectorAll('a') ?? [])].map((a) => a.textContent)
    }
    assert.deepEqual(linksIn('Composes'), ['Pill', 'Text'])
    assert.deepEqual(linksIn('Used by'), ['Feed'])
    click(doc, [...panel.querySelectorAll('.refs a')].find((a) => a.textContent === 'Pill'))
    assert.equal(panel.querySelector('h2')?.textContent, 'Pill')
  })

  test('opens straight on a component from the hash, panel closed unless asked', () => {
    const doc = openSite(`#/design-system?focus=${encodeURIComponent(PILL)}`)
    assert.equal(doc.querySelector('.ds-panel').hidden, true)
    assert.equal(frame(doc, 'Pill').classList.contains('selected'), true)
  })

  test('closes the panel', () => {
    const doc = openSite(`#/design-system?focus=${encodeURIComponent(PILL)}&panel=1`)
    click(doc, button(doc, '×'))
    assert.equal(doc.querySelector('.ds-panel').hidden, true)
  })

  test('zooms with the buttons and reports the zoom', () => {
    const doc = openSite('#/design-system?zoom=1')
    const world = doc.querySelector('.ds-world')
    assert.equal(doc.querySelector('.zoom-text')?.textContent, '100%')
    assert.equal(world.style.transform, 'translate(24px,24px) scale(1)')
    click(doc, button(doc, '+'))
    assert.equal(doc.querySelector('.zoom-text')?.textContent, '140%')
    click(doc, button(doc, '−'))
    click(doc, button(doc, '−'))
    assert.equal(doc.querySelector('.zoom-text')?.textContent, '71%')
  })

  test('marks what a search finds and dims the rest', () => {
    const doc = openSite('#/design-system')
    const search = doc.querySelector('input[type="search"]')
    const type = (value) => {
      search.value = value
      search.dispatchEvent(new doc.defaultView.Event('input'))
    }
    type('onpress')
    assert.deepEqual(texts(doc.querySelectorAll('.ds-frame.match .frame-title')), ['Pill'])
    assert.equal(doc.querySelector('.ds-world')?.classList.contains('searching'), true)
    type('opacity-50')
    assert.deepEqual(texts(doc.querySelectorAll('.ds-frame.match .frame-title')), ['ToggleTabs'])
    type('')
    assert.equal(doc.querySelectorAll('.ds-frame.match').length, 0)
    assert.equal(doc.querySelector('.ds-world')?.classList.contains('searching'), false)
  })

  test('lists the stories no component claims, each opening the story', () => {
    const doc = openSite('#/design-system')
    assert.deepEqual(
      [...doc.querySelectorAll('#ds-level-unmatched a')].map((a) => [a.textContent, a.getAttribute('href')]),
      [
        ['molecules-gone--default', '#/story/ios/molecules-gone--default'],
        ['screens-home--default', '#/story/ios/screens-home--default'],
        ['tools-probe--boxes', '#/story/ios/tools-probe--boxes'],
      ],
    )
  })
})

describe('views navigation', { skip: NEEDS_DEPS }, () => {
  test('is in the design system and the assets, each marking where you are; the screens and Changed views are retired, their old addresses land on the design system', () => {
    const assets = openSite('#/assets')
    assert.deepEqual(
      [...assets.querySelectorAll('nav.views a')].map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')]),
      [
        ['Design system', '#/design-system', null],
        ['Assets', '#/assets', 'page'],
      ],
    )
    for (const hash of ['', '#/screens', '#/changed', '#/design-system']) assert.equal(openSite(hash).querySelector('nav.views a[aria-current="page"]')?.textContent, 'Design system', hash)
  })

  test('brings a story opened from the canvas back to it, on the component you were at', async () => {
    const doc = openSite(`#/design-system?focus=${encodeURIComponent(PILL)}&panel=1`)
    click(doc, frame(doc, 'Pill').querySelector('a.variant-inspect'))
    doc.defaultView.dispatchEvent(new doc.defaultView.HashChangeEvent('hashchange'))
    await new Promise((resolve) => setTimeout(resolve, 50))
    const back = doc.querySelector('.story header a')
    assert.equal(back?.textContent, '← Design system')
    assert.equal(back?.getAttribute('href'), `#/design-system?focus=${encodeURIComponent(PILL)}&panel=1`)
  })
})
