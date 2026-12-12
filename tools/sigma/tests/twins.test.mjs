// grimoire · tests for a tree drawn once (spec 2026-12-11 D3): a screen whose story is also a
// component's story has one tree, so `sigma to-draw` lists it once, in the component's preview;
// once a model drew it there, `sigma twins` copies the drawing into the screen's artboard.
//   Run:  node tools/sigma/tests/twins.test.mjs
// The design folder is written by hand, as `sigma init` writes it: no capture runs. The last test
// writes it with `sigma init` over a fake capture, then rewrites it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { NEEDS_DEPS, SIGMA, sigma } from './support.mjs'
import { appRepo, git, hubOver } from './gate-support.mjs'
import { CDN, TITLES, TREES, WINDOW, bytesUnder, cdnFetch, drawAll, init, initApp, initCapture, initHub, node, text } from './canvas-support.mjs'

const PAYWALL = 'screens-paywall--monthly'
const SHEET = 'organisms-sheet--flow'
const HOME = 'screens-home--default'
const PILL = 'atoms-pill--time'

const cli = (...args) => {
  const result = spawnSync(process.execPath, [SIGMA, ...args], { encoding: 'utf8' })
  return [result.status, result.stdout, result.stderr]
}

const write = (file, text) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}

/** A component's preview, as the system writes it: its stories' frames, each to draw. */
const preview = (frames) => `<!-- @dsCard group="organisms" height=900 -->\n<!doctype html>\n<html>\n<head>\n<link rel="stylesheet" href="../../tokens.css">\n</head>\n<body>\n${frames.join('\n')}\n</body>\n</html>\n`

/** A screen's artboard, as the canvas writes it: the system installed under ds/mobile/, its frame to draw. */
const artboard = (frame) => `<!doctype html>\n<html lang="en">\n<head>\n<script src="./support.js"></script>\n<link rel="stylesheet" href="ds/mobile/tokens.css">\n</head>\n<body>\n<x-dc>\n${frame}\n</x-dc>\n</body>\n</html>\n`

/**
 * A hub whose canvas holds two twins (a paywall the window's size, a sheet drawn below the status
 * bar), a screen of its own and a component story of its own, every frame to draw.
 */
function twinsHub() {
  const { hub, dir } = hubOver(appRepo())
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const screen = (id) => ({ id, kind: 'screen', artboard: `screens/project/${id}.dc.html`, source: null })
  const states = [
    { id: PILL, kind: 'component', component: 'Pill', variant: 'Time', source: null, treeHash: 'pill' },
    { id: SHEET, kind: 'component', component: 'Sheet', variant: 'Flow', source: null, treeHash: 'sheet' },
    { ...screen(SHEET), treeHash: 'sheet' },
    { ...screen(HOME), treeHash: 'home' },
    { id: PAYWALL, kind: 'component', component: 'Paywall', variant: 'Monthly', source: null, treeHash: 'paywall' },
    { ...screen(PAYWALL), treeHash: 'paywall' },
  ]
  write(path.join(design, 'sigma.json'), `${JSON.stringify({ version: 1, app: 'mobile', platform: 'ios', commit: 'c0ffee', at: '2026-12-11T10:00:00.000Z', system: 'system/project', screens: 'screens/project', pages: [], states, uncaptured: [] }, null, 2)}\n`)
  write(path.join(design, 'system/project/components/Pill/preview.html'), preview([sigma.toDrawFrame(PILL, 'Pill · Time', 60, 20)]))
  write(path.join(design, 'system/project/components/Sheet/preview.html'), preview([sigma.toDrawFrame(SHEET, 'Sheet · Flow', 40, 30)]))
  write(path.join(design, 'system/project/components/Paywall/preview.html'), preview([sigma.toDrawFrame(PAYWALL, 'Paywall · Monthly', 40, 50)]))
  write(path.join(design, `screens/project/${HOME}.dc.html`), artboard(sigma.toDrawFrame(HOME, '/home · default', 40, 50)))
  write(path.join(design, `screens/project/${SHEET}.dc.html`), artboard(sigma.toDrawFrame(SHEET, '/sheet · flow', 40, 50)))
  write(path.join(design, `screens/project/${PAYWALL}.dc.html`), artboard(sigma.toDrawFrame(PAYWALL, '/paywall · monthly', 40, 50)))
  // Each state's brief: the frame the story shows its component in, in points of the window.
  const brief = (state, kind, file, frame) => write(path.join(dir, 'draw', state, 'index.json'), `${JSON.stringify({ version: 2, app: 'mobile', platform: 'ios', state, kind, artboard: path.join(design, file), frame: { ...frame, scale: 3 } })}\n`)
  brief(PILL, 'component', 'system/project/components/Pill/preview.html', { x: 0, y: 0, width: 60, height: 20 })
  brief(SHEET, 'component', 'system/project/components/Sheet/preview.html', { x: 0, y: 20, width: 40, height: 30 })
  brief(PAYWALL, 'component', 'system/project/components/Paywall/preview.html', { x: 0, y: 0, width: 40, height: 50 })
  brief(HOME, 'screen', `screens/project/${HOME}.dc.html`, { x: 0, y: 0, width: 40, height: 50 })
  const file = (relative) => path.join(design, relative)
  return { hub, dir, design, file, brief: (state) => path.join(dir, 'draw', state, 'index.json') }
}

