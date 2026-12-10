// grimoire · tests for the motion clips of the built site: played in place on the design system canvas and in the inspect view.
//   Run:  node tools/sigma/tests/motion-view.test.mjs
// Needs Sigma's dependencies (npm ci --prefix tools/sigma); skips without them.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { button, catalogOf, click, fire, FIXTURE_APP, FIXTURE_MANIFEST, mediaCalls, NEEDS_DEPS, openSite } from './support.mjs'

const CLIP = { hash: 'c1c1', duration: 3, width: 602, height: 1310, bytes: 9 }
const CLIP_URL = '../clips/c1c1.mp4'

const box = (x, y, width, height) => ({ x, y, width, height })

const treeOf = (owner, at) => ({
  storyId: 's',
  platform: 'ios',
  window: { width: 400, height: 800, scale: 2, fontScale: 1 },
  root: {
    type: 'RCTView', testID: null, className: null, style: {}, text: null, owners: [], box: box(0, 0, 400, 800),
    children: [{ type: 'RCTText', testID: null, className: null, style: {}, text: 'x', owners: [owner], box: at, children: [] }],
  },
})

/** The fixture capture where the Pill's iOS stories have a clip: `time` beside its still, `xp` alone (skipped). */
const manifest = {
  ...FIXTURE_MANIFEST,
  stories: FIXTURE_MANIFEST.stories.map((story) => (story.platform === 'ios' && (story.id === 'atoms-pill--time' || story.id === 'atoms-pill--xp') ? { ...story, clip: CLIP } : story)),
}

let built = null
const catalog = () =>
  (built ??= catalogOf({
    root: FIXTURE_APP,
    manifest,
    treeOf: (story) => (story.id.startsWith('atoms-pill') ? treeOf('Pill', box(100, 300, 60, 20)) : treeOf('ToggleTabs', box(40, 100, 300, 50))),
  }))

const pillFrame = (doc) => {
  const found = [...doc.querySelectorAll('.ds-frame')].find((node) => node.querySelector('.frame-title')?.textContent === 'Pill')
  if (!found) throw new Error('no Pill frame')
  return found
}

const variantOf = (doc, name) => {
  const found = [...pillFrame(doc).querySelectorAll('.variant')].find((node) => node.querySelector('.variant-label')?.textContent === name)
  if (!found) throw new Error(`no variant ${name}`)
  return found
}

describe('motion in the design system canvas', { skip: NEEDS_DEPS }, () => {
  test('shows a variant that has a clip as the clip, its whole window, first frame first, with a play badge: no picture is cut for it', () => {
    const doc = openSite(catalog(), manifest, '#/design-system')
    const time = variantOf(doc, 'Time')
    assert.equal(time.querySelector('img'), null)
    assert.equal(time.querySelector('.variant-media').getAttribute('style'), 'width:400px;height:800px')
    assert.equal(time.querySelector('video')?.getAttribute('src'), `${CLIP_URL}#t=0.1`)
    assert.equal(time.querySelector('.motion-badge')?.textContent, '▶')
    assert.equal(time.querySelector('a.variant-image')?.getAttribute('href'), '#/story/ios/atoms-pill--time')
    assert.deepEqual(mediaCalls(doc), [])
  })

  test('plays the clip in place while hovered, looping and muted, and stops it when the pointer leaves', () => {
    const doc = openSite(catalog(), manifest, '#/design-system')
    const time = variantOf(doc, 'Time')
    const media = time.querySelector('.variant-media')
    const video = time.querySelector('video')
    fire(doc, media, 'mouseenter')
    assert.deepEqual([video.loop, video.muted], [true, true])
    assert.equal(video.getAttribute('style'), 'width: 400px; height: 800px; left: 0px; top: 0px;')
    assert.equal(time.querySelector('.motion-badge')?.textContent, '■ motion')
    assert.deepEqual(mediaCalls(doc), [`play ${CLIP_URL}#t=0.1`])
    fire(doc, media, 'mouseleave')
    assert.equal(time.querySelector('.motion-badge')?.textContent, '▶')
    assert.deepEqual(mediaCalls(doc), [`play ${CLIP_URL}#t=0.1`, `pause ${CLIP_URL}#t=0.1`])
  })

  test('keeps playing after the pointer leaves when the badge is clicked, without opening the inspect view', () => {
    const doc = openSite(catalog(), manifest, '#/design-system')
    const time = variantOf(doc, 'Time')
    const media = time.querySelector('.variant-media')
    const badge = time.querySelector('.motion-badge')
    fire(doc, media, 'mouseenter')
    click(doc, badge)
    fire(doc, media, 'mouseleave')
    assert.equal(badge.getAttribute('aria-pressed'), 'true')
    assert.equal(badge.textContent, '■ motion')
    assert.equal(doc.defaultView.location.hash, '#/design-system')
    click(doc, badge)
    assert.equal(badge.getAttribute('aria-pressed'), 'false')
    assert.equal(badge.textContent, '▶')
  })

  test("shows a skipped story's clip alone, first frame first, instead of 'not captured'", () => {
    const doc = openSite(catalog(), manifest, '#/design-system')
    const xp = variantOf(doc, 'Experience')
    assert.equal(xp.querySelector('.variant-missing'), null)
    assert.equal(xp.querySelector('img'), null)
    const video = xp.querySelector('video')
    // The clip's whole 400 x 800 window.
    assert.equal(video.getAttribute('src'), `${CLIP_URL}#t=0.1`)
    assert.equal(xp.querySelector('.variant-media').getAttribute('style'), 'width:400px;height:800px')
    assert.equal(xp.querySelector('a.variant-image')?.getAttribute('href'), '#/story/ios/atoms-pill--xp')
    fire(doc, xp.querySelector('.variant-media'), 'mouseenter')
    assert.deepEqual(mediaCalls(doc), [`play ${CLIP_URL}#t=0.1`])
  })

  test('switches platform: Android, with no clip, has no badge', () => {
    const doc = openSite(catalog(), manifest, '#/design-system')
    click(doc, button(doc, 'Android'))
    assert.equal(doc.querySelector('.motion-badge'), null)
    assert.equal(doc.querySelector('video'), null)
  })
})

