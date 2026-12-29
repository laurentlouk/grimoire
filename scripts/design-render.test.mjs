// grimoire · tests for `design.mjs render` and `design.mjs pair` (built from src/design/): each artboard
// of a design folder drawn offline, with grimoire's own runtime as support.js, in the reel's Chrome.
//   - scripts/fixtures/design/render-ok: one artboard per syntax feature of the format, each painting a
//     known colour at a known pixel, at its frame's size;
//   - scripts/fixtures/design/render-faults: one artboard per cause a render refuses, each with no PNG.
// It drives Chrome: it runs alone, after the other test files (scripts/run-tests.mjs, SERIAL). Without
// a Chrome (or REEL_CHROME), the tests that draw are skipped.
//   Run:  node scripts/design-render.test.mjs
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'

const CLI = fileURLToPath(new URL('./design.mjs', import.meta.url))
const OK = fileURLToPath(new URL('./fixtures/design/render-ok', import.meta.url))
const FAULTS = fileURLToPath(new URL('./fixtures/design/render-faults', import.meta.url))
const TMP = realpathSync(mkdtempSync(join(tmpdir(), 'grimoire-design-render-test-')))
after(() => rmSync(TMP, { recursive: true, force: true }))
let n = 0
const out = () => join(TMP, `out${n++}`)
const cli = (args, env = process.env) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env, timeout: 180000 })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

const { findChrome } = await import(new URL('../tools/reel/reel.mjs', import.meta.url).href)
let chrome = null
try {
  chrome = findChrome(process.env)
} catch {
  chrome = null
}
const skip = chrome === null ? 'needs a Chrome (or REEL_CHROME)' : false

/** A PNG's width, height and RGBA pixels, decoded with Node's zlib: 8-bit RGB or RGBA, not interlaced. */
function decodePng(buffer) {
  assert.equal(buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'a PNG signature')
  let at = 8
  let width = 0, height = 0, type = 0
  const data = []
  while (at < buffer.length) {
    const length = buffer.readUInt32BE(at)
    const kind = buffer.toString('ascii', at + 4, at + 8)
    const body = buffer.subarray(at + 8, at + 8 + length)
    if (kind === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      assert.equal(body[8], 8, 'eight bits per channel')
      type = body[9]
      assert.equal(body[12], 0, 'not interlaced')
    } else if (kind === 'IDAT') data.push(body)
    at += 12 + length
  }
  const channels = type === 6 ? 4 : type === 2 ? 3 : 0
  assert.ok(channels > 0, `a colour type the test reads (RGB or RGBA), not ${type}`)
  const raw = inflateSync(Buffer.concat(data))
  const stride = width * channels
  const rows = Buffer.alloc(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? rows[y * stride + x - channels] : 0
      const up = y > 0 ? rows[(y - 1) * stride + x] : 0
      const corner = y > 0 && x >= channels ? rows[(y - 1) * stride + x - channels] : 0
      const p = left + up - corner
      const paeth = Math.abs(p - left) <= Math.abs(p - up) && Math.abs(p - left) <= Math.abs(p - corner) ? left : Math.abs(p - up) <= Math.abs(p - corner) ? up : corner
      const add = [0, left, up, (left + up) >> 1, paeth][filter]
      rows[y * stride + x] = (line[x] + add) & 0xff
    }
  }
  const pixel = (x, y) => {
    const i = y * stride + x * channels
    return `#${[rows[i], rows[i + 1], rows[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`
  }
  return { width, height, pixel }
}

/** render.json with the machine's parts named: its folder and Chrome's version. */
const readable = (json, folder) => ({ ...json, folder: json.folder === folder ? '<folder>' : json.folder, chrome: json.chrome === null ? null : /^(Headless)?Chrome\/\d+/.test(json.chrome) ? '<chrome>' : json.chrome })
const drawn = (file, title, w, h, height = h) => ({ file, title, w, h, page: height !== h, png: file.replace(/\.dc\.html$/, '.png'), size: { width: w, height }, cause: null, fallbacks: [] })

