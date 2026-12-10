// grimoire · tests for the model pass on the canvas (issue #283): `sigma to-draw`, the screen frames
// a model still has to draw, each with its brief; `sigma init --cleanup`, which deletes what init kept
// for the model pass; and `sigma compare-artboard`, one drawn artboard against its screenshot.
//   Run:  node tools/sigma/tests/model-canvas.test.mjs
// The capture is a fake (no device). The compare draws in Sigma's Chromium, offline. The measured
// fixture (fixtures/model-canvas/) is a sign-in screen whose screenshot CoreText drew: its test runs
// on macOS only, where Chromium sets the same system font.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { NEEDS_DEPS, SIGMA, needsChromium, sigma, testPng } from './support.mjs'
import { git } from './gate-support.mjs'
import { WINDOW, drawHome, init, initApp, initCapture, initHub } from './canvas-support.mjs'

const HOME = 'screens-home--default'
const SIGN_IN = 'screens-signin--default'
const FIXTURE = path.join(import.meta.dirname, 'fixtures', 'model-canvas')

/** A Sigma command run as the owner runs it: its exit, its output and its errors. */
const cli = (...args) => {
  const result = spawnSync(process.execPath, [SIGMA, ...args], { encoding: 'utf8' })
  return [result.status, result.stdout, result.stderr]
}

/** The fixture app initialised: its home screen to draw, a brief for it in the capture folder. */
async function initialised() {
  const app = initApp()
  const { hub, dir } = initHub(app)
  await init(hub, initCapture(dir, app, []))
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  return { app, hub, dir, design, artboard: path.join(design, 'screens', 'project', `${HOME}.dc.html`), brief: path.join(dir, 'draw', `${HOME}.brief.json`) }
}

/** Replaces a state's frame in its artboard with `frame`: what the model pass writes. */
function drawFrame(artboard, state, frame) {
  const html = readFileSync(artboard, 'utf8')
  const start = html.indexOf(`<div data-sigma-state="${state}"`)
  assert.notEqual(start, -1)
  writeFileSync(artboard, `${html.slice(0, start)}${frame}${html.slice(html.indexOf('\n</x-dc>'))}`)
}

/** A drawing of the home screen with no text: shapes only, so it draws alike on every machine. */
const SHAPES = [
  `<div data-sigma-state="${HOME}" data-sigma-ref="sigma://mobile/ios/${HOME}#Home:RCTView" style="width: 390px; height: 844px; position: relative; overflow: hidden; background-color: #ffffff">`,
  `  <div data-sigma-ref="sigma://mobile/ios/${HOME}#Home:RCTView/Feed:RCTView" style="position: absolute; left: 0; top: 0; width: 390px; height: 200px; background-color: #0a141e"></div>`,
  `  <div data-sigma-ref="sigma://mobile/ios/${HOME}#Home:RCTView/Pill:RCTView" style="position: absolute; left: 0; top: 250px; width: 60px; height: 20px; border-radius: 10px; background-color: #ffcc00"></div>`,
  '</div>',
].join('\n')

/** A picture with the box (in points, at 3 px per point) painted red. */
function paintedRed(png, box) {
  const raster = sigma.decodePng(png)
  const inside = (x, y) => x >= box.x * 3 && x < (box.x + box.width) * 3 && y >= box.y * 3 && y < (box.y + box.height) * 3
  return testPng(raster.width, raster.height, (x, y) => (inside(x, y) ? [255, 0, 0, 255] : [...raster.rgba.subarray((y * raster.width + x) * 4, (y * raster.width + x) * 4 + 4)]))
}

test('sigma to-draw lists each screen frame still to draw with its brief, as text or JSON; once the model drew it, none', { skip: NEEDS_DEPS }, async () => {
  const { hub, artboard, brief } = await initialised()
  assert.deepEqual(cli('to-draw', '--hub', hub), [0, `mobile/${HOME}: ${artboard}, brief ${brief}\n`, ''])
  const [status, stdout] = cli('to-draw', '--hub', hub, '--app', 'mobile', '--json')
  assert.deepEqual([status, JSON.parse(stdout)], [0, [{ app: 'mobile', state: HOME, artboard, brief }]])
  drawHome(hub)
  assert.deepEqual(cli('to-draw', '--hub', hub), [0, 'every screen artboard is drawn: none to draw\n', ''])
  const usage = 'usage: sigma to-draw --hub <dir> [--app <name>] [--json]\n'
  assert.deepEqual(cli('to-draw'), [2, '', usage])
  assert.deepEqual(cli('to-draw', '--hub', hub, '--state', HOME), [2, '', usage])
})

