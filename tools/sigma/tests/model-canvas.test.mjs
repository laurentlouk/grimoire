// grimoire · tests for the model pass on the canvas (issue #283): `sigma to-draw`, the frames a model
// still has to draw (screens and component stories), each with its brief; `sigma init --cleanup`,
// which deletes what was kept for the model pass once every frame is drawn; and `sigma
// compare-artboard`, one drawn frame against its screenshot: the share, the texts, the regions.
//   Run:  node tools/sigma/tests/model-canvas.test.mjs
// The capture is a fake (no device). The compare draws in Sigma's Chromium, offline. The measured
// fixture (fixtures/model-canvas/) is a sign-in screen whose screenshot CoreText drew: its test runs
// on macOS only, where Chromium sets the same system font. The same fixture against a screenshot
// Chromium drew runs everywhere Chromium does.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { NEEDS_DEPS, SIGMA, needsChromium, sigma, testPng } from './support.mjs'
import { git } from './gate-support.mjs'
import { DRAWN_PILL, TREES, WINDOW, briefIn, drawAll, drawFrameIn, drawHome, homeArtboardOf, init, initApp, initCapture, initHub, node, pillPreviewOf, text } from './canvas-support.mjs'

const HOME = 'screens-home--default'
const PILL = 'atoms-pill--time'
const SIGN_IN = 'screens-signin--default'
const FIXTURE = path.join(import.meta.dirname, 'fixtures', 'model-canvas')

/** A Sigma command run as the owner runs it: its exit, its output and its errors. */
const cli = (...args) => {
  const result = spawnSync(process.execPath, [SIGMA, ...args], { encoding: 'utf8' })
  return [result.status, result.stdout, result.stderr]
}

/** The fixture app initialised: its home screen and its pill's story to draw, a brief each in the capture folder. */
async function initialised(trees) {
  const app = initApp()
  const { hub, dir } = initHub(app)
  await init(hub, initCapture(dir, app, [], trees === undefined ? {} : { trees }))
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  return { app, hub, dir, design, artboard: homeArtboardOf(hub), preview: pillPreviewOf(hub), brief: (state) => path.join(dir, 'draw', state, 'index.json') }
}

