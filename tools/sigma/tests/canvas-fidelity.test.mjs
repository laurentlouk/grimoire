// grimoire · tests for the fidelity measure (#281): each screen artboard drawn offline in Chromium at
// the device's density, compared pixel by pixel with the screenshot the capture took of the state,
// the status bar and home indicator left out, each differing pixel put in a named category or
// reported unexplained as boxes in points.
//   Run:  node tools/sigma/tests/canvas-fidelity.test.mjs
// The capture is faked: its screenshots are drawn here, as a device would have drawn the trees.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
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

/** A category's threshold as the measure prints it. */
const thresholdOf = (key) => sigma.FIDELITY_CATEGORIES.find((category) => category.key === key).threshold
const percent = (share) => `${(Math.round(share * 10000) / 100).toFixed(2)}%`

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
        // Painted after the shadow, over its ring: its own colour, never the shadow's.
        node('RCTView', ['Home'], { backgroundColor: '#00ff00' }, { box: box(9, 9, 2, 2) }),
      ],
    }),
  }
  const drawn = raster(20, 20, (x, y) => (x === 4 && y === 5 ? BLACK : WHITE))
  const shot = raster(20, 20, (x, y) => {
    if (y < 2 || y === 19) return BLACK // the status bar and the home indicator
    if (x === 3 && y === 5) return BLACK // the glyph's edge, a pixel left of the drawing's
    if (x === 7 && y === 6) return BLACK // a glyph the drawing has nowhere near: not anti-aliasing
    if (x === 10 && y === 13) return [200, 200, 200, 255] // the shadow's ring
    if (x === 9 && y === 9) return [255, 0, 255, 255] // in the ring, but where the element after it paints
    if (x >= 2 && x < 4 && y >= 14 && y < 16) return [255, 0, 0, 255] // nothing explains it
    if (x === 0 && y === 10) return [254, 253, 255, 255] // within the tolerance
    return WHITE
  })
  const measured = sigma.measureFidelity({ app: 'mobile', id: 'screens-home--default', artboard: 'screens/project/screens-home--default.dc.html', tree, drawn, shot, moving: false })
  assert.deepEqual(measured, {
    app: 'mobile',
    id: 'screens-home--default',
    artboard: 'screens/project/screens-home--default.dc.html',
    scale: 1,
    leftOut: { top: 2, right: 0, bottom: 1, left: 0, from: 'window' },
    sizes: null,
    compared: 20 * 17,
    differing: 9,
    categories: [
      // The ring a 2-point shadow one point down casts: 3 points round the 4-point box, less the 2 × 2 painted over it.
      { key: 'shadow', name: 'native blur or shadow', region: 10 * 10 - 4 * 4 - 2 * 2, differing: 1, share: 0.0125, threshold: thresholdOf('shadow'), holds: true },
      // The text's box and a point round it: the two pixels of the glyph's edge set a pixel apart.
      { key: 'text', name: 'text anti-aliasing (iOS CoreText vs Chrome)', region: 8 * 5, differing: 2, share: 0.05, threshold: thresholdOf('text'), holds: true },
      { key: 'motion', name: 'an animation still moving', region: 0, differing: 0, share: 0, threshold: thresholdOf('motion'), holds: true },
    ],
    unexplained: { differing: 6, boxes: [box(4, 4, 4, 4), box(8, 8, 4, 4), box(0, 12, 4, 4)] },
    matches: false,
  })
  assert.equal(
    sigma.formatFidelity({ states: [measured], skipped: [{ app: 'mobile', id: 'screens-gone--default', why: 'the capture folder holds no tree of it' }], failed: [] }),
    [
      'A pixel differs when a channel differs by more than 2 of 255.',
      'mobile/screens-home--default: 2.65% of 340 pixels differ (9); left out: 2 pt at the top, 1 pt at the bottom',
      `  native blur or shadow: 1.25% of its 80 pixels differ (1), threshold ${percent(thresholdOf('shadow'))}: holds`,
      `  text anti-aliasing (iOS CoreText vs Chrome): 5.00% of its 40 pixels differ (2), threshold ${percent(thresholdOf('text'))}: holds`,
      `  an animation still moving: 0.00% of its 0 pixels differ (0), threshold ${percent(thresholdOf('motion'))}: holds`,
      '  unexplained: 6 pixels in 4,4 4×4 pt; 8,8 4×4 pt; 0,12 4×4 pt',
      '  does not match',
      'mobile/screens-gone--default: not measured: the capture folder holds no tree of it',
      '',
    ].join('\n'),
  )
})