test('sigma init --cleanup deletes the screenshots init kept and the briefs, names the frames still to draw, and touches nothing else', { skip: NEEDS_DEPS }, async () => {
  const { hub, dir, design, artboard } = await initialised()
  const before = readdirSync(design, { recursive: true }).sort()
  assert.deepEqual(readdirSync(path.join(dir, 'images')), [`${HOME}-image.png`])
  // A picture of another feature's folder is not the init's: never named, never deleted.
  mkdirSync(path.join(dir, 'features', 'other', 'images'), { recursive: true })
  writeFileSync(path.join(dir, 'features', 'other', 'images', 'kept.png'), 'theirs')
  assert.deepEqual(cli('init', '--hub', hub, '--cleanup'), [0, `mobile: deleted 1 screenshot kept for the model pass, and 2 files of briefs and overlays; still to draw: ${HOME}\n`, ''])
  for (const gone of ['images', 'draw']) assert.equal(existsSync(path.join(dir, gone)), false, gone)
  assert.equal(readFileSync(path.join(dir, 'features', 'other', 'images', 'kept.png'), 'utf8'), 'theirs')
  assert.deepEqual(readdirSync(design, { recursive: true }).sort(), before)
  // Its brief is gone: the frame is listed without one, and the compare has no screenshot to read.
  assert.deepEqual(cli('to-draw', '--hub', hub), [0, `mobile/${HOME}: ${artboard}, no brief: run sigma init again, or capture the state\n`, ''])
  // Run again, or once the model drew the frame: nothing left to delete, nothing to draw.
  drawHome(hub)
  assert.deepEqual(cli('init', '--hub', hub, '--app', 'mobile', '--cleanup'), [0, 'mobile: deleted 0 screenshots kept for the model pass, and 0 files of briefs and overlays\n', ''])
})

test('sigma compare-artboard: a bad call prints the usage; a state that is not a screen, or no screenshot, fails saying why', { skip: NEEDS_DEPS }, async () => {
  const { hub } = await initialised()
  const usage = 'usage: sigma compare-artboard --hub <dir> --app <name> --state <id> [--insets <top>,<bottom>[,<left>,<right>]] [--json]\n'
  assert.deepEqual(cli('compare-artboard', '--hub', hub, '--app', 'mobile'), [2, '', usage])
  assert.deepEqual(cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME, '--insets', '54'), [2, '', usage])
  assert.deepEqual(cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME, '--insets', '54,-1'), [2, '', usage])
  assert.deepEqual(cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', 'atoms-pill--time'), [1, '', "sigma compare-artboard: atoms-pill--time is not a screen of mobile's canvas: it is a component state\n"])
  assert.deepEqual(cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', 'screens-gone--default'), [1, '', "sigma compare-artboard: screens-gone--default is not a screen of mobile's canvas: its sigma.json does not name it\n"])
  sigma.runInitCleanup({ hub, app: null })
  assert.deepEqual(cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME), [1, '', `sigma compare-artboard: no screenshot of ${HOME} in the capture folder: sigma init --cleanup deleted it, or it was never captured. Capture the state again to compare it\n`])
})

test('sigma compare-artboard draws the artboard offline at the device size and compares it with the screenshot: the share, the regions in points, an overlay replaced each run and deleted by the cleanup', { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const { hub, dir, artboard } = await initialised()
  const compare = (...more) => cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME, ...more)
  const overlay = path.join(dir, 'draw', `${HOME}.overlay.png`)
  const shot = path.join(dir, 'images', `${HOME}-image.png`)

  // The frame as init wrote it, against a screenshot of nothing like it: over the target, still to draw.
  writeFileSync(shot, testPng(WINDOW.width * 3, WINDOW.height * 3, () => [10, 20, 30, 255]))
  const [toDrawStatus, toDrawOut] = compare('--json')
  const toDraw = JSON.parse(toDrawOut)
  assert.deepEqual([toDrawStatus, toDraw.toDraw, toDraw.under, toDraw.scale, toDraw.sizes], [1, true, false, 3, { drawn: { width: 1170, height: 2532 }, shot: { width: 1170, height: 2532 } }])

  // The model's drawing, and a screenshot that is that same drawing: nothing differs.
  drawFrame(artboard, HOME, SHAPES)
  writeFileSync(shot, await sigma.playwrightRender(() => {})(artboard, HOME, WINDOW))
  const same = compare()
  assert.deepEqual(same, [
    0,
    [
      `mobile/${HOME}: 0.00% of the pixels differ (0 of 2962440), target 1.50%: under it`,
      '  compared at 3 px per point, a channel apart by more than 16 of 255; nothing left out: no safe area view says where the status bar and the home indicator are (give --insets)',
      '  regions: none',
      `  overlay: ${overlay}`,
      '',
    ].join('\n'),
    '',
  ])
  const first = readFileSync(overlay)
  assert.deepEqual([sigma.decodePng(first).width, sigma.decodePng(first).height], [1170, 2532])

  // A block of the screenshot the drawing does not draw: its region, in points, and the run over the target.
  const block = { x: 24, y: 300, width: 200, height: 100 }
  writeFileSync(shot, paintedRed(readFileSync(shot), block))
  const [status, stdout] = compare('--json')
  const result = JSON.parse(stdout)
  assert.deepEqual([status, result.under, result.toDraw, result.differing, result.regions], [1, false, false, 200 * 3 * 100 * 3, [block]])
  assert.equal(result.share, Math.round((180000 / 2962440) * 1e6) / 1e6)
  // The overlay is this run's: the last one's is gone.
  assert.equal(readFileSync(overlay).equals(first), false)

  // The status bar and the home indicator are left out: a block in them does not count.
  writeFileSync(shot, await sigma.playwrightRender(() => {})(artboard, HOME, WINDOW))
  writeFileSync(shot, paintedRed(readFileSync(shot), { x: 0, y: 0, width: 390, height: 54 }))
  const [bandStatus, bandOut] = compare('--insets', '54,34')
  assert.equal(bandStatus, 0)
  assert.deepEqual(bandOut.split('\n').slice(0, 2), [
    `mobile/${HOME}: 0.00% of the pixels differ (0 of 2653560), target 1.50%: under it`,
    '  compared at 3 px per point, a channel apart by more than 16 of 255; left out: 54 pt at the top, 34 pt at the bottom (given)',
  ])

  // The cleanup deletes the overlay with the briefs.
  sigma.runInitCleanup({ hub, app: null })
  assert.equal(existsSync(overlay), false)
})