/** Replaces a state's frame in its artboard with `frame`, whatever it holds: what the model pass writes again. */
function redrawFrame(artboard, state, frame) {
  const html = readFileSync(artboard, 'utf8')
  const found = sigma.frameOf(html, state)
  assert.notEqual(found, null)
  writeFileSync(artboard, html.replace(found, () => frame))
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

/** Draws an artboard offline as the compare does, in the design folder: its picture. */
const rendered = async (design, artboard, state, window = WINDOW) => (await sigma.playwrightRender(() => {})(artboard, state, window, design)).png

test('sigma to-draw lists each frame still to draw, screens first, each with its brief, as text or JSON; once the model drew them, none', { skip: NEEDS_DEPS }, async () => {
  const { hub, artboard, preview, brief } = await initialised()
  assert.deepEqual(cli('to-draw', '--hub', hub), [0, `mobile/${HOME} (screen): ${artboard}, brief ${brief(HOME)}\nmobile/${PILL} (component): ${preview}, brief ${brief(PILL)}\n`, ''])
  const [status, stdout] = cli('to-draw', '--hub', hub, '--app', 'mobile', '--json')
  assert.deepEqual([status, JSON.parse(stdout)], [
    0,
    [
      { app: 'mobile', state: HOME, kind: 'screen', artboard, brief: brief(HOME) },
      { app: 'mobile', state: PILL, kind: 'component', artboard: preview, brief: brief(PILL) },
    ],
  ])
  drawAll(hub)
  assert.deepEqual(cli('to-draw', '--hub', hub), [0, 'every frame is drawn: none to draw\n', ''])
  const usage = 'usage: sigma to-draw --hub <dir> [--app <name> [--file <artboard>]] [--by-file] [--json]\n'
  assert.deepEqual(cli('to-draw'), [2, '', usage])
  assert.deepEqual(cli('to-draw', '--hub', hub, '--state', HOME), [2, '', usage])
})

test('sigma init --cleanup deletes nothing while a frame is still to draw, unless --force; then it deletes the kept screenshots and the briefs, and touches nothing else', { skip: NEEDS_DEPS }, async () => {
  const { hub, dir, design, artboard } = await initialised()
  const before = readdirSync(design, { recursive: true }).sort()
  assert.deepEqual(readdirSync(path.join(dir, 'images')).sort(), [`${PILL}-image.png`, `${HOME}-image.png`].sort())
  // A picture of another feature's folder is not the model pass's: never named, never deleted.
  mkdirSync(path.join(dir, 'features', 'other', 'images'), { recursive: true })
  writeFileSync(path.join(dir, 'features', 'other', 'images', 'kept.png'), 'theirs')
  const usage = 'usage: sigma init --hub <dir> [--app <name>] (--full | --only <state>[,<state>…]) [--platform ios|android] [--resume] [--dry-run] [--lock-wait <seconds>]\n       sigma init --hub <dir> [--app <name>] --cleanup [--force]\n       sigma init --hub <dir> [--app <name>] --status [--json]\n'
  assert.deepEqual(cli('init', '--hub', hub, '--force'), [2, '', usage])
  assert.deepEqual(cli('init', '--hub', hub, '--cleanup', '--resume'), [2, '', usage])

  // Two frames still to draw: their briefs and screenshots are what draws them, so nothing goes.
  assert.deepEqual(cli('init', '--hub', hub, '--cleanup'), [
    1,
    `mobile: deleted nothing: 2 frames are still to draw, and their briefs and screenshots are what draws them: ${PILL}, ${HOME}. Draw them, or run with --force to delete them anyway\n`,
    '',
  ])
  assert.equal(existsSync(path.join(dir, 'draw', HOME, 'index.json')), true)
  assert.equal(readdirSync(path.join(dir, 'images')).length, 2)

  // Forced: the two screenshots, and the briefs (four files each) and the list of pictures.
  assert.deepEqual(cli('init', '--hub', hub, '--cleanup', '--force'), [0, `mobile: deleted 2 screenshots kept for the model pass, and 9 files of briefs and overlays; still to draw, with no brief now: ${PILL}, ${HOME}\n`, ''])
  for (const gone of ['images', 'draw']) assert.equal(existsSync(path.join(dir, gone)), false, gone)
  assert.equal(readFileSync(path.join(dir, 'features', 'other', 'images', 'kept.png'), 'utf8'), 'theirs')
  assert.deepEqual(readdirSync(design, { recursive: true }).sort(), before)
  // Its brief is gone: the frame is listed without one, and the compare has no screenshot to read.
  assert.match(cli('to-draw', '--hub', hub)[1], new RegExp(`^mobile/${HOME} \\(screen\\): ${artboard.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, no brief: run sigma init again, or capture the state\n`))
  // Once the model drew every frame: nothing left to delete, nothing to draw, no --force needed.
  drawAll(hub)
  assert.deepEqual(cli('init', '--hub', hub, '--app', 'mobile', '--cleanup'), [0, 'mobile: deleted 0 screenshots kept for the model pass, and 0 files of briefs and overlays\n', ''])
})

test('sigma init --cleanup deletes the kept screenshots when the capture folder is reached through a link, as from a second worktree', { skip: NEEDS_DEPS }, async () => {
  const { hub, dir } = await initialised()
  drawAll(hub)
  // The screenshots were listed where the folder is; the hub now reaches it through a link.
  const real = `${dir}-elsewhere`
  renameSync(dir, real)
  symlinkSync(real, dir)
  const list = path.join(real, 'draw', 'pictures.json')
  const pictures = readdirSync(path.join(real, 'images')).map((name) => path.join(real, 'images', name))
  // One listed outside images/ is never deleted, link or not.
  const theirs = path.join(real, 'theirs.png')
  writeFileSync(theirs, 'theirs')
  writeFileSync(list, JSON.stringify({ version: 1, pictures: [...pictures, theirs, path.join(real, 'images', '..', 'theirs.png')] }))
  assert.deepEqual(cli('init', '--hub', hub, '--cleanup'), [0, 'mobile: deleted 2 screenshots kept for the model pass, and 9 files of briefs and overlays\n', ''])
  assert.equal(existsSync(path.join(real, 'images')), false)
  assert.equal(readFileSync(theirs, 'utf8'), 'theirs')
})

test('sigma compare-artboard: a bad call prints the usage; a state the canvas does not name, or no screenshot, fails saying why', { skip: NEEDS_DEPS }, async () => {
  const { hub } = await initialised()
  const usage = 'usage: sigma compare-artboard --hub <dir> --app <name> --state <id> [--insets <top>,<bottom>[,<left>,<right>]] [--json]\n'
  assert.deepEqual(cli('compare-artboard', '--hub', hub, '--app', 'mobile'), [2, '', usage])
  assert.deepEqual(cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME, '--insets', '54'), [2, '', usage])
  assert.deepEqual(cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME, '--insets', '54,-1'), [2, '', usage])
  assert.deepEqual(cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', 'screens-gone--default'), [1, '', "sigma compare-artboard: screens-gone--default is not a state of mobile's canvas: its sigma.json does not name it\n"])
  sigma.runInitCleanup({ hub, app: null, force: true })
  assert.deepEqual(cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME), [1, '', `sigma compare-artboard: no screenshot of ${HOME} in the capture folder: sigma init --cleanup deleted it, a capture on another branch did, or it was never captured. Capture the state again to compare it\n`])
  assert.deepEqual(cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', PILL), [1, '', `sigma compare-artboard: ${PILL} is a component's story, compared in the box its brief names, and it has no brief: run sigma init again, or capture the state\n`])
})

test('a frame still to draw never passes: against a screenshot of itself, its share is nothing and it is over the target, still to draw on a line of its own', { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const { hub, dir, design, artboard } = await initialised()
  const shot = path.join(dir, 'images', `${HOME}-image.png`)
  // The light grey frame Sigma wrote, drawn as the screenshot: every pixel the same.
  writeFileSync(shot, await rendered(design, artboard, HOME))
  const [status, stdout] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME)
  assert.equal(status, 1)
  assert.deepEqual(stdout.split('\n').slice(0, 2), [`mobile/${HOME}: 0.00% of the pixels differ (0 of 2962440), target 1.50%: over it`, '  still to draw: no model drew this frame yet, so it is over the target whatever it shares'])
  assert.equal(stdout.endsWith('  fails\n'), true)
  const [, json] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME, '--json')
  const result = JSON.parse(json)
  assert.deepEqual([result.share, result.under, result.toDraw, result.passes], [0, false, true, false])
})

test('sigma compare-artboard draws the artboard offline at the device size and compares it with the screenshot: the share, the regions in points, an overlay replaced each run and deleted by the cleanup', { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const { hub, dir, design, artboard } = await initialised()
  const compare = (...more) => cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME, ...more)
  const overlay = path.join(dir, 'draw', HOME, 'overlay.png')
  const shot = path.join(dir, 'images', `${HOME}-image.png`)

  // The frame as init wrote it, against a screenshot of nothing like it: over the target, still to draw.
  writeFileSync(shot, testPng(WINDOW.width * 3, WINDOW.height * 3, () => [10, 20, 30, 255]))
  const [toDrawStatus, toDrawOut] = compare('--json')
  const toDraw = JSON.parse(toDrawOut)
  assert.deepEqual([toDrawStatus, toDraw.toDraw, toDraw.under, toDraw.scale, toDraw.sizes], [1, true, false, 3, { drawn: { width: 1170, height: 2532 }, shot: { width: 1170, height: 2532 } }])

  // The model's drawing, and a screenshot that is that same drawing: nothing differs. The tree's
  // one text was never measured, so there is none to look for.
  drawFrameIn(artboard, HOME, SHAPES)
  writeFileSync(shot, await rendered(design, artboard, HOME))
  const same = compare()
  assert.deepEqual(same, [
    0,
    [
      `mobile/${HOME}: 0.00% of the pixels differ (0 of 2962440), target 1.50%: under it`,
      '  texts: 0 of 0 in place',
      '  elements that paint: 4 of 4 under 25.00% of their box differing',
      '  regions past 2000 pt²: none',
      '  compared at 3 px per point, a channel apart by more than 16 of 255; nothing left out: no safe area view says where the status bar and the home indicator are (give --insets)',
      '  regions: none',
      `  overlay: ${overlay}`,
      '  passes',
      '',
    ].join('\n'),
    '',
  ])
  const first = readFileSync(overlay)
  assert.deepEqual([sigma.decodePng(first).width, sigma.decodePng(first).height], [1170, 2532])

  // A block of the screenshot the drawing does not draw: its region, in points, past the limit, and the run over the target.
  const block = { x: 24, y: 300, width: 200, height: 100 }
  writeFileSync(shot, paintedRed(readFileSync(shot), block))
  const [status, stdout] = compare('--json')
  const result = JSON.parse(stdout)
  assert.deepEqual([status, result.under, result.toDraw, result.passes, result.differing, result.regions, result.regionsOver], [1, false, false, false, 200 * 3 * 100 * 3, [block], [{ box: block, area: 20000 }]])
  assert.equal(result.share, Math.round((180000 / 2962440) * 1e6) / 1e6)
  // The overlay is this run's: the last one's is gone.
  assert.equal(readFileSync(overlay).equals(first), false)

  // The status bar and the home indicator are left out: a block in them does not count.
  writeFileSync(shot, await rendered(design, artboard, HOME))
  writeFileSync(shot, paintedRed(readFileSync(shot), { x: 0, y: 0, width: 390, height: 54 }))
  const [bandStatus, bandOut] = compare('--insets', '54,34')
  assert.equal(bandStatus, 0)
  assert.deepEqual(bandOut.split('\n').filter((line) => /differ|compared at/.test(line)), [
    `mobile/${HOME}: 0.00% of the pixels differ (0 of 2653560), target 1.50%: under it`,
    '  elements that paint: 4 of 4 under 25.00% of their box differing',
    '  compared at 3 px per point, a channel apart by more than 16 of 255; left out: 54 pt at the top, 34 pt at the bottom (given)',
  ])

  // The cleanup deletes the overlay with the briefs.
  sigma.runInitCleanup({ hub, app: null, force: true })
  assert.equal(existsSync(overlay), false)
})

test("a component's story is compared in the box its story shows it in: the screenshot cut to it, its text looked for there", { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const { hub, dir, design, preview } = await initialised()
  // The pill's story shows it at 0,0, 60 × 20: its preview's frame is that size, and its brief says where.
  const { index } = briefIn(dir, PILL)
  assert.deepEqual([index.kind, index.artboard, index.frame, index.leftOut], ['component', preview, { x: 0, y: 0, width: 60, height: 20, scale: 3 }, null])
  assert.equal(readFileSync(preview, 'utf8').includes(`<div data-sigma-state="${PILL}" data-sigma-draw="to draw" style="width: 60px; height: 20px;`), true)
  drawFrameIn(preview, PILL, DRAWN_PILL)
  // The screenshot: the window, the pill drawn where the story shows it, and something else below it.
  const page = path.join(design, 'story.html')
  writeFileSync(page, `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin: 0"><div style="width: 390px; height: 844px; background: #ffffff">${DRAWN_PILL.replace(` data-sigma-state="${PILL}"`, '')}<div style="margin-top: 100px; height: 40px; background: #0a141e"></div></div></body></html>`)
  writeFileSync(path.join(dir, 'images', `${PILL}-image.png`), await rendered(design, page, 'none'))
  const [status, stdout] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', PILL, '--json')
  const result = JSON.parse(stdout)
  assert.deepEqual([status, result.kind, result.frame, result.sizes, result.differing, result.texts, result.passes], [0, 'component', { x: 0, y: 0, width: 60, height: 20 }, { drawn: { width: 180, height: 60 }, shot: { width: 180, height: 60 } }, 0, { checked: 1, unseen: [], missing: [], misplaced: [], recoloured: [] }, true])
  // Its text left out: the share may pass, the text check does not.
  redrawFrame(preview, PILL, DRAWN_PILL.replace('>18:00 14<', '>&nbsp;<'))
  const [lostStatus, lostOut] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', PILL, '--json')
  const lost = JSON.parse(lostOut)
  assert.deepEqual([lostStatus, lost.passes, lost.texts.missing], [1, false, [{ ref: `sigma://mobile/ios/${PILL}#RCTView/Pill:RCTView/Text:RCTText`, text: '18:00 14', box: { x: 8, y: 0, width: 44, height: 20 } }]])
})

