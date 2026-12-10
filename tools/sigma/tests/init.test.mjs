// grimoire · tests for `sigma init`: one whole capture of main, written as the app's Design System
// and screens canvas in Claude Design's files, the size report, and the run's pictures deleted.
//   Run:  node tools/sigma/tests/init.test.mjs
// The capture is faked (no device): it writes the trees a React Native capture writes. The files
// are compared byte for byte with fixtures/init-expected, each tree hash computed here on its own.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { FIXTURES, NEEDS_DEPS, SIGMA, sigma, story, testPng } from './support.mjs'
import { appRepo, git, hubOver, versionKeyOf } from './gate-support.mjs'

const EXPECTED = path.join(FIXTURES, 'init-expected')
const AT = '2026-12-10T10:00:00.000Z'
const FONT = 'assets/fonts/Inter-Regular.ttf'

const json = (file, value) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(value)}\n`)
}
/** Every file under `dir`, relative to it, sorted. */
const filesUnder = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name))).sort()
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** Keys sorted at every depth, as a state's tree is hashed. */
const sortedJson = (value) => {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(',')}]`
  if (value !== null && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${sortedJson(value[key])}`).join(',')}}`
  return JSON.stringify(value)
}
/** A state's tree hash: its tree, then a line per bundled image and font it names, with the hash of its bytes. */
const treeHash = (tree, named) => sha256(`${sortedJson(tree)}${named.map((line) => `\n${line}`).join('')}`)

/** The fixture app on main, with an embedded font and a bundled texture. */
function initApp({ font = 'inter v1', noise = [10, 20, 30, 255] } = {}) {
  const app = appRepo()
  writeFileSync(path.join(app, 'app.config.js'), `module.exports = { expo: { plugins: [['expo-font', { fonts: ['./${FONT}'] }]] } }\n`)
  mkdirSync(path.join(app, 'assets', 'fonts'), { recursive: true })
  writeFileSync(path.join(app, FONT), font)
  writeFileSync(path.join(app, 'assets', 'noise.png'), testPng(8, 4, () => noise))
  git(app, 'add', '.')
  git(app, 'commit', '-qm', 'font and texture')
  return app
}

const node = (type, owners, style, extra = {}) => ({ type, testID: null, className: null, style, text: null, owners, box: null, children: [], ...extra })
const WINDOW = { width: 390, height: 844, scale: 3, fontScale: 1 }
const text = (owners, value, box = null) => node('RCTText', owners, { fontFamily: 'Inter', fontSize: 14, color: '#111111' }, { text: value, box })

/** The trees a capture of the fixture app takes: the pill alone, and the home screen with a feed, a native switch and a pill. */
const TREES = {
  'atoms-pill--time': node('RCTView', [], {}, {
    box: { x: 0, y: 0, width: 390, height: 40 },
    children: [node('RCTView', ['Pill'], { flexDirection: 'row', borderRadius: 9999, backgroundColor: '#ffcc00', paddingHorizontal: 8 }, { box: { x: 0, y: 0, width: 60, height: 20 }, children: [text(['Pill', 'Text'], '18:00 14', { x: 8, y: 0, width: 44, height: 20 })] })],
  }),
  'screens-home--default': node('RCTView', ['Home'], { flex: 1, backgroundColor: '#ffffff' }, {
    box: { x: 0, y: 0, width: 390, height: 844 },
    children: [
      node('RCTView', ['Home', 'Feed'], { height: 200 }, {
        asset: { file: 'noise.png', resizeMode: 'repeat' },
        box: { x: 0, y: 0, width: 390, height: 200 },
        children: [node('RCTImageView', ['Home', 'Feed'], { width: 100, height: 100 }, { images: ['https://cdn.example.com/a.png'], box: { x: 0, y: 0, width: 100, height: 100 } })],
      }),
      node('RCTSwitch', ['Home'], { marginTop: 12 }, { box: { x: 0, y: 212, width: 51, height: 31 } }),
      node('RCTView', ['Home', 'Pill'], { flexDirection: 'row', borderRadius: 9999, backgroundColor: '#ffcc00' }, { box: { x: 0, y: 250, width: 60, height: 20 }, children: [text(['Home', 'Pill', 'Text'], 'home 12')] }),
    ],
  }),
}
const TITLES = { 'atoms-pill--time': ['Atoms/Pill', 'Time'], 'atoms-pill--xp': ['Atoms/Pill', 'Experience'], 'screens-home--default': ['Screens/Home', 'Default'] }