test('one artboard per syntax feature: each PNG has its frame’s size, and a known pixel has its colour', { skip, timeout: 240000 }, () => {
  const dir = out()
  const r = cli(['render', OK, dir])
  assert.equal(r.code, 0, r.err)
  const json = JSON.parse(readFileSync(join(dir, 'render.json'), 'utf8'))
  assert.deepEqual(JSON.parse(r.out), json, 'it prints what it writes')
  assert.deepEqual(readable(json, OK), {
    schema: 1,
    folder: '<folder>',
    chrome: '<chrome>',
    artboards: [
      drawn('Holes.dc.html', 'Holes', 120, 80),
      drawn('Attributes.dc.html', 'Attributes', 120, 80),
      drawn('ClassFor.dc.html', 'ClassFor', 120, 80),
      drawn('If.dc.html', 'If', 120, 80),
      drawn('For.dc.html', 'For', 120, 80),
      drawn('Card.dc.html', 'Card', 120, 80),
      drawn('Import.dc.html', 'Import', 120, 80),
      drawn('Logic.dc.html', 'Logic', 120, 80),
      drawn('System.dc.html', 'System', 120, 80),
      drawn('Blob.dc.html', 'Blob', 120, 80),
      drawn('Page.dc.html', 'Page', 200, 100, 300),
    ],
  })
  assert.deepEqual(readdirSync(dir).sort(), [...json.artboards.map((a) => a.png), 'render.json'].sort(), 'a PNG per artboard and render.json, nothing else')
  const png = (file) => decodePng(readFileSync(join(dir, file)))
  const sizes = Object.fromEntries(json.artboards.map((a) => { const p = png(a.png); return [a.file, [p.width, p.height]] }))
  assert.deepEqual(sizes, Object.fromEntries(json.artboards.map((a) => [a.file, [a.size.width, a.size.height]])), 'each PNG is its frame’s size, one pixel per CSS pixel')
  const pixels = {
    'holes: a text hole and a style hole, filled from renderVals': [png('Holes.png').pixel(110, 70), '#ff0000'],
    'attributes: a whole hole takes the raw value, a style object applied': [png('Attributes.png').pixel(60, 40), '#00ff00'],
    'className maps to class, styled by the helmet': [png('ClassFor.png').pixel(110, 70), '#0000ff'],
    'sc-if: the true branch drawn': [png('If.png').pixel(60, 40), '#ff8800'],
    'sc-if: the false branch left out (the true one shows)': [png('If.png').pixel(5, 5), '#ff8800'],
    'sc-if: the literal value "false" reads as false': [png('If.png').pixel(10, 70), '#ff8800'],
    'sc-if: the literal value "0" reads as false': [png('If.png').pixel(30, 70), '#ff8800'],
    'sc-if: an empty value reads as false': [png('If.png').pixel(50, 70), '#ff8800'],
    'sc-if: an empty array reads as false': [png('If.png').pixel(70, 70), '#ff8800'],
    'sc-if: the string "0" from renderVals reads as false': [png('If.png').pixel(90, 70), '#ff8800'],
    'sc-if: a non-empty array reads as true': [png('If.png').pixel(110, 10), '#00ff00'],
    'sc-for: the third item, its width from $index (20 px)': [png('For.png').pixel(15, 50), '#0000ff'],
    'sc-for: the second item, 10 px wide, leaves x = 15 unpainted': [png('For.png').pixel(15, 30), '#000000'],
    'sc-for: the first item, 0 px wide': [png('For.png').pixel(2, 10), '#000000'],
    'a child artboard alone: its prop at its data-props default': [png('Card.png').pixel(60, 40), '#888888'],
    'dc-import: the sibling drawn with the prop its importer passes': [png('Import.png').pixel(60, 40), '#ff00ff'],
    'DCLogic: state at its initial value, the handler bound and never fired, componentDidMount not run': [png('Logic.png').pixel(30, 70), '#ffff00'],
    'DCLogic: a prop at its data-props default': [png('Logic.png').pixel(90, 40), '#00ffff'],
    'x-import: a design system’s component from its bundle, with its prop': [png('System.png').pixel(110, 70), '#008080'],
    'a /_blob/ design.json maps: drawn from its file under assets/': [png('Blob.png').pixel(60, 40), '#804000'],
    'a page: its height at its width, the last block at the bottom': [png('Page.png').pixel(100, 250), '#0000ff'],
    'a page: the first block at the top': [png('Page.png').pixel(100, 10), '#ff0000'],
  }
  assert.deepEqual(Object.fromEntries(Object.entries(pixels).map(([k, [got]]) => [k, got])), Object.fromEntries(Object.entries(pixels).map(([k, [, want]]) => [k, want])))
})

