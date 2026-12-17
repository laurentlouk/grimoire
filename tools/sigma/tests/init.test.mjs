// grimoire · tests for `sigma init`: one whole capture of main, written as the app's Design System
// and screens canvas in Claude Design's files, the size report, and the run's pictures deleted.
//   Run:  node tools/sigma/tests/init.test.mjs
// The capture is faked (no device): it writes the trees a React Native capture writes. The files
// are compared byte for byte with fixtures/init-expected, each tree hash computed here on its own.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { runInNewContext } from 'node:vm'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { FIXTURES, NEEDS_DEPS, SIGMA, sigma, story, testPng } from './support.mjs'
import { appRepo, git, versionKeyOf } from './gate-support.mjs'
import { AT, CDN, CDN_A, FONT, TITLES, TREES, WINDOW, bytesUnder, captureArgs, cdnFetch, filesUnder, fullArgs, init, json, initApp, initCapture, initHub, node, redraw, DRAWN_HOME, DRAWN_PILL, briefIn, drawAll, drawFrameIn, renderValsOf, sha256, text, treeHash } from './canvas-support.mjs'


const EXPECTED = path.join(FIXTURES, 'init-expected')

test('sigma init writes the Design System, the screens canvas and sigma.json byte for byte, each screen and component story a frame to draw with its brief, prints the size report and deletes the run’s pictures but the screenshots the briefs name', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const calls = []
  const { report, logs, text } = await init(hub, initCapture(dir, app, calls))
  assert.deepEqual(calls, [fullArgs(hub, app)])
  assert.deepEqual(logs, ['mobile: capturing it whole'])
  const commit = git(app, 'rev-parse', 'HEAD')
  const design = path.join(hub, 'sigma', 'design', 'mobile')

  // Each state's tree hash: its tree, the texture and the font it names, hashed here.
  const noise = readFileSync(path.join(app, 'assets', 'noise.png'))
  const font = `font ${FONT} ${sha256('inter v1')}`
  const pillTree = { storyId: 'atoms-pill--time', platform: 'ios', window: WINDOW, root: TREES['atoms-pill--time'] }
  const homeTree = { storyId: 'screens-home--default', platform: 'ios', window: WINDOW, root: TREES['screens-home--default'] }
  const values = {
    '@COMMIT@': commit,
    '@SHORT@': commit.slice(0, 7),
    '@PILL_HASH@': treeHash(pillTree, [font]),
    '@HOME_HASH@': treeHash(homeTree, [`asset noise.png ${sha256(noise)}`, font, `image https://cdn.example.com/a.png ${sha256(CDN_A)}`]),
  }
  const expectedFiles = filesUnder(EXPECTED)
  assert.deepEqual(filesUnder(design), expectedFiles)
  for (const file of expectedFiles) {
    let expected = readFileSync(path.join(EXPECTED, file))
    if (!/\.(png|ttf)$/.test(file)) expected = Buffer.from(Object.entries(values).reduce((content, [key, value]) => content.replaceAll(key, value), expected.toString('utf8')))
    assert.equal(readFileSync(path.join(design, file)).equals(expected), true, `${file} differs:\n${readFileSync(path.join(design, file), 'utf8')}`)
  }
  // The screen is not drawn by the code: its artboard is a frame of its window, to draw.
  const artboard = readFileSync(path.join(design, 'screens/project/screens-home--default.dc.html'), 'utf8')
  assert.equal(artboard.includes('<div data-sigma-state="screens-home--default" data-sigma-draw="to draw" style="width: 390px; height: 844px;'), true)
  assert.equal(artboard.includes('home 12'), false)
  // The copied font and texture are the app's own bytes.
  assert.deepEqual(readFileSync(path.join(design, 'system/project/fonts/Inter-Regular.ttf')), Buffer.from('inter v1'))
  assert.deepEqual(readFileSync(path.join(design, 'system/project/assets/Images/noise.png')), noise)
  // The CDN image is copied once, named by its content, and the artboard draws the canvas's copy.
  const copy = `assets/cdn/${sha256(CDN_A).slice(0, 16)}.png`
  assert.deepEqual(readFileSync(path.join(design, 'system/project', copy)), CDN_A)
  assert.deepEqual(readFileSync(path.join(design, 'screens/project/ds/mobile', copy)), CDN_A)
  assert.equal(artboard.includes('https://cdn.example.com'), false)

  // The brief: the screen's tree, each element with its reference and the file:line that renders it,
  // the code there, the screenshot kept for the model pass, and the system as the artboard links it.
  const { index, system, tree, sources } = briefIn(dir, 'screens-home--default')
  const shot = path.join(dir, 'images', 'screens-home--default-image.png')
  const folder = path.join(dir, 'draw', 'screens-home--default')
  assert.deepEqual(
    [index.version, index.app, index.platform, index.state, index.kind, index.title, index.artboard, index.screenshot, index.appRoot, index.overlay, index.seed],
    [2, 'mobile', 'ios', 'screens-home--default', 'screen', '/home · Default', path.join(design, 'screens/project/screens-home--default.dc.html'), shot, app, path.join(folder, 'overlay.png'), null],
  )
  assert.deepEqual([index.frame, index.leftOut], [{ x: 0, y: 0, width: 390, height: 844, scale: 3 }, null])
  assert.deepEqual(index.read.map((entry) => entry.file), ['system.json', 'tree.json', 'sources.json'].map((name) => path.join(folder, name)))
  assert.deepEqual(system, { base: 'ds/mobile/', tokens: 'ds/mobile/tokens.css', fonts: [{ family: 'Inter', weight: 400, italic: false, file: 'ds/mobile/fonts/Inter-Regular.ttf' }], images: ['ds/mobile/assets/Images/noise.png', `ds/mobile/${copy}`] })
  assert.deepEqual(
    tree.map((entry) => [entry.depth, entry.ref, entry.source, entry.text]),
    [
      [0, 'sigma://mobile/ios/screens-home--default#Home:RCTView', 'app/home.tsx:4', undefined],
      [1, 'sigma://mobile/ios/screens-home--default#Home:RCTView/Feed:RCTView', 'components/organisms/feed/feed.tsx:8', undefined],
      [2, 'sigma://mobile/ios/screens-home--default#Home:RCTView/Feed:RCTView/RCTImageView', 'components/organisms/feed/feed.tsx:8', undefined],
      [1, 'sigma://mobile/ios/screens-home--default#Home:RCTView/RCTSwitch', 'app/home.tsx:4', undefined],
      [1, 'sigma://mobile/ios/screens-home--default#Home:RCTView/Pill:RCTView', 'components/atoms/pill/pill.tsx:14', undefined],
      [2, 'sigma://mobile/ios/screens-home--default#Home:RCTView/Pill:RCTView/Text:RCTText', 'components/atoms/text/text.tsx:8', 'home 12'],
    ],
  )
  assert.deepEqual(tree[1].asset, { name: 'noise.png', resizeMode: 'repeat', file: 'ds/mobile/assets/Images/noise.png' })
  assert.deepEqual(tree[2].images, [{ address: 'https://cdn.example.com/a.png', file: `ds/mobile/${copy}` }])
  assert.deepEqual(tree[2].box, [0, 0, 100, 100])
  assert.deepEqual(Object.keys(sources), ['app/home.tsx:4', 'components/atoms/pill/pill.tsx:14', 'components/atoms/text/text.tsx:8', 'components/organisms/feed/feed.tsx:8'])
  const pill = readFileSync(path.join(app, 'components/atoms/pill/pill.tsx'), 'utf8').split('\n')
  assert.equal(sources['components/atoms/pill/pill.tsx:14'].split('\n')[0], `14: ${pill[13]}`)
  // The pill's story is a frame to draw too, in its preview: its brief names the system as the preview links it.
  const pillBrief = briefIn(dir, 'atoms-pill--time')
  assert.deepEqual([pillBrief.index.kind, pillBrief.index.artboard, pillBrief.index.frame, pillBrief.system.base], ['component', path.join(design, 'system/project/components/Pill/preview.html'), { x: 0, y: 0, width: 60, height: 20, scale: 3 }, '../../'])
  const pillShot = path.join(dir, 'images', 'atoms-pill--time-image.png')

  const bytes = expectedFiles.reduce((sum, file) => sum + readFileSync(path.join(design, file)).length, 0)
  assert.equal(report.status, 'done')
  assert.equal(
    text,
    [
      `mobile: wrote ${design} from ${commit.slice(0, 7)} on ios: 8 components, 1 artboard on 1 page`,
      `mobile: size: ${expectedFiles.length} files, ${(bytes / 1024).toFixed(1)} KB (${bytes} bytes) written, against 3 pictures, 178 B (178 bytes), no longer kept: 1 deleted, 2 kept for the model pass until sigma init --cleanup`,
      `mobile: 2 frames to draw, a brief each in ${path.join(dir, 'draw')}: atoms-pill--time, screens-home--default`,
      `mobile: CDN images: 1 file, ${CDN_A.length} B (${CDN_A.length} bytes), copied into system/project/assets/cdn/; 0 not copied, named in the briefs as picture slots`,
      '',
    ].join('\n'),
  )
  // The pictures are gone but the screenshots the briefs name; the trees and the manifest stay.
  assert.deepEqual(readdirSync(path.join(dir, 'images')).sort(), ['atoms-pill--time-image.png', 'screens-home--default-image.png'])
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'draw', 'pictures.json'), 'utf8')), { version: 1, pictures: [pillShot, shot] })
  assert.equal(existsSync(path.join(dir, 'clips')), false)
  assert.equal(existsSync(path.join(dir, 'trees', 'ios', 'screens-home--default.json')), true)
  assert.equal(existsSync(path.join(hub, '.gate-lock')), false)
  assert.deepEqual(readdirSync(path.join(hub, 'sigma', 'design')), ['mobile'])
})

