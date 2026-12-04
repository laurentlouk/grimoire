// grimoire · tests for "copy for Claude" in the story view: the inspect panel shows the selected
// element's reference and copies it with a one-line summary (component, file:line, what it is).
//   Run:  node tools/sigma/tests/copy-for-claude.test.mjs
// Needs Sigma's dependencies (npm ci --prefix tools/sigma); skips without them.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { button, catalogOf, click, FIXTURE_APP, FIXTURE_MANIFEST, NEEDS_DEPS, openSite, sigma, SITE_SETTINGS } from './support.mjs'

const leaf = (over) => ({ type: 'RCTView', testID: null, className: null, style: {}, text: null, owners: [], box: null, children: [], ...over })

/** A story: the root, the Pill, and its text drawn by a library component with no source in the app. */
const TREE = {
  storyId: 'atoms-pill--time',
  platform: 'ios',
  window: { width: 400, height: 800, scale: 2, fontScale: 1 },
  root: leaf({
    testID: 'story-root',
    box: { x: 0, y: 0, width: 400, height: 800 },
    children: [
      leaf({
        owners: ['Pill'],
        box: { x: 100, y: 300, width: 60, height: 20 },
        children: [leaf({ type: 'RCTText', owners: ['Pill', 'Animated(Anonymous)'], text: 'Time left before the orbit closes for good', box: { x: 104, y: 302, width: 52, height: 16 } })],
      }),
    ],
  }),
}

const DATA = {
  id: 'atoms-pill--time',
  title: 'Atoms/Pill',
  name: 'Time',
  platform: 'ios',
  device: 'iPhone 18 Pro',
  image: { url: '../images/pilltimeios.png', width: 800, height: 1600 },
  window: TREE.window,
  nodes: sigma.flattenTree(TREE),
  sources: { 'Animated(Anonymous)': null, Pill: 'components/atoms/pill/pill.tsx:14' },
}

/** The story view with DATA loaded, the element under (x, y) in points clicked; what the clipboard was handed is recorded. */
const openAt = (x, y, settings = { ...SITE_SETTINGS, app: 'mobile' }, clipboard = true) => {
  const catalog = catalogOf({ root: FIXTURE_APP, manifest: FIXTURE_MANIFEST })
  const doc = openSite(catalog, FIXTURE_MANIFEST, '#/story/ios/atoms-pill--time', settings)
  const win = doc.defaultView
  const copied = []
  if (clipboard) Object.defineProperty(win.navigator, 'clipboard', { value: { writeText: (text) => (copied.push(text), Promise.resolve()) }, configurable: true })
  else win.document.execCommand = (command) => (copied.push(`${command}: ${win.document.activeElement?.value}`), true)
  win.CANVAS_STORY('ios/atoms-pill--time', DATA)
  return new Promise((resolve) => setImmediate(resolve)).then(() => {
    const frame = doc.querySelector('#frame')
    frame.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 800 })
    frame.dispatchEvent(new win.MouseEvent('click', { bubbles: true, clientX: x, clientY: y }))
    return { doc, copied }
  })
}

describe('copy for Claude', { skip: NEEDS_DEPS }, () => {
  test("the panel shows the selected element's reference and its summary: the nearest owner the app declares, its file and line", async () => {
    const { doc } = await openAt(110, 308)
    const section = doc.querySelector('.copy-ref')
    assert.equal(section.querySelector('code').textContent, 'sigma://mobile/ios/atoms-pill--time#@story-root/Pill:RCTView/Animated(Anonymous):RCTText')
    assert.equal(section.querySelector('.ref-summary').textContent, 'Pill · components/atoms/pill/pill.tsx:14 · RCTText 52×16 pt "Time left before the orbit closes for…"')
  })

  test('the button copies the reference and the summary on one line, the reference first, and says it did', async () => {
    const { doc, copied } = await openAt(158, 319)
    click(doc, button(doc, 'Copy for Claude'))
    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(copied, ['sigma://mobile/ios/atoms-pill--time#@story-root/Pill:RCTView  Pill · components/atoms/pill/pill.tsx:14 · RCTView 60×20 pt'])
    assert.equal(doc.querySelector('.copy-ref button').textContent, 'Copied')
    assert.deepEqual(sigma.parseRef(copied[0]), { app: 'mobile', platform: 'ios', state: 'atoms-pill--time', path: '@story-root/Pill:RCTView' })
  })

  test('an element no app component owns is summed up by its type; without the clipboard API the copy goes through a selected text field', async () => {
    const { doc, copied } = await openAt(10, 10, { ...SITE_SETTINGS, app: 'mobile' }, false)
    assert.equal(doc.querySelector('.copy-ref .ref-summary').textContent, 'RCTView 400×800 pt')
    click(doc, button(doc, 'Copy for Claude'))
    assert.deepEqual(copied, ['copy: sigma://mobile/ios/atoms-pill--time#@story-root  RCTView 400×800 pt'])
  })

  test('a board built before apps had names still copies a reference, under the app name "app"', async () => {
    const { doc } = await openAt(10, 10, SITE_SETTINGS)
    assert.equal(doc.querySelector('.copy-ref code').textContent, 'sigma://app/ios/atoms-pill--time#@story-root')
  })
})