/** Replaces a state's frame in a file with `frame`: what a model writes. */
function draw(file, state, frame) {
  const html = readFileSync(file, 'utf8')
  const found = sigma.frameOf(html, state)
  assert.notEqual(found, null)
  writeFileSync(file, html.replace(found, () => frame))
}

const DRAWN_PAYWALL = `<div data-sigma-state="${PAYWALL}" style="width: 40px; height: 50px; position: relative; background: url(&quot;../../assets/Images/bg.png&quot;)"><img src="../../assets/cdn/a.webp" style="width: 10px"><span style="font-family: Inter">Premium ../../ stays</span></div>`
const DRAWN_SHEET = `<div data-sigma-state="${SHEET}" style="width:40px;height:30px;position:relative"><img src='../../assets/cdn/b.webp'></div>`

test('sigma to-draw lists a twin once, in its component; once the component is drawn, its screen as a copy for sigma twins', { skip: NEEDS_DEPS }, () => {
  const { hub, file, brief } = twinsHub()
  const paywall = file('system/project/components/Paywall/preview.html')
  const sheet = file('system/project/components/Sheet/preview.html')
  assert.deepEqual(cli('to-draw', '--hub', hub), [
    0,
    [
      `mobile/${HOME} (screen): ${file(`screens/project/${HOME}.dc.html`)}, brief ${brief(HOME)}`,
      `mobile/${PILL} (component): ${file('system/project/components/Pill/preview.html')}, brief ${brief(PILL)}`,
      `mobile/${SHEET} (component): ${sheet}, brief ${brief(SHEET)}`,
      `mobile/${PAYWALL} (component): ${paywall}, brief ${brief(PAYWALL)}`,
      '',
    ].join('\n'),
    '',
  ])

  // The paywall drawn in its component: its screen is a copy to make, no model's to draw.
  draw(paywall, PAYWALL, DRAWN_PAYWALL)
  const [status, stdout] = cli('to-draw', '--hub', hub, '--json')
  assert.equal(status, 0)
  assert.deepEqual(JSON.parse(stdout), [
    { app: 'mobile', state: HOME, kind: 'screen', artboard: file(`screens/project/${HOME}.dc.html`), brief: brief(HOME) },
    { app: 'mobile', state: PAYWALL, kind: 'screen', artboard: file(`screens/project/${PAYWALL}.dc.html`), brief: brief(PAYWALL), copyOf: paywall },
    { app: 'mobile', state: PILL, kind: 'component', artboard: file('system/project/components/Pill/preview.html'), brief: brief(PILL) },
    { app: 'mobile', state: SHEET, kind: 'component', artboard: sheet, brief: brief(SHEET) },
  ])
  assert.equal(cli('to-draw', '--hub', hub)[1].split('\n')[1], `mobile/${PAYWALL} (screen): ${file(`screens/project/${PAYWALL}.dc.html`)}, a copy of its component's drawing in ${paywall}: run sigma twins`)
})

