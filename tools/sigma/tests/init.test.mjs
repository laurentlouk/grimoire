// grimoire · tests for `sigma init`: one whole capture of main, written as the app's Design System
// and screens canvas in Claude Design's files, the size report, and the run's pictures deleted.
//   Run:  node tools/sigma/tests/init.test.mjs
// The capture is faked (no device): it writes the trees a React Native capture writes. The files
// are compared byte for byte with fixtures/init-expected, each tree hash computed here on its own.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { runInNewContext } from 'node:vm'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { FIXTURES, NEEDS_DEPS, SIGMA, sigma, story, testPng } from './support.mjs'
import { appRepo, featureFolderOf, git } from './gate-support.mjs'
import { AT, CDN, CDN_A, FONT, TITLES, TREES, WINDOW, bytesUnder, captureArgs, cdnFetch, filesUnder, init, initApp, initCapture, initHub, node, redraw, DRAWN_HOME, drawHome, renderValsOf, sha256, text, treeHash } from './canvas-support.mjs'

const EXPECTED = path.join(FIXTURES, 'init-expected')

test('sigma init writes the Design System, the screens canvas and sigma.json byte for byte, each screen artboard to draw with its brief, prints the size report and deletes the run’s pictures but the screenshots the briefs name', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const calls = []
  const { report, logs, text } = await init(hub, initCapture(dir, app, calls))
  assert.deepEqual(calls, [captureArgs(hub, app)])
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
  const brief = JSON.parse(readFileSync(path.join(dir, 'draw', 'screens-home--default.brief.json'), 'utf8'))
  const shot = path.join(dir, 'images', 'screens-home--default-image.png')
  assert.deepEqual(brief.files, {
    artboard: path.join(design, 'screens/project/screens-home--default.dc.html'),
    screenshot: shot,
    appRoot: app,
    brief: path.join(dir, 'draw', 'screens-home--default.brief.json'),
    overlay: path.join(dir, 'draw', 'screens-home--default.overlay.png'),
  })
  assert.deepEqual([brief.version, brief.app, brief.platform, brief.state, brief.title, brief.artboard], [1, 'mobile', 'ios', 'screens-home--default', '/home · Default', 'screens/project/screens-home--default.dc.html'])
  assert.deepEqual([brief.frame, brief.leftOut], [{ width: 390, height: 844, scale: 3 }, null])
  assert.deepEqual(brief.system, { base: 'ds/mobile/', tokens: 'ds/mobile/tokens.css', fonts: [{ family: 'Inter', weight: 400, italic: false, file: 'ds/mobile/fonts/Inter-Regular.ttf' }], images: ['ds/mobile/assets/Images/noise.png', `ds/mobile/${copy}`] })
  const flat = (entry) => [entry, ...entry.children.flatMap(flat)]
  const elements = flat(brief.tree)
  assert.deepEqual(
    elements.map((entry) => [entry.ref, entry.source, entry.text]),
    [
      ['sigma://mobile/ios/screens-home--default#Home:RCTView', 'app/home.tsx:4', null],
      ['sigma://mobile/ios/screens-home--default#Home:RCTView/Feed:RCTView', 'components/organisms/feed/feed.tsx:8', null],
      ['sigma://mobile/ios/screens-home--default#Home:RCTView/Feed:RCTView/RCTImageView', 'components/organisms/feed/feed.tsx:8', null],
      ['sigma://mobile/ios/screens-home--default#Home:RCTView/RCTSwitch', 'app/home.tsx:4', null],
      ['sigma://mobile/ios/screens-home--default#Home:RCTView/Pill:RCTView', 'components/atoms/pill/pill.tsx:14', null],
      ['sigma://mobile/ios/screens-home--default#Home:RCTView/Pill:RCTView/Text:RCTText', 'components/atoms/text/text.tsx:8', 'home 12'],
    ],
  )
  assert.deepEqual(elements[1].asset, { name: 'noise.png', resizeMode: 'repeat', file: 'ds/mobile/assets/Images/noise.png' })
  assert.deepEqual(elements[2].images, [{ address: 'https://cdn.example.com/a.png', file: `ds/mobile/${copy}` }])
  assert.deepEqual(elements[2].box, { x: 0, y: 0, width: 100, height: 100 })
  assert.deepEqual(Object.keys(brief.sources), ['app/home.tsx:4', 'components/atoms/pill/pill.tsx:14', 'components/atoms/text/text.tsx:8', 'components/organisms/feed/feed.tsx:8'])
  const pill = readFileSync(path.join(app, 'components/atoms/pill/pill.tsx'), 'utf8').split('\n')
  assert.equal(brief.sources['components/atoms/pill/pill.tsx:14'].split('\n')[0], `14: ${pill[13]}`)

  const bytes = expectedFiles.reduce((sum, file) => sum + readFileSync(path.join(design, file)).length, 0)
  assert.equal(report.status, 'done')
  assert.equal(
    text,
    [
      `mobile: wrote ${design} from ${commit.slice(0, 7)} on ios: 8 components, 1 artboard on 1 page`,
      `mobile: size: ${expectedFiles.length} files, ${(bytes / 1024).toFixed(1)} KB (${bytes} bytes) written, against 3 pictures, 178 B (178 bytes), no longer kept: 2 deleted, 1 kept for the model pass until sigma init --cleanup`,
      `mobile: 1 screen artboard to draw, a brief each in ${path.join(dir, 'draw')}: screens-home--default`,
      `mobile: CDN images: 1 file, ${CDN_A.length} B (${CDN_A.length} bytes), copied into system/project/assets/cdn/; 0 not copied, drawn as picture slots`,
      '',
    ].join('\n'),
  )
  // The pictures are gone but the screenshot the brief names; the trees and the manifest stay.
  assert.deepEqual(readdirSync(path.join(dir, 'images')), ['screens-home--default-image.png'])
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'draw', 'pictures.json'), 'utf8')), { version: 1, pictures: [shot] })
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