test('sigma compare-artboard refuses an artboard that reaches the network, reads a file outside the design folder, or mounts a component it cannot draw offline, and provides the viewer’s support.js: grimoire’s own runtime, which draws a designer’s loop', { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const { hub, app, artboard } = await initialised()
  const compare = () => cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME)
  // Assembled at runtime: no test file names an address it would reach.
  const address = ['https:', '', 'cdn.example.com', 'remote.png'].join('/')
  drawFrameIn(artboard, HOME, `<div data-sigma-state="${HOME}" style="width: 390px; height: 844px"><img src="${address}" alt=""></div>`)
  const [status, stdout, stderr] = compare()
  assert.deepEqual([status, stdout], [1, ''])
  assert.match(stderr, /the artboard reached the network, which a canvas blocks: https:\/\/cdn\.example\.com\/remote\.png/)
  // A file of the machine outside the app's design folder: the app's own texture, by its full path.
  const outside = new URL(`file://${path.join(app, 'assets', 'noise.png')}`).href
  redrawFrame(artboard, HOME, `<div data-sigma-state="${HOME}" style="width: 390px; height: 844px"><img src="${outside}" alt=""></div>`)
  const [fileStatus, , fileErr] = compare()
  assert.equal(fileStatus, 1)
  assert.match(fileErr, new RegExp(`the artboard read a file outside the app's design folder, which a canvas cannot: ${outside.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
  // A link inside the design folder to that file is outside too: the folder is checked as the disk resolves it.
  const link = path.join(path.dirname(artboard), 'linked.png')
  symlinkSync(path.join(app, 'assets', 'noise.png'), link)
  redrawFrame(artboard, HOME, `<div data-sigma-state="${HOME}" style="width: 390px; height: 844px"><img src="./linked.png" alt=""></div>`)
  const [linkStatus, , linkErr] = compare()
  assert.equal(linkStatus, 1)
  assert.match(linkErr, /the artboard read a file outside the app's design folder, which a canvas cannot: file:.*\/linked\.png/)
  // A socket and an event stream are the network too: refused, and named.
  const socket = ['wss:', '', 'live.example.com', 'feed'].join('/')
  const stream = ['https:', '', 'live.example.com', 'events'].join('/')
  redrawFrame(artboard, HOME, `<div data-sigma-state="${HOME}" style="width: 390px; height: 844px"><script>try { new WebSocket('${socket}') } catch {} try { new EventSource('${stream}') } catch {}</script></div>`)
  const [socketStatus, , socketErr] = compare()
  assert.equal(socketStatus, 1)
  assert.match(socketErr, /the artboard reached the network, which a canvas blocks: .*wss:\/\/live\.example\.com\/feed/)
  assert.match(socketErr, /https:\/\/live\.example\.com\/events/)
  // The system's own copy, inside the design folder, reads.
  redrawFrame(artboard, HOME, `<div data-sigma-state="${HOME}" style="width: 390px; height: 844px"><img src="ds/mobile/assets/Images/noise.png" alt=""></div>`)
  assert.doesNotMatch(compare()[2], /outside|network/)
  // `./support.js`, which every artboard loads, is the viewer's: Sigma writes none, and the compare provides it, so it loads.
  assert.equal(existsSync(path.join(path.dirname(artboard), 'support.js')), false)
  redrawFrame(artboard, HOME, `<div data-sigma-state="${HOME}" style="width: 390px; height: 844px; background: #ffffff"><div id="flag" style="width: 10px; height: 10px"></div><script src="./support.js" onerror="document.getElementById('flag').style.background = '#ff0000'"></script></div>`)
  const flagged = sigma.decodePng(await rendered(path.dirname(path.dirname(path.dirname(artboard))), artboard, HOME))
  assert.deepEqual([...flagged.rgba.subarray((15 * flagged.width + 15) * 4, (15 * flagged.width + 15) * 4 + 4)], [255, 255, 255, 255])
  // That support.js is grimoire's own runtime (src/design/runtime.ts), as design.mjs render serves it: a frame
  // written as a designer writes one, a loop over the script's values, its holes and a branch, is drawn.
  writeFileSync(artboard, readFileSync(artboard, 'utf8').replace('renderVals() {', "renderVals() {\nif (this.state) return { rows: [{ tone: '#ff0000' }, { tone: '#00ff00' }], shown: true };"))
  redrawFrame(artboard, HOME, `<div data-sigma-state="${HOME}" style="width: 390px; height: 844px; background: #ffffff"><sc-for list="{{ rows }}" as="row"><div data-row="{{ $index }}" style="height: 100px; background: {{ row.tone }}"></div></sc-for><sc-if value="{{ shown }}"><div style="height: 100px; background: #0000ff"></div></sc-if></div>`)
  const looped = sigma.decodePng(await rendered(path.dirname(path.dirname(path.dirname(artboard))), artboard, HOME))
  const rowAt = (y) => [...looped.rgba.subarray((y * 3 * looped.width + 30) * 4, (y * 3 * looped.width + 30) * 4 + 3)]
  assert.deepEqual([rowAt(50), rowAt(150), rowAt(250), rowAt(350)], [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]])
  redrawFrame(artboard, HOME, `<div data-sigma-state="${HOME}" style="width: 390px; height: 844px"><x-import component-from-global-scope="Mobile.Pill"></x-import></div>`)
  const [importStatus, , importErr] = compare()
  assert.equal(importStatus, 1)
  assert.match(importErr, /an x-import cannot be drawn offline: write its elements in the artboard/)
  // A custom tag the format does not name, and no script defines: the runtime refuses the frame, and the compare says which tag.
  redrawFrame(artboard, HOME, `<div data-sigma-state="${HOME}" style="width: 390px; height: 844px"><promo-banner>Sale</promo-banner></div>`)
  const [tagStatus, tagOut, tagErr] = compare()
  assert.deepEqual([tagStatus, tagOut], [1, ''])
  assert.match(tagErr, /the artboard cannot be drawn: <promo-banner> is not a tag of the format: the artboard cannot be drawn offline/)
})

/** The sign-in fixture captured and initialised: its artboard holding the drawing the model pass made. */
async function signInHub() {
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
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const artboard = path.join(design, 'screens', 'project', `${SIGN_IN}.dc.html`)
  copyFileSync(path.join(FIXTURE, `${SIGN_IN}.dc.html`), artboard)
  return { hub, dir, design, artboard, tree, shot: path.join(dir, 'images', `${SIGN_IN}-image.png`) }
}

const SUBTITLE = 'Sign in to keep your lists in sync.'
/** The measured drawing with one element left out, its place kept: what the share alone does not catch. */
const LEFT_OUT = {
  'a line of text': (html) => html.replace(`>${SUBTITLE}</div>`, '>&nbsp;</div>'),
  'a word': (html) => html.replace('>Welcome back</div>', '>Welcome</div>'),
  'a button': (html) => html.replace(/(#@sign-in" style="[^"]*)background-color: #4f46e5/, '$1background-color: transparent').replace('>Sign in</div>', '>&nbsp;</div>'),
}
const REF = (path) => `sigma://mobile/ios/${SIGN_IN}#${path}`

/** The sign-in drawing compared with `change` made to it: the compare's JSON and its exit. */
function compareSignIn(hub, artboard, change) {
  writeFileSync(artboard, change(readFileSync(path.join(FIXTURE, `${SIGN_IN}.dc.html`), 'utf8')))
  const [status, stdout] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', SIGN_IN, '--json')
  return { status, ...JSON.parse(stdout) }
}

/** What each left-out element must fail on: the texts it misses, and whether a region is past the limit. */
function assertLeftOutFails(hub, artboard) {
  const found = {}
  for (const [what, change] of Object.entries(LEFT_OUT)) {
    const result = compareSignIn(hub, artboard, change)
    found[what] = [result.status, result.passes, result.texts.missing.map((finding) => [finding.ref, finding.text]), result.regionsOver.length > 0]
  }
  assert.deepEqual(found, {
    'a line of text': [1, false, [[REF('SignIn:RNCSafeAreaView/RCTView/Text:RCTText[1]'), SUBTITLE]], false],
    'a word': [1, false, [[REF('SignIn:RNCSafeAreaView/RCTView/Text:RCTText'), 'Welcome back']], false],
    'a button': [1, false, [[REF('@sign-in/Text:RCTText'), 'Sign in']], true],
  })
}

test('the measured fixture: the sign-in screen the model pass drew passes against its CoreText screenshot; with a line of text, a word or a button left out, it fails', { skip: NEEDS_DEPS || needsChromium() || (process.platform === 'darwin' ? false : 'CoreText drew the screenshot: Chromium sets the same system font on macOS only') }, async () => {
  const { hub, dir, artboard, shot } = await signInHub()
  copyFileSync(path.join(FIXTURE, 'screenshot.png'), shot)
  const result = compareSignIn(hub, artboard, (html) => html)
  // The capture's safe area view says where the status bar and the home indicator are.
  assert.deepEqual(result.leftOut, { top: 54, right: 0, bottom: 34, left: 0, from: 'safe area view' })
  assert.deepEqual([result.status, result.passes, result.under, result.toDraw, result.target, result.texts], [0, true, true, false, sigma.ARTBOARD_TARGET, { checked: 10, unseen: [], missing: [], misplaced: [], recoloured: [] }])
  // Every element of the brief keeps its reference in the drawing, and the drawing names no other.
  const briefRefs = briefIn(dir, SIGN_IN).tree.map((line) => line.ref)
  const html = readFileSync(path.join(FIXTURE, `${SIGN_IN}.dc.html`), 'utf8')
  assert.deepEqual([...html.matchAll(/data-sigma-ref="([^"]+)"/g)].map((match) => match[1]), briefRefs)
  // The share alone passes a line or a word left out; the text check and the region limit do not.
  assert.deepEqual(['a line of text', 'a word'].map((what) => compareSignIn(hub, artboard, LEFT_OUT[what]).under), [true, true])
  assertLeftOutFails(hub, artboard)
})

test('the target guard everywhere Chromium runs: the fixture drawn by Chromium as its screenshot is the floor, a line two points off still passes, and a line, a word or a button left out fails', { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const { hub, design, artboard, tree, shot } = await signInHub()
  writeFileSync(shot, await rendered(design, artboard, SIGN_IN, tree.window))
  const floor = compareSignIn(hub, artboard, (html) => html)
  assert.deepEqual([floor.status, floor.differing, floor.passes, floor.texts.checked], [0, 0, true, 10])
  // The footer two points lower: its glyphs differ, under the target, no region past the limit, its text in place.
  const nudged = compareSignIn(hub, artboard, (html) => html.replace('margin-bottom: 28px; transform: translate(0px, 0.33px)', 'margin-bottom: 26px; transform: translate(0px, 0.33px)'))
  assert.deepEqual([nudged.status, nudged.passes, nudged.differing > 0, nudged.under, nudged.regionsOver, nudged.texts.misplaced], [0, true, true, true, [], []])
  assertLeftOutFails(hub, artboard)
})

/** A home screen of five 24 × 24 icons in a row, each a filled view, and the drawings with and without them. */
const ICONS = [0, 1, 2, 3, 4].map((at) => ({ x: 24 + at * 72, y: 300, width: 24, height: 24 }))
const iconTree = () => node('RCTView', ['Home'], { flex: 1, backgroundColor: '#ffffff' }, { box: { x: 0, y: 0, width: 390, height: 844 }, children: ICONS.map((box) => node('RCTView', ['Home', 'Icon'], { width: 24, height: 24, borderRadius: 6, backgroundColor: '#4f46e5' }, { box })) })
const iconDrawing = (refs, drawn) =>
  [
    `<div data-sigma-state="${HOME}" data-sigma-ref="${refs[0]}" style="width: 390px; height: 844px; position: relative; background-color: #ffffff">`,
    ...ICONS.map((box, at) => `  <div data-sigma-ref="${refs[at + 1]}" style="position: absolute; left: ${box.x}px; top: ${box.y}px; width: 24px; height: 24px; border-radius: 6px${drawn ? '; background-color: #4f46e5' : ''}"></div>`),
    '</div>',
  ].join('\n')

test('five 24 × 24 icons left out fail the element check by their references, though the share, the texts and the regions all pass', { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const { hub, dir, design, artboard } = await initialised({ [HOME]: iconTree(), [PILL]: TREES[PILL] })
  const refs = briefIn(dir, HOME).tree.map((line) => line.ref)
  assert.equal(refs.length, 6)
  drawFrameIn(artboard, HOME, iconDrawing(refs, true))
  writeFileSync(path.join(dir, 'images', `${HOME}-image.png`), await rendered(design, artboard, HOME))
  const compare = () => {
    const [status, stdout] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME, '--json')
    return { status, ...JSON.parse(stdout) }
  }
  const drawn = compare()
  assert.deepEqual([drawn.status, drawn.passes, drawn.elements.checked, drawn.elements.over], [0, true, 6, []])
  // Left out: 5 × 576 pt² of 329,160, under the target; each icon a region of 576 pt², under the limit; no text.
  redrawFrame(artboard, HOME, iconDrawing(refs, false))
  const left = compare()
  assert.deepEqual([left.status, left.passes, left.under, left.regionsOver, left.texts.missing], [1, false, true, [], []])
  assert.deepEqual(
    left.elements.over.map((finding) => [finding.ref, finding.paints, finding.box]),
    ICONS.map((box, at) => [refs[at + 1], 'fill', box]),
  )
  assert.equal(left.elements.over.every((finding) => finding.share > 0.9), true)
  const [, text] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME)
  assert.match(text, new RegExp(`  element ${refs[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(fill\\) at 24,300 24×24: \\d+\\.\\d+% of its box differs: missing, or not drawn as captured`))
  assert.match(text, /  elements that paint: 1 of 6 under 25\.00% of their box differing/)
})

/** A hairline (1 pt, grey) and a divider (2 pt, lighter) across the screen. */
const THIN = [
  { x: 24, y: 200, width: 342, height: 1, color: '#c8c8c8' },
  { x: 24, y: 400, width: 342, height: 2, color: '#dddddd' },
]
const thinTree = () => node('RCTView', ['Home'], { flex: 1, backgroundColor: '#ffffff' }, { box: { x: 0, y: 0, width: 390, height: 844 }, children: THIN.map(({ color, ...box }) => node('RCTView', ['Home', 'Rule'], { height: box.height, backgroundColor: color }, { box })) })
const thinDrawing = (refs, offset) =>
  [
    `<div data-sigma-state="${HOME}" data-sigma-ref="${refs[0]}" style="width: 390px; height: 844px; position: relative; background-color: #ffffff">`,
    ...THIN.map((line, at) => `  <div data-sigma-ref="${refs[at + 1]}" style="position: absolute; left: ${line.x}px; top: ${line.y + (offset ?? 0)}px; width: ${line.width}px; height: ${line.height}px${offset === null ? '' : `; background-color: ${line.color}`}"></div>`),
    '</div>',
  ].join('\n')

test('a hairline and a divider drawn half a point or a point off pass the element check; left out, each is named by its reference', { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const { hub, dir, design, artboard } = await initialised({ [HOME]: thinTree(), [PILL]: TREES[PILL] })
  const refs = briefIn(dir, HOME).tree.map((line) => line.ref)
  assert.equal(refs.length, 3)
  drawFrameIn(artboard, HOME, thinDrawing(refs, 0))
  writeFileSync(path.join(dir, 'images', `${HOME}-image.png`), await rendered(design, artboard, HOME))
  const compare = () => {
    const [status, stdout] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME, '--json')
    return { status, ...JSON.parse(stdout) }
  }
  for (const offset of [0, 0.5, 1, -0.5, -1]) {
    redrawFrame(artboard, HOME, thinDrawing(refs, offset))
    const off = compare()
    assert.deepEqual([off.status, off.passes, off.elements.checked, off.elements.over], [0, true, 3, []], `drawn ${offset} pt off`)
  }
  // Left out: under the target, each a region under the limit; their own boxes are what fail.
  redrawFrame(artboard, HOME, thinDrawing(refs, null))
  const left = compare()
  assert.deepEqual([left.status, left.under, left.regionsOver, left.texts.missing], [1, true, [], []])
  assert.deepEqual(
    left.elements.over.map((finding) => [finding.ref, finding.paints, finding.box]),
    THIN.map(({ color: _color, ...box }, at) => [refs[at + 1], 'fill', box]),
  )
  assert.equal(left.elements.over.every((finding) => finding.share > 0.9), true)
})

test('a pixel of a left-out element is not explained by a neighbour of its colour: a hairline on a divider of the same grey, left out, is named', { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const rules = [
    { x: 24, y: 200, width: 342, height: 1 },
    { x: 24, y: 201, width: 342, height: 2 },
  ]
  const tree = node('RCTView', ['Home'], { flex: 1, backgroundColor: '#ffffff' }, { box: { x: 0, y: 0, width: 390, height: 844 }, children: rules.map((box) => node('RCTView', ['Home', 'Rule'], { height: box.height, backgroundColor: '#c8c8c8' }, { box })) })
  const { hub, dir, design, artboard } = await initialised({ [HOME]: tree, [PILL]: TREES[PILL] })
  const refs = briefIn(dir, HOME).tree.map((line) => line.ref)
  const drawing = (hairline) =>
    [
      `<div data-sigma-state="${HOME}" data-sigma-ref="${refs[0]}" style="width: 390px; height: 844px; position: relative; background-color: #ffffff">`,
      ...rules.map((box, at) => `  <div data-sigma-ref="${refs[at + 1]}" style="position: absolute; left: ${box.x}px; top: ${box.y}px; width: ${box.width}px; height: ${box.height}px${at === 0 && !hairline ? '' : '; background-color: #c8c8c8'}"></div>`),
      '</div>',
    ].join('\n')
  drawFrameIn(artboard, HOME, drawing(true))
  writeFileSync(path.join(dir, 'images', `${HOME}-image.png`), await rendered(design, artboard, HOME))
  redrawFrame(artboard, HOME, drawing(false))
  const [status, stdout] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME, '--json')
  const result = JSON.parse(stdout)
  assert.deepEqual([status, result.under, result.regionsOver], [1, true, []])
  assert.deepEqual(result.elements.over.map((finding) => finding.ref), [refs[1]])
  assert.equal(result.elements.over[0].share > 0.9, true)
})

