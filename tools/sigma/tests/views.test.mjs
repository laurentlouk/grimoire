// grimoire · tests for the canvas's device views (spec 2026-12-12-sigma-device-views): each screen also
// drawn at the sizes the capture config names, beside it; what is left to capture; the frames carried
// when no capture is at hand; and the chain's step. No device runs: a fake capture writes a view's
// folder as `sigma capture --view` does, and refuses another posture as it does.
//   Run:  node tools/sigma/tests/views.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { NEEDS_DEPS, SIGMA, needsChromium, sigma, story, testPng } from './support.mjs'
import { git, versionKeyOf } from './gate-support.mjs'
import { AT, CDN, CDN_A, DRAWN_HOME, TITLES, TREES, WINDOW, briefIn, bytesUnder, cdnFetch, drawAll, drawFrameIn, drawHome, init, initApp, initCapture, initHub, json, node, text, treeHash } from './canvas-support.mjs'

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const hash16 = (bytes) => sha(bytes).slice(0, 16)

const HOME = 'screens-home--default'
const CLOSED = { name: 'duo-closed', label: 'Duo · closed', device: 'iPhone Duo', screen: { width: 466, height: 678 } }
const OPEN = { name: 'duo-open', label: 'Duo · open', device: 'iPhone Duo', screen: { width: 951, height: 669 }, statusBar: { x: 860, y: 10, width: 80, height: 100 } }

/** The home screen as a view lays it out: its window's size, and an image only it shows. */
const CDN_B = testPng(2, 2, () => [255, 0, 128, 255])
const IMAGES = { ...CDN, 'https://cdn.example.com/b.png': CDN_B }
const homeOn = (view) =>
  node('RCTView', ['Home'], { flex: 1, backgroundColor: '#ffffff' }, {
    box: { x: 0, y: 0, ...view.screen },
    children: [node('RCTImageView', ['Home', 'Feed'], { width: 100, height: 100 }, { images: ['https://cdn.example.com/b.png'], box: { x: 0, y: 0, width: 100, height: 100 } }), text(['Home', 'Text'], `home ${view.name}`, { x: 0, y: 200, width: 80, height: 20 })],
  })

/** A hub whose capture config names `views`, its canvas written from a fake capture of the app. */
async function viewedHub({ views = [CLOSED, OPEN], draw = drawAll } = {}) {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const file = path.join(hub, 'sigma', 'mobile', 'capture.json')
  json(file, { ...JSON.parse(readFileSync(file, 'utf8')), views })
  const { report, text: said } = await init(hub, initCapture(dir, app, []), { fetch: cdnFetch(IMAGES) })
  assert.equal(report.status, 'done', said)
  draw(hub)
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  return { app, hub, dir, design, sidecar: () => JSON.parse(readFileSync(path.join(design, 'sigma.json'), 'utf8')), index: () => JSON.parse(readFileSync(path.join(design, 'screens', 'project', 'canvas.json'), 'utf8')) }
}

/** `sigma capture --view` as it writes a view's folder: each state `--only` names captured, or failed as `failures` says. */
const viewCapture = (hub, app, calls, { failures = {}, exit = 0, treeOf = homeOn } = {}) => async (args) => {
  calls.push(args)
  const view = JSON.parse(readFileSync(args[args.indexOf('--config') + 1], 'utf8')).views.find((entry) => entry.name === args[args.indexOf('--view') + 1])
  const dir = path.join(hub, 'sigma', 'captures', `mobile--${view.name}`)
  const only = new RegExp(args[args.indexOf('--only') + 1])
  const stories = Object.keys(TITLES).filter((id) => only.test(id)).map((id) => ({ ...story(id, ...TITLES[id], 'ios', failures[id] === undefined ? { status: 'captured', hash: `${view.name}-${id}` } : { status: 'failed' }), ...(failures[id] === undefined ? {} : { failure: failures[id] }) }))
  for (const entry of stories) {
    json(path.join(dir, 'results', 'ios', `${entry.id}.json`), { ...entry, versionKey: versionKeyOf(app) })
    if (entry.status !== 'captured') continue
    json(path.join(dir, 'trees', 'ios', `${entry.id}.json`), { storyId: entry.id, platform: 'ios', window: { ...WINDOW, ...view.screen }, root: treeOf(view) })
    mkdirSync(path.join(dir, 'images'), { recursive: true })
    writeFileSync(path.join(dir, 'images', `${entry.image.hash}.png`), testPng(4, 4, () => [0, 0, 255, 255]))
  }
  json(path.join(dir, 'manifest.json'), { version: 1, commit: git(app, 'rev-parse', 'HEAD'), treeHash: 't', dirty: false, platforms: {}, stories })
  return exit
}