test('a state’s tree hash covers the bundled images and fonts it names: a texture replaced under the same name changes it, and only the states that draw it', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const sidecar = () => JSON.parse(readFileSync(path.join(hub, 'sigma', 'design', 'mobile', 'sigma.json'), 'utf8'))
  const hashes = () => Object.fromEntries(sidecar().states.map((state) => [state.id, state.treeHash]))
  await init(hub, initCapture(dir, app, []))
  const before = hashes()
  writeFileSync(path.join(app, 'assets', 'noise.png'), testPng(8, 4, () => [200, 20, 30, 255]))
  git(app, 'commit', '-qam', 'a warmer noise')
  await init(hub, initCapture(dir, app, []))
  const after = hashes()
  const homeTree = { storyId: 'screens-home--default', platform: 'ios', window: WINDOW, root: TREES['screens-home--default'] }
  const font = `font ${FONT} ${sha256('inter v1')}`
  // The trees are the same; the texture's bytes are not.
  assert.equal(after['screens-home--default'], treeHash(homeTree, [`asset noise.png ${sha256(readFileSync(path.join(app, 'assets', 'noise.png')))}`, font, `image https://cdn.example.com/a.png ${sha256(CDN_A)}`]))
  assert.notEqual(after['screens-home--default'], before['screens-home--default'])
  assert.equal(after['atoms-pill--time'], before['atoms-pill--time'])
  // A font replaced under the same name changes every state that sets text in it.
  writeFileSync(path.join(app, FONT), 'inter v2')
  git(app, 'commit', '-qam', 'a newer font')
  await init(hub, initCapture(dir, app, []))
  const pillTree = { storyId: 'atoms-pill--time', platform: 'ios', window: WINDOW, root: TREES['atoms-pill--time'] }
  assert.equal(hashes()['atoms-pill--time'], treeHash(pillTree, [`font ${FONT} ${sha256('inter v2')}`]))
})

test('a bundled image the app loads from a component’s folder, not its assets folder, is in the brief’s images and copied beside the artboard', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const dot = testPng(4, 4, () => [255, 0, 0, 255])
  writeFileSync(path.join(app, 'components/atoms/pill/dot.png'), dot)
  writeFileSync(path.join(app, 'components/atoms/pill/pill.tsx'), `${readFileSync(path.join(app, 'components/atoms/pill/pill.tsx'), 'utf8')}\nconst DOT = require("./dot.png");\n`)
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'a dot beside the pill')
  const trees = structuredClone(TREES)
  trees['screens-home--default'].children[2].asset = { file: 'dot.png', resizeMode: 'cover' }
  const { hub, dir } = initHub(app)
  await init(hub, initCapture(dir, app, [], { trees }))
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  assert.deepEqual([readFileSync(path.join(design, 'system/project/assets/Images/dot.png')), readFileSync(path.join(design, 'screens/project/ds/mobile/assets/Images/dot.png'))], [dot, dot])
  const { system, tree } = briefIn(dir, 'screens-home--default')
  assert.equal(system.images.includes('ds/mobile/assets/Images/dot.png'), true)
  assert.deepEqual(tree.find((line) => line.ref.endsWith('#Home:RCTView/Pill:RCTView')).asset, { name: 'dot.png', resizeMode: 'cover', file: 'ds/mobile/assets/Images/dot.png' })
})

/** Each image a state's brief's tree draws, in tree order. */
const briefImages = (dir, state) => briefIn(dir, state).tree.flatMap((entry) => entry.images ?? [])

/** The fixture's trees, the home screen's image node loading `addresses`. */
const treesShowing = (addresses) => {
  const trees = structuredClone(TREES)
  trees['screens-home--default'].children[0].children[0].images = addresses
  return trees
}
/** An image node loading `address`. */
const cdnImageNode = (address) => node('RCTImageView', [], { width: 50, height: 50 }, { images: [address], box: { x: 0, y: 0, width: 50, height: 50 } })

test('each CDN image is fetched once and copied once, named by its content: two screens showing it, and another address with the same bytes, share one file and one path', { skip: NEEDS_DEPS }, async () => {
  const { app, trees, titles, failed } = sectionedApp()
  const twin = 'https://cdn.example.com/twin/a-copy.png?v=2'
  trees['screens-home--default'].children.push(cdnImageNode('https://cdn.example.com/a.png'))
  trees['screens-cart--default'].children.push(cdnImageNode('https://cdn.example.com/a.png'))
  trees['screens-detail--default'].children.push(cdnImageNode(twin))
  const { hub, dir } = initHub(app)
  const calls = []
  const { report } = await init(hub, initCapture(dir, app, [], { trees, titles, failed }), { fetch: cdnFetch({ ...CDN, [twin]: CDN_A }, calls) })
  assert.equal(report.status, 'done')
  // Each address once, in sorted order.
  assert.deepEqual(calls, ['https://cdn.example.com/a.png', twin])
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const name = `${sha256(CDN_A).slice(0, 16)}.png`
  assert.deepEqual(filesUnder(path.join(design, 'system/project/assets/cdn')), [name, 'README.md'].sort())
  assert.deepEqual(filesUnder(path.join(design, 'screens/project/ds/mobile/assets/cdn')), [name])
  // Each brief points the image at the one copy, as the artboard links it.
  for (const state of ['screens-home--default', 'screens-cart--default', 'screens-detail--default']) {
    assert.deepEqual(briefImages(dir, state).map((image) => image.file), [`ds/mobile/assets/cdn/${name}`], state)
  }
  assert.deepEqual(report.apps[0].canvas.cdn, { files: 1, bytes: CDN_A.length, missing: [] })
  const index = JSON.parse(readFileSync(path.join(design, 'system/project/design-system.json'), 'utf8'))
  assert.deepEqual([index.groups, index.assetGroups.cdn], [['cdn'], { name: 'cdn', tile: 'm', order: [name], files: {} }])
})

test('a CDN image whose bytes change under the same address changes the tree hash of only the states that show it, and its copy', { skip: NEEDS_DEPS }, async () => {
  const { app, trees, titles, failed } = sectionedApp()
  const b = 'https://cdn.example.com/b.png'
  trees['screens-home--default'].children.push(cdnImageNode('https://cdn.example.com/a.png'))
  trees['screens-cart--default'].children.push(cdnImageNode(b))
  const { hub, dir } = initHub(app)
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const hashes = () => Object.fromEntries(JSON.parse(readFileSync(path.join(design, 'sigma.json'), 'utf8')).states.map((state) => [state.id, state.treeHash]))
  const b1 = testPng(2, 2, () => [10, 10, 10, 255])
  const b2 = testPng(2, 2, () => [250, 10, 10, 255])
  await init(hub, initCapture(dir, app, [], { trees, titles, failed }), { fetch: cdnFetch({ ...CDN, [b]: b1 }) })
  const before = hashes()
  await init(hub, initCapture(dir, app, [], { trees, titles, failed }), { fetch: cdnFetch({ ...CDN, [b]: b2 }) })
  const after = hashes()
  const cartTree = { storyId: 'screens-cart--default', platform: 'ios', window: WINDOW, root: trees['screens-cart--default'] }
  assert.equal(before['screens-cart--default'], treeHash(cartTree, [`image ${b} ${sha256(b1)}`]))
  assert.equal(after['screens-cart--default'], treeHash(cartTree, [`image ${b} ${sha256(b2)}`]))
  assert.deepEqual(Object.keys(after).filter((id) => after[id] !== before[id]), ['screens-cart--default'])
  assert.deepEqual(filesUnder(path.join(design, 'system/project/assets/cdn')), [`${sha256(CDN_A).slice(0, 16)}.png`, `${sha256(b2).slice(0, 16)}.png`, 'README.md'].sort())
})

test('an image on another host is never fetched nor copied: the brief says so, and it is listed under missingImages and in the report', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const elsewhere = 'https://elsewhere.example.org/x.png'
  const lookalike = 'https://cdn.example.com.elsewhere.example.org/y.png'
  const calls = []
  const { report, text } = await init(hub, initCapture(dir, app, [], { trees: treesShowing([elsewhere, lookalike]) }), { fetch: cdnFetch(CDN, calls) })
  assert.equal(report.status, 'done')
  assert.deepEqual(calls, [])
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const why = 'not on the asset CDN (cdn.example.com): never fetched'
  assert.deepEqual(briefImages(dir, 'screens-home--default'), [
    { address: elsewhere, file: null, why },
    { address: lookalike, file: null, why },
  ])
  // Neither address is written into the canvas or the system (the record and the kept tree name them); neither is copied.
  for (const file of filesUnder(design).filter((file) => file !== 'sigma.json' && !file.startsWith('trees'))) assert.equal(readFileSync(path.join(design, file), 'latin1').includes('elsewhere'), false, file)
  assert.equal(existsSync(path.join(design, 'system/project/assets/cdn')), false)
  const sidecar = JSON.parse(readFileSync(path.join(design, 'sigma.json'), 'utf8'))
  assert.deepEqual(sidecar.missingImages, [
    { address: lookalike, why, states: ['screens-home--default'] },
    { address: elsewhere, why, states: ['screens-home--default'] },
  ])
  const lines = text.split('\n')
  assert.deepEqual(lines.slice(3, 6), [
    'mobile: CDN images: 0 files, 0 B (0 bytes), copied into system/project/assets/cdn/; 2 not copied, named in the briefs as picture slots',
    `mobile: picture slot for ${lookalike}: ${why}`,
    `mobile: picture slot for ${elsewhere}: ${why}`,
  ])
})