test('a text drawn in another colour than the tree gives it is named by its reference, and the share alone is not said to fail', { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const rows = [['Kept', '#111111'], ['Recoloured', '#111111'], ['Translucent', 'rgba(17, 17, 17, 0.5)']]
  const tree = node('RCTView', ['Home'], { flex: 1, backgroundColor: '#ffffff' }, {
    box: { x: 0, y: 0, width: 390, height: 844 },
    children: rows.map(([value, color], at) => node('RCTText', ['Home', 'Text'], { color, fontSize: 16 }, { text: value, box: { x: 24, y: 100 + at * 40, width: 200, height: 20 } })),
  })
  const { hub, dir, design, artboard } = await initialised({ [HOME]: tree, [PILL]: TREES[PILL] })
  const refs = briefIn(dir, HOME).tree.map((line) => line.ref)
  const drawing = (colors) =>
    [
      `<div data-sigma-state="${HOME}" data-sigma-ref="${refs[0]}" style="width: 390px; height: 844px; position: relative; background-color: #ffffff">`,
      ...rows.map(([value], at) => `  <div data-sigma-ref="${refs[at + 1]}" style="position: absolute; left: 24px; top: ${100 + at * 40}px; width: 200px; font: 16px/20px system-ui, sans-serif; color: ${colors[at]}">${value}</div>`),
      '</div>',
    ].join('\n')
  drawFrameIn(artboard, HOME, drawing(rows.map(([, color]) => color)))
  writeFileSync(path.join(dir, 'images', `${HOME}-image.png`), await rendered(design, artboard, HOME))
  const compare = () => {
    const [status, stdout] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME, '--json')
    return { status, ...JSON.parse(stdout) }
  }
  const same = compare()
  assert.deepEqual([same.status, same.texts.recoloured], [0, []])
  redrawFrame(artboard, HOME, drawing(['#111111', '#d00000', '#111111']))
  const wrong = compare()
  assert.deepEqual([wrong.status, wrong.passes, wrong.shareOnly, wrong.texts.missing, wrong.texts.misplaced], [1, false, false, [], []])
  assert.deepEqual(
    wrong.texts.recoloured.map((finding) => [finding.ref, finding.text, finding.color, finding.drawnColor]),
    [
      [refs[2], 'Recoloured', '#111111', '#d00000'],
      [refs[3], 'Translucent', '#11111180', '#111111'],
    ],
  )
  const [, text] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME)
  assert.match(text, /\n  texts: 3 of 3 in place, 2 in another colour\n/)
  assert.match(text, new RegExp(`\\n  text "Recoloured" \\(${refs[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\) drawn in #d00000, captured in #111111\\n`))
})