const capture = (hub, app, view, options = {}) => {
  const calls = []
  const logs = []
  return sigma
    .captureView({ hub, app: null, view, only: options.only ?? null, lockWait: 0, lockDir: path.join(hub, '.gate-lock'), pid: process.pid, capture: viewCapture(hub, app, calls, options), now: () => new Date(AT), log: (line) => logs.push(line) })
    .then((report) => ({ report, calls, logs }))
}
const write = (hub, images = IMAGES) => sigma.writeViews({ hub, app: null, fetch: cdnFetch(images) })
const work = (hub) => sigma.viewsOf({ hub, app: null })[0].views
const status = (hub) => sigma.initStatusOf({ hub, app: null })[0]
const need = (view, label, over = {}) => ({ view, label, toCapture: [], stale: [], toWrite: [], failed: [], ...over })

/** One tool call to the MCP server, over stdio as Claude Code makes it. */
const callTool = (hub, name, args) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, ['--no-warnings', path.join(path.dirname(SIGMA), 'mcp.mjs')], { env: { ...process.env, GRIMOIRE_PROJECT_DIR: hub }, stdio: ['pipe', 'pipe', 'inherit'] })
    let out = ''
    child.stdout.on('data', (chunk) => {
      out += chunk
      if (!out.includes('\n')) return
      child.kill()
      resolve(JSON.parse(JSON.parse(out.slice(0, out.indexOf('\n'))).result.content[0].text))
    })
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })}\n`)
  })

test("a view's screens are captured in its own folder, then written beside each screen, in its row, each with its brief seeded by the screen's drawing", { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, design, sidecar, index } = await viewedHub()
  const before = bytesUnder(design)
  assert.deepEqual(work(hub), [need('duo-closed', 'Duo · closed', { toCapture: [HOME] }), need('duo-open', 'Duo · open', { toCapture: [HOME] })])
  assert.equal(status(hub).next, 'views')
  assert.deepEqual(status(hub).views, [{ view: 'duo-closed', toCapture: 1, toWrite: 0, failed: 0 }, { view: 'duo-open', toCapture: 1, toWrite: 0, failed: 0 }])

  const { report, calls } = await capture(hub, app, 'duo-closed')
  assert.deepEqual(report, { status: 'done', message: '', captured: [HOME], failed: [] })
  assert.deepEqual(calls, [['capture', '--hub', hub, '--app', app, '--config', path.join(hub, 'sigma', 'mobile', 'capture.json'), '--view', 'duo-closed', '--only', `^(?:${HOME})$`, '--resume']])
  await capture(hub, app, 'duo-open')
  const home = sidecar().states.find((state) => state.id === HOME)
  assert.deepEqual(JSON.parse(readFileSync(path.join(hub, 'sigma', 'captures', 'mobile--duo-open', 'view.json'), 'utf8')), { version: 1, screen: OPEN.screen, base: { [HOME]: home.treeHash } })
  assert.deepEqual(work(hub), [need('duo-closed', 'Duo · closed', { toWrite: [HOME] }), need('duo-open', 'Duo · open', { toWrite: [HOME] })])

  const [{ rewrite }] = await write(hub)
  const ids = [`${HOME}--duo-closed`, `${HOME}--duo-open`]
  assert.deepEqual([rewrite.changed, rewrite.removed, rewrite.toDraw], [ids, [], ids])
  assert.deepEqual(work(hub), [need('duo-closed', 'Duo · closed'), need('duo-open', 'Duo · open')])
  const closedTree = { storyId: HOME, platform: 'ios', window: { ...WINDOW, ...CLOSED.screen }, root: homeOn(CLOSED) }
  const image = 'image https://cdn.example.com/b.png '
  assert.deepEqual(sidecar().states.filter((state) => state.view !== undefined)[0], {
    id: ids[0], kind: 'screen', artboard: `screens/project/${ids[0]}.dc.html`, source: home.source,
    treeHash: treeHash(closedTree, [`${image}${sha(CDN_B)}`, `font assets/fonts/Inter-Regular.ttf ${sha('inter v1')}`].sort((a, b) => (a < b ? -1 : 1))),
    view: 'duo-closed', of: HOME, base: home.treeHash, window: CLOSED.screen,
  })
  // Beside their screen, in the config's order, in one row; nothing the screens had is touched.
  const { boards, order } = index()
  assert.deepEqual(order, [`${HOME}.dc.html`, ...ids.map((id) => `${id}.dc.html`)])
  assert.deepEqual(order.map((file) => boards[file]), [
    { x: 0, y: 0, w: 390, h: 844, title: '/home · Default', page: boards[order[0]].page },
    { x: 470, y: 0, w: 466, h: 678, title: '/home · Default · Duo · closed', page: boards[order[0]].page },
    { x: 1016, y: 0, w: 951, h: 669, title: '/home · Default · Duo · open', page: boards[order[0]].page },
  ])
  const after = bytesUnder(design)
  for (const file of [`screens/project/${HOME}.dc.html`, 'system/project/components/Pill/preview.html']) assert.deepEqual(after.get(file), before.get(file), file)

  // The brief: the view's tree and screenshot, its own references, and the screen's drawing to start from.
  const { index: brief, tree } = briefIn(dir, ids[1])
  assert.deepEqual([brief.frame, brief.screenshot, brief.statusBar], [{ x: 0, y: 0, width: 951, height: 669, scale: 3 }, path.join(hub, 'sigma', 'captures', 'mobile--duo-open', 'images', `duo-open-${HOME}.png`), OPEN.statusBar])
  assert.equal(tree[0].ref, `sigma://mobile/ios/${ids[1]}#Home:RCTView`)
  assert.equal(readFileSync(brief.seed, 'utf8'), `${DRAWN_HOME.replaceAll(HOME, ids[1])}\n`)
  assert.match(brief.read.find((entry) => entry.file.endsWith('seed.html')).what, /^the same screen drawn at its own size \(screens-home--default\)/)
  assert.deepEqual([status(hub).next, status(hub).toDraw], ['draw', 2])
})