test('a CDN image that cannot be fetched, is not found or is past 8 MB is not copied, the brief saying why, and init still writes the app', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const [down, gone, big] = ['https://cdn.example.com/down.png', 'https://cdn.example.com/gone.png', 'https://cdn.example.com/big.png']
  const huge = Buffer.concat([CDN_A, Buffer.alloc(8 * 1024 * 1024 + 1 - CDN_A.length)])
  const calls = []
  const { report, text } = await init(hub, initCapture(dir, app, [], { trees: treesShowing([down, gone, big]) }), { fetch: cdnFetch({ [down]: new Error('connect ECONNREFUSED'), [big]: huge }, calls) })
  assert.equal(report.status, 'done')
  assert.deepEqual(calls, [big, down, gone])
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  assert.deepEqual(briefImages(dir, 'screens-home--default'), [
    { address: down, file: null, why: 'the fetch failed: connect ECONNREFUSED' },
    { address: gone, file: null, why: 'the CDN answered 404' },
    { address: big, file: null, why: 'larger than the 8388608 bytes an image may be' },
  ])
  const states = ['screens-home--default']
  assert.deepEqual(JSON.parse(readFileSync(path.join(design, 'sigma.json'), 'utf8')).missingImages, [
    { address: big, why: 'larger than the 8388608 bytes an image may be', states },
    { address: down, why: 'the fetch failed: connect ECONNREFUSED', states },
    { address: gone, why: 'the CDN answered 404', states },
  ])
  assert.deepEqual(text.split('\n').slice(3, 7), [
    'mobile: CDN images: 0 files, 0 B (0 bytes), copied into system/project/assets/cdn/; 3 not copied, named in the briefs as picture slots',
    `mobile: picture slot for ${big}: larger than the 8388608 bytes an image may be`,
    `mobile: picture slot for ${down}: the fetch failed: connect ECONNREFUSED`,
    `mobile: picture slot for ${gone}: the CDN answered 404`,
  ])
})

/** Five route files in four folders, each with a screen story, and one more whose capture failed. */
function sectionedApp() {
  const app = appRepo()
  const routes = { 'app/settings/profile.tsx': 'Profile', 'app/settings/account.tsx': 'Account', 'app/shop/cart.tsx': 'Cart', 'app/shop/items/detail.tsx': 'Detail', 'app/shop/items/review.tsx': 'Review' }
  for (const [file, name] of Object.entries(routes)) {
    mkdirSync(path.join(app, path.dirname(file)), { recursive: true })
    writeFileSync(path.join(app, file), `export default function ${name}() {\n  return <div />;\n}\n`)
    const stories = path.join(app, '.storybook', 'stories', 'screens', `${name.toLowerCase()}.stories.tsx`)
    writeFileSync(stories, `import ${name} from "../../../${file.replace(/\.tsx$/, '')}";\n\nexport default { title: "Screens/${name}", component: ${name} };\nexport const Default = { args: {} };\n`)
  }
  git(app, 'add', '.')
  git(app, 'commit', '-qm', 'sections')
  const trees = {}
  const titles = {}
  for (const name of ['Home', 'Profile', 'Account', 'Cart', 'Detail']) {
    const id = `screens-${name.toLowerCase()}--default`
    trees[id] = node('RCTView', [name], { flex: 1 }, { box: { x: 0, y: 0, width: 390, height: 844 }, children: [text([name], name)] })
    titles[id] = [`Screens/${name}`, 'Default']
  }
  titles['screens-review--default'] = ['Screens/Review', 'Default']
  return { app, trees, titles, failed: ['screens-review--default'] }
}

test('past the page cap, sections merge into their parent folder; past the file cap, a page shares one artboard; both reported', { skip: NEEDS_DEPS }, async () => {
  const { app, trees, titles, failed } = sectionedApp()
  const { hub, dir } = initHub(app)
  // 4 sections (app, app/settings, app/shop, app/shop/items) for 3 pages; 1 index, 3 installed files and 5 artboards for 8 files.
  const { text } = await init(hub, initCapture(dir, app, [], { trees, titles, failed }), { limits: { pages: 3, canvasFiles: 8, systemFiles: 4080 } })
  const screens = path.join(hub, 'sigma', 'design', 'mobile', 'screens', 'project')
  assert.deepEqual(filesUnder(screens), [
    'canvas.json',
    'ds/mobile/components/bundle.js',
    'ds/mobile/tokens.css',
    'ds/mobile/tokens.json',
    'screens-cart--default.dc.html',
    'screens-detail--default.dc.html',
    'screens-home--default.dc.html',
    'sheet-app-settings.dc.html',
  ])
  const canvas = JSON.parse(readFileSync(path.join(screens, 'canvas.json'), 'utf8'))
  assert.deepEqual(canvas.pages, [
    { id: 'app', name: 'app' },
    { id: 'app-settings', name: 'app/settings' },
    { id: 'app-shop', name: 'app/shop' },
  ])
  assert.deepEqual(canvas.order, ['screens-home--default.dc.html', 'sheet-app-settings.dc.html', 'screens-cart--default.dc.html', 'screens-detail--default.dc.html'])
  assert.deepEqual(canvas.boards, {
    'screens-home--default.dc.html': { x: 0, y: 0, w: 390, h: 844, title: '/home · Default', page: 'app' },
    // The two settings screens side by side, 80 apart.
    'sheet-app-settings.dc.html': { x: 0, y: 0, w: 860, h: 844, title: 'app/settings', page: 'app-settings' },
    'screens-cart--default.dc.html': { x: 0, y: 0, w: 390, h: 844, title: '/shop/cart · Default', page: 'app-shop' },
    'screens-detail--default.dc.html': { x: 470, y: 0, w: 390, h: 844, title: '/shop/items/detail · Default', page: 'app-shop' },
  })
  // Its first page has a screen drawn, so it opens there, as a canvas does with no page named.
  assert.deepEqual(canvas.launch, { view: 'canvas' })
  // The failed screen is said on its page, under its artboards.
  assert.deepEqual(canvas.notes, { 'uncaptured-app-shop': { x: 0, y: 964, w: 360, text: 'Not captured, so not drawn:\n- /shop/items/review · Default: failed on ios (timeout: never settled)', page: 'app-shop' } })
  const sidecar = JSON.parse(readFileSync(path.join(hub, 'sigma', 'design', 'mobile', 'sigma.json'), 'utf8'))
  assert.deepEqual(sidecar.merged, [{ into: 'app/shop', from: ['app/shop/items'] }])
  assert.deepEqual(sidecar.sheets, ['app/settings'])
  assert.deepEqual(
    sidecar.states.filter((state) => state.kind === 'screen').map((state) => [state.id, state.artboard, state.source]),
    [
      ['screens-account--default', 'screens/project/sheet-app-settings.dc.html', 'app/settings/account.tsx:1'],
      ['screens-cart--default', 'screens/project/screens-cart--default.dc.html', 'app/shop/cart.tsx:1'],
      ['screens-detail--default', 'screens/project/screens-detail--default.dc.html', 'app/shop/items/detail.tsx:1'],
      ['screens-home--default', 'screens/project/screens-home--default.dc.html', 'app/home.tsx:4'],
      ['screens-profile--default', 'screens/project/sheet-app-settings.dc.html', 'app/settings/profile.tsx:1'],
    ],
  )
  // The two settings screens share one artboard: a frame to draw each, a brief each.
  const sheet = readFileSync(path.join(screens, 'sheet-app-settings.dc.html'), 'utf8')
  assert.deepEqual(sheet.split('\n').filter((line) => line.includes('data-sigma-state')).map((line) => /data-sigma-state="([^"]+)" data-sigma-draw="to draw"/.exec(line)?.[1]), ['screens-account--default', 'screens-profile--default'])
  assert.deepEqual(readdirSync(path.join(dir, 'draw')).filter((file) => existsSync(path.join(dir, 'draw', file, 'index.json'))).sort(), ['screens-account--default', 'screens-cart--default', 'screens-detail--default', 'screens-home--default', 'screens-profile--default'])
  assert.equal(briefIn(dir, 'screens-profile--default').index.artboard, path.join(screens, 'sheet-app-settings.dc.html'))
  const lines = text.split('\n')
  assert.equal(lines[3], 'mobile: CDN images: 0 files, 0 B (0 bytes), copied into system/project/assets/cdn/; 0 not copied, named in the briefs as picture slots')
  assert.deepEqual(lines.slice(4), ['mobile: past the page cap, app/shop/items merged into app/shop', 'mobile: past the file cap, the page app/settings drawn on one artboard', ''])
})