/** Each image a brief's tree draws, in tree order. */
const briefImages = (brief) => {
  const flat = (entry) => [entry, ...entry.children.flatMap(flat)]
  return flat(brief.tree).flatMap((entry) => entry.images ?? [])
}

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
    const brief = JSON.parse(readFileSync(path.join(dir, 'draw', `${state}.brief.json`), 'utf8'))
    assert.deepEqual(briefImages(brief).map((image) => image.file), [`ds/mobile/assets/cdn/${name}`], state)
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
  const brief = JSON.parse(readFileSync(path.join(dir, 'draw', 'screens-home--default.brief.json'), 'utf8'))
  assert.deepEqual(briefImages(brief), [
    { address: elsewhere, file: null, why },
    { address: lookalike, file: null, why },
  ])
  // Neither address is written into the canvas or the system; neither is copied.
  for (const file of filesUnder(design).filter((file) => file !== 'sigma.json')) assert.equal(readFileSync(path.join(design, file), 'latin1').includes('elsewhere'), false, file)
  assert.equal(existsSync(path.join(design, 'system/project/assets/cdn')), false)
  const sidecar = JSON.parse(readFileSync(path.join(design, 'sigma.json'), 'utf8'))
  assert.deepEqual(sidecar.missingImages, [
    { address: lookalike, why, states: ['screens-home--default'] },
    { address: elsewhere, why, states: ['screens-home--default'] },
  ])
  const lines = text.split('\n')
  assert.deepEqual(lines.slice(3, 6), [
    'mobile: CDN images: 0 files, 0 B (0 bytes), copied into system/project/assets/cdn/; 2 not copied, drawn as picture slots',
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
  const brief = JSON.parse(readFileSync(path.join(dir, 'draw', 'screens-home--default.brief.json'), 'utf8'))
  assert.deepEqual(briefImages(brief), [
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
    'mobile: CDN images: 0 files, 0 B (0 bytes), copied into system/project/assets/cdn/; 3 not copied, drawn as picture slots',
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
  assert.deepEqual(readdirSync(path.join(dir, 'draw')).filter((file) => file.endsWith('.brief.json')).sort(), ['screens-account--default', 'screens-cart--default', 'screens-detail--default', 'screens-home--default', 'screens-profile--default'].map((id) => `${id}.brief.json`))
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'draw', 'screens-profile--default.brief.json'), 'utf8')).artboard, 'screens/project/sheet-app-settings.dc.html')
  const lines = text.split('\n')
  assert.equal(lines[3], 'mobile: CDN images: 0 files, 0 B (0 bytes), copied into system/project/assets/cdn/; 0 not copied, drawn as picture slots')
  assert.deepEqual(lines.slice(4), ['mobile: past the page cap, app/shop/items merged into app/shop', 'mobile: past the file cap, the page app/settings drawn on one artboard', ''])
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

