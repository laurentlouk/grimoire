// grimoire · tests for the fidelity measure (#281): each screen artboard drawn offline in Chromium at
// the device's density, compared pixel by pixel with the screenshot the capture took of the state,
// the status bar and home indicator left out, each differing pixel put in a named category or
// reported unexplained as boxes in points.
//   Run:  node tools/sigma/tests/canvas-fidelity.test.mjs
// The capture is faked: its screenshots are drawn here, as a device would have drawn the trees.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { NEEDS_DEPS, needsChromium, sigma, story, testPng } from './support.mjs'
import { appRepo, git, versionKeyOf } from './gate-support.mjs'
import { init, initHub, json, node } from './canvas-support.mjs'

const box = (x, y, width, height) => ({ x, y, width, height })
/** A raster of `width` × `height` pixels, each `pixel(x, y)`, as decodePng gives one. */
const raster = (width, height, pixel) => {
  const rgba = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rgba.set(pixel(x, y), (y * width + x) * 4)
  return { width, height, rgba }
}
const WHITE = [255, 255, 255, 255]
const BLACK = [0, 0, 0, 255]

test('the measure leaves the safe area out, puts each differing pixel in its category and reports the rest as boxes in points', { skip: NEEDS_DEPS }, () => {
  const tree = {
    storyId: 'screens-home--default',
    platform: 'ios',
    window: { width: 20, height: 20, scale: 1, fontScale: 1, insets: { top: 2, right: 0, bottom: 1, left: 0 } },
    root: node('RCTView', ['Home'], {}, {
      box: box(0, 0, 20, 20),
      children: [
        node('RCTText', ['Home'], {}, { text: 'Hi', box: box(2, 4, 6, 3) }),
        node('RCTView', ['Home'], { shadowColor: '#000000', shadowOpacity: 0.3, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } }, { box: box(12, 12, 4, 4) }),
      ],
    }),
  }
  const shot = raster(20, 20, (x, y) => {
    if (y < 2 || y === 19) return BLACK // the status bar and the home indicator
    if (x === 3 && y === 5) return BLACK // a glyph's edge
    if (x === 10 && y === 13) return [200, 200, 200, 255] // the shadow's ring
    if (x >= 2 && x < 4 && y >= 14 && y < 16) return [255, 0, 0, 255] // nothing explains it
    if (x === 0 && y === 10) return [254, 253, 255, 255] // within the tolerance
    return WHITE
  })
  const measured = sigma.measureFidelity({ app: 'mobile', id: 'screens-home--default', artboard: 'screens/project/screens-home--default.dc.html', tree, drawn: raster(20, 20, () => WHITE), shot, moving: false })
  assert.deepEqual(measured, {
    app: 'mobile',
    id: 'screens-home--default',
    artboard: 'screens/project/screens-home--default.dc.html',
    scale: 1,
    leftOut: { top: 2, right: 0, bottom: 1, left: 0, from: 'window' },
    sizes: null,
    compared: 20 * 17,
    differing: 6,
    categories: [
      // The ring a 2-point shadow one point down casts: 3 points round the 4-point box.
      { key: 'shadow', name: 'native blur or shadow', region: 10 * 10 - 4 * 4, differing: 1, share: 0.011905, threshold: 1, holds: true },
      // The text's box and a point round it.
      { key: 'text', name: 'text anti-aliasing (iOS CoreText vs Chrome)', region: 8 * 5, differing: 1, share: 0.025, threshold: 0.25, holds: true },
      { key: 'motion', name: 'an animation sampled mid-frame', region: 0, differing: 0, share: 0, threshold: 1, holds: true },
    ],
    unexplained: { differing: 4, boxes: [box(0, 12, 4, 4)] },
    matches: false,
  })
  assert.equal(
    sigma.formatFidelity({ states: [measured], skipped: [{ app: 'mobile', id: 'screens-gone--default', why: 'the capture folder holds no tree of it' }] }),
    [
      'A pixel differs when a channel differs by more than 2 of 255.',
      'mobile/screens-home--default: 1.76% of 340 pixels differ (6); left out: 2 pt at the top, 1 pt at the bottom',
      '  native blur or shadow: 1.19% of its 84 pixels differ (1), threshold 100.00%: holds',
      '  text anti-aliasing (iOS CoreText vs Chrome): 2.50% of its 40 pixels differ (1), threshold 25.00%: holds',
      '  an animation sampled mid-frame: 0.00% of its 0 pixels differ (0), threshold 100.00%: holds',
      '  unexplained: 4 pixels in 0,12 4×4 pt',
      '  does not match',
      'mobile/screens-gone--default: not measured: the capture folder holds no tree of it',
      '',
    ].join('\n'),
  )
})

test('a state the capture took moving is explained whole by the animation, and a capture with no insets compares the whole screen', { skip: NEEDS_DEPS }, () => {
  const tree = { storyId: 's', platform: 'ios', window: { width: 4, height: 4, scale: 2, fontScale: 1 }, root: node('RCTView', [], {}, { box: box(0, 0, 4, 4) }) }
  const measured = sigma.measureFidelity({ app: 'mobile', id: 's', artboard: 'a.dc.html', tree, drawn: raster(8, 8, () => WHITE), shot: raster(8, 9, (x) => (x < 4 ? BLACK : WHITE)), moving: true })
  assert.equal(measured.leftOut, null)
  assert.deepEqual(measured.sizes, { drawn: { width: 8, height: 8 }, shot: { width: 8, height: 9 } })
  assert.equal(measured.compared, 64)
  assert.deepEqual(measured.categories.find((category) => category.key === 'motion'), { key: 'motion', name: 'an animation sampled mid-frame', region: 64, differing: 32, share: 0.5, threshold: 1, holds: true })
  assert.deepEqual(measured.unexplained, { differing: 0, boxes: [] })
  // The sizes differ: no match, whatever the pixels say.
  assert.equal(measured.matches, false)
})