test("on a shared artboard, a state whose tree changed is the only frame to draw again: its siblings keep what the model drew, and its brief's seed is its last drawing", { skip: NEEDS_DEPS }, async () => {
  const { app, trees, titles, failed } = sectionedApp()
  const { hub, dir } = initHub(app)
  const limits = { limits: { pages: 3, canvasFiles: 8, systemFiles: 4080 } }
  await init(hub, initCapture(dir, app, [], { trees, titles, failed }), limits)
  const sheet = path.join(hub, 'sigma', 'design', 'mobile', 'screens', 'project', 'sheet-app-settings.dc.html')
  const drawn = (id, words) => `<div data-sigma-state="${id}" style="width: 390px; height: 844px">${words}</div>`
  drawFrameIn(sheet, 'screens-account--default', drawn('screens-account--default', 'account drawn'))
  drawFrameIn(sheet, 'screens-profile--default', drawn('screens-profile--default', 'profile drawn'))
  // Profile's tree changes; Account's does not.
  const changed = structuredClone(trees)
  changed['screens-profile--default'].children[0].text = 'Profile, renamed'
  const { report } = await init(hub, initCapture(dir, app, [], { trees: changed, titles, failed }), limits)
  // The three screens the model never drew are still to draw; of the sheet's two, Profile alone.
  const stillToDraw = ['screens-cart--default', 'screens-detail--default', 'screens-home--default', 'screens-profile--default']
  assert.deepEqual(report.apps[0].canvas.toDraw, stillToDraw)
  const html = readFileSync(sheet, 'utf8')
  assert.equal(html.includes(drawn('screens-account--default', 'account drawn')), true)
  assert.equal(html.includes('profile drawn'), false)
  assert.equal(html.includes('<div data-sigma-state="screens-profile--default" data-sigma-draw="to draw"'), true)
  // The per-frame tag agrees everywhere: to-draw names Profile and not Account, and the compare reads Account as drawn.
  assert.deepEqual(sigma.framesToDraw(path.join(hub, 'sigma', 'design'), 'mobile').sort(), stillToDraw)
  assert.deepEqual([sigma.frameToDraw(html, 'screens-account--default'), sigma.frameToDraw(html, 'screens-profile--default')], [false, true])
  // Profile's brief starts the model from its last drawing; Account has no brief.
  assert.equal(readFileSync(briefIn(dir, 'screens-profile--default').index.seed, 'utf8'), `${drawn('screens-profile--default', 'profile drawn')}\n`)
  assert.equal(existsSync(path.join(dir, 'draw', 'screens-account--default')), false)
})