test('in a component preview, a native-only host is a labelled placeholder of its measured size, placed as its style places it; one never measured is drawn at a default size and noted', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir } = initHub(app)
  const trees = {
    'atoms-pill--time': node('RCTView', [], {}, {
      box: { x: 0, y: 0, width: 390, height: 844 },
      children: [node('RCTView', ['Pill'], {}, { box: { x: 0, y: 0, width: 390, height: 200 }, children: [node('AIRMap', ['Pill'], { position: 'absolute', top: 10, left: 20, width: 999 }, { box: { x: 20, y: 10, width: 300, height: 150 } }), node('RNCPicker', ['Pill'], { alignSelf: 'center' })] })],
    }),
  }
  const { report } = await init(hub, initCapture(dir, app, [], { trees, titles: TITLES, failed: [] }))
  const html = readFileSync(path.join(hub, 'sigma', 'design', 'mobile', 'system', 'project', 'components', 'Pill', 'preview.html'), 'utf8')
  const placeholders = html.split('\n').filter((line) => line.includes('data-native')).map((line) => line.trim())
  assert.deepEqual(placeholders, [
    '<div data-native="AIRMap" data-sigma-ref="sigma://mobile/ios/atoms-pill--time#RCTView/Pill:RCTView/AIRMap" style="display: flex; align-items: center; justify-content: center; position: absolute; flex-shrink: 0; top: 10px; left: 20px; box-sizing: border-box; width: 300px; height: 150px; overflow: hidden; border: 1px dashed #8a8a8a; background-color: #f2f2f2; color: #555555; font-family: system-ui, sans-serif; font-size: 11px">Map · native</div>',
    '<div data-native="RNCPicker" data-sigma-ref="sigma://mobile/ios/atoms-pill--time#RCTView/Pill:RCTView/RNCPicker" style="display: flex; align-items: center; justify-content: center; position: relative; flex-shrink: 0; align-self: center; box-sizing: border-box; width: 44px; height: 44px; overflow: hidden; border: 1px dashed #8a8a8a; background-color: #f2f2f2; color: #555555; font-family: system-ui, sans-serif; font-size: 11px">Picker · native</div>',
  ])
  assert.deepEqual(report.apps[0].canvas.notes, ['RNCPicker: not measured, drawn at 44 × 44'])
})