test('each category can fail: a shadow ring, a blur, text or a moving element past its threshold does not match', { skip: NEEDS_DEPS }, () => {
  const tree = {
    storyId: 's',
    platform: 'ios',
    window: { width: 20, height: 20, scale: 1, fontScale: 1 },
    root: node('RCTView', [], {}, {
      box: box(0, 0, 20, 20),
      children: [
        node('RCTView', [], { shadowColor: '#000000', shadowOpacity: 0.3, shadowRadius: 2 }, { box: box(2, 2, 4, 4) }),
        node('RCTText', [], {}, { text: 'Hi', box: box(12, 2, 6, 3) }),
        node('RCTView', ['Animated(View)'], {}, { box: box(2, 12, 4, 4) }),
        node('ViewManagerAdapter_ExpoBlur_ExpoBlurView', [], {}, { box: box(12, 12, 4, 4) }),
      ],
    }),
  }
  const ring = (x, y) => x >= 0 && x < 8 && y >= 0 && y < 8 && !(x >= 2 && x < 6 && y >= 2 && y < 6)
  // Each region differs whole: the text as glyph edges a pixel apart, every one of them.
  const drawn = raster(20, 20, (x, y) => (x >= 11 && x < 19 && y >= 1 && y < 6 && (x + y) % 2 === 0 ? BLACK : WHITE))
  const shot = raster(20, 20, (x, y) => {
    if (ring(x, y)) return BLACK
    if (x >= 11 && x < 19 && y >= 1 && y < 6) return (x + y) % 2 === 1 ? BLACK : WHITE
    if ((x >= 2 && x < 6 && y >= 12 && y < 16) || (x >= 12 && x < 16 && y >= 12 && y < 16)) return BLACK
    return WHITE
  })
  const measured = sigma.measureFidelity({ app: 'mobile', id: 's', artboard: 'a.dc.html', tree, drawn, shot, moving: true })
  assert.deepEqual(measured.categories.map(({ key, share, holds }) => ({ key, share, holds })), [
    { key: 'shadow', share: 1, holds: false },
    { key: 'text', share: 1, holds: false },
    { key: 'motion', share: 1, holds: false },
  ])
  assert.equal(measured.matches, false)
  for (const { threshold } of sigma.FIDELITY_CATEGORIES) assert.equal(threshold < 1, true)
})

test('only what keeps moving is motion: a spinner always, an animated element in a state captured moving; a capture with no insets compares the whole screen', { skip: NEEDS_DEPS }, () => {
  const tree = {
    storyId: 's',
    platform: 'ios',
    window: { width: 4, height: 4, scale: 2, fontScale: 1 },
    root: node('RCTView', [], {}, {
      box: box(0, 0, 4, 4),
      children: [node('RCTView', ['AnimatedComponent(View)'], {}, { box: box(0, 0, 2, 2), children: [node('RCTView', ['AnimatedComponent(View)', 'View'], {}, { box: box(0, 0, 1, 1) })] }), node('RCTActivityIndicatorView', [], {}, { box: box(2, 2, 2, 2) })],
    }),
  }
  const motionOf = (moving) => sigma.measureFidelity({ app: 'mobile', id: 's', artboard: 'a.dc.html', tree, drawn: raster(8, 8, () => WHITE), shot: raster(8, 9, (x) => (x < 4 ? BLACK : WHITE)), moving })
  const moving = motionOf(true)
  assert.equal(moving.leftOut, null)
  assert.deepEqual(moving.sizes, { drawn: { width: 8, height: 8 }, shot: { width: 8, height: 9 } })
  assert.equal(moving.compared, 64)
  // The animated element's 4 × 4 pixels and the spinner's, never the whole frame.
  assert.deepEqual(moving.categories.find((category) => category.key === 'motion'), { key: 'motion', name: 'an animation still moving', region: 32, differing: 16, share: 0.5, threshold: thresholdOf('motion'), holds: 0.5 <= thresholdOf('motion') })
  assert.equal(moving.unexplained.differing, 16)
  assert.deepEqual(motionOf(false).categories.find((category) => category.key === 'motion').region, 16)
  // The sizes differ: no match, whatever the pixels say.
  assert.equal(moving.matches, false)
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
    // `screens-about--default`: the About screen's Default state, a screen of its own.
    const screen = id.replace(/^screens-/, '').split('--')[0] ?? 'home'
    const entry = story(id, `Screens/${screen[0].toUpperCase()}${screen.slice(1)}`, id.split('--')[1], 'ios', { status: 'captured', hash: `${id}-image` })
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
  assert.deepEqual(report, { states: [], skipped: [{ app: 'mobile', id: 'screens-home--default', why: 'no screenshot of it in the capture folder: sigma init deletes them; run it with --fidelity, or sigma capture first' }], failed: [] })
})