test('a canvas whose first page drew nothing opens on the first page that did', { skip: NEEDS_DEPS }, async () => {
  const { app, trees, titles } = sectionedApp()
  const sectionedHome = trees['screens-home--default']
  delete trees['screens-home--default']
  const { hub, dir } = initHub(app)
  // Home is the only screen of the first page, app: it fails, so that page holds only its note.
  await init(hub, initCapture(dir, app, [], { trees, titles, failed: ['screens-home--default', 'screens-review--default'] }), { limits: { pages: 3, canvasFiles: 8, systemFiles: 4080 } })
  const canvas = JSON.parse(readFileSync(path.join(hub, 'sigma', 'design', 'mobile', 'screens', 'project', 'canvas.json'), 'utf8'))
  assert.deepEqual(canvas.pages.map((page) => page.id), ['app', 'app-settings', 'app-shop'])
  assert.deepEqual(Object.keys(canvas.notes), ['uncaptured-app', 'uncaptured-app-shop'])
  assert.deepEqual(canvas.launch, { view: 'canvas', page: 'app-settings' })

  // Home is captured on a later recapture: the canvas is drawn again, and opens on its first page once more.
  await sigma.runHubBuild({ hub })
  git(app, 'checkout', '-qb', 'home-back')
  writeFileSync(path.join(app, 'app', 'home.tsx'), `${readFileSync(path.join(app, 'app', 'home.tsx'), 'utf8')}\n// back\n`)
  // The capture of the feature draws Home, which failed before: its entry takes a captured one's shape.
  const homeBack = async () => {
    const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
    const shape = manifest.stories.find((entry) => entry.status === 'captured')
    const failed = manifest.stories.find((entry) => entry.id === 'screens-home--default')
    const home = { ...failed, status: 'captured', image: { hash: 'home-back', width: 4, height: 4 }, tree: shape.tree.replace(shape.id, failed.id) }
    for (const key of Object.keys(home)) if (!(key in shape)) delete home[key]
    mkdirSync(path.join(dir, 'images'), { recursive: true })
    writeFileSync(path.join(dir, 'images', 'home-back.png'), CDN_A)
    writeFileSync(path.join(dir, 'results', 'ios', `${home.id}.json`), `${JSON.stringify({ ...home, versionKey: 'v-after' })}\n`)
    mkdirSync(path.dirname(path.join(dir, home.tree)), { recursive: true })
    writeFileSync(path.join(dir, home.tree), `${JSON.stringify({ storyId: home.id, platform: 'ios', window: WINDOW, root: trees['screens-home--default'] ?? sectionedHome })}\n`)
    writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify({ ...manifest, platforms: { ios: { ...manifest.platforms.ios, counts: { captured: 1, failed: 0, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 } } }, stories: [home] })}\n`)
    return 0
  }
  const report = await recapture(hub, ['app/home.tsx'], homeBack)
  assert.deepEqual(report.apps[0].canvas.changed, ['screens-home--default'])
  const again = JSON.parse(readFileSync(path.join(hub, 'sigma', 'design', 'mobile', 'screens', 'project', 'canvas.json'), 'utf8'))
  assert.deepEqual([Object.keys(again.notes), again.launch], [['uncaptured-app-shop-items'], { view: 'canvas' }])
})

test("a component preview is a frame to draw per story, the size of the box the story shows it in, else the story's window: no element of it drawn by Sigma; the bundle's components draw only what they are given", { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir } = initHub(app)
  const plain = (owners, value) => node('RCTText', owners, {}, { text: value })
  const tabs = 'molecules-toggletabs--first-active'
  const trees = {
    // Two instances in the story, at 20,10 and 20,60: the frame is the box around both, out to whole points.
    'atoms-pill--time': node('RCTView', [], {}, {
      box: { x: 0, y: 0, width: 390, height: 844 },
      children: [
        node('RCTView', ['Pill'], {}, { box: { x: 20.4, y: 10, width: 299.2, height: 40 }, children: [node('AIRMap', ['Pill'], { width: 999 }, { box: { x: 20.4, y: 10, width: 299.2, height: 40 } })] }),
        node('RCTView', ['Pill'], {}, { box: { x: 20, y: 60, width: 100, height: 19.5 }, children: [plain(['Pill', 'Text'], 'a < b')] }),
      ],
    }),
    // Never measured: the frame is the story's window.
    [tabs]: node('RCTView', [], {}, { box: { x: 0, y: 0, width: 390, height: 844 }, children: [node('RCTView', ['ToggleTabs'], { flexDirection: 'row' }, { children: [plain(['ToggleTabs'], '{{ name }} </script>')] })] }),
  }
  await init(hub, initCapture(dir, app, [], { trees, titles: { ...TITLES, [tabs]: ['Molecules/ToggleTabs', 'First Active'] }, failed: [] }))
  const components = path.join(hub, 'sigma', 'design', 'mobile', 'system', 'project', 'components')
  const frames = (name) => readFileSync(path.join(components, name, 'preview.html'), 'utf8').split('\n').filter((line) => line.includes('data-sigma-state'))
  const toDraw = (state, width, height, title) => `<div data-sigma-state="${state}" data-sigma-draw="to draw" style="width: ${width}px; height: ${height}px; position: relative; overflow: hidden; display: flex; align-items: center; justify-content: center; box-sizing: border-box; flex-shrink: 0; border: 1px dashed #8a8a8a; background-color: #f2f2f2; color: #555555; font-family: system-ui, sans-serif; font-size: 14px">To draw: ${title}</div>`
  assert.deepEqual(frames('Pill'), [toDraw('atoms-pill--time', 300, 70, 'Pill · Time')])
  assert.deepEqual(frames('ToggleTabs'), [toDraw(tabs, 390, 844, 'ToggleTabs · First Active')])
  // Nothing of the trees is in a preview: no text, no native host, no script. The briefs hold them.
  for (const name of ['Pill', 'ToggleTabs']) {
    const html = readFileSync(path.join(components, name, 'preview.html'), 'utf8')
    for (const absent of ['a &lt; b', 'name }}', 'AIRMap', '<script', 'x-import']) assert.equal(html.includes(absent), false, `${name}: ${absent}`)
  }
  assert.deepEqual(briefIn(dir, 'atoms-pill--time').index.frame, { x: 20, y: 10, width: 300, height: 70, scale: 3 })
  assert.deepEqual(briefIn(dir, tabs).index.frame, { x: 0, y: 0, width: 390, height: 844, scale: 3 })
  assert.deepEqual(briefIn(dir, 'atoms-pill--time').tree.map((line) => [line.type, line.text]), [['RCTView', undefined], ['RCTView', undefined], ['AIRMap', undefined], ['RCTView', undefined], ['RCTText', 'a < b']])

  // The bundle: a React of plain objects, and each component draws the children it is given, nothing of its own.
  const bundle = readFileSync(path.join(components, 'bundle.js'), 'utf8')
  const toArray = (children) => [children].flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false)
  const window = { React: { Fragment: 'Fragment', createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }), Children: { toArray } } }
  runInNewContext(bundle, { window })
  const el = (name) => ({ type: 'span', props: {}, children: [name] })
  assert.deepEqual(JSON.parse(JSON.stringify(window.Mobile.Pill({ frame: [{ s: { padding: '8px' } }], children: ['\n  ', el('one'), el('two')] }))), { type: 'Fragment', props: {}, children: ['\n  ', el('one'), el('two')] })
  assert.equal(window.Mobile.ToggleTabs.displayName, 'ToggleTabs')
})

/**
 * A capture of only the states `--only` matches, as `sigma capture` journals it: each one drawn from
 * `trees` under the app's code version, and the manifest holding every state that version's journal
 * holds, the earlier capture's included.
 */
const onlyCapture = (dir, app, calls, trees) => async (args) => {
  calls.push(args)
  const only = new RegExp(args[args.indexOf('--only') + 1])
  for (const [id, root] of Object.entries(trees).filter(([id]) => only.test(id))) {
    const entry = story(id, TITLES[id][0], TITLES[id][1], 'ios', { status: 'captured', hash: `${id}-again` })
    json(path.join(dir, 'results', 'ios', `${id}.json`), { ...entry, versionKey: versionKeyOf(app) })
    json(path.join(dir, entry.tree), { storyId: id, platform: 'ios', window: WINDOW, root })
    mkdirSync(path.join(dir, 'images'), { recursive: true })
    writeFileSync(path.join(dir, 'images', `${id}-again.png`), testPng(4, 4, () => [0, 255, 0, 255]))
  }
  const journal = readdirSync(path.join(dir, 'results', 'ios')).map((file) => JSON.parse(readFileSync(path.join(dir, 'results', 'ios', file), 'utf8')))
  const stories = journal.filter((result) => result.versionKey === versionKeyOf(app)).map(({ versionKey: _versionKey, ...entry }) => entry)
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  json(path.join(dir, 'manifest.json'), { ...manifest, stories })
  return 0
}

test('sigma init --only captures just the states it names: the capture is asked for them alone, and every other state of the canvas stays as it was, drawn', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  await init(hub, initCapture(dir, app, []))
  drawAll(hub)
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const preview = readFileSync(path.join(design, 'system/project/components/Pill/preview.html'))
  // The home screen reads `home 13` now; the pill's story is as it was.
  const trees = structuredClone(TREES)
  trees['screens-home--default'].children[2].children[0].text = 'home 13'
  const calls = []
  const { report, logs } = await init(hub, onlyCapture(dir, app, calls, trees), { only: ['screens-home--default'] })
  assert.deepEqual(calls, [[...captureArgs(hub, app), '--only', '^(?:screens-home--default)$']])
  assert.deepEqual(logs, ["mobile: capturing only screens-home--default, keeping every other state the canvas holds"])
  assert.equal(report.status, 'done')
  // Home is to draw again, from its new tree; the pill's drawing, and its preview, are untouched.
  assert.deepEqual(report.apps[0].canvas.toDraw, ['screens-home--default'])
  assert.deepEqual(readFileSync(path.join(design, 'system/project/components/Pill/preview.html')), preview)
  assert.equal(briefIn(dir, 'screens-home--default').tree.some((line) => line.text === 'home 13'), true)
  assert.deepEqual(JSON.parse(readFileSync(path.join(design, 'sigma.json'), 'utf8')).states.map((state) => state.id), ['atoms-pill--time', 'screens-home--default'])

  const run = (...args) => spawnSync(process.execPath, [SIGMA, 'init', '--hub', hub, ...args], { encoding: 'utf8' })
  const usage = 'usage: sigma init --hub <dir> [--app <name>] (--full | --only <state>[,<state>…]) [--platform ios|android] [--resume] [--dry-run] [--lock-wait <seconds>]\n       sigma init --hub <dir> [--app <name>] --cleanup [--force]\n       sigma init --hub <dir> [--app <name>] --status [--json]\n'
  for (const args of [['--only'], ['--only', ''], ['--only', 'screens-home--default', '--cleanup'], ['--only', 'screens-home--default', '--full'], ['--cleanup', '--full']]) assert.deepEqual([run(...args).status, run(...args).stderr], [2, usage], args.join(' '))
  const dry = run('--dry-run', '--only', 'screens-home--default,atoms-pill--time')
  assert.deepEqual([dry.status, dry.stdout], [0, "mobile: would capture only screens-home--default and atoms-pill--time, keeping every other state the canvas holds, then write sigma/design/mobile/: system/, screens/ and sigma.json, a brief per frame to draw; then delete the capture's pictures but the screenshots the briefs name\n"])
})

test('sigma init --platform ios captures a React Native app on that platform alone, the canvas drawn from it; --dry-run says so, and another platform is refused', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const calls = []
  const { report, logs } = await init(hub, initCapture(dir, app, calls), { platform: 'ios' })
  assert.equal(report.status, 'done')
  assert.deepEqual(calls, [[...fullArgs(hub, app), '--platform', 'ios']])
  assert.deepEqual(logs, ['mobile: capturing it whole, on ios'])
  assert.equal(JSON.parse(readFileSync(path.join(hub, 'sigma', 'design', 'mobile', 'sigma.json'), 'utf8')).platform, 'ios')

  const run = (...args) => spawnSync(process.execPath, [SIGMA, 'init', '--hub', hub, ...args], { encoding: 'utf8' })
  const dry = run('--dry-run', '--platform', 'android')
  assert.deepEqual([dry.status, dry.stdout], [0, "mobile: would capture it whole, on android (8 stories on android, about a minute: a full capture, which needs --full, and only a person can ask for it), then write sigma/design/mobile/: system/, screens/ and sigma.json, a brief per frame to draw; then delete the capture's pictures but the screenshots the briefs name\n"])
  const usage = 'usage: sigma init --hub <dir> [--app <name>] (--full | --only <state>[,<state>…]) [--platform ios|android] [--resume] [--dry-run] [--lock-wait <seconds>]\n       sigma init --hub <dir> [--app <name>] --cleanup [--force]\n       sigma init --hub <dir> [--app <name>] --status [--json]\n'
  for (const args of [['--platform', 'web'], ['--platform', 'both'], ['--platform'], ['--cleanup', '--platform', 'ios']]) assert.deepEqual([run(...args).status, run(...args).stderr], [2, usage], args.join(' '))
})

test('the Design System is the canvas’s platform’s alone: what only another platform’s captures draw is no token of it', { skip: NEEDS_DEPS }, async () => {
  const written = async (both) => {
    const app = initApp()
    const { hub, dir } = initHub(app)
    const capture = initCapture(dir, app, [])
    // The device's own density rounds a gap on Android to what iOS never draws.
    const twoPlatforms = async (args) => {
      const code = await capture(args)
      const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
      const id = 'atoms-pill--time'
      const entry = story(id, TITLES[id][0], TITLES[id][1], 'android', { status: 'captured', hash: `${id}-android` })
      const root = structuredClone(TREES[id])
      root.children[0].style = { ...root.children[0].style, paddingTop: 135.18182373046875, backgroundColor: '#123456' }
      json(path.join(dir, entry.tree), { storyId: id, platform: 'android', window: WINDOW, root })
      json(path.join(dir, 'manifest.json'), { ...manifest, platforms: { ...manifest.platforms, android: manifest.platforms.ios }, stories: [entry, ...manifest.stories] })
      return code
    }
    const { report } = await init(hub, both ? twoPlatforms : capture)
    assert.equal(report.status, 'done')
    const head = git(app, 'rev-parse', 'HEAD')
    return [...bytesUnder(path.join(hub, 'sigma', 'design', 'mobile', 'system', 'project'))].map(([file, bytes]) => [file, bytes.toString('latin1').replaceAll(head, '@SHA@').replaceAll(head.slice(0, 7), '@SHORT@')])
  }
  assert.deepEqual(await written(true), await written(false))
})

test('sigma init --only on code no capture took: every other state of the canvas is carried through as drawn; one the capture folder no longer holds is named, and nothing is captured', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  await init(hub, initCapture(dir, app, []))
  drawAll(hub)
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const preview = readFileSync(path.join(design, 'system/project/components/Pill/preview.html'))
  // New code: the journal holds no state captured from it.
  writeFileSync(path.join(app, 'notes.md'), 'a change\n')
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'new code')
  const trees = structuredClone(TREES)
  trees['screens-home--default'].children[2].children[0].text = 'home 13'
  const calls = []
  const { report, logs } = await init(hub, onlyCapture(dir, app, calls, trees), { only: ['screens-home--default'] })
  assert.deepEqual(logs, ['mobile: capturing only screens-home--default, keeping every other state the canvas holds'])
  assert.equal(report.status, 'done')
  assert.deepEqual(report.apps[0].canvas.toDraw, ['screens-home--default'])
  // The pill's story was not captured again: its drawing and its preview are as they were.
  assert.deepEqual(readFileSync(path.join(design, 'system/project/components/Pill/preview.html')), preview)
  assert.deepEqual(JSON.parse(readFileSync(path.join(design, 'sigma.json'), 'utf8')).states.map((state) => state.id), ['atoms-pill--time', 'screens-home--default'])

  // A state of the canvas the capture folder holds no tree of cannot be carried through: init refuses before it captures.
  rmSync(path.join(dir, 'trees', 'ios', 'atoms-pill--time.json'))
  const refusedCalls = []
  const refused = await init(hub, onlyCapture(dir, app, refusedCalls, trees), { only: ['screens-home--default'] })
  assert.deepEqual([refused.report.status, refusedCalls], ['failed', []])
  assert.equal(refused.report.message, 'mobile: --only would drop atoms-pill--time from the canvas: the capture folder holds no captured tree of it to carry through. Capture it too (--only screens-home--default,atoms-pill--time), or run sigma init --full, which only a person can ask for: nothing written')
  assert.deepEqual(readFileSync(path.join(design, 'system/project/components/Pill/preview.html')), preview)

  // A capture on another platform than the canvas's carries none of its states: refused, never dropped.
  writeFileSync(path.join(dir, 'trees', 'ios', 'atoms-pill--time.json'), JSON.stringify({ storyId: 'atoms-pill--time', platform: 'ios', window: WINDOW, root: TREES['atoms-pill--time'] }))
  const android = async () => {
    const id = 'screens-home--default'
    const entry = story(id, TITLES[id][0], TITLES[id][1], 'android', { status: 'captured', hash: `${id}-android` })
    json(path.join(dir, 'results', 'android', `${id}.json`), { ...entry, versionKey: versionKeyOf(app) })
    json(path.join(dir, entry.tree), { storyId: id, platform: 'android', window: WINDOW, root: trees[id] })
    writeFileSync(path.join(dir, 'images', `${id}-android.png`), testPng(4, 4, () => [0, 255, 0, 255]))
    const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
    json(path.join(dir, 'manifest.json'), { ...manifest, stories: [entry] })
    return 0
  }
  const other = await init(hub, android, { only: ['screens-home--default'] })
  assert.equal(other.report.status, 'failed')
  assert.equal(other.report.message, 'mobile: the canvas was drawn from ios, and this capture took android: --only cannot carry atoms-pill--time through. Capture on ios, or run sigma init --full, which only a person can ask for: nothing written')
  assert.deepEqual(readFileSync(path.join(design, 'system/project/components/Pill/preview.html')), preview)
})

test('--dry-run prints the plan and writes, captures and locks nothing; an app not on main’s clean code is skipped with why', () => {
  const app = appRepo()
  const { hub } = initHub(app)
  const run = (...args) => spawnSync(process.execPath, [SIGMA, 'init', '--hub', hub, ...args], { encoding: 'utf8', env: { ...process.env, SIGMA_GATE_LOCK_DIR: path.join(hub, '.gate-lock') } })
  const dry = run('--dry-run')
  assert.deepEqual([dry.status, dry.stderr, dry.stdout], [0, '', "mobile: would capture it whole (8 stories on ios and android, about a minute: a full capture, which needs --full, and only a person can ask for it), then write sigma/design/mobile/: system/, screens/ and sigma.json, a brief per frame to draw; then delete the capture's pictures but the screenshots the briefs name\n"])
  assert.deepEqual(readdirSync(hub).sort(), ['grimoire.config.json', 'sigma'])
  assert.deepEqual(readdirSync(path.join(hub, 'sigma')), ['mobile'])
  writeFileSync(path.join(app, 'app', 'home.tsx'), '// changed\n', { flag: 'a' })
  const dirty = run('--dry-run', '--resume')
  assert.deepEqual([dirty.status, dirty.stdout], [1, "mobile: skipped: its repo has uncommitted changes: the design files are main's committed code, so commit them or set them aside first\n"])
  git(app, 'checkout', '-q', '-b', 'feature')
  const branch = run('--dry-run')
  assert.deepEqual([branch.status, branch.stdout], [1, 'mobile: skipped: its repo is on feature, not main: check out main, then run sigma init\n'])
  const bad = run('--dry-run', '--lock-wait')
  const usage = 'usage: sigma init --hub <dir> [--app <name>] (--full | --only <state>[,<state>…]) [--platform ios|android] [--resume] [--dry-run] [--lock-wait <seconds>]\n       sigma init --hub <dir> [--app <name>] --cleanup [--force]\n       sigma init --hub <dir> [--app <name>] --status [--json]\n'
  assert.deepEqual([bad.status, bad.stderr], [2, usage])
  const mixed = run('--cleanup', '--resume')
  assert.deepEqual([mixed.status, mixed.stderr], [2, usage])
})

test('a capture that stops is resumed once; one that stops again writes nothing and keeps its pictures, and --resume picks it up', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const calls = []
  const capture = initCapture(dir, app, calls, { stops: 2 })
  mkdirSync(path.join(dir, 'images'), { recursive: true })
  writeFileSync(path.join(dir, 'images', 'taken.png'), testPng(4, 4, () => [0, 255, 0, 255]))
  const stopped = await init(hub, capture)
  assert.deepEqual(calls, [fullArgs(hub, app), [...fullArgs(hub, app), '--resume']])
  assert.equal(stopped.report.status, 'failed')
  assert.equal(stopped.text, 'mobile: the capture failed (exit 1): nothing written; its pictures are kept for sigma init --full --resume\n')
  assert.equal(existsSync(path.join(hub, 'sigma', 'design')), false)
  assert.equal(existsSync(path.join(dir, 'images', 'taken.png')), true)
  assert.equal(existsSync(path.join(hub, '.gate-lock')), false)
  const resumed = await init(hub, capture, { resume: true })
  assert.deepEqual(calls.slice(2), [[...fullArgs(hub, app), '--resume']])
  assert.deepEqual(resumed.logs, ['mobile: capturing it whole, resuming the capture of this code that stopped'])
  assert.equal(resumed.report.status, 'done')
  assert.equal(existsSync(path.join(hub, 'sigma', 'design', 'mobile', 'sigma.json')), true)
  // Only the screenshots of the frames to draw are left; the picture of the stopped run is gone.
  assert.deepEqual(readdirSync(path.join(dir, 'images')).sort(), ['atoms-pill--time-image.png', 'screens-home--default-image.png'])
})

test('the gate lock held by a live process blocks sigma init, which writes nothing', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const lockDir = path.join(mkdtempSync(path.join(tmpdir(), 'sigma-init-lock-')), 'lock')
  mkdirSync(lockDir)
  writeFileSync(path.join(lockDir, 'owner'), `${JSON.stringify({ pid: 4242, hub: '/elsewhere', since: AT })}\n`)
  const calls = []
  const { report } = await init(hub, initCapture(dir, app, calls), { lockDir, isAlive: () => true })
  assert.equal(report.status, 'blocked')
  assert.deepEqual(calls, [])
  assert.equal(existsSync(path.join(hub, 'sigma', 'design')), false)
})

/** The pid of a process that has ended: a leftover named after it is a stopped run's. */
const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid

test('a leftover named after a run that still runs is its write in progress: init neither puts it back nor removes it', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const design = path.join(hub, 'sigma', 'design')
  const live = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' })
  try {
    // another run, live, between moving the old folder aside and moving its new one in
    mkdirSync(path.join(design, `.mobile.old-${live.pid}`), { recursive: true })
    writeFileSync(path.join(design, `.mobile.old-${live.pid}`, 'sigma.json'), '{"version":1}\n')
    mkdirSync(path.join(design, `.mobile.writing-${live.pid}`), { recursive: true })
    const { report } = await init(hub, initCapture(dir, app, []))
    assert.equal(report.status, 'done')
    assert.deepEqual(readdirSync(design).sort(), [`.mobile.old-${live.pid}`, `.mobile.writing-${live.pid}`, 'mobile'])
    assert.equal(readFileSync(path.join(design, `.mobile.old-${live.pid}`, 'sigma.json'), 'utf8'), '{"version":1}\n')
  } finally {
    live.kill()
  }
})

test('a half-written design folder a stopped run left beside the app’s is removed before the capture', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const design = path.join(hub, 'sigma', 'design')
  mkdirSync(path.join(design, `.mobile.writing-${deadPid()}`, 'system'), { recursive: true })
  mkdirSync(path.join(design, `.mobile.writing-${deadPid()}`), { recursive: true })
  const { report } = await init(hub, initCapture(dir, app, []))
  assert.equal(report.status, 'done')
  assert.deepEqual(readdirSync(design), ['mobile'])
})

test('a design folder a stopped run moved aside is put back before the capture, even when the capture then fails', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const design = path.join(hub, 'sigma', 'design')
  // Stopped between moving the old folder aside and moving the new one in: no mobile/, its old copy beside.
  const stopped = `.mobile.old-${deadPid()}`
  mkdirSync(path.join(design, stopped), { recursive: true })
  writeFileSync(path.join(design, stopped, 'sigma.json'), '{"version":1}\n')
  const { report } = await init(hub, initCapture(dir, app, [], { stops: 2 }))
  assert.equal(report.status, 'failed')
  assert.deepEqual(readdirSync(design), ['mobile'])
  assert.equal(readFileSync(path.join(design, 'mobile', 'sigma.json'), 'utf8'), '{"version":1}\n')
})

test('a leftover named after a live pid that started at another time (the pid reused) is a stopped run’s: put back; with its own start, a live run’s', { skip: NEEDS_DEPS }, async () => {
  const own = sigma.processStartOf(process.pid)
  assert.match(own, /^[0-9a-f]{8}$/)
  assert.equal(sigma.processStartOf(deadPid()), null)
  for (const [tag, kept] of [['00000000', false], [own, true]]) {
    const app = initApp()
    const { hub, dir } = initHub(app)
    const design = path.join(hub, 'sigma', 'design')
    const left = `.mobile.old-${process.pid}-${tag}`
    mkdirSync(path.join(design, left), { recursive: true })
    writeFileSync(path.join(design, left, 'sigma.json'), '{"version":1}\n')
    const { report } = await init(hub, initCapture(dir, app, [], { stops: 2 }))
    assert.equal(report.status, 'failed')
    // a reused pid's copy comes back as the app's folder; this run's own is never touched
    assert.deepEqual(readdirSync(design).sort(), kept ? [left] : ['mobile'])
    assert.equal(readFileSync(path.join(design, kept ? left : 'mobile', 'sigma.json'), 'utf8'), '{"version":1}\n')
  }
})

test('two runs never swap the design folder at once: a live run’s lock refuses this one past its wait; a stopped run’s is broken; nothing of the lock is left beside the folder', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const design = path.join(hub, 'sigma', 'design')
  mkdirSync(design, { recursive: true })
  // the hub is no repo here: the lock is in the user's state folder (the test's own, support.mjs)
  const lock = sigma.folderLockOf(path.join(design, 'mobile'))
  assert.equal(path.dirname(lock), path.join(process.env.XDG_STATE_HOME, 'grimoire', 'locks'))
  const hold = (owner) => {
    mkdirSync(lock, { recursive: true })
    writeFileSync(path.join(lock, 'owner'), `${owner}\n`)
  }
  const asides = () => readdirSync(path.dirname(lock)).filter((entry) => entry.startsWith(`${path.basename(lock)}.gone-`) && !/-[0-9a-f]{16}$/.test(entry)).sort()
  hold(`${process.pid} ${sigma.processStartOf(process.pid)} a1`)
  const { report } = await init(hub, initCapture(dir, app, []), { swapWait: 0 })
  assert.equal(report.status, 'failed')
  assert.equal(
    report.message,
    `mobile: another Sigma run is writing ${path.join(design, 'mobile')} (pid ${process.pid}): run it again once that one is done. Its lock is ${lock}: if pid ${process.pid} is not that run (ps -p ${process.pid} says what it is), remove that folder, then try again: nothing written`,
  )
  assert.deepEqual(readdirSync(design), [])
  rmSync(lock, { recursive: true })
  // its holder stopped, or its pid is another process's now: the lock is broken, set aside by its token (kept an hour), the folder written
  for (const holder of [`${deadPid()} 00000000 a2`, `${process.pid} 00000000 a3`]) {
    hold(holder)
    const again = await init(hub, initCapture(dir, app, []), { swapWait: 0 })
    assert.equal(again.report.status, 'done', again.text)
    assert.equal(readFileSync(`${lock}.gone-${holder.split(' ')[2]}/owner`, 'utf8'), `${holder}\n`)
  }
  assert.deepEqual(asides(), [`${path.basename(lock)}.gone-a2`, `${path.basename(lock)}.gone-a3`])
  assert.deepEqual(readdirSync(design), ['mobile'])
  // an hour on, the next run's recovery removes them
  sigma.clearFolderLock(path.join(design, 'mobile'), {}, { now: Date.now() + 61 * 60 * 1000 })
  assert.deepEqual(asides(), [])
})

// ── After init: a recapture rewrites only the states whose tree hash changed (spec D1) ────────────

const PILL = 'components/atoms/pill/pill.tsx'
const HOME = 'app/home.tsx'

/** main initialised and its board built; then a feature branch. */
async function initialisedOnFeature() {
  const app = initApp()
  const { hub, dir } = initHub(app)
  await init(hub, initCapture(dir, app, []))
  // The model pass drew the home screen and the pill's story; their screenshots and briefs are gone.
  drawAll(hub)
  sigma.runInitCleanup({ hub, app: null })
  await sigma.runHubBuild({ hub })
  git(app, 'checkout', '-qb', 'pill-red')
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  return { app, hub, dir, design, was: bytesUnder(design) }
}

const recapture = (hub, files, capture) => sigma.runRecapture({ hub, app: 'mobile', since: 'HEAD', files, dryRun: false, capture, now: () => new Date('2026-12-11T09:00:00.000Z'), fetch: cdnFetch() })

test('a recapture after init rewrites only what a changed tree reaches: every other file of sigma/design/<app>/ is byte for byte as init wrote it', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, design, was } = await initialisedOnFeature()
  // The Pill turns red: its own state's tree changes; the home screen captured again draws the same tree.
  const trees = structuredClone(TREES)
  trees['atoms-pill--time'].children[0].style.backgroundColor = '#ff0000'
  writeFileSync(path.join(app, PILL), `${readFileSync(path.join(app, PILL), 'utf8')}\n// red\n`)
  const calls = []
  const report = await recapture(hub, [PILL], redraw(dir, calls, trees))
  // The Pill reaches its two stories and the home screen; the failed one is tried again.
  assert.deepEqual(calls.map((args) => args[args.indexOf('--only') + 1]), ['^(?:atoms-pill--time|atoms-pill--xp|screens-home--default)$'])

  // Changed by tree hash: before is the hash sigma.json holds, after the new tree's, both computed here.
  const font = `font ${FONT} ${sha256('inter v1')}`
  const noise = `asset noise.png ${sha256(readFileSync(path.join(app, 'assets', 'noise.png')))}`
  const cdn = `image https://cdn.example.com/a.png ${sha256(CDN_A)}`
  const tree = (id, root) => ({ storyId: id, platform: 'ios', window: WINDOW, root })
  const pillWas = treeHash(tree('atoms-pill--time', TREES['atoms-pill--time']), [font])
  const pillIs = treeHash(tree('atoms-pill--time', trees['atoms-pill--time']), [font])
  const home = treeHash(tree('screens-home--default', TREES['screens-home--default']), [noise, font, cdn])
  const record = JSON.parse(readFileSync(path.join(dir, 'recaptures', 'latest.json'), 'utf8'))
  // init kept no picture: before points at the canvas; after is this feature's picture.
  assert.deepEqual(
    record.states.map((state) => [state.id, state.before, state.after?.hash ?? null, state.trees, state.canvas ?? null, state.changed]),
    [
      ['atoms-pill--time', null, 'atoms-pill--time-after', { before: pillWas, after: pillIs }, 'sigma/design/mobile/system/project/components/Pill/preview.html', true],
      ['atoms-pill--xp', null, null, { before: null, after: null }, null, true],
      ['screens-home--default', null, 'screens-home--default-after', { before: home, after: home }, 'sigma/design/mobile/screens/project/screens-home--default.dc.html', false],
    ],
  )

  // The canvas: the pill's state alone changed; the files written are exactly those whose bytes differ.
  const canvas = report.apps[0].canvas
  const is = bytesUnder(design)
  assert.deepEqual([...is.keys()], [...was.keys()])
  const differ = [...is.keys()].filter((file) => !is.get(file).equals(was.get(file)))
  assert.deepEqual(canvas, { changed: ['atoms-pill--time'], written: differ, removed: [], toDraw: ['atoms-pill--time'] })
  // The pill's story is to draw again, in its preview, with a brief; its last drawing is the brief's seed.
  assert.equal(differ.includes('system/project/components/Pill/preview.html'), true)
  assert.equal(is.get('system/project/components/Pill/preview.html').toString('utf8').includes('<div data-sigma-state="atoms-pill--time" data-sigma-draw="to draw"'), true)
  assert.equal(briefIn(dir, 'atoms-pill--time').index.seed, path.join(dir, 'draw', 'atoms-pill--time', 'seed.html'))
  assert.equal(readFileSync(path.join(dir, 'draw', 'atoms-pill--time', 'seed.html'), 'utf8'), `${DRAWN_PILL}\n`)
  // The home screen's tree did not change: what the model drew stays, and no brief is written for it.
  assert.equal(differ.includes('screens/project/screens-home--default.dc.html'), false)
  assert.equal(is.get('screens/project/screens-home--default.dc.html').toString('utf8').includes(DRAWN_HOME), true)
  assert.deepEqual(readdirSync(path.join(dir, 'draw')).sort(), ['atoms-pill--time', 'pictures.json'])
  // sigma.json changes by the pill's tree hash alone: same commit, same time, same states.
  const sidecar = (bytes) => JSON.parse(bytes.toString('utf8'))
  const expected = sidecar(was.get('sigma.json'))
  expected.states.find((state) => state.id === 'atoms-pill--time').treeHash = pillIs
  assert.deepEqual(sidecar(is.get('sigma.json')), expected)
  // Every file the pill does not reach is untouched: the screens canvas, the other components, the fonts,
  // the textures. (The tokens are read from the trees, so a new red is a new colour token: they change.)
  for (const file of ['screens/project/canvas.json', 'system/project/components/Text/preview.html', 'system/project/components/ToggleTabs/preview.html', 'system/project/fonts/Inter-Regular.ttf', 'system/project/assets/Images/noise.png']) assert.equal(differ.includes(file), false, file)
  assert.equal(differ.includes('system/project/tokens.json'), true)

  // A second recapture that changes no tree writes nothing; the pill's story is still to draw.
  const again = await recapture(hub, [PILL], redraw(dir, [], trees))
  assert.deepEqual(again.apps[0].canvas, { changed: [], written: [], removed: [], toDraw: ['atoms-pill--time'] })
})