test('sigma to-draw --by-file counts the frames a model draws in each file, and --file lists one file\'s, as the draw workflow reads them; a path out of the canvas is refused', { skip: NEEDS_DEPS }, () => {
  const { hub, dir, file, brief } = twinsHub()
  const paywall = file('system/project/components/Paywall/preview.html')
  draw(paywall, PAYWALL, DRAWN_PAYWALL)
  rmSync(path.join(dir, 'draw', HOME), { recursive: true })

  // Per file, the frames a model draws there: no copy, no frame with no brief.
  const [status, stdout, stderr] = cli('to-draw', '--hub', hub, '--by-file', '--json')
  assert.deepEqual([status, stderr], [0, ''])
  assert.deepEqual(JSON.parse(stdout), {
    files: { mobile: { 'system/project/components/Pill/preview.html': 1, 'system/project/components/Sheet/preview.html': 1 } },
    copies: 1,
    noBrief: [{ app: 'mobile', state: HOME }],
  })
  assert.deepEqual(cli('to-draw', '--hub', hub, '--by-file'), [
    0,
    `mobile system/project/components/Pill/preview.html: 1 frame to draw\nmobile system/project/components/Sheet/preview.html: 1 frame to draw\n1 copy for sigma twins; 1 frame with no brief: mobile/${HOME}\n`,
    '',
  ])

  // One file's frames, each with its brief, as to-draw lists them; a copy too, for the agent to leave.
  assert.deepEqual(JSON.parse(cli('to-draw', '--hub', hub, '--app', 'mobile', '--file', 'system/project/components/Sheet/preview.html', '--json')[1]), [
    { app: 'mobile', state: SHEET, kind: 'component', artboard: file('system/project/components/Sheet/preview.html'), brief: brief(SHEET) },
  ])
  assert.deepEqual(JSON.parse(cli('to-draw', '--hub', hub, '--app', 'mobile', '--file', `screens/project/${PAYWALL}.dc.html`, '--json')[1]), [
    { app: 'mobile', state: PAYWALL, kind: 'screen', artboard: file(`screens/project/${PAYWALL}.dc.html`), brief: brief(PAYWALL), copyOf: paywall },
  ])
  assert.deepEqual(cli('to-draw', '--hub', hub, '--app', 'mobile', '--file', 'screens/project/none.dc.html'), [0, 'every frame is drawn: none to draw\n', ''])

  // Drawn whole: nothing per file.
  draw(file('system/project/components/Pill/preview.html'), PILL, `<div data-sigma-state="${PILL}">drawn</div>`)
  draw(file('system/project/components/Sheet/preview.html'), SHEET, DRAWN_SHEET)
  assert.deepEqual(JSON.parse(cli('to-draw', '--hub', hub, '--by-file', '--json')[1]).files, { mobile: {} })

  const usage = 'usage: sigma to-draw --hub <dir> [--app <name> [--file <artboard>]] [--by-file] [--json]\n'
  assert.deepEqual(cli('to-draw', '--hub', hub, '--file', 'x'), [2, '', usage])
  assert.deepEqual(cli('to-draw', '--hub', hub, '--app', 'mobile', '--file', 'screens/project/none.dc.html', '--by-file'), [2, '', usage])
  // A path that is not a canvas file's: refused, never joined to the design folder.
  for (const bad of ['x', '../../sigma.json', 'screens/project/../../../x.dc.html', 'system/project/components/$(id)/preview.html']) assert.deepEqual(cli('to-draw', '--hub', hub, '--app', 'mobile', '--file', bad), [2, '', usage])

  // A frame whose file sigma.json names out of the canvas is refused by --by-file, by name.
  const record = path.join(path.dirname(file('sigma.json')), 'sigma.json')
  const json = JSON.parse(readFileSync(record, 'utf8'))
  json.states.push({ id: 'screens-evil--x', kind: 'screen', artboard: "screens/project/x'; id; '.dc.html", source: null, treeHash: 'evil' })
  writeFileSync(record, JSON.stringify(json))
  write(file("screens/project/x'; id; '.dc.html"), artboard(sigma.toDrawFrame('screens-evil--x', '/x', 40, 50)))
  write(path.join(dir, 'draw', 'screens-evil--x', 'index.json'), '{}\n')
  assert.deepEqual(cli('to-draw', '--hub', hub, '--by-file', '--json'), [1, '', "sigma to-draw: mobile/screens-evil--x: its file is not a canvas file: screens/project/x'; id; '.dc.html\n"])
})