test('each cause a render refuses is named in render.json, and that artboard has no PNG; a stale PNG of it is deleted', { skip, timeout: 240000 }, () => {
  const dir = out()
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'Throws.png'), 'an earlier render')
  const r = cli(['render', FAULTS, dir])
  assert.equal(r.code, 1, 'exit 1: an artboard is not drawn')
  const json = JSON.parse(readFileSync(join(dir, 'render.json'), 'utf8'))
  const failed = (file, title, kind, text) => ({ file, title, w: 120, h: 80, page: false, png: null, size: null, cause: { kind, text }, fallbacks: [] })
  assert.deepEqual(readable(json, FAULTS), {
    schema: 1,
    folder: '<folder>',
    chrome: '<chrome>',
    artboards: [
      drawn('Fine.dc.html', 'Fine', 120, 80),
      failed('Unknown.dc.html', 'Unknown', 'unknown-tag', '<sc-switch> is not a tag of the format: the artboard cannot be drawn offline'),
      failed('Throws.dc.html', 'Throws', 'script-error', 'the artboard: renderVals fails: the copy is not loaded'),
      failed('Font.dc.html', 'Font', 'network-font', 'it fetches a font from the network (https://fonts.googleapis.com/css2?family=Inter&display=swap): put the font in assets/ and name it with @font-face'),
      failed('Blob.dc.html', 'Blob', 'unmapped-blob', 'it names /_blob/not-pulled-7, which design.json does not map to a file under assets/: pull it with design.mjs unpack'),
      failed('Bare.dc.html', 'Bare', 'no-runtime', 'it does not load ./support.js: keep the head line <script src="./support.js"></script> exactly'),
      failed('Missing.dc.html', 'Missing', 'script-error', '<x-import component-from-global-scope="Kit.Gone">: no such component on the page: its system\'s bundle is not linked, or does not define it'),
      failed('Later.dc.html', 'Later', 'script-error', 'it fails after it is drawn: the late update fails'),
    ],
  })
  assert.deepEqual(readdirSync(dir).sort(), ['Fine.png', 'render.json'], 'only the drawn artboard has a PNG: the stale one is gone')
  assert.equal(decodePng(readFileSync(join(dir, 'Fine.png'))).pixel(60, 40), '#00ff00')
})

test('a file read outside the design folder is refused, and so is the network for anything else', { skip, timeout: 240000 }, () => {
  const folder = join(TMP, 'outside.design')
  cpSync(FAULTS, folder, { recursive: true })
  const swap = (file, from, to) => writeFileSync(join(folder, file), readFileSync(join(folder, file), 'utf8').replace(from, to))
  writeFileSync(join(TMP, 'secret.png'), 'not the design’s')
  swap('Fine.dc.html', '<div style="width: 120px; height: 80px; background: #00ff00"></div>', '<img src="../../secret.png" alt="">')
  swap('Bare.dc.html', '<title>No runtime</title>\n', '<title>No runtime</title>\n<script src="./support.js"></script>\n')
  swap('Bare.dc.html', '<div style="width: 120px; height: 80px; background: #00ff00"></div>', '<img src="https://example.invalid/hero.png" alt="">')
  const dir = out()
  const r = cli(['render', folder, dir])
  assert.equal(r.code, 1)
  const json = JSON.parse(readFileSync(join(dir, 'render.json'), 'utf8'))
  const causes = Object.fromEntries(json.artboards.filter((a) => ['Fine.dc.html', 'Bare.dc.html'].includes(a.file)).map((a) => [a.file, [a.png, a.cause.kind, a.cause.text.replace(/\(.*secret\.png\)/, '(<outside>/secret.png)')]]))
  assert.deepEqual(causes, {
    'Fine.dc.html': [null, 'outside', 'it reads a file outside the design folder (<outside>/secret.png)'],
    'Bare.dc.html': [null, 'network', 'it reaches the network (https://example.invalid/hero.png), which an offline render refuses'],
  })
})