test('a text no one sees is missing: faded out, transparent or hidden; runs adjacent in one line with no space between are one word', { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const rows = ['Hello there', 'Faded', 'Clear', 'Gone', 'Wide', 'Deep']
  const tree = node('RCTView', ['Home'], { flex: 1, backgroundColor: '#ffffff' }, {
    box: { x: 0, y: 0, width: 390, height: 844 },
    children: rows.map((value, at) => text(['Home', 'Text'], value, { x: 24, y: 100 + at * 40, width: 200, height: 20 })),
  })
  const { hub, dir, design, artboard } = await initialised({ [HOME]: tree, [PILL]: TREES[PILL] })
  const refs = briefIn(dir, HOME).tree.map((line) => line.ref)
  const row = (at, style, inner) => `  <div data-sigma-ref="${refs[at + 1]}" style="position: absolute; left: 24px; top: ${100 + at * 40}px; width: 200px; font: 16px/20px system-ui, sans-serif; color: #111111${style}">${inner}</div>`
  drawFrameIn(
    artboard,
    HOME,
    [
      `<div data-sigma-state="${HOME}" data-sigma-ref="${refs[0]}" style="width: 390px; height: 844px; position: relative; background-color: #ffffff">`,
      row(0, '', 'Hel<b>lo</b> <span>there</span>'),
      row(1, '; opacity: 0', 'Faded'),
      row(2, '; color: transparent', 'Clear'),
      row(3, '; visibility: hidden', 'Gone'),
      // A colour in another space: opaque with no alpha given, transparent after a slash.
      row(4, '; color: color(srgb 0.07 0.07 0.07)', 'Wide'),
      row(5, '; color: color(display-p3 0.07 0.07 0.07 / 0)', 'Deep'),
      '</div>',
    ].join('\n'),
  )
  writeFileSync(path.join(dir, 'images', `${HOME}-image.png`), await rendered(design, artboard, HOME))
  const [status, stdout] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME, '--json')
  const result = JSON.parse(stdout)
  assert.deepEqual([status, result.differing, result.texts.checked, result.texts.misplaced], [1, 0, 6, []])
  assert.deepEqual(result.texts.missing.map((finding) => [finding.ref, finding.text]), [1, 2, 3, 5].map((at) => [refs[at + 1], rows[at]]))
})

test('a text the tree fades out is marked so: its own opacity times each ancestor\'s, 0.05 or less', () => {
  const box = (y) => ({ x: 0, y, width: 100, height: 20 })
  const leaf = (ref, y, opacity = 1) => ({ type: 'span', text: ref, box: box(y), ref, paints: null, slot: false, color: null, opacity, children: [] })
  const group = (ref, opacity, children) => ({ type: 'section', text: null, box: { x: 0, y: 0, width: 100, height: 200 }, ref, paints: null, slot: false, color: null, opacity, children })
  const root = group('card', 1, [leaf('front', 0), group('back', 0, [leaf('hidden', 20), group('tab', 1, [leaf('hidden deeper', 40)])]), group('dim', 0.2, [leaf('faint', 60, 0.2), leaf('seen', 80, 0.5)]), leaf('edge', 100, 0.05)])
  assert.deepEqual(sigma.expectedTextsOf(root, { x: 0, y: 0, width: 100, height: 200 }, true), [
    { ref: 'front', text: 'front', box: box(0) },
    { ref: 'hidden', text: 'hidden', box: box(20), faded: true },
    { ref: 'hidden deeper', text: 'hidden deeper', box: box(40), faded: true },
    { ref: 'faint', text: 'faint', box: box(60), faded: true },
    { ref: 'seen', text: 'seen', box: box(80) },
    { ref: 'edge', text: 'edge', box: box(100), faded: true },
  ])
})