test('with no capture of a view at hand, its frames are kept as a model drew them, with the images they show, and a rewrite writes nothing', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, design, sidecar } = await viewedHub()
  for (const view of ['duo-closed', 'duo-open']) await capture(hub, app, view)
  await write(hub)
  for (const view of [CLOSED, OPEN]) {
    const id = `${HOME}--${view.name}`
    drawFrameIn(path.join(design, 'screens', 'project', `${id}.dc.html`), id, `<div data-sigma-state="${id}" style="width: ${view.screen.width}px; height: ${view.screen.height}px"><img src="ds/mobile/assets/cdn/${hash16(CDN_B)}.png" alt="">drawn</div>`)
  }
  const drawn = bytesUnder(design)
  // Another machine: the views' folders are not there, and the CDN is asked only for the app's own images.
  for (const view of ['duo-closed', 'duo-open']) rmSync(path.join(hub, 'sigma', 'captures', `mobile--${view}`), { recursive: true })
  const asked = []
  assert.deepEqual(await sigma.writeViews({ hub, app: null, fetch: cdnFetch(CDN, asked) }), [{ app: 'mobile', rewrite: { changed: [], written: [], removed: [], toDraw: [] }, takenOut: [] }])
  assert.deepEqual(asked, ['https://cdn.example.com/a.png'])
  assert.deepEqual(bytesUnder(design), drawn)
  assert.deepEqual(work(hub), [need('duo-closed', 'Duo · closed'), need('duo-open', 'Duo · open')])

  // A whole init keeps them too.
  assert.equal((await init(hub, initCapture(dir, app, []), { fetch: cdnFetch(CDN) })).report.status, 'done')
  const kept = bytesUnder(design)
  for (const view of ['duo-closed', 'duo-open']) assert.deepEqual(kept.get(`screens/project/${HOME}--${view}.dc.html`), drawn.get(`screens/project/${HOME}--${view}.dc.html`), view)

  // A view out of the config leaves the canvas, named, with the image it alone showed.
  const file = path.join(hub, 'sigma', 'mobile', 'capture.json')
  json(file, { ...JSON.parse(readFileSync(file, 'utf8')), views: [CLOSED] })
  const [{ rewrite, takenOut }] = await write(hub)
  assert.deepEqual([takenOut, rewrite.changed, rewrite.removed], [['duo-open'], [`${HOME}--duo-open`], [`screens/project/${HOME}--duo-open.dc.html`, `trees/${HOME}--duo-open.json`]])
  assert.deepEqual(bytesUnder(design).get(`screens/project/${HOME}--duo-closed.dc.html`), drawn.get(`screens/project/${HOME}--duo-closed.dc.html`))
  json(file, { ...JSON.parse(readFileSync(file, 'utf8')), views: [] })
  await write(hub)
  const images = [...bytesUnder(design).keys()].filter((name) => name.includes('/cdn/'))
  assert.deepEqual([images.some((name) => name.includes(hash16(CDN_B))), images.some((name) => name.includes(hash16(CDN_A)))], [false, true])
  assert.deepEqual(sidecar().states.map((state) => state.id), ['atoms-pill--time', HOME])
})