test('a link that leads outside the design folder is never followed: the artboard that reads it, or is it, names it', { skip, timeout: 240000 }, () => {
  const folder = join(TMP, `links${n++}.design`)
  cpSync(FAULTS, folder, { recursive: true })
  writeFileSync(join(TMP, 'secret.png'), 'not the design’s')
  writeFileSync(join(TMP, 'elsewhere.dc.html'), readFileSync(join(folder, 'Fine.dc.html')))
  mkdirSync(join(folder, 'assets'), { recursive: true })
  symlinkSync(join(TMP, 'secret.png'), join(folder, 'assets', 'leak.png'))
  writeFileSync(join(folder, 'Fine.dc.html'), readFileSync(join(folder, 'Fine.dc.html'), 'utf8').replace('<div style="width: 120px; height: 80px; background: #00ff00"></div>', '<img src="assets/leak.png" alt="">'))
  rmSync(join(folder, 'Bare.dc.html'))
  symlinkSync(join(TMP, 'elsewhere.dc.html'), join(folder, 'Bare.dc.html'))
  // a link to a file inside the folder is followed: Unknown reads as Throws does
  rmSync(join(folder, 'Unknown.dc.html'))
  symlinkSync('Throws.dc.html', join(folder, 'Unknown.dc.html'))
  // a link that leads nowhere, and one to a folder (which could loop): never copied, and no artboard reads them
  symlinkSync('nowhere.png', join(folder, 'assets', 'gone.png'))
  symlinkSync('.', join(folder, 'assets', 'again'))
  const dir = out()
  const r = cli(['render', folder, dir])
  assert.equal(r.code, 1, r.err)
  const json = JSON.parse(readFileSync(join(dir, 'render.json'), 'utf8'))
  const causes = Object.fromEntries(json.artboards.filter((a) => ['Fine.dc.html', 'Bare.dc.html', 'Unknown.dc.html'].includes(a.file)).map((a) => [a.file, [a.png, a.cause.kind, a.cause.text]]))
  assert.deepEqual(causes, {
    'Fine.dc.html': [null, 'outside', `it reads assets/leak.png, a link that leads outside the design folder (${TMP}/secret.png)`],
    'Unknown.dc.html': [null, 'script-error', 'the artboard: renderVals fails: the copy is not loaded'],
    'Bare.dc.html': [null, 'outside', `it is read through Bare.dc.html, a link that leads outside the design folder (${TMP}/elsewhere.dc.html)`],
  })
  assert.deepEqual(json.artboards.find((a) => a.file === 'Missing.dc.html').cause.kind, 'script-error', 'the other artboards are read as ever')
  assert.equal(readFileSync(join(folder, 'Unknown.dc.html'), 'utf8'), readFileSync(join(folder, 'Throws.dc.html'), 'utf8'), 'the design folder is never written through a link')
})

test('an error after the artboard is drawn (a timer that throws) is its cause: no PNG', { skip, timeout: 240000 }, () => {
  // the faults fixture's Later.dc.html throws in a setTimeout once renderVals has returned
  const dir = out()
  const r = cli(['render', FAULTS, dir])
  assert.equal(r.code, 1)
  const later = JSON.parse(readFileSync(join(dir, 'render.json'), 'utf8')).artboards.find((a) => a.file === 'Later.dc.html')
  assert.deepEqual([later.png, later.cause], [null, { kind: 'script-error', text: 'it fails after it is drawn: the late update fails' }])
  assert.equal(existsSync(join(dir, 'Later.png')), false)
})

test('a page taller than 8000 px at its width is not drawn, and says so', { skip, timeout: 240000 }, () => {
  const folder = join(TMP, `tall${n++}.design`)
  cpSync(OK, folder, { recursive: true })
  writeFileSync(join(folder, 'Page.dc.html'), readFileSync(join(folder, 'Page.dc.html'), 'utf8').replace('<div style="height: 200px; background: #ff0000"></div>', '<div style="height: 9000px; background: #ff0000"></div>'))
  const dir = out()
  const r = cli(['render', folder, dir])
  assert.equal(r.code, 1)
  const page = JSON.parse(readFileSync(join(dir, 'render.json'), 'utf8')).artboards.find((a) => a.file === 'Page.dc.html')
  assert.deepEqual([page.png, page.size, page.cause], [null, null, { kind: 'too-tall', text: 'the page is 9100 px tall at its width of 200 px, past the 8000 px a render draws: split it into artboards' }])
  assert.equal(existsSync(join(dir, 'Page.png')), false)
})