test('published.json, the record of what was published, is carried through a recapture and a second sigma init byte for byte', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, design } = await initialisedOnFeature()
  const record = '{"version":1,"system":{"slug":"sys-1"}}\n'
  writeFileSync(path.join(design, 'published.json'), record)
  const trees = structuredClone(TREES)
  trees['atoms-pill--time'].children[0].style.backgroundColor = '#ff0000'
  writeFileSync(path.join(app, PILL), `${readFileSync(path.join(app, PILL), 'utf8')}\n// red\n`)
  const report = await recapture(hub, [PILL], redraw(dir, [], trees))
  assert.deepEqual(report.apps[0].canvas.removed, [])
  assert.equal(readFileSync(path.join(design, 'published.json'), 'utf8'), record)

  // Back on main, init again, whole: the design folder is written whole, the record with it.
  git(app, 'checkout', '-q', 'main')
  git(app, 'branch', '-qD', 'pill-red')
  await init(hub, initCapture(dir, app, []))
  assert.equal(readFileSync(path.join(design, 'published.json'), 'utf8'), record)
})

test('a recapture never writes the design folder while another run holds it: refused past its wait, naming the holder, every file as it was; once the holder is done, it writes', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, design, was } = await initialisedOnFeature()
  const trees = structuredClone(TREES)
  trees['atoms-pill--time'].children[0].style.backgroundColor = '#ff0000'
  writeFileSync(path.join(app, PILL), `${readFileSync(path.join(app, PILL), 'utf8')}\n// red\n`)
  // Another live run (sigma init's swap, the PR's canvas, main's refresh) holds the app's design folder.
  const lock = sigma.folderLockOf(design)
  mkdirSync(lock, { recursive: true })
  writeFileSync(path.join(lock, 'owner'), `${process.pid} ${sigma.processStartOf(process.pid)} c1\n`)
  const held = await sigma.runRecapture({ hub, app: 'mobile', since: 'HEAD', files: [PILL], dryRun: false, capture: redraw(dir, [], trees), now: () => new Date('2026-12-11T09:00:00.000Z'), fetch: cdnFetch(), folderWait: 0 })
  assert.deepEqual(held.apps[0].canvas, {
    skipped: `its canvas could not be drawn again: another Sigma run is writing ${design} (pid ${process.pid}): run it again once that one is done. Its lock is ${lock}: if pid ${process.pid} is not that run (ps -p ${process.pid} says what it is), remove that folder, then try again`,
  })
  const same = bytesUnder(design)
  assert.deepEqual([...same.keys()], [...was.keys()])
  for (const [file, bytes] of was) assert.equal(same.get(file).equals(bytes), true, file)
  // A holder that stops while this run waits, with no wait given (the CLI's, 60 s): its lock is broken
  // once it stops, the recapture writes the pill's state, and leaves no lock of its own behind. The
  // holder runs apart from this process (its shell is gone first), so it is reaped when it stops.
  const holder = Number(spawnSync('sh', ['-c', `'${process.execPath}' -e 'setTimeout(() => {}, 1500)' >/dev/null 2>&1 & echo $!`], { encoding: 'utf8' }).stdout.trim())
  writeFileSync(path.join(lock, 'owner'), `${holder} ${sigma.processStartOf(holder)} c2\n`)
  const waited = Date.now()
  const after = await sigma.runRecapture({ hub, app: 'mobile', since: 'HEAD', files: [PILL], dryRun: false, capture: redraw(dir, [], trees), now: () => new Date('2026-12-11T09:00:00.000Z'), fetch: cdnFetch() })
  assert.equal(Date.now() - waited >= 1000, true, 'it waited for the holder')
  assert.deepEqual(after.apps[0].canvas.changed, ['atoms-pill--time'])
  assert.equal(after.apps[0].canvas.written.includes('system/project/components/Pill/preview.html'), true)
  assert.equal(existsSync(lock), false)
  // The holder's lock was set aside by its token, as any stopped run's is.
  assert.equal(existsSync(`${lock}.gone-c2`), true)
})