test('a text the tree fades out is looked for only when the screenshot shows it: an invisible sizing copy is not, one an animation brought in is', { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const rows = [['Hello there', 1], ['Sizing copy', 0], ['Faded in', 0]]
  const tree = node('RCTView', ['Home'], { flex: 1, backgroundColor: '#ffffff' }, {
    box: { x: 0, y: 0, width: 390, height: 844 },
    children: rows.map(([value, opacity], at) => node('RCTView', ['Home'], { opacity }, { box: { x: 24, y: 100 + at * 40, width: 80, height: 20 }, children: [text(['Home', 'Text'], value, { x: 24, y: 100 + at * 40, width: 80, height: 20 })] })),
  })
  const { hub, dir, design, artboard } = await initialised({ [HOME]: tree, [PILL]: TREES[PILL] })
  const lines = briefIn(dir, HOME).tree
  const refOf = (value) => lines.find((line) => line.text === value).ref
  const drawing = (values) =>
    [
      `<div data-sigma-state="${HOME}" data-sigma-ref="${lines[0].ref}" style="width: 390px; height: 844px; position: relative; background-color: #ffffff">`,
      ...rows.flatMap(([value], at) => (value in values ? [`  <div data-sigma-ref="${refOf(value)}" style="position: absolute; left: 24px; top: ${100 + at * 40}px; width: 80px; font: 16px/20px system-ui, sans-serif; color: #111111; opacity: ${values[value]}">${value}</div>`] : [])),
      '</div>',
    ].join('\n')
  const compare = () => {
    const [status, stdout] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME, '--json')
    const { texts, elements, regionsOver, passes } = JSON.parse(stdout)
    return { status, passes, checked: texts.checked, unseen: texts.unseen.map((finding) => finding.text), missing: texts.missing.map((finding) => finding.text), misplaced: texts.misplaced, over: elements.over, regionsOver }
  }
  drawFrameIn(artboard, HOME, drawing({ 'Hello there': 1, 'Sizing copy': 0, 'Faded in': 1 }))
  writeFileSync(path.join(dir, 'images', `${HOME}-image.png`), await rendered(design, artboard, HOME))
  assert.deepEqual(compare(), { status: 0, passes: true, checked: 2, unseen: ['Sizing copy'], missing: [], misplaced: [], over: [], regionsOver: [] })
  redrawFrame(artboard, HOME, drawing({ 'Hello there': 1 }))
  assert.deepEqual(compare(), { status: 1, passes: false, checked: 2, unseen: ['Sizing copy'], missing: ['Faded in'], misplaced: [], over: [], regionsOver: [] })
})

test('a faded text takes no other text for its own: three boxes of the same words, each with the invisible copy that sizes it', () => {
  const at = (x, y = 0) => ({ x, y, width: 72, height: 20 })
  const run = (value, x, y = 0) => ({ text: value, ...at(x, y) })
  const copy = (x) => ({ ref: `copy ${x}`, text: 'Loading', box: at(x, 24), faded: true })
  const expected = [0, 100, 200].flatMap((x) => [{ ref: `label ${x}`, text: `label ${x}`, box: at(x) }, { ref: `value ${x}`, text: 'Loading', box: at(x, 24) }, copy(x)])
  const drawn = [0, 100, 200].flatMap((x) => [run(`label ${x}`, x), run('Loading', x, 24)])
  const { placed, missing, misplaced } = sigma.checkTexts(expected, drawn)
  assert.deepEqual(placed.map(({ ref }) => ref), ['label 0', 'value 0', 'label 100', 'value 100', 'label 200', 'value 200'])
  assert.deepEqual([misplaced.map(({ ref }) => ref), missing.map(({ ref }) => ref)], [['copy 0', 'copy 100'], ['copy 200']])
  // Drawn in its box, it is in place, and the same words after it are looked for past it.
  const both = sigma.checkTexts([copy(0), { ref: 'value 100', text: 'Loading', box: at(100, 24) }], [run('Loading', 0, 24), run('Loading', 100, 24)])
  assert.deepEqual([both.placed.map(({ ref }) => ref), both.missing, both.misplaced], [['copy 0', 'value 100'], [], []])
})

test('a faded text the comparison cannot measure stays looked for: in the rows left out, on an image slot, or in a box too small to read; one under a text in place is measured', () => {
  const picture = (ink) => {
    const rgba = new Uint8Array(40 * 40 * 4).fill(255)
    for (const [x, y] of ink) rgba.set([0, 0, 0, 255], (y * 40 + x) * 4)
    return { width: 40, height: 40, rgba }
  }
  const faded = [
    { ref: 'status bar', box: { x: 0, y: 0, width: 20, height: 8 } },
    { ref: 'tiny', box: { x: 0, y: 12, width: 3, height: 3 } },
    { ref: 'not shown', box: { x: 0, y: 20, width: 20, height: 8 } },
    { ref: 'shown', box: { x: 20, y: 20, width: 20, height: 8 } },
    { ref: 'on a slot', box: { x: 0, y: 30, width: 20, height: 8 } },
    { ref: 'under a text in place', box: { x: 20, y: 30, width: 20, height: 8 } },
  ]
  const line = Array.from({ length: 12 }, (_, at) => [24 + at, 24])
  const diff = sigma.diffArtboard({ drawn: picture([]), shot: picture(line), scale: 1, leftOut: { top: 10, bottom: 0, left: 0, right: 0 }, slots: [{ x: 0, y: 30, width: 20, height: 10 }], quiet: [{ x: 20, y: 18, width: 20, height: 22 }], faded })
  assert.deepEqual(diff.shown, ['status bar', 'tiny', 'shown', 'on a slot'])
})

test("a web button drawn without its fill fails, its words in place: only the words are set aside, not the button's box", () => {
  const ref = 'sigma://site/web/home#html/body/button'
  const root = node('body', [], {}, { box: { x: 0, y: 0, width: 200, height: 100 }, children: [node('button', ['Button'], { backgroundColor: 'rgb(17, 24, 39)', color: 'rgb(255, 255, 255)' }, { text: 'Go', box: { x: 20, y: 20, width: 60, height: 30 } })] })
  const tree = sigma.checkedTreeOf(root, new Map([[root, 'sigma://site/web/home#html/body'], [root.children[0], ref]]), () => false)
  // The words: 10 × 10 points in the middle of the button.
  const words = (x, y) => x >= 45 && x < 55 && y >= 30 && y < 40
  const picture = (fill, page = [255, 255, 255, 255]) => testPng(200, 100, (x, y) => (words(x, y) ? [128, 128, 128, 255] : x >= 20 && x < 80 && y >= 20 && y < 50 ? fill : page))
  const check = (png, fills, screenshot = picture([17, 24, 39, 255])) =>
    sigma.checkDrawing({ png, texts: [{ text: 'Go', x: 45, y: 30, width: 10, height: 10, color: 'rgb(255, 255, 255)' }], fills }, { kind: 'screen', platform: 'web', root: tree, frame: { x: 0, y: 0, width: 200, height: 100 }, scale: 1, screenshot, leftOut: null, statusBar: null })
  const right = check(picture([17, 24, 39, 255]), { [ref]: 'rgb(17, 24, 39)' })
  assert.deepEqual([right.texts.missing, right.elementsOver, right.fills, right.share], [[], [], [], 0])
  const bare = check(picture([255, 255, 255, 255]), { [ref]: 'rgba(0, 0, 0, 0)' })
  assert.deepEqual([bare.texts.missing, bare.elementsOver.map((finding) => finding.ref), bare.regionsOver], [[], [ref], []])
  // A shade under the pixels' tolerance is read as a value: the pixels all pass.
  const near = check(picture([20, 27, 42, 255]), { [ref]: 'rgb(20, 27, 42)' })
  assert.deepEqual([near.share, near.elementsOver, near.fills], [0, [], [{ ref, box: { x: 20, y: 20, width: 60, height: 30 }, color: '#111827', drawnColor: '#141b2a' }]])
})

test('a fill a shade off the tree’s fails the frame, named with both colours, though no pixel differs', { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const { hub, dir, design, artboard } = await initialised()
  drawFrameIn(artboard, HOME, SHAPES)
  writeFileSync(path.join(dir, 'images', `${HOME}-image.png`), await rendered(design, artboard, HOME))
  const fills = () => {
    const result = JSON.parse(cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME, '--json')[1])
    return [result.differing, result.elements.recoloured]
  }
  assert.deepEqual(fills(), [0, []])
  redrawFrame(artboard, HOME, SHAPES.replace('#ffcc00', '#ffc800'))
  const ref = `sigma://mobile/ios/${HOME}#Home:RCTView/Pill:RCTView`
  const [differing, [finding, ...others]] = fills()
  assert.deepEqual([differing, finding.ref, finding.color, finding.drawnColor, others], [0, ref, '#ffcc00', '#ffc800', []])
  const [status, text] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', HOME)
  assert.equal(status, 1)
  assert.equal(text.includes(`\n  element ${ref} filled with #ffc800, captured in #ffcc00\n`), true, text)
})

test('runs glued in the drawing join with no space: `Hel` then `lo` reads Hello, and a run after a space or in another block is a word apart', () => {
  const run = (value, x, extra = {}) => ({ text: value, x, y: 0, width: 20, height: 20, ...extra })
  const box = { x: 0, y: 0, width: 200, height: 20 }
  assert.deepEqual(sigma.checkTexts([{ ref: 'a', text: 'Hello', box }], [run('Hel', 0), run('lo', 20, { glued: true })]).missing, [])
  assert.deepEqual(sigma.checkTexts([{ ref: 'a', text: 'Hello', box }], [run('Hel', 0), run('lo', 20)]).missing.map((finding) => finding.ref), ['a'])
  assert.deepEqual(sigma.checkTexts([{ ref: 'a', text: 'Hel lo', box }], [run('Hel', 0), run('lo', 20)]).missing, [])
})