test('a render that crashes (a file it cannot copy) exits 2 with one line, and leaves no earlier render.json or PNG behind', (t) => {
  const mkfifo = spawnSync('mkfifo', ['--help'], { encoding: 'utf8' })
  if (mkfifo.error) return t.skip('needs mkfifo')
  const folder = join(TMP, `crash${n++}.design`)
  cpSync(FAULTS, folder, { recursive: true })
  const made = spawnSync('mkfifo', [join(folder, 'pipe')], { encoding: 'utf8' })
  assert.equal(made.status, 0, made.stderr)
  const dir = out()
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'render.json'), JSON.stringify({ schema: 1, artboards: [{ file: 'Fine.dc.html', png: 'Fine.png' }] }))
  writeFileSync(join(dir, 'Fine.png'), 'an earlier render')
  const r = cli(['render', folder, dir], { ...process.env, REEL_CHROME: join(TMP, 'no-such-chrome') })
  assert.equal(r.code, 2, r.err)
  assert.match(r.err, /^design render: .+\n$/, 'one line, no stack')
  assert.doesNotMatch(r.err, /\n\s+at /)
  assert.equal(r.out, '')
  assert.deepEqual(readdirSync(dir), [], 'the earlier render.json and PNG are gone, and nothing half-written is left')
})

test('no Chrome on the machine: every artboard names it, none has a PNG, exit 1', () => {
  const dir = out()
  const r = cli(['render', OK, dir], { ...process.env, REEL_CHROME: join(TMP, 'no-such-chrome') })
  assert.equal(r.code, 1)
  const json = JSON.parse(readFileSync(join(dir, 'render.json'), 'utf8'))
  assert.equal(json.chrome, null)
  assert.deepEqual([...new Set(json.artboards.map((a) => JSON.stringify([a.png, a.cause])))], [JSON.stringify([null, { kind: 'no-chrome', text: `REEL_CHROME names ${join(TMP, 'no-such-chrome')}, which does not exist` }])])
  assert.deepEqual(readdirSync(dir), ['render.json'])
})

test('render: a bad call is a usage error (exit 2); a folder with no canvas.json exits 2 too, since exit 1 only says an artboard is not drawn', () => {
  const usage = cli(['render', OK])
  assert.equal(usage.code, 2)
  assert.match(usage.err, /^design render: render takes 2 paths\nusage: node scripts\/design\.mjs check/)
  const none = cli(['render', TMP, out()])
  assert.deepEqual([none.code, none.err], [2, `design render: ${TMP}: no canvas.json: not a design folder\n`])
})

// ── pair ──

/** A hub whose sigma block has one app, its capture holding the states `stories` name, each picture a file. */
function hubWith(stories, { catalog = null } = {}) {
  const hub = join(TMP, `hub${n++}`)
  const capture = join(hub, 'sigma', 'captures', 'garden')
  mkdirSync(join(capture, 'images'), { recursive: true })
  writeFileSync(join(hub, 'grimoire.config.json'), `${JSON.stringify({ repos: [{ name: 'garden', path: '.' }], sigma: { apps: [{ name: 'garden', repo: '.', kind: 'rn', build: 'sigma/garden.build.json' }] } }, null, 2)}\n`)
  for (const s of stories) if (s.image) writeFileSync(join(capture, 'images', `${s.image.hash}.png`), 'a picture')
  writeFileSync(join(capture, 'manifest.json'), `${JSON.stringify({ version: 1, commit: 'c0ffee', treeHash: 't', dirty: false, platforms: {}, stories })}\n`)
  if (catalog) {
    mkdirSync(join(capture, 'site', 'data'), { recursive: true })
    writeFileSync(join(capture, 'site', 'data', 'catalog.json'), JSON.stringify(catalog))
  }
  return { hub, capture }
}
const story = (id, platform, image, status = 'captured', failure = null) => ({ id, title: id, name: 'Default', level: 'screen', platform, status, durationMs: 1, image, tree: null, failure, clip: null, quarantine: null })