test("a screen that changed leaves its view's frame as it is, stale, until the view captures it again", { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, design, sidecar } = await viewedHub({ views: [CLOSED] })
  await capture(hub, app, 'duo-closed')
  await write(hub)
  const id = `${HOME}--duo-closed`
  const was = sidecar().states.find((state) => state.id === id)
  const artboard = readFileSync(path.join(design, was.artboard))
  // The screen changes: its tree does, in the app's capture folder, and the recapture's rewrite draws it again.
  const tree = { storyId: HOME, platform: 'ios', window: WINDOW, root: { ...TREES[HOME], style: { flex: 1, backgroundColor: '#000000' } } }
  json(path.join(dir, 'trees', 'ios', `${HOME}.json`), tree)
  assert.match((await write(hub))[0].rewrite.skipped, /^the capture folder holds other trees than the canvas: 1 state of the app itself would change \(screens-home--default\)\. Run sigma update first$/)
  assert.deepEqual(readFileSync(path.join(design, was.artboard)), artboard)
  const [hubApp] = sigma.readHub(hub).apps
  assert.deepEqual((await sigma.rewriteCanvas(hubApp, path.join(hub, 'sigma', 'design'), { fetch: cdnFetch(IMAGES) })).changed, [HOME])
  assert.deepEqual(sidecar().states.find((state) => state.id === id), was)
  assert.deepEqual(readFileSync(path.join(design, was.artboard)), artboard)
  assert.deepEqual(work(hub), [need('duo-closed', 'Duo · closed', { toCapture: [HOME], stale: [HOME] })])
  assert.equal(sigma.formatViews(sigma.viewsOf({ hub, app: null })), 'mobile: duo-closed (Duo · closed): 1 screen to capture (1 changed since), 0 to write, 0 failed\n')

  await capture(hub, app, 'duo-closed')
  assert.deepEqual(work(hub), [need('duo-closed', 'Duo · closed', { toWrite: [HOME] })])
  await write(hub)
  assert.equal(sidecar().states.find((state) => state.id === id).base, sidecar().states.find((state) => state.id === HOME).treeHash)
})

test('a screen that fails on a view is named on its page with why, and not asked again until --only names it', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, sidecar, index } = await viewedHub({ views: [CLOSED] })
  const failure = { class: 'window', reason: 'shown in a window of 951 × 669 pt' }
  const { report } = await capture(hub, app, 'duo-closed', { failures: { [HOME]: failure } })
  assert.deepEqual(report, { status: 'done', message: '', captured: [], failed: [{ state: HOME, why: 'window: shown in a window of 951 × 669 pt' }] })
  assert.deepEqual(work(hub), [need('duo-closed', 'Duo · closed', { toWrite: [HOME], failed: [{ state: HOME, why: 'window: shown in a window of 951 × 669 pt' }] })])
  await write(hub)
  assert.deepEqual(sidecar().uncaptured.filter(({ id }) => id.startsWith(HOME)), [{ id: `${HOME}--duo-closed`, why: 'failed on ios (window: shown in a window of 951 × 669 pt)' }])
  assert.match(Object.values(index().notes)[0].text, /- \/home · Default · Duo · closed: failed on ios \(window: shown in a window of 951 × 669 pt\)/)
  assert.deepEqual(work(hub), [need('duo-closed', 'Duo · closed', { failed: [{ state: HOME, why: 'window: shown in a window of 951 × 669 pt' }] })])
  assert.equal(status(hub).next, 'publish')
  const again = await capture(hub, app, 'duo-closed')
  assert.deepEqual([again.report.message, again.calls], ['mobile: duo-closed has every screen as it is now: nothing to capture', []])
  assert.deepEqual((await capture(hub, app, 'duo-closed', { only: [HOME] })).report.captured, [HOME])
})