test('--dry-run prints the plan and writes, captures and locks nothing; an app not on main’s clean code is skipped with why', () => {
  const app = appRepo()
  const { hub } = initHub(app)
  const run = (...args) => spawnSync(process.execPath, [SIGMA, 'init', '--hub', hub, ...args], { encoding: 'utf8', env: { ...process.env, SIGMA_GATE_LOCK_DIR: path.join(hub, '.gate-lock') } })
  const dry = run('--dry-run')
  assert.deepEqual([dry.status, dry.stderr, dry.stdout], [0, '', "mobile: would capture it whole, then write sigma/design/mobile/: system/, screens/ and sigma.json, a brief per screen artboard to draw; then delete the capture's pictures but the screenshots the briefs name\n"])
  assert.deepEqual(readdirSync(hub).sort(), ['grimoire.config.json', 'sigma'])
  assert.deepEqual(readdirSync(path.join(hub, 'sigma')), ['mobile'])
  writeFileSync(path.join(app, 'app', 'home.tsx'), '// changed\n', { flag: 'a' })
  const dirty = run('--dry-run', '--resume')
  assert.deepEqual([dirty.status, dirty.stdout], [1, "mobile: skipped: its repo has uncommitted changes: the design files are main's committed code, so commit them or set them aside first\n"])
  git(app, 'checkout', '-q', '-b', 'feature')
  const branch = run('--dry-run')
  assert.deepEqual([branch.status, branch.stdout], [1, 'mobile: skipped: its repo is on feature, not main: check out main, then run sigma init\n'])
  const bad = run('--dry-run', '--lock-wait')
  const usage = 'usage: sigma init --hub <dir> [--app <name>] [--resume] [--dry-run] [--lock-wait <seconds>]\n       sigma init --hub <dir> [--app <name>] --cleanup\n'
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
  assert.deepEqual(calls, [captureArgs(hub, app), [...captureArgs(hub, app), '--resume']])
  assert.equal(stopped.report.status, 'failed')
  assert.equal(stopped.text, 'mobile: the capture failed (exit 1): nothing written; its pictures are kept for sigma init --resume\n')
  assert.equal(existsSync(path.join(hub, 'sigma', 'design')), false)
  assert.equal(existsSync(path.join(dir, 'images', 'taken.png')), true)
  assert.equal(existsSync(path.join(hub, '.gate-lock')), false)
  const resumed = await init(hub, capture, { resume: true })
  assert.deepEqual(calls.slice(2), [[...captureArgs(hub, app), '--resume']])
  assert.deepEqual(resumed.logs, ['mobile: capturing it whole, resuming the capture of this code that stopped'])
  assert.equal(resumed.report.status, 'done')
  assert.equal(existsSync(path.join(hub, 'sigma', 'design', 'mobile', 'sigma.json')), true)
  // Only the screenshot of the screen to draw is left; the picture of the stopped run is gone.
  assert.deepEqual(readdirSync(path.join(dir, 'images')), ['screens-home--default-image.png'])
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

test('in a component preview, text and nested components are markup inside each x-import: text escaped as written, a component in a component a nested x-import, only text the template would read as a hole in the values', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir } = initHub(app)
  const plain = (owners, value) => node('RCTText', owners, {}, { text: value })
  const id = 'molecules-toggletabs--first-active'
  const trees = {
    [id]: node('RCTView', [], {}, {
      box: { x: 0, y: 0, width: 390, height: 844 },
      children: [
        node('RCTView', ['ToggleTabs'], { flexDirection: 'row' }, {
          children: [
            plain(['ToggleTabs'], 'Tabs:'),
            node('RCTView', ['ToggleTabs', 'Pill'], { borderRadius: 9999 }, { children: [plain(['ToggleTabs', 'Pill', 'Text'], 'First')] }),
            plain(['ToggleTabs'], 'a < b & "c" </script>'),
            plain(['ToggleTabs'], '{{ name }} </script>'),
          ],
        }),
      ],
    }),
  }
  await init(hub, initCapture(dir, app, [], { trees, titles: { [id]: ['Molecules/ToggleTabs', 'First Active'] }, failed: [] }))
  const html = readFileSync(path.join(hub, 'sigma', 'design', 'mobile', 'system', 'project', 'components', 'ToggleTabs', 'preview.html'), 'utf8')
  const body = html.slice(html.indexOf('<template data-variant="First Active">\n') + '<template data-variant="First Active">\n'.length, html.indexOf('\n</template>'))
  // Each element carries the reference of the one it draws: an instance's wrapper and its content alike.
  const ref = (elementPath) => `data-sigma-ref="sigma://mobile/ios/${id}#${elementPath}" `
  assert.equal(
    body,
    [
      `<div ${ref('RCTView/ToggleTabs:RCTView')}style="display: flex; flex-direction: column; box-sizing: border-box; position: relative; flex-shrink: 0">`,
      '  <x-import component-from-global-scope="Mobile.ToggleTabs" frame="{{ f1 }}">',
      `    <div ${ref('RCTView/ToggleTabs:RCTView/RCTText')}style="position: relative; box-sizing: border-box; flex-shrink: 0; white-space: pre-wrap">Tabs:</div>`,
      `    <div ${ref('RCTView/ToggleTabs:RCTView/Pill:RCTView')}style="display: flex; flex-direction: column; box-sizing: border-box; position: relative; flex-shrink: 0">`,
      '      <x-import component-from-global-scope="Mobile.Pill" frame="{{ f2 }}">',
      `        <div ${ref('RCTView/ToggleTabs:RCTView/Pill:RCTView/Text:RCTText')}style="display: flex; flex-direction: column; box-sizing: border-box; position: relative; flex-shrink: 0">`,
      '          <x-import component-from-global-scope="Mobile.Text" frame="{{ f3 }}">',
      // The text an instance starts with: its wrapper carries the reference, it does not again.
      '            <div style="box-sizing: border-box; white-space: pre-wrap">First</div>',
      '          </x-import>',
      '        </div>',
      '      </x-import>',
      '    </div>',
      `    <div ${ref('RCTView/ToggleTabs:RCTView/RCTText[1]')}style="position: relative; box-sizing: border-box; flex-shrink: 0; white-space: pre-wrap">a &lt; b &amp; &quot;c&quot; &lt;/script&gt;</div>`,
      `    <div ${ref('RCTView/ToggleTabs:RCTView/RCTText[2]')}style="position: relative; box-sizing: border-box; flex-shrink: 0; white-space: pre-wrap">{{ t4 }}</div>`,
      '  </x-import>',
      '</div>',
    ].join('\n'),
  )
  // The values hold the components' own boxes (styles and places; an instance's first box has its reference on the wrapper) and the one text with `{{`, its `<` escaped.
  const values = /var VALUES = (.*);\n/.exec(html)[1]
  assert.equal(
    values,
    '[{"f1":[{"s":{"display":"flex","flexDirection":"row","boxSizing":"border-box","position":"relative","flexGrow":"1"},"c":[4]}],' +
      '"f2":[{"s":{"display":"flex","flexDirection":"column","boxSizing":"border-box","borderRadius":"9999px","position":"relative","flexGrow":"1"},"c":[1]}],' +
      '"f3":[1],"t4":"{{ name }} \\u003c/script>"}]',
  )
  // No text closes a script early: the page's one script is the only one closed.
  assert.equal(html.split('</script>').length - 1, 1)
})