test('sigma compare-artboard refuses an artboard that reaches the network or mounts a component it cannot draw offline', { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const { hub, artboard } = await initialised()
  const compare = () => cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME)
  // Assembled at runtime: no test file names an address it would reach.
  const address = ['https:', '', 'cdn.example.com', 'remote.png'].join('/')
  drawFrame(artboard, HOME, `<div data-sigma-state="${HOME}" style="width: 390px; height: 844px"><img src="${address}" alt=""></div>`)
  const [status, stdout, stderr] = compare()
  assert.deepEqual([status, stdout], [1, ''])
  assert.match(stderr, /the artboard reached the network, which a canvas blocks: https:\/\/cdn\.example\.com\/remote\.png/)
  drawFrame(artboard, HOME, `<div data-sigma-state="${HOME}" style="width: 390px; height: 844px"><x-import component-from-global-scope="Mobile.Pill"></x-import></div>`)
  const [importStatus, , importErr] = compare()
  assert.equal(importStatus, 1)
  assert.match(importErr, /an x-import cannot be drawn offline: write its elements in the artboard/)
})

test('the measured fixture: the sign-in screen the model pass drew is under the target against its CoreText screenshot', { skip: NEEDS_DEPS || needsChromium() || (process.platform === 'darwin' ? false : 'CoreText drew the screenshot: Chromium sets the same system font on macOS only') }, async () => {
  const app = initApp()
  for (const [from, to] of [['sign-in.tsx', 'app/sign-in.tsx'], ['sign-in.stories.tsx', '.storybook/stories/screens/sign-in.stories.tsx']]) {
    mkdirSync(path.dirname(path.join(app, to)), { recursive: true })
    copyFileSync(path.join(FIXTURE, from), path.join(app, to))
  }
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'sign in')
  const { hub, dir } = initHub(app)
  const tree = JSON.parse(readFileSync(path.join(FIXTURE, 'tree.json'), 'utf8'))
  await init(hub, initCapture(dir, app, [], { trees: { [SIGN_IN]: tree.root }, titles: { [SIGN_IN]: ['Screens/SignIn', 'Default'] }, failed: [] }))
  copyFileSync(path.join(FIXTURE, 'screenshot.png'), path.join(dir, 'images', `${SIGN_IN}-image.png`))
  copyFileSync(path.join(FIXTURE, `${SIGN_IN}.dc.html`), path.join(hub, 'sigma', 'design', 'mobile', 'screens', 'project', `${SIGN_IN}.dc.html`))
  const [status, stdout] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', SIGN_IN, '--json')
  const result = JSON.parse(stdout)
  // The capture's safe area view says where the status bar and the home indicator are.
  assert.deepEqual(result.leftOut, { top: 54, right: 0, bottom: 34, left: 0, from: 'safe area view' })
  assert.deepEqual([status, result.under, result.toDraw, result.target], [0, true, false, sigma.ARTBOARD_TARGET])
  // Every element of the brief keeps its reference in the drawing, and the drawing names no other.
  const flat = (entry) => [entry, ...entry.children.flatMap(flat)]
  const briefRefs = flat(JSON.parse(readFileSync(path.join(dir, 'draw', `${SIGN_IN}.brief.json`), 'utf8')).tree).map((entry) => entry.ref)
  const html = readFileSync(path.join(FIXTURE, `${SIGN_IN}.dc.html`), 'utf8')
  assert.deepEqual([...html.matchAll(/data-sigma-ref="([^"]+)"/g)].map((match) => match[1]), briefRefs)
})