test('sigma twins copies each drawn component frame into its twin screen, its links made the canvas\'s; a sheet below the status bar sits where its brief places it', { skip: NEEDS_DEPS }, () => {
  const { hub, file } = twinsHub()
  const paywallScreen = file(`screens/project/${PAYWALL}.dc.html`)
  const sheetScreen = file(`screens/project/${SHEET}.dc.html`)
  const before = readFileSync(sheetScreen, 'utf8')

  // Nothing drawn: nothing to copy, the two twins waiting on their component.
  assert.deepEqual(cli('twins', '--hub', hub), [0, `mobile: copied nothing: 2 twins wait on their component's drawing: ${SHEET}, ${PAYWALL}\n`, ''])
  assert.equal(readFileSync(sheetScreen, 'utf8'), before)

  draw(file('system/project/components/Paywall/preview.html'), PAYWALL, DRAWN_PAYWALL)
  draw(file('system/project/components/Sheet/preview.html'), SHEET, DRAWN_SHEET)
  const [status, stdout, stderr] = cli('twins', '--hub', hub, '--json')
  assert.deepEqual([status, stderr], [0, ''])
  assert.deepEqual(JSON.parse(stdout), [{ name: 'mobile', copied: [SHEET, PAYWALL], waiting: [], unplaced: [] }])

  assert.equal(
    readFileSync(paywallScreen, 'utf8'),
    artboard(`<div data-sigma-state="${PAYWALL}" style="width: 40px; height: 50px; position: relative; background: url(&quot;ds/mobile/assets/Images/bg.png&quot;)"><img src="ds/mobile/assets/cdn/a.webp" style="width: 10px"><span style="font-family: Inter">Premium ../../ stays</span></div>`),
  )
  assert.equal(
    readFileSync(sheetScreen, 'utf8'),
    artboard(
      `<div data-sigma-state="${SHEET}" style="width: 40px; height: 50px; position: relative; overflow: hidden; flex-shrink: 0"><div style="position: absolute; left: 0px; top: 20px"><div data-sigma-copy-of="${SHEET}" style="width:40px;height:30px;position:relative"><img src='ds/mobile/assets/cdn/b.webp'></div></div></div>`,
    ),
  )
  assert.equal(sigma.frameToDraw(readFileSync(paywallScreen, 'utf8'), PAYWALL), false)
  assert.deepEqual(cli('to-draw', '--hub', hub, '--json')[1].includes(PAYWALL), false)

  // Run again: every twin is filled, nothing is written.
  const filled = readFileSync(paywallScreen, 'utf8')
  assert.deepEqual(cli('twins', '--hub', hub), [0, 'mobile: copied nothing: every twin is drawn\n', ''])
  assert.equal(readFileSync(paywallScreen, 'utf8'), filled)
})