/** The article fixture captured and initialised: its artboard holding the drawing, its CoreText screenshot in place. */
async function articleHub() {
  const ARTICLE = 'screens-article--default'
  const app = initApp()
  for (const [from, to] of [['article.tsx', 'app/article.tsx'], ['article.stories.tsx', '.storybook/stories/screens/article.stories.tsx']]) {
    mkdirSync(path.dirname(path.join(app, to)), { recursive: true })
    copyFileSync(path.join(FIXTURE, from), path.join(app, to))
  }
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'article')
  const { hub, dir } = initHub(app)
  const tree = JSON.parse(readFileSync(path.join(FIXTURE, 'article.json'), 'utf8'))
  await init(hub, initCapture(dir, app, [], { trees: { [ARTICLE]: tree.root }, titles: { [ARTICLE]: ['Screens/Article', 'Default'] }, failed: [] }))
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const artboard = path.join(design, 'screens', 'project', `${ARTICLE}.dc.html`)
  copyFileSync(path.join(FIXTURE, `${ARTICLE}.dc.html`), artboard)
  const shot = path.join(dir, 'images', `${ARTICLE}-image.png`)
  mkdirSync(path.dirname(shot), { recursive: true })
  copyFileSync(path.join(FIXTURE, 'article.png'), shot)
  return { hub, design, artboard, tree, shot, state: ARTICLE }
}