test('a view captured again that fails keeps the frame a model drew, and says so', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, design } = await viewedHub({ views: [CLOSED] })
  await capture(hub, app, 'duo-closed')
  await write(hub)
  const id = `${HOME}--duo-closed`
  drawFrameIn(path.join(design, 'screens', 'project', `${id}.dc.html`), id, `<div data-sigma-state="${id}"><img src="ds/mobile/assets/cdn/${hash16(CDN_B)}.png" alt="">drawn</div>`)
  const drawn = bytesUnder(design)
  const failure = { class: 'window', reason: 'shown in a window of 951 × 669 pt' }
  await capture(hub, app, 'duo-closed', { only: [HOME], failures: { [HOME]: failure } })
  assert.deepEqual(work(hub), [need('duo-closed', 'Duo · closed', { failed: [{ state: HOME, why: 'window: shown in a window of 951 × 669 pt' }] })])
  assert.deepEqual((await write(hub))[0].rewrite, { changed: [], written: [], removed: [], toDraw: [] })
  assert.deepEqual(bytesUnder(design), drawn)
})

test('views that are not valid, or a config that cannot be read, stop every write: no frame leaves the canvas for a slip', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, design } = await viewedHub()
  for (const view of ['duo-closed', 'duo-open']) await capture(hub, app, view)
  await write(hub)
  const before = bytesUnder(design)
  const file = path.join(hub, 'sigma', 'mobile', 'capture.json')
  const config = JSON.parse(readFileSync(file, 'utf8'))
  const { label: _label, ...unnamed } = OPEN
  json(file, { ...config, views: [CLOSED, unnamed] })
  const why = "mobile's canvas is left as it is: the device views its capture config names are not valid: views[1].label is missing"
  assert.deepEqual((await write(hub))[0], { app: 'mobile', rewrite: { skipped: why }, takenOut: [] })
  assert.deepEqual(sigma.viewsOf({ hub, app: null }), [{ app: 'mobile', views: [], note: why }])
  const [hubApp] = sigma.readHub(hub).apps
  assert.deepEqual(await sigma.rewriteCanvas(hubApp, path.join(hub, 'sigma', 'design'), { fetch: cdnFetch(IMAGES) }), { skipped: why })
  writeFileSync(file, '{ "views": [')
  assert.match((await sigma.rewriteCanvas(sigma.readHub(hub).apps[0], path.join(hub, 'sigma', 'design'), { fetch: cdnFetch(IMAGES) })).skipped, /^mobile's canvas is left as it is: it draws device views, and its capture config cannot be read: /)
  assert.deepEqual(bytesUnder(design), before)
})

test('a view given another window has captured nothing yet: its frame stays at the old one until it is captured again', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, design, sidecar, index } = await viewedHub({ views: [CLOSED] })
  await capture(hub, app, 'duo-closed')
  await write(hub)
  const id = `${HOME}--duo-closed`
  drawFrameIn(path.join(design, 'screens', 'project', `${id}.dc.html`), id, `<div data-sigma-state="${id}"><img src="ds/mobile/assets/cdn/${hash16(CDN_B)}.png" alt="">drawn</div>`)
  const before = bytesUnder(design)
  const file = path.join(hub, 'sigma', 'mobile', 'capture.json')
  const screen = { width: 500, height: 700 }
  json(file, { ...JSON.parse(readFileSync(file, 'utf8')), views: [{ ...CLOSED, screen }] })
  assert.deepEqual(work(hub), [need('duo-closed', 'Duo · closed', { toCapture: [HOME], stale: [HOME] })])
  assert.deepEqual((await write(hub))[0].rewrite.written, [])
  assert.deepEqual(bytesUnder(design), before)
  assert.deepEqual([sidecar().states.at(-1).window, index().boards[`${id}.dc.html`].w], [CLOSED.screen, 466])
  // A result of the old window is not kept as a stopped capture's: it is asked for again.
  const { report, calls } = await capture(hub, app, 'duo-closed')
  assert.deepEqual([report.captured, calls.length], [[HOME], 1])
  await write(hub)
  assert.deepEqual([sidecar().states.at(-1).window, index().boards[`${id}.dc.html`].w], [screen, 500])
})