test('a recapture breaks the design folder lock a stopped run left, and writes', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, design } = await initialisedOnFeature()
  const trees = structuredClone(TREES)
  trees['atoms-pill--time'].children[0].style.backgroundColor = '#ff0000'
  writeFileSync(path.join(app, PILL), `${readFileSync(path.join(app, PILL), 'utf8')}\n// red\n`)
  const lock = sigma.folderLockOf(design)
  mkdirSync(lock, { recursive: true })
  const stopped = `${deadPid()} 00000000 e1`
  writeFileSync(path.join(lock, 'owner'), `${stopped}\n`)
  const report = await sigma.runRecapture({ hub, app: 'mobile', since: 'HEAD', files: [PILL], dryRun: false, capture: redraw(dir, [], trees), now: () => new Date('2026-12-11T09:00:00.000Z'), fetch: cdnFetch(), folderWait: 0 })
  assert.deepEqual(report.apps[0].canvas.changed, ['atoms-pill--time'])
  assert.equal(existsSync(lock), false)
  assert.equal(readFileSync(`${lock}.gone-e1/owner`, 'utf8'), `${stopped}\n`)
})

test('a pixel-only change counts as changed: a texture replaced under the same name, the tree the same, changes the state and its copy, and its artboard is to draw again, with a brief', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, design, was } = await initialisedOnFeature()
  writeFileSync(path.join(app, 'assets', 'noise.png'), testPng(8, 4, () => [200, 20, 30, 255]))
  writeFileSync(path.join(app, HOME), `${readFileSync(path.join(app, HOME), 'utf8')}\n// warmer\n`)
  const report = await recapture(hub, [HOME], redraw(dir, [], TREES))
  const record = JSON.parse(readFileSync(path.join(dir, 'recaptures', 'latest.json'), 'utf8'))
  const font = `font ${FONT} ${sha256('inter v1')}`
  const cdn = `image https://cdn.example.com/a.png ${sha256(CDN_A)}`
  const homeTree = { storyId: 'screens-home--default', platform: 'ios', window: WINDOW, root: TREES['screens-home--default'] }
  const warmer = readFileSync(path.join(app, 'assets', 'noise.png'))
  assert.deepEqual(
    record.states.map((state) => [state.id, state.trees.after, state.changed]),
    [['screens-home--default', treeHash(homeTree, [`asset noise.png ${sha256(warmer)}`, font, cdn]), true]],
  )
  assert.notEqual(record.states[0].trees.before, record.states[0].trees.after)
  const canvas = report.apps[0].canvas
  assert.deepEqual(canvas.changed, ['screens-home--default'])
  const is = bytesUnder(design)
  assert.deepEqual(canvas.written, [...is.keys()].filter((file) => !is.get(file).equals(was.get(file))))
  // The texture's copy is the new bytes; the pill's preview is as init wrote it.
  assert.deepEqual(is.get('system/project/assets/Images/noise.png'), warmer)
  assert.equal(canvas.written.includes('system/project/components/Pill/preview.html'), false)
  // The drawing is of the old texture: the home screen is to draw again, its brief naming the recapture's screenshot.
  assert.deepEqual(canvas.toDraw, ['screens-home--default'])
  assert.equal(canvas.written.includes('screens/project/screens-home--default.dc.html'), true)
  assert.equal(is.get('screens/project/screens-home--default.dc.html').toString('utf8').includes('data-sigma-draw="to draw"'), true)
  const after = path.join(dir, 'images', 'screens-home--default-after.png')
  assert.equal(briefIn(dir, 'screens-home--default').index.screenshot, after)
  // The cleanup deletes the recapture's screenshot too: the list of pictures names it.
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'draw', 'pictures.json'), 'utf8')).pictures.includes(after), true)
})