test('sigma twins never writes over a screen frame a model drew, and says why it copies nothing for a twin with no brief whose sizes differ', { skip: NEEDS_DEPS }, () => {
  const { hub, file, brief } = twinsHub()
  const paywallScreen = file(`screens/project/${PAYWALL}.dc.html`)
  draw(paywallScreen, PAYWALL, `<div data-sigma-state="${PAYWALL}" style="width: 40px; height: 50px">drawn by a model</div>`)
  draw(file('system/project/components/Paywall/preview.html'), PAYWALL, DRAWN_PAYWALL)
  const kept = readFileSync(paywallScreen, 'utf8')
  draw(file('system/project/components/Sheet/preview.html'), SHEET, DRAWN_SHEET)
  writeFileSync(brief(SHEET), '{}\n')
  assert.deepEqual(cli('twins', '--hub', hub, '--json'), [0, `${JSON.stringify([{ name: 'mobile', copied: [], waiting: [], unplaced: [SHEET] }], null, 2)}\n`, ''])
  assert.equal(readFileSync(paywallScreen, 'utf8'), kept)
  assert.deepEqual(cli('twins', '--hub', hub), [0, `mobile: copied nothing: 1 twin cannot be copied: its component is drawn in a box that is not its screen, and no brief places it: ${SHEET}: draw its screen\n`, ''])
  assert.deepEqual(cli('twins'), [2, '', 'usage: sigma twins --hub <dir> [--app <name>] [--json]\n'])
})

test("a rewrite keeps each of a twin's two drawings in its own file: the component's in its preview, its copy in the screen", { skip: NEEDS_DEPS }, async () => {
  const STATS = 'screens-stats--default'
  const app = initApp()
  write(path.join(app, 'app', 'stats.tsx'), 'export default function Stats() {\n  return null;\n}\n')
  write(path.join(app, '.storybook', 'stories', 'screens', 'stats.stories.tsx'), 'import { Pill } from "../../../components/atoms/pill";\n\nexport default { title: "Screens/Stats", component: Pill };\nexport const Default = { args: {} };\n')
  git(app, 'add', '.')
  git(app, 'commit', '-qm', 'stats')
  const { hub, dir } = initHub(app)
  const stats = node('RCTView', ['Pill'], { flex: 1, backgroundColor: '#ffffff' }, { box: { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height }, children: [text(['Pill', 'Text'], 'stats', { x: 0, y: 200, width: 80, height: 20 })] })
  const { report, text: said } = await init(hub, initCapture(dir, app, [], { trees: { ...TREES, [STATS]: stats }, titles: { ...TITLES, [STATS]: ['Screens/Stats', 'Default'] } }), { fetch: cdnFetch(CDN) })
  assert.equal(report.status, 'done', said)
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const kinds = JSON.parse(readFileSync(path.join(design, 'sigma.json'), 'utf8')).states.filter((state) => state.id === STATS).map((state) => state.kind)
  assert.deepEqual(kinds.sort(), ['component', 'screen'])
  drawAll(hub)
  const preview = path.join(design, 'system/project/components/Pill/preview.html')
  const screen = path.join(design, `screens/project/${STATS}.dc.html`)
  const drawn = (folder) => `<div data-sigma-state="${STATS}" style="width: 390px; height: 844px; position: relative"><img src="${folder}assets/Images/noise.png" alt="">stats</div>`
  draw(preview, STATS, drawn('../../'))
  const [hubApp] = sigma.readHub(hub).apps
  const rewrite = async () => (await sigma.rewriteCanvas(hubApp, path.join(hub, 'sigma', 'design'), { fetch: cdnFetch(CDN) })).written

  // The component drawn, its screen still to draw: the drawing stays, and the screen waits for its copy.
  let before = bytesUnder(design)
  assert.deepEqual(await rewrite(), [])
  assert.deepEqual(bytesUnder(design), before)

  assert.deepEqual(cli('twins', '--hub', hub), [0, `mobile: copied 1 drawing into its screen: ${STATS}\n`, ''])
  assert.deepEqual([sigma.frameOf(readFileSync(preview, 'utf8'), STATS), sigma.frameOf(readFileSync(screen, 'utf8'), STATS)], [drawn('../../'), drawn('ds/mobile/')])
  before = bytesUnder(design)
  assert.deepEqual(await rewrite(), [])
  assert.deepEqual(bytesUnder(design), before)
})