test("the bundle draws a component's own boxes from its frame and places the x-import's children in them, in order; children past its places follow", { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  await init(hub, initCapture(dir, app, []))
  const bundle = readFileSync(path.join(hub, 'sigma', 'design', 'mobile', 'system', 'project', 'components', 'bundle.js'), 'utf8')
  // A React of plain objects: what the bundle asks it to draw.
  const Fragment = 'Fragment'
  const toArray = (children) => [children].flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false)
  const React = { Fragment, createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }), Children: { toArray } }
  const window = { React }
  runInNewContext(bundle, { window, document: { currentScript: { src: 'https://example.com/ds/components/bundle.js' } }, URL })
  const el = (name) => ({ type: 'span', props: {}, children: [name] })
  const drawn = window.Mobile.Pill({ frame: [{ s: { padding: '8px' }, a: { src: 'assets/Images/noise.png', size: '8px 4px', repeat: true }, c: [1, { s: { gap: '4px' }, c: [2] }] }], children: ['\n  ', el('one'), '\n  ', el('two'), el('three'), el('added')] })
  // Objects made in the bundle's context: compared as data.
  assert.deepEqual(JSON.parse(JSON.stringify(drawn)), {
    type: Fragment,
    props: {},
    children: [
      {
        type: 'div',
        props: { style: { padding: '8px', backgroundImage: 'url("https://example.com/ds/assets/Images/noise.png")', backgroundSize: '8px 4px', backgroundRepeat: 'repeat', backgroundPosition: '0 0' } },
        children: [el('one'), { type: 'div', props: { style: { gap: '4px' } }, children: [el('two'), el('three')] }],
      },
      el('added'),
    ],
  })
  // With no frame, a component draws its Default story's boxes, else its first's: the Pill's yellow box around its content.
  const fresh = window.Mobile.Pill({ children: [el('label')] })
  assert.deepEqual(fresh.children.map((child) => [child.props.style?.backgroundColor, child.children]), [['#ffcc00', [el('label')]]])
})

test('a half-written design folder a stopped run left beside the app’s is removed before the capture', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const design = path.join(hub, 'sigma', 'design')
  mkdirSync(path.join(design, '.mobile.writing-4242', 'system'), { recursive: true })
  mkdirSync(path.join(design, '.mobile.writing-77'), { recursive: true })
  const { report } = await init(hub, initCapture(dir, app, []))
  assert.equal(report.status, 'done')
  assert.deepEqual(readdirSync(design), ['mobile'])
})

test('a design folder a stopped run moved aside is put back before the capture, even when the capture then fails', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const design = path.join(hub, 'sigma', 'design')
  // Stopped between moving the old folder aside and moving the new one in: no mobile/, its old copy beside.
  mkdirSync(path.join(design, '.mobile.old-4242'), { recursive: true })
  writeFileSync(path.join(design, '.mobile.old-4242', 'sigma.json'), '{"version":1}\n')
  const { report } = await init(hub, initCapture(dir, app, [], { stops: 2 }))
  assert.equal(report.status, 'failed')
  assert.deepEqual(readdirSync(design), ['mobile'])
  assert.equal(readFileSync(path.join(design, 'mobile', 'sigma.json'), 'utf8'), '{"version":1}\n')
})