/** A design: a today artboard and a changed one of one state, and a new screen known by its route. */
function design() {
  const folder = join(TMP, `design${n++}.design`)
  cpSync(OK, folder, { recursive: true })
  const side = JSON.parse(readFileSync(join(folder, 'design.json'), 'utf8'))
  side.canvas = { slug: 'canvas-slug-1', version: 'v1', synced: {} }
  side.boards = {
    'Card.dc.html': { role: 'today', state: 'sigma://garden/ios/screens-home--default', route: '/home', source: { artboard: 'sigma/design/garden/screens/project/screens-home--default.dc.html', treeHash: 'h1' } },
    'Holes.dc.html': { role: 'changed', state: 'sigma://garden/ios/screens-home--default', route: '/home' },
    'For.dc.html': { role: 'changed', state: 'sigma://garden/ios/screens-list--default', route: null },
    'Page.dc.html': { role: 'new', state: null, route: '/settings' },
    'If.dc.html': { role: 'new', state: null, route: '/later' },
  }
  writeFileSync(join(folder, 'design.json'), `${JSON.stringify(side, null, 2)}\n`)
  return folder
}

test('pair: each artboard beside its render and the capture of its state; a state the capture lacks is missing, and says why', () => {
  const folder = design()
  const render = out()
  mkdirSync(render, { recursive: true })
  const at = (file, png, cause = null) => ({ file, title: file, w: 120, h: 80, page: false, png, size: png ? { width: 120, height: 80 } : null, cause, fallbacks: [] })
  writeFileSync(join(render, 'render.json'), JSON.stringify({ schema: 1, folder, chrome: null, artboards: [at('Card.dc.html', 'Card.png'), at('Holes.dc.html', 'Holes.png'), at('For.dc.html', null, { kind: 'script-error', text: 'it throws' }), at('Page.dc.html', 'Page.png')] }))
  const home = { hash: 'aa11', width: 1170, height: 2532 }
  const settings = { hash: 'bb22', width: 1170, height: 2532 }
  const { hub, capture } = hubWith([story('screens-home--default', 'ios', home), story('screens-home--default', 'android', null, 'failed', { class: 'timeout', reason: 'it never settled' }), story('screens-settings--default', 'ios', settings)], {
    catalog: { screens: { screens: [{ id: 'app/settings.tsx', route: '/settings', variants: [{ storyId: 'screens-settings--default' }] }] } },
  })
  const r = cli(['pair', folder, '--hub', hub, '--render', render])
  assert.equal(r.code, 0, r.err)
  const none = (missing, at = {}) => ({ app: null, platform: null, state: null, image: null, size: null, missing, ...at })
  assert.deepEqual(JSON.parse(r.out), {
    schema: 1,
    folder,
    canvas: 'canvas-slug-1',
    boards: [
      { file: 'Holes.dc.html', title: 'Holes', role: 'changed', state: 'sigma://garden/ios/screens-home--default', route: '/home', designed: { png: join(render, 'Holes.png'), size: { width: 120, height: 80 }, cause: null }, today: 'Card.dc.html', built: { app: 'garden', platform: 'ios', state: 'screens-home--default', image: join(capture, 'images', 'aa11.png'), size: { width: 1170, height: 2532 }, missing: null } },
      { file: 'If.dc.html', title: 'If', role: 'new', state: null, route: '/later', designed: { png: null, size: null, cause: { kind: 'script-error', text: 'render.json does not name it: render again' } }, today: null, built: none('a new screen: no state of the catalog has its route /later yet: build it, then capture it') },
      { file: 'For.dc.html', title: 'For', role: 'changed', state: 'sigma://garden/ios/screens-list--default', route: null, designed: { png: null, size: null, cause: { kind: 'script-error', text: 'it throws' } }, today: null, built: none('the capture holds no state screens-list--default on ios: it was never captured, or it no longer exists', { app: 'garden', platform: 'ios', state: 'screens-list--default' }) },
      { file: 'Card.dc.html', title: 'Card', role: 'today', state: 'sigma://garden/ios/screens-home--default', route: '/home', designed: { png: join(render, 'Card.png'), size: { width: 120, height: 80 }, cause: null }, today: null, built: null },
      { file: 'Page.dc.html', title: 'Page', role: 'new', state: null, route: '/settings', designed: { png: join(render, 'Page.png'), size: { width: 120, height: 80 }, cause: null }, today: null, built: { app: 'garden', platform: 'ios', state: 'screens-settings--default', image: join(capture, 'images', 'bb22.png'), size: { width: 1170, height: 2532 }, missing: null } },
    ],
    states: [{ app: 'garden', platform: 'ios', ids: ['screens-home--default', 'screens-list--default', 'screens-settings--default'] }],
  })
})