test('an artboard that reaches the network fails its own state only: the other states are still measured', { skip: NEEDS_DEPS || needsChromium(), timeout: 120_000 }, async () => {
  const app = appRepo()
  const { hub, dir } = initHub(app)
  // The Home screen gets a second state, Empty.
  const stories = path.join(app, '.storybook', 'stories', 'screens', 'home.stories.tsx')
  writeFileSync(stories, `${readFileSync(stories, 'utf8')}export const Empty = { args: {} };\n`)
  git(app, 'commit', '-qam', 'empty home')
  const ids = ['screens-home--default', 'screens-home--empty']
  await init(hub, blockCapture(dir, app, Object.fromEntries(ids.map((id) => [id, blockTree(10)])), Object.fromEntries(ids.map((id) => [id, blockShot(10)]))))
  // The screenshots again, as a new capture leaves them; then one artboard asks a host for a style sheet.
  mkdirSync(path.join(dir, 'images'), { recursive: true })
  for (const id of ids) writeFileSync(path.join(dir, 'images', `${id}-image.png`), blockShot(10))
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const { states } = JSON.parse(readFileSync(path.join(design, 'sigma.json'), 'utf8'))
  const artboard = path.join(design, states.find((state) => state.id === 'screens-home--empty').artboard)
  writeFileSync(artboard, readFileSync(artboard, 'utf8').replace('</helmet>', '<link rel="stylesheet" href="http://127.0.0.1:9/look.css"></helmet>'))
  const report = await sigma.runFidelity({ hub, app: null, states: [], log: () => {} })
  assert.deepEqual(report.states.map((state) => [state.id, state.matches]), [['screens-home--default', true]])
  assert.deepEqual(report.failed, [{ app: 'mobile', id: 'screens-home--empty', why: 'the artboard reached the network: http://127.0.0.1:9/look.css' }])
  assert.equal(sigma.formatFidelity(report).trimEnd().split('\n').at(-1), 'mobile/screens-home--empty: failed: the artboard reached the network: http://127.0.0.1:9/look.css')
})

test('a text the browser sets wider than the device is never wrapped nor clipped: one line stays one line, more lines grow', { skip: NEEDS_DEPS || needsChromium(), timeout: 120_000 }, async () => {
  const app = appRepo()
  const { hub, dir } = initHub(app)
  const id = 'screens-home--default'
  const label = (text, at) => node('RCTText', ['Home'], { fontSize: 14, color: '#000000' }, { text, box: at })
  // The device measured both narrower than Chromium sets them: its glyphs ran tighter.
  const tree = node('RCTView', ['Home'], { flex: 1, alignItems: 'flex-start', backgroundColor: '#ffffff' }, {
    box: box(0, 0, 240, 120),
    children: [label('Wide words here', box(0, 0, 40, 17)), label('Two lines of words that wrap', box(0, 17, 70, 34))],
  })
  await init(hub, blockCapture(dir, app, { [id]: tree }, { [id]: blockShot(10) }))
  const playwright = await sigma.loadPlaywright({ install: false })
  const browser = await sigma.launchForFidelity(playwright)
  try {
    const page = await (await browser.newContext({ viewport: { width: 240, height: 120 } })).newPage()
    await page.goto(pathToFileURL(path.join(hub, 'sigma', 'design', 'mobile', 'screens', 'project', `${id}.dc.html`)).href)
    await page.evaluate(sigma.ARTBOARD_SCRIPT(id))
    const set = await page.evaluate(`[...document.querySelectorAll('[data-sigma-state] div')].filter((el) => el.children.length === 0 && el.textContent !== '').map((el) => {
      const box = el.getBoundingClientRect()
      return { text: el.textContent, width: box.width, height: box.height, overflows: el.scrollHeight > el.clientHeight + 0.5 || el.scrollWidth > el.clientWidth + 0.5 }
    })`)
    const [one, many] = set
    assert.equal(one.text, 'Wide words here')
    assert.equal(one.overflows, false)
    assert.equal(one.width > 40 && one.height < 17 * 1.5, true, `one line, wider than measured: ${JSON.stringify(one)}`)
    assert.equal(many.text, 'Two lines of words that wrap')
    assert.equal(many.overflows, false)
    assert.equal(many.width === 70 && many.height > 34, true, `the measured width, as tall as its lines: ${JSON.stringify(many)}`)
  } finally {
    await browser.close()
  }
})