/**
 * A whole capture as `sigma capture` writes it on iOS: each of `trees` captured (its image named
 * after it), each of `failed` failed. With `stops`, its first runs exit 1 having written nothing more.
 */
const initCapture = (dir, app, calls, { trees = TREES, titles = TITLES, failed = ['atoms-pill--xp'], stops = 0 } = {}) => async (args) => {
  calls.push(args)
  if (calls.length <= stops) return 1
  const stories = []
  for (const [id, root] of Object.entries(trees)) {
    const [title, name] = titles[id]
    const entry = story(id, title, name, 'ios', { status: 'captured', hash: `${id}-image` })
    stories.push(entry)
    // The capture's journal: one result per state, stamped with the code version it was made from.
    json(path.join(dir, 'results', 'ios', `${id}.json`), { ...entry, versionKey: versionKeyOf(app) })
    json(path.join(dir, entry.tree), { storyId: id, platform: 'ios', window: WINDOW, root })
    mkdirSync(path.join(dir, 'images'), { recursive: true })
    writeFileSync(path.join(dir, 'images', `${id}-image.png`), testPng(4, 4, () => [0, 0, 255, 255]))
  }
  for (const id of failed) stories.push(story(id, titles[id][0], titles[id][1], 'ios', { status: 'failed' }))
  mkdirSync(path.join(dir, 'clips'), { recursive: true })
  writeFileSync(path.join(dir, 'clips', 'moving.mp4'), 'a clip')
  const counts = { captured: Object.keys(trees).length, failed: failed.length, quarantined: 0, rendersNothing: 0, clips: 1, clipFailures: 0 }
  json(path.join(dir, 'manifest.json'), { version: 1, commit: git(app, 'rev-parse', 'HEAD'), treeHash: git(app, 'rev-parse', 'HEAD^{tree}'), dirty: false, platforms: { ios: { device: 'iPhone 18 Pro', seconds: 1, clipSeconds: 0, counts } }, stories })
  return 0
}

/** `sigma init` in process, as `sigma init --hub <hub>` runs it, with the capture faked and the lock in the hub. */
const init = (hub, capture, options = {}) => {
  const logs = []
  const run = sigma.runInit({ hub, app: null, resume: false, dryRun: false, lockWait: 0, lockDir: path.join(hub, '.gate-lock'), pid: process.pid, capture, now: () => new Date(AT), log: (line) => logs.push(line), fetch: cdnFetch(), ...options })
  return run.then((report) => ({ report, logs, text: sigma.formatInitReport(report) }))
}

/** What an artboard's script gives its markup: the JSON `renderVals()` returns, as written. */
const renderValsOf = (html) => /renderVals\(\) \{\nreturn (.*);\n\}/.exec(html)[1]

/** The fixture hub, its capture config naming the asset CDN `cdn.example.com`. */
function initHub(app) {
  const made = hubOver(app)
  const file = path.join(made.hub, 'sigma', 'mobile', 'capture.json')
  const config = JSON.parse(readFileSync(file, 'utf8'))
  json(file, { ...config, channel: { ...config.channel, assetHosts: ['cdn.example.com'] } })
  return made
}

/** The asset CDN's images, by address. */
const CDN_A = testPng(2, 2, () => [0, 128, 255, 255])
const CDN = { 'https://cdn.example.com/a.png': CDN_A }