test('pair: with no hub, each built side says how to read the capture; with no render, each designed side says to render first', () => {
  const folder = design()
  const r = cli(['pair', folder])
  assert.equal(r.code, 0, r.err)
  const json = JSON.parse(r.out)
  assert.deepEqual([...new Set(json.boards.filter((b) => b.built).map((b) => b.built.missing))], ['no Sigma hub was given: pair reads the capture with --hub <hub>'])
  assert.deepEqual([...new Set(json.boards.map((b) => JSON.stringify(b.designed)))], [JSON.stringify({ png: null, size: null, cause: { kind: 'no-chrome', text: 'not rendered: run design.mjs render first' } })])
  const failedOnly = hubWith([story('screens-home--default', 'ios', null, 'failed', { class: 'timeout', reason: 'it never settled' })])
  const failed = JSON.parse(cli(['pair', folder, '--hub', failedOnly.hub]).out)
  assert.equal(failed.boards[0].built.missing, 'its capture is failed: it never settled')
  assert.equal(failed.boards[0].built.failed, undefined, 'one that ran out of time may work the next time')
  const crashed = hubWith([story('screens-home--default', 'ios', null, 'failed', { class: 'crash', reason: 'it threw' })])
  assert.equal(JSON.parse(cli(['pair', folder, '--hub', crashed.hub]).out).boards[0].built.failed, true, 'one that crashed is work')
  assert.equal(existsSync(join(folder, 'render.json')), false, 'pair writes nothing')
})

// ── the videos: video in's variant chapter shows its designed screens as stills ──

test("video in: a variant's designed screens, drawn offline, open its chapter as stills, two to a scene", { skip, timeout: 240000 }, () => {
  const root = join(TMP, `proto-root${n++}`)
  const dir = join(root, 'docs', 'prototypes', '2026-12-06-export')
  cpSync(fileURLToPath(new URL('../tools/reel/tests/fixtures/prototypes/2026-12-06-export', import.meta.url)), dir, { recursive: true })
  const folder = join(dir, 'a.design')
  cpSync(OK, folder, { recursive: true })
  const side = JSON.parse(readFileSync(join(folder, 'design.json'), 'utf8'))
  side.boards = { 'Holes.dc.html': { role: 'changed', state: 'sigma://shop/ios/screens-home--default', route: '/home' }, 'Page.dc.html': { role: 'new', state: null, route: '/export' } }
  writeFileSync(join(folder, 'design.json'), JSON.stringify(side))
  const reel = fileURLToPath(new URL('../tools/reel/reel.mjs', import.meta.url))
  const r = spawnSync(process.execPath, [reel, 'facts', 'in', '--prototype', dir], { encoding: 'utf8', env: { ...process.env, CLAUDE_CONFIG_DIR: join(TMP, `claude${n++}`) }, timeout: 180000 })
  assert.equal(r.status, 0, r.stderr)
  const out = join(root, '.grimoire', 'reels', '2026-12-06-export-in')
  const skeleton = JSON.parse(readFileSync(join(out, 'skeleton.json'), 'utf8'))
  const first = skeleton.chapters.find((c) => c.id === 'a').scenes.find((s) => s.kind === 'stills')
  assert.deepEqual([first.id, first.a, first.b, first.ring], ['a-shot-1', { label: 'Holes · designed', image: 'designed-a/Holes.png' }, { label: 'Page · designed', image: 'designed-a/Page.png' }, false])
  assert.equal(decodePng(readFileSync(join(out, 'designed-a', 'Holes.png'))).pixel(110, 70), '#ff0000')
  assert.deepEqual(decodePng(readFileSync(join(out, 'designed-a', 'Page.png'))).height, 300)
})