test("a view named as a story is, default, takes no state of the app's own for one of its own", () => {
  const view = { ...CLOSED, name: 'default', dir: '/captures/mobile--default' }
  const app = { captureDir: '/captures/mobile', views: [view] }
  assert.deepEqual(sigma.capturedAt(app, HOME), { dir: '/captures/mobile', story: HOME, view: null })
  assert.deepEqual(sigma.capturedAt(app, `${HOME}--default`), { dir: '/captures/mobile--default', story: HOME, view })
})

test('a capture that stopped keeps what it took, and goes on with the rest; the app must be at the canvas’s commit, clean', { skip: NEEDS_DEPS }, async () => {
  const { app, hub } = await viewedHub({ views: [CLOSED] })
  const stopped = await capture(hub, app, 'duo-closed', { exit: 1 })
  assert.deepEqual([stopped.report.status, stopped.report.message, stopped.calls.length], ['failed', 'mobile: the capture on Duo · closed stopped (exit 1), 1 of 1 screens taken: run it again for the 0 left', 2])
  assert.deepEqual(work(hub)[0].toWrite, [HOME])
  assert.match((await capture(hub, app, 'duo-closed', { only: ['atoms-pill--time'] })).report.message, /^atoms-pill--time: no such screen on mobile's canvas$/)
  await assert.rejects(capture(hub, app, 'ipad'), { message: 'no capture config names a view ipad (they list: duo-closed)' })

  writeFileSync(path.join(app, 'moved.txt'), 'moved\n')
  const dirty = await capture(hub, app, 'duo-closed', { only: [HOME] })
  assert.deepEqual([dirty.report.status, dirty.calls], ['refused', []])
  assert.match(dirty.report.message, /^mobile has uncommitted changes/)
  git(app, 'add', '.')
  git(app, 'commit', '-qm', 'moved')
  assert.match((await capture(hub, app, 'duo-closed', { only: [HOME] })).report.message, /^mobile is at [0-9a-f]{7}, and its canvas stands for [0-9a-f]{7}: a screen and its views show the same code\. Run sigma update/)
  assert.match((await write(hub))[0].rewrite.skipped, /Run sigma update/)
})

test("a view's reference resolves in its own capture, and sigma_find names its elements", { skip: NEEDS_DEPS }, async () => {
  const { app, hub, design } = await viewedHub({ views: [OPEN] })
  await capture(hub, app, 'duo-open')
  await write(hub)
  const id = `${HOME}--duo-open`
  const found = await callTool(hub, 'sigma_find', { query: 'home duo-open' })
  assert.deepEqual(found.elements.map((element) => element.ref), [`sigma://mobile/ios/${id}#Home:RCTView/Text:RCTText`])
  const answer = await callTool(hub, 'sigma_resolve', { ref: found.elements[0].ref, crop: false })
  assert.deepEqual([answer.state, answer.element.text, answer.canvas], [{ id, title: 'Screens/Home', name: 'Default', view: 'Duo · open' }, 'home duo-open', { folder: design, file: `screens/project/${id}.dc.html` }])
})

test('the cleanup deletes a view’s pictures once every frame is drawn, and sigma views prints its usage', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, design } = await viewedHub({ views: [CLOSED] })
  await capture(hub, app, 'duo-closed')
  const id = `${HOME}--duo-closed`
  const unwritten = sigma.runInitCleanup({ hub, app: null })
  assert.deepEqual(unwritten, [{ name: 'mobile', pictures: 0, files: 0, toDraw: [], toWrite: [id], refused: true }])
  assert.equal(sigma.formatInitCleanup(unwritten), `mobile: deleted nothing: 1 captured on a device view, not written into the canvas yet: ${id}. Run sigma views --write, or run with --force to delete their screenshots anyway\n`)
  await write(hub)
  assert.deepEqual(sigma.runInitCleanup({ hub, app: null }), [{ name: 'mobile', pictures: 0, files: 0, toDraw: [id], refused: true }])
  drawFrameIn(path.join(design, 'screens', 'project', `${id}.dc.html`), id, `<div data-sigma-state="${id}">drawn</div>`)
  const kept = status(hub).kept
  assert.equal(sigma.runInitCleanup({ hub, app: null })[0].pictures, kept)
  assert.equal(status(hub).kept, 0)
  assert.deepEqual(work(hub), [need('duo-closed', 'Duo · closed')])
  const run = spawnSync(process.execPath, [SIGMA, 'views', '--hub', hub, '--write', '--json'], { encoding: 'utf8' })
  assert.deepEqual([run.status, run.stderr.split('\n')[0]], [2, 'usage: sigma views --hub <dir> [--app <name>] [--json]'])
  assert.equal(spawnSync(process.execPath, [SIGMA, 'views', '--hub', hub], { encoding: 'utf8' }).stdout, 'mobile: duo-closed (Duo · closed): 0 screens to capture, 0 to write, 0 failed\n')
})