test('the region limit holds on a dense paragraph: fourteen lines 18 points apart, their glyph edges against CoreText, no region past it, with or without the texts in place set aside', { skip: NEEDS_DEPS || needsChromium() || (process.platform === 'darwin' ? false : 'CoreText drew the screenshot: Chromium sets the same system font on macOS only') }, async () => {
  const { hub, design, artboard, tree, shot, state } = await articleHub()
  const [, stdout] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', state, '--json')
  const result = JSON.parse(stdout)
  assert.deepEqual([result.texts, result.regionsOver, result.elements.over], [{ checked: 2, unseen: [], missing: [], misplaced: [], recoloured: [] }, [], []])
  // Only the share is over: said to be glyph drift, so the model stops redrawing. It still fails.
  assert.deepEqual([result.under, result.passes, result.shareOnly], [false, false, true])
  const [status, text] = cli('compare-artboard', '--hub', hub, '--app', 'mobile', '--state', state)
  assert.equal(status, 1)
  assert.match(text, /\n  only the share fails: probably glyph drift, unless a text's colour, weight or size or a border is wrong; check those, then stop\n/)
  // The texts in place grow no region; and even counted, the paragraph's edges stay under the limit.
  assert.equal(result.largestRegion < 100, true)
  const drawn = sigma.decodePng(await rendered(design, artboard, state, tree.window))
  const counted = sigma.diffArtboard({ drawn, shot: sigma.decodePng(readFileSync(shot)), scale: 3, leftOut: result.leftOut })
  assert.equal(counted.regions[0].area < sigma.ARTBOARD_REGION_LIMIT, true)
})

test('a brief is split to be read a page at a time: a short index that says what to read in order, and the tree one element a line, owners not repeated', { skip: NEEDS_DEPS }, async () => {
  // A screen of 1,500 rows, each a label in a row in the list.
  const rows = Array.from({ length: 1500 }, (_, index) => node('RCTView', ['Home', 'Row'], { flexDirection: 'row', height: 40 }, { box: { x: 0, y: index * 40, width: 390, height: 40 }, children: [text(['Home', 'Row', 'Text'], `row ${index}`, { x: 16, y: index * 40 + 10, width: 200, height: 20 })] }))
  const { dir } = await initialised({ ...TREES, [HOME]: node('RCTView', ['Home'], { flex: 1 }, { box: { x: 0, y: 0, width: 390, height: 844 }, children: rows }) })
  const { index, tree, folder } = briefIn(dir, HOME)
  const indexBytes = readFileSync(path.join(folder, 'index.json')).length
  const treeText = readFileSync(path.join(folder, 'tree.json'), 'utf8')
  assert.equal(indexBytes < 3000, true, `the index is ${indexBytes} bytes`)
  assert.equal(treeText.length > 100 * indexBytes, true)
  assert.deepEqual(
    index.read.map((entry) => [path.basename(entry.file), entry.lines]),
    [
      ['system.json', 6],
      ['tree.json', 3003],
      ['sources.json', readFileSync(path.join(folder, 'sources.json'), 'utf8').split('\n').length - 1],
    ],
  )
  // One element a line, no line long, the owners each adds to its parent's.
  assert.equal(treeText.split('\n').every((line) => line.length < 400), true)
  assert.deepEqual(tree.slice(0, 3), [
    { depth: 0, ref: `sigma://mobile/ios/${HOME}#Home:RCTView`, type: 'RCTView', owners: ['Home'], source: 'app/home.tsx:4', box: [0, 0, 390, 844], style: { flex: 1 } },
    { depth: 1, ref: `sigma://mobile/ios/${HOME}#Home:RCTView/Row:RCTView`, type: 'RCTView', owners: ['Row'], source: 'app/home.tsx:4', box: [0, 0, 390, 40], style: { flexDirection: 'row', height: 40 } },
    { depth: 2, ref: `sigma://mobile/ios/${HOME}#Home:RCTView/Row:RCTView/Text:RCTText`, type: 'RCTText', text: 'row 0', owners: ['Text'], source: 'components/atoms/text/text.tsx:8', box: [16, 10, 200, 20], style: { fontFamily: 'Inter', fontSize: 14, color: '#111111' } },
  ])
})

test("a brief's sources run from each declaration to its end, the JSX it returns kept past the cap, and a line that looks like a secret redacted", { skip: NEEDS_DEPS }, () => {
  // Built at runtime: no test file holds a literal that reads as a key.
  const key = ['sk', 'live', 'A1b2C3d4E5f6G7h8'].join('_')
  const armour = ['-----BEGIN', 'PRIVATE', 'KEY-----'].join(' ')
  const hooks = Array.from({ length: 200 }, (_, at) => `  const value${at} = useValue(${at});`)
  const source = [
    'import { View } from "react-native";',
    '',
    'export function Panel({ title }: { title: string }) {',
    `  const payments = "${key}";`,
    `  const pem = \`${armour}`,
    '  MIIBOgIBAAJBAK',
    `  ${armour.replace('BEGIN', 'END')}\`;`,
    "  const label = title === '' ? \"Don't\" : title;",
    ...hooks,
    '  return (',
    '    <View>',
    '      <Text>{label}</Text>',
    '    </View>',
    '  );',
    '}',
    '',
    'export const after = 1;',
  ].join('\n')
  const excerpt = sigma.excerptOf(source, 3).split('\n')
  const redacted = `: ${sigma.REDACTED_LINE}`
  assert.deepEqual(excerpt.slice(0, 8), ['3: export function Panel({ title }: { title: string }) {', `4${redacted}`, `5${redacted}`, `6${redacted}`, `7${redacted}`, "8:   const label = title === '' ? \"Don't\" : title;", '9:   const value0 = useValue(0);', '10:   const value1 = useValue(1);'])
  // Past the cap: its head, then from its last return to its end; nothing after it.
  assert.equal(excerpt.length, 40 + 1 + 6)
  assert.deepEqual(excerpt.slice(39), ['42:   const value33 = useValue(33);', '…', '209:   return (', '210:     <View>', '211:       <Text>{label}</Text>', '212:     </View>', '213:   );', '214: }'])
  assert.equal(excerpt.join('\n').includes(key), false)
  // A short declaration whole, to its closing line.
  assert.deepEqual(sigma.excerptOf('const a = 1;\nexport const B = () => (\n  <View />\n);\nconst c = 2;', 2).split('\n'), ['2: export const B = () => (', '3:   <View />', '4: );'])
})

test('a line redacted for a secret: any name holding secret, password, token, an API key, a private key or auth at a word boundary, given a long literal; a bearer header; a private key block. A label, a state or an author is kept', () => {
  // Every value built at runtime: no test file holds a literal that reads as a key.
  const value = ['Zq8', 'vR2m', 'Lx7t', 'Pw4k', 'Nb9s'].join('')
  const armour = ['-----BEGIN', 'RSA', 'PRIVATE', 'KEY-----'].join(' ')
  const secrets = [
    `const JWT_SECRET = "${value}";`,
    `  DB_PASSWORD: '${value}',`,
    `export const OAUTH_CLIENT_SECRET = \`${value}\`;`,
    `  "GOOGLE_API_KEY": "${value}",`,
    `const dbPassword = '${value}';`,
    `const stripeSecretKey = "${value}";`,
    `  authToken: "${value}",`,
    `  'x-api-key': '${value}',`,
    `const user_passwd = "${value}";`,
    `const private_key = "${value}";`,
    `const apikey = "${value}";`,
    `  headers: { Authorization: "Bearer ${value}" },`,
    `  'Authorization': 'Basic ${value}',`,
    `fetch(url, { headers: { authorization: \`Token ${value}\` } });`,
    `// curl -H "Authorization: Bearer ${value}"`,
  ]
  const kept = [
    'const author = "Someone Else";',
    'const authorName = "Writer_of_Notes";',
    'const passwordLabel = "Your password";',
    "const [password, setPassword] = useState('');",
    '<TextInput secureTextEntry placeholder="Password" onChangeText={setPassword} />',
    'const JWT_SECRET = process.env.JWT_SECRET;',
    'headers: { Authorization: `Bearer ${session.token}` },',
    "const tokenCount = 'many';",
  ]
  const source = ['export function Panel() {', ...secrets, ...kept, `  const pem = \`${armour}`, `  ${value}`, `  ${armour.replace('BEGIN', 'END')}\`;`, '  return null;', '}'].join('\n')
  const excerpt = sigma.excerptOf(source, 1).split('\n')
  const redacted = (from, count) => Array.from({ length: count }, (_, at) => `${from + at}: ${sigma.REDACTED_LINE}`)
  assert.deepEqual(excerpt.slice(1, 1 + secrets.length), redacted(2, secrets.length))
  assert.deepEqual(excerpt.slice(1 + secrets.length, 1 + secrets.length + kept.length), kept.map((line, at) => `${2 + secrets.length + at}: ${line}`))
  assert.deepEqual(excerpt.slice(1 + secrets.length + kept.length, 4 + secrets.length + kept.length), redacted(2 + secrets.length + kept.length, 3))
  assert.equal(excerpt.join('\n').includes(value), false)
})

test('a secret redacted wherever it sits: a typed declaration, a default after ?? or ||, a key and value in one string, a URL with a password, more secret words, an Authorization header of any scheme or on the next line', () => {
  // Every value built at runtime: no test file holds a literal that reads as a key.
  const value = ['Zq8', 'vR2m', 'Lx7t', 'Pw4k', 'Nb9s'].join('')
  const dollar = '$'
  const cases = [
    [`const apiSecret: string = "${value}";`, true],
    [`const authKey: string = "${value}";`, true],
    [`  private readonly clientSecret: Readonly<Record<string, string>> | undefined = '${value}';`, true],
    [`let dbPassword: string | null = \`${value}\`;`, true],
    [`const sessionToken = "${value}" as const;`, true],
    [`const hook = \`/hook?secret=${value}&v=1\`;`, true],
    [`const query = "api_key=${value}";`, true],
    [`const token = process.env.TOKEN ?? "${value}";`, true],
    [`const fallback = process.env.API_KEY || '${value}';`, true],
    [`const key = config.signingKey ?? '${value}';`, true],
    [`const appSecrets = "${value}";`, true],
    [`const passphrase = "${value}";`, true],
    [`const signingKey = "${value}";`, true],
    [`const signing_key = "${value}";`, true],
    [`const masterKey = "${value}";`, true],
    [`  pw: "${value}",`, true],
    [`const DATABASE_URL = "postgres://admin:${value}@db.example.com/app";`, true],
    [`  Authorization: "${value}",`, true],
    [`  'Authorization': 'Custom ${value}',`, true],
    ['  headers: { Authorization:', false],
    [`    \`Bearer ${value}\` },`, true],
    ["  request.setHeader('authorization',", false],
    [`    'ApiKey ${value}');`, true],
    // Kept: no literal, a short one, a label, an interpolation, a URL with no password, another header.
    ['const pwInput = useRef(null);', false],
    ['const token = process.env.TOKEN ?? "";', false],
    ['const signingKeyLabel = "Signing key";', false],
    ['const authorization = header;', false],
    ['const color: string = "#ffffff";', false],
    ['const profile = "https://example.com/@someone";', false],
    [`const DATABASE_URL = \`postgres://admin:${dollar}{process.env.DB_PW}@db\`;`, false],
    ["  'Content-Type':", false],
    ["    'application/json',", false],
    [`const hook = \`/hook?page=${dollar}{page}&secret=${dollar}{secret}\`;`, false],
  ]
  const source = ['export function Panel() {', ...cases.map(([line]) => line), '  return null;', '}'].join('\n')
  const excerpt = sigma.excerptOf(source, 1).split('\n').slice(1, 1 + cases.length)
  assert.deepEqual(
    excerpt.map((line, at) => [cases[at][0], line.endsWith(sigma.REDACTED_LINE)]),
    cases.map(([line, secret]) => [line, secret]),
  )
  assert.equal(excerpt.join('\n').includes(value), false)
})

test('a secret in a destructured state, an array, or a header value redacted, whatever its name; a long run of spaces read in linear time', () => {
  const value = ['Zq8', 'vR2m', 'Lx7t', 'Pw4k', 'Nb9s'].join('')
  const cases = [
    [`const [token, setToken] = useState("${value}");`, true],
    [`const [apiKey, setApiKey] = React.useState<string>('${value}');`, true],
    [`const secretKey = ["${value}"];`, true],
    [`const signingKeys: string[] = ['${value}', 'other-${value}'];`, true],
    [`const bearer = "Bearer ${value}";`, true],
    [`const header = 'Basic ${value}';`, true],
    [`send(\`Token ${value}\`);`, true],
    // Kept: no secret name, a short list, a sentence that starts with Bearer.
    ['const [count, setCount] = useState("zero-or-more");', false],
    ['const tokens = ["a", "b"];', false],
    ['const greeting = "Bearer of good news";', false],
  ]
  const source = ['export function Panel() {', ...cases.map(([line]) => line), '  return null;', '}'].join('\n')
  const excerpt = sigma.excerptOf(source, 1).split('\n').slice(1, 1 + cases.length)
  assert.deepEqual(
    excerpt.map((line, at) => [cases[at][0], line.endsWith(sigma.REDACTED_LINE)]),
    cases.map(([line, secret]) => [line, secret]),
  )
  // A name, a colon, then 5,000 spaces: no pattern backtracks over them.
  for (const line of [`a:${' '.repeat(5000)}`, `a: ${'x '.repeat(2500)}`, `const a: ${' | '.repeat(2000)}`]) {
    const started = performance.now()
    sigma.excerptOf(`export function Panel() {\n${line}\n}`, 1)
    assert.equal(performance.now() - started < 50, true, `${line.slice(0, 12)}… took ${performance.now() - started} ms`)
  }
})

test("the status bar and home indicator a screen leaves out are the safe area view's own insets: its children's margins, and its own padding, are not the inset", () => {
  const window = { width: 390, height: 844, scale: 3, fontScale: 1 }
  const view = (style, box, children = []) => ({ type: 'RCTView', testID: null, className: null, style, text: null, owners: ['SignIn'], box, children })
  const tree = (children, style = { flex: 1 }) => ({ storyId: SIGN_IN, platform: 'ios', window, root: { ...view(style, { x: 0, y: 0, width: 390, height: 844 }, children), type: 'RNCSafeAreaView' } })
  const device = { top: 54, right: 0, bottom: 34, left: 0, from: 'safe area view' }
  // The device's insets are 54 at the top and 34 at the bottom; the heading's 84 pt margin and the footer's 20 pt are the app's.
  const heading = view({ marginTop: 84, marginHorizontal: 24 }, { x: 24, y: 138, width: 342, height: 34 })
  const footer = view({ marginBottom: 20 }, { x: 0, y: 770, width: 390, height: 20 })
  assert.deepEqual(sigma.safeAreaInsetsOf(tree([heading, footer])), device)
  // Its own padding, which the device's insets add to, and a margin on every side.
  const padded = view({ margin: 8 }, { x: 16, y: 70, width: 358, height: 724 })
  assert.deepEqual(sigma.safeAreaInsetsOf(tree([padded], { flex: 1, paddingTop: 8, paddingBottom: 8, paddingHorizontal: 8 })), device)
  // An auto or a percentage margin says nothing in points: the child's box is taken as it is.
  const auto = view({ marginTop: 'auto', marginBottom: '5%' }, { x: 0, y: 54, width: 390, height: 756 })
  assert.deepEqual(sigma.safeAreaInsetsOf(tree([auto])), device)
})