const WINDOW = { width: 60, height: 40, scale: 2, fontScale: 1, insets: { top: 4, right: 0, bottom: 2, left: 0 } }
const NAVY = [32, 64, 128, 255]
const RED = [255, 0, 0, 255]
/** A screen: a navy page with a red block at `x` points. */
const blockTree = (x) => node('RCTView', ['Home'], { flex: 1, backgroundColor: '#204080' }, {
  box: box(0, 0, 60, 40),
  children: [node('RCTView', ['Home'], { position: 'absolute', left: x, top: 10, width: 20, height: 10, backgroundColor: '#ff0000' }, { box: box(x, 10, 20, 10) })],
})
/** The device's screenshot of a block at `x` points, its status bar and home indicator black. */
const blockShot = (x) => testPng(120, 80, (px, py) => (py < 8 || py >= 76 ? BLACK : px >= x * 2 && px < (x + 20) * 2 && py >= 20 && py < 40 ? RED : NAVY))

/** A whole capture of the home screen's states: the device drew `shots`, the trees say `trees`. */
const blockCapture = (dir, app, trees, shots) => async () => {
  const stories = Object.entries(trees).map(([id, root]) => {
    const entry = story(id, 'Screens/Home', id.split('--')[1], 'ios', { status: 'captured', hash: `${id}-image` })
    json(path.join(dir, 'results', 'ios', `${id}.json`), { ...entry, versionKey: versionKeyOf(app) })
    json(path.join(dir, entry.tree), { storyId: id, platform: 'ios', window: WINDOW, root })
    mkdirSync(path.join(dir, 'images'), { recursive: true })
    writeFileSync(path.join(dir, 'images', `${id}-image.png`), shots[id])
    return entry
  })
  const counts = { captured: stories.length, failed: 0, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 }
  json(path.join(dir, 'manifest.json'), { version: 1, commit: git(app, 'rev-parse', 'HEAD'), treeHash: git(app, 'rev-parse', 'HEAD^{tree}'), dirty: false, platforms: { ios: { device: 'iPhone 18 Pro', seconds: 1, clipSeconds: 0, counts } }, stories })
  return 0
}

/** `sigma init --fidelity` on a fresh hub whose device drew the home screen's block at `shownAt` points. */
const initMeasured = async (shownAt) => {
  const app = appRepo()
  const { hub, dir } = initHub(app)
  const id = 'screens-home--default'
  const { report, text } = await init(hub, blockCapture(dir, app, { [id]: blockTree(10) }, { [id]: blockShot(shownAt) }), { fidelity: true })
  assert.equal(report.status, 'done')
  assert.deepEqual(report.apps[0].fidelity.skipped, [])
  // The screenshots served the measure only: init deletes them after it.
  assert.equal(existsSync(path.join(dir, 'images')), false)
  return { measured: report.apps[0].fidelity.states, text }
}

test('sigma init --fidelity draws each screen state offline at the device density and measures it against its screenshot before the pictures go', { skip: NEEDS_DEPS || needsChromium(), timeout: 120_000 }, async () => {
  const same = await initMeasured(10)
  assert.deepEqual(same.measured.map((state) => ({ id: state.id, compared: state.compared, differing: state.differing, sizes: state.sizes, matches: state.matches })), [{ id: 'screens-home--default', compared: 120 * 68, differing: 0, sizes: null, matches: true }])
  assert.equal(same.text.includes('mobile: fidelity: mobile/screens-home--default: 0.00% of 8160 pixels differ (0); left out: 4 pt at the top, 2 pt at the bottom'), true)
  // On the device the block sat 4 points further right than its tree says: 4 points of its 10 on
  // each side differ, 2 pixels a point (2 × 8 × 20), boxed by 8-pixel cells.
  const moved = await initMeasured(14)
  assert.deepEqual(moved.measured.map((state) => ({ differing: state.differing, unexplained: state.unexplained, matches: state.matches })), [{ differing: 320, unexplained: { differing: 320, boxes: [box(8, 8, 8, 12), box(28, 8, 8, 12)] }, matches: false }])
})

test('sigma fidelity says a state is not measured once init has deleted its screenshot', { skip: NEEDS_DEPS || needsChromium(), timeout: 120_000 }, async () => {
  const app = appRepo()
  const { hub, dir } = initHub(app)
  await init(hub, blockCapture(dir, app, { 'screens-home--default': blockTree(10) }, { 'screens-home--default': blockShot(10) }))
  const report = await sigma.runFidelity({ hub, app: null, states: [], log: () => {} })
  assert.deepEqual(report, { states: [], skipped: [{ app: 'mobile', id: 'screens-home--default', why: 'no screenshot of it in the capture folder: sigma init deletes them; run it with --fidelity, or sigma capture first' }] })
})