test('a canvas with no view is written byte for byte as before', { skip: NEEDS_DEPS }, async () => {
  const { hub, design } = await viewedHub({ views: [], draw: drawHome })
  const before = bytesUnder(design)
  assert.deepEqual(sigma.viewsOf({ hub, app: null }), [])
  assert.equal('views' in status(hub), false)
  const [hubApp] = sigma.readHub(hub).apps
  assert.deepEqual((await sigma.rewriteCanvas(hubApp, path.join(hub, 'sigma', 'design'), { fetch: cdnFetch(IMAGES) })).written, [])
  assert.deepEqual(bytesUnder(design), before)
})

test("a view's frame is compared with its view's screenshot, the box its device draws its status in left out", { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const { app, hub, design } = await viewedHub({ views: [OPEN] })
  await capture(hub, app, 'duo-open')
  await write(hub)
  const id = `${HOME}--duo-open`
  const artboard = path.join(design, 'screens', 'project', `${id}.dc.html`)
  const { width, height } = OPEN.screen
  drawFrameIn(artboard, id, `<div data-sigma-state="${id}" data-sigma-ref="sigma://mobile/ios/${id}#Home:RCTView" style="width: ${width}px; height: ${height}px; background-color: #ffffff"></div>`)
  const shot = path.join(hub, 'sigma', 'captures', 'mobile--duo-open', 'images', `duo-open-${HOME}.png`)
  // White, and red where the device shows its status: a block outside that box counts, one inside does not.
  const shown = (box) => testPng(width * 3, height * 3, (x, y) => (x >= box.x * 3 && x < (box.x + box.width) * 3 && y >= box.y * 3 && y < (box.y + box.height) * 3 ? [255, 0, 0, 255] : [255, 255, 255, 255]))
  const compare = () => {
    const run = spawnSync(process.execPath, [SIGMA, 'compare-artboard', '--hub', hub, '--app', 'mobile', '--state', id, '--json'], { encoding: 'utf8' })
    const result = JSON.parse(run.stdout)
    return [result.differing, result.compared, result.regions, result.statusBar]
  }
  const { statusBar } = OPEN
  const compared = (width * height - statusBar.width * statusBar.height) * 9
  writeFileSync(shot, shown(statusBar))
  assert.deepEqual(compare(), [0, compared, [], statusBar])
  const block = { x: 20, y: 300, width: 100, height: 52 }
  writeFileSync(shot, shown(block))
  assert.deepEqual(compare(), [100 * 52 * 9, compared, [block], statusBar])
  const { stdout } = spawnSync(process.execPath, [SIGMA, 'compare-artboard', '--hub', hub, '--app', 'mobile', '--state', id], { encoding: 'utf8' })
  assert.match(stdout, /a channel apart by more than 16 of 255; left out: the view's status bar$/m)
})