test('the pictures a recapture takes are its feature’s: in the capture folder while it is checked out, deleted when another feature captures, never in the baseline', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await initialisedOnFeature()
  const trees = structuredClone(TREES)
  trees['atoms-pill--time'].children[0].style.backgroundColor = '#ff0000'
  await recapture(hub, [PILL], redraw(dir, [], trees))
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'pictures.json'), 'utf8')), { version: 2, feature: 'pill-red' })
  assert.deepEqual(readdirSync(path.join(dir, 'images')).sort(), ['atoms-pill--time-after.png', 'screens-home--default-after.png'])
  // Another feature captures: the first one's pictures are deleted.
  git(app, 'checkout', '-qb', 'home-warmer')
  await recapture(hub, [HOME], redraw(dir, [], TREES))
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'pictures.json'), 'utf8')), { version: 2, feature: 'home-warmer' })
  assert.equal(existsSync(path.join(dir, 'features')), false)
  assert.deepEqual(readdirSync(path.join(dir, 'images')), ['screens-home--default-after.png'])
  // Back on the first: only what this recapture takes again, the second's deleted in turn.
  git(app, 'checkout', '-q', 'pill-red')
  await recapture(hub, [PILL], redraw(dir, [], trees))
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'pictures.json'), 'utf8')), { version: 2, feature: 'pill-red' })
  assert.deepEqual(readdirSync(path.join(dir, 'images')).sort(), ['atoms-pill--time-after.png', 'screens-home--default-after.png'])
  assert.equal(existsSync(path.join(dir, 'features')), false)
})