describe('motion in the inspect view', { skip: NEEDS_DEPS }, () => {
  const DATA = {
    id: 'atoms-pill--time',
    title: 'Atoms/Pill',
    name: 'Time',
    platform: 'ios',
    device: 'iPhone 18 Pro',
    image: { url: '../images/pilltimeios.png', width: 800, height: 1600 },
    window: { width: 400, height: 800, scale: 2, fontScale: 1 },
    nodes: [],
  }

  test('plays the clip over the still, in the same frame, on a button, with its motion tag', async () => {
    const doc = openSite(catalog(), manifest, '#/story/ios/atoms-pill--time')
    doc.defaultView.CANVAS_STORY('ios/atoms-pill--time', DATA)
    await new Promise((resolve) => setImmediate(resolve))
    const frame = doc.querySelector('#frame')
    assert.equal(frame.querySelector('video'), null)
    assert.equal(doc.querySelector('.motion-tag'), null)
    click(doc, button(doc, '▶ Play motion'))
    const video = frame.querySelector('video')
    assert.equal(video.getAttribute('src'), CLIP_URL)
    assert.deepEqual([video.loop, video.muted], [true, true])
    assert.equal(doc.querySelector('.motion-tag')?.textContent, 'motion · 3 s, loops')
    assert.deepEqual(mediaCalls(doc), [`play ${CLIP_URL}`])
    // The still's boxes stay on top of the clip.
    assert.equal(frame.lastElementChild?.id, 'overlay')
    click(doc, button(doc, '■ Show still'))
    assert.equal(doc.querySelector('.motion-layer').hidden, true)
    assert.deepEqual(mediaCalls(doc), [`play ${CLIP_URL}`, `pause ${CLIP_URL}`])
  })

  test('opens a skipped story on its clip alone, with why it has no still', () => {
    const doc = openSite(catalog(), manifest, '#/story/ios/atoms-pill--xp')
    assert.equal(doc.querySelector('.empty-state'), null)
    assert.equal(doc.querySelector('.skipped')?.textContent, 'No still: loops')
    const video = doc.querySelector('video.motion-inspect')
    assert.equal(video.getAttribute('src'), CLIP_URL)
    assert.equal(video.hasAttribute('controls'), true)
    assert.equal(doc.querySelector('.motion-tag')?.textContent, 'motion · 3 s, loops')
  })

  test('says a story was not captured when it has neither a still nor a clip', () => {
    const doc = openSite(catalog(), manifest, '#/story/android/atoms-pill--time')
    assert.equal(doc.querySelector('.empty-state')?.textContent, 'That story was not captured on this platform.')
  })
})