/**
 * A fake fetch over `images` (an address's bytes, or an Error it throws): each call recorded in
 * `calls`, an address it does not hold answered 404. No test reaches the network.
 */
const cdnFetch = (images = CDN, calls = []) => async (url, init) => {
  calls.push(url)
  assert.equal(init.redirect, 'error')
  const held = images[url]
  if (held instanceof Error) throw held
  return held === undefined ? new Response('not found', { status: 404 }) : new Response(held)
}

const captureArgs = (hub, app) => ['capture', '--hub', hub, '--app', app, '--config', path.join(hub, 'sigma', 'mobile', 'capture.json')]

test('sigma init writes the Design System, the screens canvas and sigma.json byte for byte, prints the size report and deletes the run’s pictures', { skip: NEEDS_DEPS }, async () => {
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
  // The screen's text is markup: none of it is in the script's values.
  const artboard = readFileSync(path.join(design, 'screens/project/screens-home--default.dc.html'), 'utf8')
  assert.equal(artboard.includes('>home 12</div>'), true)
  assert.equal(renderValsOf(artboard).includes('home 12'), false)
  // The copied font and texture are the app's own bytes.
  assert.deepEqual(readFileSync(path.join(design, 'system/project/fonts/Inter-Regular.ttf')), Buffer.from('inter v1'))
  assert.deepEqual(readFileSync(path.join(design, 'system/project/assets/Images/noise.png')), noise)
  // The CDN image is copied once, named by its content, and the artboard draws the canvas's copy.
  const copy = `assets/cdn/${sha256(CDN_A).slice(0, 16)}.png`
  assert.deepEqual(readFileSync(path.join(design, 'system/project', copy)), CDN_A)
  assert.deepEqual(readFileSync(path.join(design, 'screens/project/ds/mobile', copy)), CDN_A)
  assert.equal(artboard.includes(`<img src="ds/mobile/${copy}"`), true)
  assert.equal(artboard.includes('https://cdn.example.com'), false)

  const bytes = expectedFiles.reduce((sum, file) => sum + readFileSync(path.join(design, file)).length, 0)
  assert.equal(report.status, 'done')
  assert.equal(
    text,
    [
      `mobile: wrote ${design} from ${commit.slice(0, 7)} on ios: 8 components, 1 artboard on 1 page`,
      `mobile: size: ${expectedFiles.length} files, ${(bytes / 1024).toFixed(1)} KB (${bytes} bytes) written, against 3 pictures, 178 B (178 bytes), no longer kept: deleted`,
      `mobile: CDN images: 1 file, ${CDN_A.length} B (${CDN_A.length} bytes), copied into system/project/assets/cdn/; 0 not copied, drawn as picture slots`,
      'mobile: note: Feed: size set by code (width 100, height 100)',
      'mobile: note: Feed: size set by code (height 200)',
      '',
    ].join('\n'),
  )
  // The pictures are gone; the trees and the manifest stay, and so does nothing else of the run.
  assert.equal(existsSync(path.join(dir, 'images')), false)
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

/** The fixture's trees, the home screen's image node loading `addresses`. */
const treesShowing = (addresses) => {
  const trees = structuredClone(TREES)
  trees['screens-home--default'].children[0].children[0].images = addresses
  return trees
}
/** An image node loading `address`. */
const cdnImageNode = (address) => node('RCTImageView', [], { width: 50, height: 50 }, { images: [address], box: { x: 0, y: 0, width: 50, height: 50 } })
const SLOT_STYLE = 'position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; background-color: #e6e6e6; color: #555555; font-family: sans-serif; font-size: 12px'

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
  for (const artboard of ['screens-home--default', 'screens-cart--default', 'screens-detail--default']) {
    const html = readFileSync(path.join(design, 'screens/project', `${artboard}.dc.html`), 'utf8')
    assert.equal(html.split(`<img src="ds/mobile/assets/cdn/${name}" alt=""`).length - 1, 1, artboard)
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

test('an image on another host is never fetched nor copied: a picture slot of its box instead, listed under missingImages and in the report', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const elsewhere = 'https://elsewhere.example.org/x.png'
  const lookalike = 'https://cdn.example.com.elsewhere.example.org/y.png'
  const calls = []
  const { report, text } = await init(hub, initCapture(dir, app, [], { trees: treesShowing([elsewhere, lookalike]) }), { fetch: cdnFetch(CDN, calls) })
  assert.equal(report.status, 'done')
  assert.deepEqual(calls, [])
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const html = readFileSync(path.join(design, 'screens/project/screens-home--default.dc.html'), 'utf8')
  assert.equal(html.includes(`<div data-picture-slot style="${SLOT_STYLE}">x.png</div>`), true)
  assert.equal(html.includes(`<div data-picture-slot style="${SLOT_STYLE}">y.png</div>`), true)
  // Neither address is written into the canvas or the system; neither is copied.
  for (const file of filesUnder(design).filter((file) => file !== 'sigma.json')) assert.equal(readFileSync(path.join(design, file), 'latin1').includes('elsewhere'), false, file)
  assert.equal(existsSync(path.join(design, 'system/project/assets/cdn')), false)
  const why = 'not on the asset CDN (cdn.example.com): never fetched'
  const sidecar = JSON.parse(readFileSync(path.join(design, 'sigma.json'), 'utf8'))
  assert.deepEqual(sidecar.missingImages, [
    { address: lookalike, why, states: ['screens-home--default'] },
    { address: elsewhere, why, states: ['screens-home--default'] },
  ])
  const lines = text.split('\n')
  assert.deepEqual(lines.slice(2, 5), [
    'mobile: CDN images: 0 files, 0 B (0 bytes), copied into system/project/assets/cdn/; 2 not copied, drawn as picture slots',
    `mobile: picture slot for ${lookalike}: ${why}`,
    `mobile: picture slot for ${elsewhere}: ${why}`,
  ])
})

test('a CDN image that cannot be fetched, is not found or is past 8 MB is a picture slot, and init still writes the app', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const [down, gone, big] = ['https://cdn.example.com/down.png', 'https://cdn.example.com/gone.png', 'https://cdn.example.com/big.png']
  const huge = Buffer.concat([CDN_A, Buffer.alloc(8 * 1024 * 1024 + 1 - CDN_A.length)])
  const calls = []
  const { report, text } = await init(hub, initCapture(dir, app, [], { trees: treesShowing([down, gone, big]) }), { fetch: cdnFetch({ [down]: new Error('connect ECONNREFUSED'), [big]: huge }, calls) })
  assert.equal(report.status, 'done')
  assert.deepEqual(calls, [big, down, gone])
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const html = readFileSync(path.join(design, 'screens/project/screens-home--default.dc.html'), 'utf8')
  for (const label of ['down.png', 'gone.png', 'big.png']) assert.equal(html.includes(`<div data-picture-slot style="${SLOT_STYLE}">${label}</div>`), true, label)
  assert.equal(html.includes('<img '), false)
  const states = ['screens-home--default']
  assert.deepEqual(JSON.parse(readFileSync(path.join(design, 'sigma.json'), 'utf8')).missingImages, [
    { address: big, why: 'larger than the 8388608 bytes an image may be', states },
    { address: down, why: 'the fetch failed: connect ECONNREFUSED', states },
    { address: gone, why: 'the CDN answered 404', states },
  ])
  assert.deepEqual(text.split('\n').slice(2, 6), [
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
  const lines = text.split('\n')
  assert.equal(lines[2], 'mobile: CDN images: 0 files, 0 B (0 bytes), copied into system/project/assets/cdn/; 0 not copied, drawn as picture slots')
  assert.deepEqual(lines.slice(3), ['mobile: past the page cap, app/shop/items merged into app/shop', 'mobile: past the file cap, the page app/settings drawn on one artboard', ''])
})

test('a native-only host is a labelled placeholder of its measured size, placed as its style places it; one never measured is drawn at a default size and noted', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir } = initHub(app)
  const trees = {
    'screens-home--default': node('RCTView', ['Home'], {}, {
      box: { x: 0, y: 0, width: 390, height: 844 },
      children: [node('AIRMap', ['Home'], { position: 'absolute', top: 10, left: 20, width: 999 }, { box: { x: 20, y: 10, width: 300, height: 150 } }), node('RNCPicker', ['Home'], { alignSelf: 'center' })],
    }),
  }
  const { report } = await init(hub, initCapture(dir, app, [], { trees, titles: TITLES, failed: [] }))
  const html = readFileSync(path.join(hub, 'sigma', 'design', 'mobile', 'screens', 'project', 'screens-home--default.dc.html'), 'utf8')
  const placeholders = html.split('\n').filter((line) => line.includes('data-native'))
  assert.deepEqual(placeholders, [
    '    <div data-native="AIRMap" style="display: flex; align-items: center; justify-content: center; position: absolute; flex-shrink: 0; top: 10px; left: 20px; box-sizing: border-box; width: 300px; height: 150px; overflow: hidden; border: 1px dashed #8a8a8a; background-color: #f2f2f2; color: #555555; font-family: system-ui, sans-serif; font-size: 11px">Map · native</div>',
    '    <div data-native="RNCPicker" style="display: flex; align-items: center; justify-content: center; position: relative; flex-shrink: 0; align-self: center; box-sizing: border-box; width: 44px; height: 44px; overflow: hidden; border: 1px dashed #8a8a8a; background-color: #f2f2f2; color: #555555; font-family: system-ui, sans-serif; font-size: 11px">Picker · native</div>',
  ])
  assert.deepEqual(report.apps[0].canvas.notes, ['RNCPicker: not measured, drawn at 44 × 44'])
})

test('--dry-run prints the plan and writes, captures and locks nothing; an app not on main’s clean code is skipped with why', () => {
  const app = appRepo()
  const { hub } = initHub(app)
  const run = (...args) => spawnSync(process.execPath, [SIGMA, 'init', '--hub', hub, ...args], { encoding: 'utf8', env: { ...process.env, SIGMA_GATE_LOCK_DIR: path.join(hub, '.gate-lock') } })
  const dry = run('--dry-run')
  assert.deepEqual([dry.status, dry.stderr, dry.stdout], [0, '', "mobile: would capture it whole, then write sigma/design/mobile/: system/, screens/ and sigma.json; then delete the capture's pictures\n"])
  assert.deepEqual(readdirSync(hub).sort(), ['grimoire.config.json', 'sigma'])
  assert.deepEqual(readdirSync(path.join(hub, 'sigma')), ['mobile'])
  writeFileSync(path.join(app, 'app', 'home.tsx'), '// changed\n', { flag: 'a' })
  const dirty = run('--dry-run', '--resume')
  assert.deepEqual([dirty.status, dirty.stdout], [1, "mobile: skipped: its repo has uncommitted changes: the design files are main's committed code, so commit them or set them aside first\n"])
  git(app, 'checkout', '-q', '-b', 'feature')
  const branch = run('--dry-run')
  assert.deepEqual([branch.status, branch.stdout], [1, 'mobile: skipped: its repo is on feature, not main: check out main, then run sigma init\n'])
  const bad = run('--dry-run', '--lock-wait')
  assert.deepEqual([bad.status, bad.stderr], [2, 'usage: sigma init --hub <dir> [--app <name>] [--resume] [--dry-run] [--lock-wait <seconds>]\n'])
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
  assert.equal(existsSync(path.join(dir, 'images')), false)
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

test('text and nested components are markup inside each x-import: text escaped as written, a component in a component a nested x-import, only text the template would read as a hole in the script', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir } = initHub(app)
  const plain = (owners, value) => node('RCTText', owners, {}, { text: value })
  const trees = {
    'screens-home--default': node('RCTView', ['Home'], {}, {
      box: { x: 0, y: 0, width: 390, height: 844 },
      children: [
        node('RCTView', ['Home', 'ToggleTabs'], { flexDirection: 'row' }, {
          children: [plain(['Home', 'ToggleTabs'], 'Tabs:'), node('RCTView', ['Home', 'ToggleTabs', 'Pill'], { borderRadius: 9999 }, { children: [plain(['Home', 'ToggleTabs', 'Pill', 'Text'], 'First')] })],
        }),
        plain(['Home'], 'a < b & "c" </script>'),
        plain(['Home'], '{{ name }} </script>'),
      ],
    }),
  }
  await init(hub, initCapture(dir, app, [], { trees, failed: [] }))
  const html = readFileSync(path.join(hub, 'sigma', 'design', 'mobile', 'screens', 'project', 'screens-home--default.dc.html'), 'utf8')
  const body = html.slice(html.indexOf('</helmet>\n') + '</helmet>\n'.length, html.indexOf('\n</x-dc>'))
  assert.equal(
    body,
    [
      '<div style="width: 390px; height: 844px; position: relative; overflow: hidden; display: flex; flex-direction: column; box-sizing: border-box; flex-shrink: 0; background-color: #ffffff; color: #000000; font-family: system-ui, sans-serif">',
      '  <div style="display: flex; flex-direction: column; position: relative; box-sizing: border-box; flex-shrink: 0">',
      '    <div style="display: flex; flex-direction: column; box-sizing: border-box; position: relative; flex-shrink: 0">',
      '      <x-import component-from-global-scope="Mobile.ToggleTabs" frame="{{ f1 }}">',
      '        <div style="position: relative; box-sizing: border-box; flex-shrink: 0; white-space: pre-wrap">Tabs:</div>',
      '        <div style="display: flex; flex-direction: column; box-sizing: border-box; position: relative; flex-shrink: 0">',
      '          <x-import component-from-global-scope="Mobile.Pill" frame="{{ f2 }}">',
      '            <div style="display: flex; flex-direction: column; box-sizing: border-box; position: relative; flex-shrink: 0">',
      '              <x-import component-from-global-scope="Mobile.Text" frame="{{ f3 }}">',
      '                <div style="box-sizing: border-box; white-space: pre-wrap">First</div>',
      '              </x-import>',
      '            </div>',
      '          </x-import>',
      '        </div>',
      '      </x-import>',
      '    </div>',
      '    <div style="position: relative; box-sizing: border-box; flex-shrink: 0; white-space: pre-wrap">a &lt; b &amp; &quot;c&quot; &lt;/script&gt;</div>',
      '    <div style="position: relative; box-sizing: border-box; flex-shrink: 0; white-space: pre-wrap">{{ t4 }}</div>',
      '  </div>',
      '</div>',
    ].join('\n'),
  )
  // The script holds the components' own boxes (styles and places) and the one text with `{{`, its `<` escaped.
  assert.equal(
    renderValsOf(html),
    '{"f1":[{"s":{"display":"flex","flexDirection":"row","boxSizing":"border-box","position":"relative","flexGrow":"1"},"c":[2]}],' +
      '"f2":[{"s":{"display":"flex","flexDirection":"column","boxSizing":"border-box","borderRadius":"9999px","position":"relative","flexGrow":"1"},"c":[1]}],' +
      '"f3":[1],"t4":"{{ name }} \\u003c/script>"}',
  )
  // No text closes a script early: the page's three scripts are the only ones closed.
  assert.equal(html.split('</script>').length - 1, 3)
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
  // With no frame, a component draws its first story's boxes: the Pill's yellow box around its content.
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

/** Every file under `dir`, with its bytes. */
const bytesUnder = (dir) => new Map(filesUnder(dir).map((file) => [file, readFileSync(path.join(dir, file))]))

/**
 * A recapture as `sigma capture --only` writes it on the app's current code: each captured state the
 * pattern matches drawn again from `trees` (its picture `<id>-after`), each failed one failed again,
 * journalled under the new code version, and the manifest holding only those, as the journal of
 * that version gives it.
 */
const redraw = (dir, calls, trees) => async (args) => {
  calls.push(args)
  const only = new RegExp(args[args.indexOf('--only') + 1])
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  const redrawn = manifest.stories.filter((entry) => entry.status === 'captured' && only.test(entry.id)).map((entry) => ({ ...entry, image: { hash: `${entry.id}-after`, width: 4, height: 4 } }))
  for (const entry of redrawn) {
    mkdirSync(path.join(dir, 'images'), { recursive: true })
    writeFileSync(path.join(dir, 'images', `${entry.image.hash}.png`), testPng(4, 4, () => [255, 0, 0, 255]))
    json(path.join(dir, 'results', 'ios', `${entry.id}.json`), { ...entry, versionKey: 'v-after' })
    json(path.join(dir, entry.tree), { storyId: entry.id, platform: 'ios', window: WINDOW, root: trees[entry.id] })
  }
  // A state that failed fails again, as it was.
  const failedAgain = manifest.stories.filter((entry) => entry.status === 'failed' && only.test(entry.id))
  for (const entry of failedAgain) json(path.join(dir, 'results', 'ios', `${entry.id}.json`), { ...entry, versionKey: 'v-after' })
  const counts = { captured: redrawn.length, failed: failedAgain.length, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 }
  json(path.join(dir, 'manifest.json'), { ...manifest, platforms: { ios: { ...manifest.platforms.ios, counts } }, stories: [...redrawn, ...failedAgain] })
  return 0
}

/** main initialised and its board built; then a feature branch. */
async function initialisedOnFeature() {
  const app = initApp()
  const { hub, dir } = initHub(app)
  await init(hub, initCapture(dir, app, []))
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
  assert.deepEqual(canvas, { changed: ['atoms-pill--time'], written: differ, removed: [] })
  assert.equal(differ.includes('system/project/components/Pill/preview.html'), true)
  assert.equal(differ.includes('screens/project/screens-home--default.dc.html'), false)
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
  assert.deepEqual(again.apps[0].canvas, { changed: [], written: [], removed: [] })
})

test('a pixel-only change counts as changed: a texture replaced under the same name, the tree the same, changes the state and its copy', { skip: NEEDS_DEPS }, async () => {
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
})

test('the pictures a recapture takes are its feature’s: in the capture folder while it runs, set aside by name when another feature captures, never in the baseline', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await initialisedOnFeature()
  const trees = structuredClone(TREES)
  trees['atoms-pill--time'].children[0].style.backgroundColor = '#ff0000'
  await recapture(hub, [PILL], redraw(dir, [], trees))
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'pictures.json'), 'utf8')), { version: 1, feature: 'pill-red' })
  assert.deepEqual(readdirSync(path.join(dir, 'images')).sort(), ['atoms-pill--time-after.png', 'screens-home--default-after.png'])
  // Another feature captures: the first one's pictures are set aside under its name, for the refresh to delete.
  git(app, 'checkout', '-qb', 'home-warmer')
  await recapture(hub, [HOME], redraw(dir, [], TREES))
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'pictures.json'), 'utf8')), { version: 1, feature: 'home-warmer' })
  assert.deepEqual(readdirSync(path.join(dir, 'features', 'pill-red', 'images')).sort(), ['atoms-pill--time-after.png', 'screens-home--default-after.png'])
  assert.deepEqual(readdirSync(path.join(dir, 'images')), ['screens-home--default-after.png'])
  // Back on the first: its pictures are put back.
  git(app, 'checkout', '-q', 'pill-red')
  await recapture(hub, [PILL], redraw(dir, [], trees))
  assert.deepEqual(readdirSync(path.join(dir, 'features')), ['home-warmer'])
  assert.deepEqual(readdirSync(path.join(dir, 'images')).sort(), ['atoms-pill--time-after.png', 'screens-home--default-after.png'])
})