// ── After init: a recapture rewrites only the states whose tree hash changed (spec D1) ────────────

const PILL = 'components/atoms/pill/pill.tsx'
const HOME = 'app/home.tsx'

/** main initialised and its board built; then a feature branch. */
async function initialisedOnFeature() {
  const app = initApp()
  const { hub, dir } = initHub(app)
  await init(hub, initCapture(dir, app, []))
  // The model pass drew the home screen; its screenshot and brief are gone.
  drawHome(hub)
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
  assert.deepEqual(canvas, { changed: ['atoms-pill--time'], written: differ, removed: [], toDraw: [] })
  assert.equal(differ.includes('system/project/components/Pill/preview.html'), true)
  // The home screen's tree did not change: what the model drew stays, and no brief is written.
  assert.equal(differ.includes('screens/project/screens-home--default.dc.html'), false)
  assert.equal(is.get('screens/project/screens-home--default.dc.html').toString('utf8').includes(DRAWN_HOME), true)
  assert.equal(existsSync(path.join(dir, 'draw')), false)
  // sigma.json changes by the pill's tree hash alone: same commit, same time, same states.
  const sidecar = (bytes) => JSON.parse(bytes.toString('utf8'))
  const expected = sidecar(was.get('sigma.json'))
  expected.states.find((state) => state.id === 'atoms-pill--time').treeHash = pillIs
  assert.deepEqual(sidecar(is.get('sigma.json')), expected)
  // Every file the pill does not reach is untouched: the screens canvas, the other components, the fonts,
  // the textures. (The tokens are read from the trees, so a new red is a new colour token: they change.)
  for (const file of ['screens/project/canvas.json', 'system/project/components/Text/preview.html', 'system/project/components/ToggleTabs/preview.html', 'system/project/fonts/Inter-Regular.ttf', 'system/project/assets/Images/noise.png']) assert.equal(differ.includes(file), false, file)
  assert.equal(differ.includes('system/project/tokens.json'), true)

  // A second recapture that changes no tree writes nothing.
  const again = await recapture(hub, [PILL], redraw(dir, [], trees))
  assert.deepEqual(again.apps[0].canvas, { changed: [], written: [], removed: [], toDraw: [] })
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
  const brief = JSON.parse(readFileSync(path.join(dir, 'draw', 'screens-home--default.brief.json'), 'utf8'))
  assert.equal(brief.files.screenshot, path.join(dir, 'images', 'screens-home--default-after.png'))
})

test('the pictures a recapture takes are its feature’s: in the capture folder while it runs, set aside by name when another feature captures, never in the baseline', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await initialisedOnFeature()
  const trees = structuredClone(TREES)
  trees['atoms-pill--time'].children[0].style.backgroundColor = '#ff0000'
  await recapture(hub, [PILL], redraw(dir, [], trees))
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'pictures.json'), 'utf8')), { version: 2, feature: 'pill-red' })
  assert.deepEqual(readdirSync(path.join(dir, 'images')).sort(), ['atoms-pill--time-after.png', 'screens-home--default-after.png'])
  // Another feature captures: the first one's pictures are set aside under its name, for the refresh to delete.
  git(app, 'checkout', '-qb', 'home-warmer')
  await recapture(hub, [HOME], redraw(dir, [], TREES))
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'pictures.json'), 'utf8')), { version: 2, feature: 'home-warmer' })
  assert.deepEqual(readdirSync(path.join(dir, 'features', featureFolderOf('pill-red'), 'images')).sort(), ['atoms-pill--time-after.png', 'screens-home--default-after.png'])
  assert.deepEqual(readdirSync(path.join(dir, 'images')), ['screens-home--default-after.png'])
  // Back on the first: its pictures are put back.
  git(app, 'checkout', '-q', 'pill-red')
  await recapture(hub, [PILL], redraw(dir, [], trees))
  assert.deepEqual(readdirSync(path.join(dir, 'features')), [featureFolderOf('home-warmer')])
  assert.deepEqual(readdirSync(path.join(dir, 'images')).sort(), ['atoms-pill--time-after.png', 'screens-home--default-after.png'])
})
