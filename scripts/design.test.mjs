// grimoire · tests for scripts/design.mjs (built from src/design/): a Claude Design canvas kept in git.
// check, pack, record, today and unpack, run as the command line, on copies of scripts/fixtures/design/reminders
// and of the hub scripts/fixtures/design/hub, whose app canvas the reminders' today artboard is copied from;
// today also on a hub holding sigma init's own output, tools/sigma/tests/fixtures/init-expected
// (invented content). No network, no browser.
//   Run:  node scripts/design.test.mjs
import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

let PASS = 0, FAIL = 0
const eq = (a, b, m) => { const s = JSON.stringify(a) === JSON.stringify(b); if (s) PASS++; else FAIL++; console.log(`   ${s ? '✓' : '✗ FAIL:'} ${m}${s ? '' : `\n      got:  ${JSON.stringify(a)}\n      want: ${JSON.stringify(b)}`}`) }
const CLI = fileURLToPath(new URL('./design.mjs', import.meta.url))
const FIXTURE = fileURLToPath(new URL('./fixtures/design/reminders', import.meta.url))
const HUB_FIXTURE = fileURLToPath(new URL('./fixtures/design/hub', import.meta.url))
const INIT_EXPECTED = fileURLToPath(new URL('../tools/sigma/tests/fixtures/init-expected', import.meta.url))
const cli = (...args) => { const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr } }
const json = (r) => { try { return JSON.parse(r.out) } catch { return { unparsed: r.out, err: r.err } } }

const TMP = mkdtempSync(join(tmpdir(), 'grimoire-design-'))
let n = 0
/** A fresh copy of the fixture, then `edit(dir)` to break or change it. */
function folder(edit = () => {}) {
  const dir = join(TMP, `d${n++}`, 'reminders.design')
  mkdirSync(join(dir, '..'), { recursive: true })
  cpSync(FIXTURE, dir, { recursive: true })
  edit(dir)
  return dir
}
const read = (dir, f) => readFileSync(join(dir, f), 'utf8')
const write = (dir, f, text) => { mkdirSync(join(dir, f, '..'), { recursive: true }); writeFileSync(join(dir, f), text) }
const editJson = (dir, f, change) => { const v = JSON.parse(read(dir, f)); change(v); write(dir, f, `${JSON.stringify(v, null, 2)}\n`) }
const replace = (dir, f, from, to) => { const t = read(dir, f); if (!t.includes(from)) throw new Error(`${f} has no ${from}`); write(dir, f, t.replace(from, to)) }
/** Every file under dir, its path and bytes, sorted: what "byte for byte" compares. */
function snapshot(dir) {
  const out = {}
  const walk = (d) => { for (const e of readdirSync(d).sort()) { const p = join(d, e); if (statSync(p).isDirectory()) walk(p); else out[relative(dir, p)] = readFileSync(p).toString('base64') } }
  walk(dir)
  return out
}
const lineOf = (text, needle) => text.slice(0, text.indexOf(needle)).split('\n').length

// ── check ──
console.log('check')
{
  const dir = folder()
  const r = cli('check', dir, '--json')
  eq([r.code, json(r)], [0, { folder: dir, faults: [], warnings: [] }], 'the fixture passes: index, artboards, sidecar, assets, no secret')
  const plain = cli('check', dir)
  eq([plain.code, plain.out], [0, `design check ${dir}: ok\n`], 'the plain form says ok')
}
{
  const cases = [
    ['no canvas.json', (d) => rmSync(join(d, 'canvas.json')), ['canvas.json: missing']],
    ['canvas.json not JSON', (d) => write(d, 'canvas.json', '{ "v": 3,'), ['canvas.json: not JSON']],
    ['no v', (d) => editJson(d, 'canvas.json', (c) => { delete c.v }), ['canvas.json: v must be a whole number from 1']],
    ['a frame too small', (d) => editJson(d, 'canvas.json', (c) => { c.boards['Main.dc.html'].w = 20 }), ['canvas.json: boards["Main.dc.html"]: w and h must be numbers from 40 to 8000']],
    ['order and boards disagree', (d) => editJson(d, 'canvas.json', (c) => { c.order = ['Main.dc.html', 'Gone.dc.html'] }), ['canvas.json: order and boards must list the same artboards: only in boards: Today.dc.html; only in order: Gone.dc.html']],
    ['a page not listed', (d) => editJson(d, 'canvas.json', (c) => { c.boards['Main.dc.html'].page = 'later' }), ['canvas.json: boards["Main.dc.html"]: page "later" is not in pages']],
    ['a launch page not listed', (d) => editJson(d, 'canvas.json', (c) => { c.launch = { view: 'canvas', page: 'later' } }), ['canvas.json: launch.page "later" is not in pages']],
    ['a launch page on a focused view', (d) => editJson(d, 'canvas.json', (c) => { c.launch = { view: 'focused', file: 'Main.dc.html', page: 'later' } }), ['canvas.json: launch.page goes with { "view": "canvas" } only: a focused launch opens its file']],
    ['a launch view unknown', (d) => editJson(d, 'canvas.json', (c) => { c.launch = { view: 'grid' } }), ['canvas.json: launch must be { "view": "canvas" }, { "view": "canvas", "page": <a page id> } or { "view": "focused", "file": <an artboard> }']],
    ['a path with a space', (d) => editJson(d, 'canvas.json', (c) => { c.boards['My Board.dc.html'] = { x: 0, y: 900, w: 390, h: 844 }; c.order.push('My Board.dc.html') }), [
      'canvas.json: boards["My Board.dc.html"]: not an artboard path: it ends .dc.html, and each folder and the name start with a letter, a digit or _, then only those, "." and "-"',
    ]],
    ['a listed artboard missing', (d) => rmSync(join(d, 'Main.dc.html')), ['Main.dc.html: listed in canvas.json and missing']],
    ['an artboard not listed', (d) => write(d, 'flows/Extra.dc.html', '<x-dc></x-dc>\n'), ['flows/Extra.dc.html: not listed in canvas.json (every .dc.html shows on the canvas)']],
    ['no design.json', (d) => rmSync(join(d, 'design.json')), ['design.json: missing']],
    ['schema 2', (d) => editJson(d, 'design.json', (s) => { s.schema = 2 }), ['design.json: schema must be 1']],
    ['a role unknown', (d) => editJson(d, 'design.json', (s) => { s.boards['Main.dc.html'].role = 'idea' }), ['design.json: boards["Main.dc.html"]: role must be today, new or changed']],
    ['a today with no state', (d) => editJson(d, 'design.json', (s) => { s.boards['Today.dc.html'].state = null }), ['design.json: boards["Today.dc.html"]: a today artboard names the state it shows']],
    ['a today with no source', (d) => editJson(d, 'design.json', (s) => { delete s.boards['Today.dc.html'].source }), ['design.json: boards["Today.dc.html"]: a today artboard is copied from the app canvas: fill it with design.mjs today']],
    ['a source with no tree hash', (d) => editJson(d, 'design.json', (s) => { s.boards['Today.dc.html'].source.treeHash = '' }), ['design.json: boards["Today.dc.html"]: source must be { artboard: <the app canvas\'s .dc.html, from the hub>, treeHash }']],
    ['a source on a changed artboard', (d) => editJson(d, 'design.json', (s) => { s.boards['Main.dc.html'].source = s.boards['Today.dc.html'].source }), ['design.json: boards["Main.dc.html"]: only a today artboard has a source']],
    ['a link into the install missing', (d) => rmSync(join(d, 'ds', 'garden', 'tokens.css')), ['Today.dc.html:7: ds/garden/tokens.css is missing']],
    ['a state malformed', (d) => editJson(d, 'design.json', (s) => { s.boards['Main.dc.html'].state = 'garden/ios/x' }), ['design.json: boards["Main.dc.html"]: state must be sigma://<app>/<platform>/<state> or null']],
    ['a route with no slash', (d) => editJson(d, 'design.json', (s) => { s.boards['Main.dc.html'].route = 'reminders' }), ['design.json: boards["Main.dc.html"]: route must be a path that starts with / or null']],
    ['a board not on the canvas', (d) => editJson(d, 'design.json', (s) => { s.boards['Later.dc.html'] = { role: 'new', state: null, route: '/later' } }), ['design.json: boards["Later.dc.html"]: not an artboard of canvas.json']],
    ['an asset key outside assets/', (d) => editJson(d, 'design.json', (s) => { s.assets['leaf.svg'] = 'b-leaf' }), ['design.json: assets["leaf.svg"]: not a file under assets/']],
    ['a mapped asset missing', (d) => editJson(d, 'design.json', (s) => { s.assets['assets/gone.png'] = 'b-gone' }), ['design.json: assets["assets/gone.png"]: missing']],
    ['a blob id with a slash', (d) => editJson(d, 'design.json', (s) => { s.assets['assets/leaf.svg'] = 'a/b' }), ['design.json: assets["assets/leaf.svg"]: the blob id must be letters, digits, ".", "_" or "-"']],
    ['an asset hash not a sha256', (d) => editJson(d, 'design.json', (s) => { s.assetHashes = { 'assets/leaf.svg': 'x' } }), ['design.json: assetHashes must map a file under assets/ to the sha256 it had when uploaded']],
    ['a canvas record with no synced', (d) => editJson(d, 'design.json', (s) => { s.canvas = { slug: 's', version: 'v1' } }), ['design.json: canvas must be null or { slug, version, synced: { <file>: <sha256> } }']],
  ]
  for (const [what, edit, faults] of cases) {
    const r = cli('check', folder(edit), '--json')
    eq([r.code, json(r).faults], [1, faults], `refused, ${what}`)
  }
}
{
  // references to assets: missing, not written the canonical way, outside the folder, a blob address in git
  const dir = folder((d) => {
    replace(d, 'Main.dc.html', '<h1 ', '<img src="assets/missing.png" alt="">\n<img src="./assets/leaf.svg" alt="">\n<img src="../other/assets/x.png" alt="">\n<img src="/_blob/abc123" alt="">\n<h1 ')
  })
  const text = read(dir, 'Main.dc.html')
  const at = lineOf(text, 'assets/missing.png')
  const r = cli('check', dir, '--json')
  eq([r.code, json(r).faults], [1, [
    `Main.dc.html:${at}: assets/missing.png is missing`,
    `Main.dc.html:${at + 1}: ./assets/leaf.svg: write it assets/leaf.svg, so it maps to its blob and back`,
    `Main.dc.html:${at + 2}: ../other/assets/x.png is outside the design folder`,
    `Main.dc.html:${at + 3}: /_blob/abc123 in git: pull with unpack, which writes it back as a file`,
  ]], 'each bad reference is named with its line')
}
{
  // an artboard in a folder writes its assets ../assets/…; a design system's files are not artboards
  const dir = folder((d) => {
    write(d, 'flows/Snooze.dc.html', '<x-dc>\n<img src="../assets/leaf.svg" alt="">\n</x-dc>\n')
    write(d, 'ds/garden/Card.dc.html', '<x-dc></x-dc>\n')
    editJson(d, 'canvas.json', (c) => { c.boards['flows/Snooze.dc.html'] = { x: 940, y: 0, w: 390, h: 844 }; c.order.push('flows/Snooze.dc.html') })
  })
  const r = cli('check', dir, '--json')
  eq([r.code, json(r).faults], [0, []], 'an artboard in a folder, and ds/, pass')
}
{
  // a credential in the copy: the run records' shapes, built at run time so no token sits in this file
  const fake = ['gh', 'p_'].join('') + 'Zx9'.repeat(12)
  const dir = folder((d) => replace(d, 'Main.dc.html', '>Snooze<', `>Snooze ${fake}<`))
  const r = cli('check', dir, '--json')
  const at = lineOf(read(dir, 'Main.dc.html'), fake)
  eq([r.code, json(r).faults], [1, [`Main.dc.html:${at}: a credential of a known shape: take it out of the copy`]], 'a secret in the copy is refused, by file and line')
  eq(r.out.includes(fake), false, 'the fault never prints the value')
  const pwd = folder((d) => replace(d, 'Main.dc.html', '>Snooze<', '>password: rotate-4-me-now<'))
  eq(json(cli('check', pwd, '--json')).faults.length, 1, 'a name and a value that looks like a credential is refused')
  const prose = folder((d) => replace(d, 'Main.dc.html', '>Snooze<', '>Your token: tap to copy<'))
  eq(json(cli('check', prose, '--json')).faults, [], 'prose that names a token is not a credential')
}
/** A hub that holds the garden app's canvas: a copy of scripts/fixtures/design/hub, then `edit(hub)`. */
function hubCopy(edit = () => {}) {
  const hub = join(TMP, `hub${n++}`)
  cpSync(HUB_FIXTURE, hub, { recursive: true })
  edit(hub)
  return hub
}
const GARDEN_SIGMA = 'sigma/design/garden/sigma.json'
{
  // --hub, with the app canvas: every state is on it, and today's copy is current
  const hub = hubCopy()
  const dir = folder()
  const r = cli('check', dir, '--hub', hub, '--json')
  eq([r.code, json(r)], [0, { folder: dir, faults: [], warnings: [] }], 'a state the app canvas holds, and a today copy at its tree hash, pass')
  const off = folder((d) => editJson(d, 'design.json', (s) => { s.boards['Main.dc.html'].state = 'sigma://garden/android/screens-reminders--default'; s.boards['Today.dc.html'].state = 'sigma://garden/ios/screens-gone--default' }))
  const r2 = cli('check', off, '--hub', hub, '--json')
  eq([r2.code, json(r2)], [0, { folder: off, faults: [], warnings: [
    'design.json: boards["Main.dc.html"]: sigma://garden/android/screens-reminders--default is not captured on android',
    'design.json: boards["Today.dc.html"]: sigma://garden/ios/screens-gone--default is not on the app canvas of garden',
  ] }], 'a state on a platform the canvas is not drawn for, and a state gone, are warnings')
  // the app's code changed and sigma refreshed its canvas: the state's tree hash moved on
  const moved = hubCopy((h) => editJson(h, GARDEN_SIGMA, (s) => { s.states[1].treeHash = createHash('sha256').update('the reminders tree, changed').digest('hex') }))
  const stale = cli('check', dir, '--hub', moved, '--json')
  eq([stale.code, json(stale)], [0, { folder: dir, faults: [], warnings: [
    'design.json: boards["Today.dc.html"]: sigma://garden/ios/screens-reminders--default: today is stale, the state\'s tree changed on the app canvas since the copy: run design.mjs today again',
  ] }], 'a today copy whose state changed on the app canvas is stale, named by its state')
  const plain = cli('check', dir, '--hub', moved)
  eq([plain.code, plain.out], [0, `design check ${dir}: ok, 1 warning\n  ! design.json: boards["Today.dc.html"]: sigma://garden/ios/screens-reminders--default: today is stale, the state's tree changed on the app canvas since the copy: run design.mjs today again\n`], 'the plain form prints it as a warning')
}
{
  // --hub, with no app canvas yet: states are read from the app's Sigma catalog, and a today copy has nothing to compare with
  const hub = join(TMP, 'hub')
  mkdirSync(join(hub, 'sigma', 'captures', 'garden', 'site', 'data'), { recursive: true })
  writeFileSync(join(hub, 'grimoire.config.json'), JSON.stringify({ repos: [{ name: 'garden', path: '.' }], sigma: { apps: [{ name: 'garden', repo: 'garden', kind: 'expo', build: 'sigma/garden.build.json' }] } }))
  writeFileSync(join(hub, 'sigma', 'captures', 'garden', 'site', 'data', 'catalog.json'), JSON.stringify({
    version: 1, components: [{ id: 'button', variants: [{ storyId: 'button--primary', captures: { ios: {}, android: {} } }] }],
    screens: { screens: [{ id: 'app/reminders.tsx', variants: [{ storyId: 'screens-reminders--default', captures: { ios: {} } }] }] },
  }))
  const noCanvas = 'no app canvas for garden at sigma/design/garden/: run sigma init first'
  const dir = folder()
  eq([cli('check', dir, '--hub', hub, '--json').code, json(cli('check', dir, '--hub', hub, '--json'))], [0, { folder: dir, faults: [], warnings: [
    `design.json: boards["Today.dc.html"]: sigma://garden/ios/screens-reminders--default: ${noCanvas}`,
  ] }], 'a state the catalog holds passes; a today copy with no app canvas to compare with is a warning')
  const off = folder((d) => editJson(d, 'design.json', (s) => { s.boards['Main.dc.html'].state = 'sigma://garden/android/screens-reminders--default'; s.boards['Today.dc.html'].state = 'sigma://garden/ios/screens-gone--default' }))
  const r = cli('check', off, '--hub', hub, '--json')
  eq([r.code, json(r)], [0, { folder: off, faults: [], warnings: [
    'design.json: boards["Main.dc.html"]: sigma://garden/android/screens-reminders--default is not captured on android',
    `design.json: boards["Today.dc.html"]: sigma://garden/ios/screens-gone--default: ${noCanvas}`,
    'design.json: boards["Today.dc.html"]: sigma://garden/ios/screens-gone--default is not in the catalog of garden',
  ] }], 'a state on a platform not captured, and a state gone, are warnings')
  const other = folder((d) => editJson(d, 'design.json', (s) => { s.boards['Main.dc.html'].state = 'sigma://orchard/ios/x' }))
  eq(json(cli('check', other, '--hub', hub, '--json')).warnings, [`design.json: boards["Main.dc.html"]: sigma://orchard/ios/x: the hub's sigma block has no app orchard`, `design.json: boards["Today.dc.html"]: sigma://garden/ios/screens-reminders--default: ${noCanvas}`], 'an app the hub does not list is a warning')
}

// ── a nested changes canvas ──
console.log('a nested changes canvas')
{
  // the changes canvas video out writes under changes/: a canvas of its own, checked as one, never packed with the folder
  const PACKED = ['project/Main.dc.html', 'project/Today.dc.html', 'project/canvas.json', 'project/ds/garden/components/bundle.js', 'project/ds/garden/tokens.css', 'project/ds/garden/tokens.json']
  const changes = (d) => {
    write(d, 'changes/canvas.json', JSON.stringify({ v: 3, boards: { 'shop.home.after.dc.html': { x: 0, y: 0, w: 390, h: 844 } }, order: ['shop.home.after.dc.html'] }))
    write(d, 'changes/design.json', JSON.stringify({ schema: 1, spec: null, canvas: null, assets: {}, boards: { 'shop.home.after.dc.html': { role: 'new', state: null, route: null } } }))
    write(d, 'changes/shop.home.after.dc.html', '<!doctype html>\n<x-dc>\n<div>Home</div>\n</x-dc>\n')
  }
  const dir = folder(changes)
  const r = cli('check', dir, '--json')
  eq([r.code, json(r).faults], [0, []], 'a sound changes/ checks clean, with the folder around it')
  const stray = folder((d) => { changes(d); write(d, 'changes/stray.dc.html', '<x-dc><div></div></x-dc>') })
  const s = cli('check', stray, '--json')
  eq([s.code, json(s).faults], [1, ['changes/stray.dc.html: not listed in canvas.json (every .dc.html shows on the canvas)']], 'a fault inside changes/ is named from the outer folder')
  const p = cli('pack', dir, join(TMP, 'out-changes'))
  eq([p.code, json(p).files], [0, PACKED], 'the outer pack leaves changes/ out')
  // a write killed midway leaves its dot folders: neither checked nor packed
  const left = folder((d) => { changes(d); write(d, '.changes.part-4242/stray.dc.html', '<x-dc><div></div></x-dc>'); write(d, '.changes.old-4242/canvas.json', '{') })
  const l = cli('check', left, '--json')
  eq([l.code, json(l).faults], [0, []], 'a leftover temp folder of the changes canvas is not checked')
  const lp = cli('pack', left, join(TMP, 'out-left'))
  eq([lp.code, json(lp).files], [0, PACKED], 'nor packed')
}

// ── pack and record ──
console.log('pack and record')
{
  const dir = folder()
  const out = join(TMP, 'out-a')
  const r = cli('pack', dir, out)
  eq([r.code, json(r)], [0, {
    folder: dir, out,
    files: ['project/Main.dc.html', 'project/Today.dc.html', 'project/canvas.json', 'project/ds/garden/components/bundle.js', 'project/ds/garden/tokens.css', 'project/ds/garden/tokens.json'],
    upload: [{ file: 'assets/leaf.svg', path: join(dir, 'assets/leaf.svg') }],
    ready: false,
  }], 'with no blob yet: the copy, the installed system as files, and every asset to upload')
  eq(['Today.dc.html', 'ds/garden/components/bundle.js', 'ds/garden/tokens.css', 'ds/garden/tokens.json'].map((f) => read(out, `project/${f}`) === read(dir, f)), [true, true, true, true], 'today\'s artboard and the system install go as they are')
  eq(read(out, 'project/Main.dc.html'), read(dir, 'Main.dc.html'), 'an asset with no blob keeps its path in the copy')
  eq(existsSync(join(out, 'project', 'design.json')) || existsSync(join(out, 'project', 'assets')), false, 'design.json and assets/ never go to the canvas as files')

  writeFileSync(join(TMP, 'blobs-a.json'), JSON.stringify({ 'assets/leaf.svg': '/_blob/b-leaf' }))
  const before = read(dir, 'design.json')
  const r2 = cli('pack', dir, out, '--blobs', join(TMP, 'blobs-a.json'))
  eq([r2.code, json(r2).upload, json(r2).ready], [0, [], true], 'with every blob: nothing to upload, ready')
  eq(JSON.parse(read(dir, 'design.json')).assets, { 'assets/leaf.svg': 'b-leaf' }, 'the blob ids are recorded in design.json')
  const sha = (f) => createHash('sha256').update(readFileSync(join(dir, f))).digest('hex')
  eq(JSON.parse(read(dir, 'design.json')).assetHashes, { 'assets/leaf.svg': sha('assets/leaf.svg') }, 'with the sha256 of each file uploaded')
  eq(Object.keys(JSON.parse(read(dir, 'design.json'))), Object.keys(JSON.parse(before)).concat('assetHashes'), 'design.json changes by its assets and their hashes only')
  eq(read(out, 'project/Main.dc.html'), read(dir, 'Main.dc.html').replace('url(assets/leaf.svg)', 'url(/_blob/b-leaf)').replace('src="assets/leaf.svg"', 'src="/_blob/b-leaf"'), 'a css url() and an img src point at its blob')
  eq(read(out, 'project/canvas.json'), read(dir, 'canvas.json'), 'canvas.json goes as it is')

  const bad = folder((d) => replace(d, 'Main.dc.html', '>Snooze<', `>${['sk', 'live'].join('_')}_${'Q7'.repeat(12)}<`))
  const refused = cli('pack', bad, join(TMP, 'out-bad'))
  eq([refused.code, existsSync(join(TMP, 'out-bad'))], [1, false], 'pack refuses a folder check refuses, and writes nothing')
  eq(cli('pack', dir, join(dir, 'out')).code, 2, 'an out folder inside the design folder is a usage error')

  const rec = cli('record', dir, '--slug', 'c0ffee', '--version', 'v1')
  const synced = JSON.parse(read(dir, 'design.json')).canvas
  eq([rec.code, Object.keys(synced), synced.slug, synced.version, Object.keys(synced.synced)], [0, ['slug', 'version', 'synced'], 'c0ffee', 'v1', ['Main.dc.html', 'Today.dc.html', 'canvas.json', 'ds/garden/components/bundle.js', 'ds/garden/tokens.css', 'ds/garden/tokens.json']], 'record writes the canvas, its version and each file\'s hash')
  eq(/^[0-9a-f]{64}$/.test(synced.synced['Main.dc.html']), true, 'a hash is a sha256')
}

// ── unpack ──
console.log('unpack')
/** A folder published once: packed with its blobs, recorded at v1. Returns the folder and the copy. */
function published() {
  const dir = folder()
  const out = join(TMP, `out-${n++}`)
  writeFileSync(join(TMP, 'blobs.json'), JSON.stringify({ 'assets/leaf.svg': 'b-leaf' }))
  if (cli('pack', dir, out, '--blobs', join(TMP, 'blobs.json')).code !== 0) throw new Error('pack failed')
  if (cli('record', dir, '--slug', 'c0ffee', '--version', 'v1').code !== 0) throw new Error('record failed')
  return { dir, out }
}
{
  const { dir, out } = published()
  const before = snapshot(dir)
  const r = cli('unpack', out, dir, '--version', 'v1')
  eq([r.code, json(r)], [0, { folder: dir, version: 'v1', changed: [], added: [], removed: [], downloads: [] }], 'nothing changed on the canvas: nothing written')
  eq(snapshot(dir), before, 'pack then unpack round-trips the folder byte for byte')
  const fromFiles = cli('unpack', join(out, 'project'), dir, '--version', 'v1')
  eq([fromFiles.code, snapshot(dir)], [0, before], 'the canvas files may be given with or without their project/ folder')
}
{
  // the owner moves the button by hand and drops a new picture on the canvas
  const { dir, out } = published()
  const canvasMain = read(out, 'project/Main.dc.html')
    .replace('<button style="min-height: 44px;', '<button style="order: -1; min-height: 44px;')
    .replace('<h1 ', '<img src="/_blob/n-photo7" alt="A fern" style="width: 100%">\n<h1 ')
  write(out, 'project/Main.dc.html', canvasMain)
  const r = cli('unpack', out, dir, '--version', 'v2')
  eq([r.code, json(r)], [0, { folder: dir, version: 'v2', changed: ['Main.dc.html'], added: [], removed: [], downloads: [{ blob: 'n-photo7', url: '/_blob/n-photo7', file: 'assets/n-photo7' }] }], 'a hand edit is a changed file, a new blob a download')
  const main = read(dir, 'Main.dc.html')
  eq([main.includes('<button style="order: -1; min-height: 44px;'), main.includes('src="assets/n-photo7"'), main.includes('url(assets/leaf.svg)')], [true, true, true], 'the edit is in git, the new blob as its file, the known blob as its path')
  const sidecar = JSON.parse(read(dir, 'design.json'))
  eq([sidecar.canvas.version, sidecar.assets['assets/n-photo7']], ['v2', 'n-photo7'], 'design.json records the version and the new blob')
  eq(json(cli('check', dir, '--json')).faults, ['design.json: assets["assets/n-photo7"]: missing', 'Main.dc.html:' + lineOf(main, 'assets/n-photo7') + ': assets/n-photo7 is missing'], 'until the download lands, check names it')
  write(dir, 'assets/n-photo7', 'bytes')
  eq(cli('check', dir).code, 0, 'once downloaded, the folder passes')
}
{
  // --blobs names a new blob's file; an artboard the canvas added, and one it removed
  const { dir, out } = published()
  write(out, 'project/Main.dc.html', read(out, 'project/Main.dc.html').replace('<h1 ', '<img src="/_blob/n-photo7" alt="">\n<h1 '))
  write(out, 'project/Later.dc.html', '<x-dc></x-dc>\n')
  rmSync(join(out, 'project', 'Today.dc.html'))
  editJson(out, 'project/canvas.json', (c) => { delete c.boards['Today.dc.html']; c.boards['Later.dc.html'] = { x: 0, y: 0, w: 390, h: 844 }; c.order = ['Later.dc.html', 'Main.dc.html'] })
  writeFileSync(join(TMP, 'names.json'), JSON.stringify({ '/_blob/n-photo7': 'assets/fern.jpg' }))
  const r = cli('unpack', out, dir, '--blobs', join(TMP, 'names.json'))
  eq([r.code, json(r)], [0, { folder: dir, version: 'v1', changed: ['Main.dc.html', 'canvas.json'], added: ['Later.dc.html'], removed: ['Today.dc.html'], downloads: [{ blob: 'n-photo7', url: '/_blob/n-photo7', file: 'assets/fern.jpg' }] }], 'named blob, added and removed artboards')
  eq([read(dir, 'Main.dc.html').includes('src="assets/fern.jpg"'), existsSync(join(dir, 'Today.dc.html')), Object.keys(JSON.parse(read(dir, 'design.json')).boards)], [true, false, ['Main.dc.html']], 'the name is used; the removed artboard is deleted, its role with it')
  write(dir, 'assets/fern.jpg', 'bytes')
  eq(cli('check', dir).code, 0, 'the folder passes check after the pull')
  replace(dir, 'Main.dc.html', '>Reminders<', '>Watering<')
  const again = cli('unpack', out, dir)
  eq([again.code, json(again).changed, json(again).removed, read(dir, 'Main.dc.html').includes('>Watering<')], [0, [], [], true], 'after it, an edit in git and an unchanged canvas pull cleanly')
}
{
  // the canvas removed a file git changed: both sides touched it
  const { dir, out } = published()
  replace(dir, 'Today.dc.html', '<title>/reminders · Default</title>', '<title>Reminders now</title>')
  rmSync(join(out, 'project', 'Today.dc.html'))
  const r = cli('unpack', out, dir)
  eq([r.code, json(r).both], [3, ['Today.dc.html']], 'a removal over an edit in git is a double change')
}
{
  // the version guard: git and the canvas both changed since v1
  const { dir, out } = published()
  replace(dir, 'Main.dc.html', '>Reminders<', '>Watering<')
  write(out, 'project/Main.dc.html', read(out, 'project/Main.dc.html').replace('>Snooze<', '>Later<'))
  const before = snapshot(dir)
  const r = cli('unpack', out, dir, '--version', 'v2')
  eq([r.code, json(r)], [3, { refused: 'git and the canvas both changed Main.dc.html since v1', both: ['Main.dc.html'], git: ['Main.dc.html'], canvas: ['Main.dc.html'] }], 'a double change is refused')
  eq(r.err, 'design unpack: git and the canvas both changed Main.dc.html since v1. Show the owner both sides, then run unpack again with --theirs to keep the canvas\'s.\n', 'and says how to go on')
  eq(snapshot(dir), before, 'nothing written')
  const theirs = cli('unpack', out, dir, '--version', 'v2', '--theirs')
  eq([theirs.code, json(theirs).changed, read(dir, 'Main.dc.html').includes('>Later<'), read(dir, 'Main.dc.html').includes('>Watering<')], [0, ['Main.dc.html'], true, false], '--theirs takes the canvas\'s')
}
{
  // git alone changed: the canvas did not, so git's edit stays
  const { dir, out } = published()
  replace(dir, 'Main.dc.html', '>Reminders<', '>Watering<')
  const r = cli('unpack', out, dir, '--version', 'v1')
  eq([r.code, json(r).changed, read(dir, 'Main.dc.html').includes('>Watering<')], [0, [], true], 'a change in git alone is kept, never overwritten by the older canvas')
}
{
  // git and the canvas changed different files: each side's change is kept
  const { dir, out } = published()
  replace(dir, 'Main.dc.html', '>Reminders<', '>Watering<')
  editJson(out, 'project/canvas.json', (c) => { c.boards['Main.dc.html'].x = 520 })
  const r = cli('unpack', out, dir, '--version', 'v2')
  eq([r.code, json(r).changed, read(dir, 'Main.dc.html').includes('>Watering<'), JSON.parse(read(dir, 'canvas.json')).boards['Main.dc.html'].x], [0, ['canvas.json'], true, 520], 'a frame moved on the canvas and a word changed in git: both kept')
}
{
  // an asset changed in git after its upload is uploaded again
  const { dir } = published()
  eq(Object.keys(JSON.parse(read(dir, 'design.json')).assetHashes ?? {}), ['assets/leaf.svg'], 'pack --blobs records each uploaded file\'s sha256')
  write(dir, 'assets/leaf.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 20 20 4"/></svg>\n')
  const r = cli('pack', dir, join(TMP, 'out-stale'))
  eq([r.code, json(r).upload, json(r).ready], [0, [{ file: 'assets/leaf.svg', path: join(dir, 'assets/leaf.svg') }], false], 'its bytes changed since the upload: listed to upload again')
  eq(read(join(TMP, 'out-stale'), 'project/Main.dc.html').includes('/_blob/'), false, 'and the copy does not point at the stale blob')
  writeFileSync(join(TMP, 'blobs-new.json'), JSON.stringify({ 'assets/leaf.svg': 'b-leaf2' }))
  const again = cli('pack', dir, join(TMP, 'out-stale'), '--blobs', join(TMP, 'blobs-new.json'))
  eq([json(again).ready, read(join(TMP, 'out-stale'), 'project/Main.dc.html').includes('/_blob/b-leaf2')], [true, true], 'the new upload is used')
}
{
  // pack's guard: the canvas moved past the recorded version, and git changed too
  const { dir } = published()
  replace(dir, 'Main.dc.html', '>Reminders<', '>Watering<')
  const r = cli('pack', dir, join(TMP, 'out-live'), '--live', 'v2')
  eq([r.code, json(r)], [3, { refused: 'the canvas is at v2, design.json records v1, and git changed too', git: ['Main.dc.html'] }], 'pack refuses: pull first')
  eq(cli('pack', dir, join(TMP, 'out-live'), '--live', 'v1').code, 0, 'at the recorded version, it packs')
}
{
  // unpack refuses what it cannot place
  const fresh = folder()
  const out = join(TMP, 'out-fresh')
  cli('pack', fresh, out)
  eq([cli('unpack', out, fresh).code, cli('unpack', out, fresh).err], [1, 'design unpack: design.json records no canvas: publish it, then run record\n'], 'no canvas recorded: refused')
  const { dir, out: o2 } = published()
  rmSync(join(o2, 'project', 'canvas.json'))
  eq(cli('unpack', o2, dir).err, `design unpack: ${o2} holds no canvas.json\n`, 'a folder with no canvas.json is not a canvas')
  const { dir: d3, out: o3 } = published()
  write(o3, 'project/Main.dc.html', read(o3, 'project/Main.dc.html').replace('<h1 ', '<img src="/_blob/../../x" alt="">\n<h1 '))
  eq([cli('unpack', o3, d3).code, cli('unpack', o3, d3).err], [1, 'design unpack: Main.dc.html: /_blob/../../x is not a blob id this can name a file after: name it with --blobs\n'], 'a blob id that would escape assets/ is refused')
  void dir
}

// ── today ──
console.log('today')
const HOME_HASH = createHash('sha256').update('the home tree').digest('hex')
const PILL_HASH = createHash('sha256').update('the pill tree').digest('hex')
/** A hub holding sigma init's own output for the app mobile (tools/sigma/tests/fixtures/init-expected), its placeholders filled. */
function mobileHub() {
  const hub = join(TMP, `mhub${n++}`)
  const app = join(hub, 'sigma', 'design', 'mobile')
  cpSync(INIT_EXPECTED, app, { recursive: true })
  const fill = (d) => {
    for (const e of readdirSync(d)) {
      const p = join(d, e)
      if (statSync(p).isDirectory()) fill(p)
      else if (/\.(json|html|js|css|md)$/.test(e)) writeFileSync(p, readFileSync(p, 'utf8').replaceAll('@COMMIT@', 'c0ffee0').replaceAll('@HOME_HASH@', HOME_HASH).replaceAll('@PILL_HASH@', PILL_HASH))
    }
  }
  fill(app)
  writeFileSync(join(hub, 'grimoire.config.json'), JSON.stringify({ repos: [{ name: 'mobile', path: '.' }], sigma: { apps: [{ name: 'mobile', repo: 'mobile', kind: 'expo', build: 'sigma/mobile.build.json' }] } }))
  return hub
}
const filesOf = (dir) => Object.keys(snapshot(dir)).sort()
/** What the model pass writes in place of a frame sigma init left to draw: real elements, each with its reference, the text live. */
const DRAWN_HOME = [
  '<div data-sigma-state="screens-home--default" data-sigma-ref="sigma://mobile/ios/screens-home--default#Home:RCTView" style="width: 390px; height: 844px; position: relative; background-color: #ffffff">',
  '<div data-sigma-ref="sigma://mobile/ios/screens-home--default#Home:RCTView/Text:RCTText" style="position: absolute; left: 24px; top: 120px; font: 14px/20px Inter, system-ui, sans-serif; color: #111111">home 12</div>',
  '</div>',
].join('')
/** The model pass on the home screen's frame of the app canvas at `src`. */
function drawHome(src) {
  const file = join(src, 'screens-home--default.dc.html')
  const html = readFileSync(file, 'utf8')
  const frame = /<div data-sigma-state="screens-home--default" data-sigma-draw="to draw"[^>]*>[^<]*<\/div>/
  if (!frame.test(html)) throw new Error('the home frame is not to draw')
  writeFileSync(file, html.replace(frame, DRAWN_HOME))
}
{
  // a frame the model pass has not drawn yet: today says so by name, and copies no empty box
  const hub = mobileHub()
  const dir = join(TMP, 'feature', 'too-soon.design')
  const r = cli('today', dir, '--hub', hub, '--app', 'mobile', '--state', 'screens-home--default')
  eq([r.code, r.out, r.err, existsSync(dir)], [1, '', 'design today: screens-home--default is still to draw on the app canvas of mobile: run the model pass on it first (sigma to-draw lists it), then today: nothing written\n', false], 'a frame still to draw: named, nothing written')
}
{
  // a new design of a change to the home screen: today from the app canvas, and the changed artboard to edit
  const hub = mobileHub()
  const src = join(hub, 'sigma', 'design', 'mobile', 'screens', 'project')
  drawHome(src)
  const dir = join(TMP, 'feature', 'home-pill.design')
  const r = cli('today', dir, '--hub', hub, '--app', 'mobile', '--state', 'screens-home--default', '--changed', 'Main.dc.html')
  const state = 'sigma://mobile/ios/screens-home--default'
  const source = { artboard: 'sigma/design/mobile/screens/project/screens-home--default.dc.html', treeHash: HOME_HASH }
  const install = ['ds/mobile/assets/Images/noise.png', 'ds/mobile/assets/cdn/9c5419b6b3ab49e6.png', 'ds/mobile/components/bundle.js', 'ds/mobile/fonts/Inter-Regular.ttf', 'ds/mobile/tokens.css', 'ds/mobile/tokens.json']
  const all = ['Main.dc.html', 'canvas.json', 'design.json', ...install, 'screens-home--default.dc.html']
  eq([r.code, json(r)], [0, { folder: dir, state, today: 'screens-home--default.dc.html', changed: 'Main.dc.html', source, written: all, removed: [] }], 'today: the state, its two copies, the source recorded, every file written')
  eq(filesOf(dir), all, 'the folder holds exactly these: the artboards, the index, the sidecar and the system install, no picture of today')
  const index = JSON.parse(read(dir, 'canvas.json'))
  eq(index, {
    v: 3, createdOnFiles: { v: 1, at: index.createdOnFiles.at }, title: 'home-pill', launch: { view: 'canvas' }, pages: [],
    boards: {
      'screens-home--default.dc.html': { x: 0, y: 0, w: 390, h: 844, title: 'Today · /home · Default' },
      'Main.dc.html': { x: 470, y: 0, w: 390, h: 844, title: 'Changed · /home · Default' },
    },
    order: ['screens-home--default.dc.html', 'Main.dc.html'], notes: {},
    designSystems: [{ title: 'mobile components', namespace: 'mobile', artifact: null, version: null, copiedAt: '2026-12-10T10:00:00.000Z' }],
  }, 'canvas.json: the two boards side by side, the app canvas\'s frame size, and its designSystems record')
  eq(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(index.createdOnFiles.at), true, 'a new index is created now')
  eq(JSON.parse(read(dir, 'design.json')), { schema: 1, spec: null, canvas: null, assets: {}, boards: {
    'screens-home--default.dc.html': { role: 'today', state, route: null, source },
    'Main.dc.html': { role: 'changed', state, route: null },
  } }, 'design.json: today with its source, changed with its state')
  const artboard = read(src, 'screens-home--default.dc.html')
  eq([read(dir, 'screens-home--default.dc.html') === artboard, read(dir, 'Main.dc.html') === artboard], [true, true], 'today and the changed copy are the app canvas\'s artboard, byte for byte')
  eq(install.map((f) => readFileSync(join(dir, f)).equals(readFileSync(join(src, f)))), install.map(() => true), 'the app canvas\'s install of its system, byte for byte')
  eq([artboard.includes('data-sigma-ref="sigma://mobile/ios/screens-home--default#Home:RCTView/Text:RCTText"'), artboard.includes('home 12'), artboard.includes('<x-import'), artboard.includes('data-sigma-draw')], [true, true, false, false], 'today is the model\'s drawing: real elements with their references, its text live, no import, nothing left to draw')
  const checked = cli('check', dir, '--hub', hub, '--json')
  eq([checked.code, json(checked)], [0, { folder: dir, faults: [], warnings: [] }], 'the design passes check: the install\'s links and a frame\'s picture resolve, the state is on the app canvas')

  // the code changed: sigma drew the home screen again, with a new tree hash
  const NEW_HASH = createHash('sha256').update('the home tree, changed').digest('hex')
  editJson(join(hub, 'sigma', 'design', 'mobile'), 'sigma.json', (s) => { s.states.find((x) => x.id === 'screens-home--default').treeHash = NEW_HASH })
  replace(src, 'screens-home--default.dc.html', 'home 12', 'home 13')
  eq(json(cli('check', dir, '--hub', hub, '--json')).warnings, [
    'design.json: boards["screens-home--default.dc.html"]: sigma://mobile/ios/screens-home--default: today is stale, the state\'s tree changed on the app canvas since the copy: run design.mjs today again',
  ], 'check names the state whose today is stale')
  replace(dir, 'Main.dc.html', 'home 12', 'home, soon')
  const again = cli('today', dir, '--hub', hub, '--app', 'mobile', '--state', 'screens-home--default')
  eq([again.code, json(again).written, json(again).removed, json(again).changed], [0, ['design.json', 'screens-home--default.dc.html'], [], null], 'filled again: only the copy and its source change')
  eq([read(dir, 'screens-home--default.dc.html').includes('home 13'), read(dir, 'Main.dc.html').includes('home, soon'), JSON.parse(read(dir, 'design.json')).boards['screens-home--default.dc.html'].source.treeHash], [true, true, NEW_HASH], 'today is current, and the changed artboard keeps the session\'s edit')
  eq(JSON.parse(read(dir, 'canvas.json')).boards['screens-home--default.dc.html'], { x: 0, y: 0, w: 390, h: 844, title: 'Today · /home · Default' }, 'its frame stays where it was')
  eq(json(cli('check', dir, '--hub', hub, '--json')).warnings, [], 'and check is clean again')
}
{
  // no app canvas: today says to run sigma init, and writes nothing
  const hub = join(TMP, 'bare-hub')
  mkdirSync(hub)
  writeFileSync(join(hub, 'grimoire.config.json'), JSON.stringify({ repos: [{ name: 'mobile', path: '.' }], sigma: { apps: [{ name: 'mobile', repo: 'mobile', kind: 'expo', build: 'sigma/mobile.build.json' }] } }))
  const dir = join(TMP, 'never.design')
  const r = cli('today', dir, '--hub', hub, '--app', 'mobile', '--state', 'screens-home--default')
  eq([r.code, r.out, r.err, existsSync(dir)], [1, '', 'design today: no app canvas for mobile at sigma/design/mobile/: run sigma init first\n', false], 'no app canvas: run sigma init, nothing written')
}
{
  // on the fixture design, against the hub its today was copied from
  const hub = hubCopy()
  const dir = folder()
  const before = snapshot(dir)
  const run = (...extra) => cli('today', dir, '--hub', hub, '--app', 'garden', ...extra)
  const same = run('--state', 'screens-reminders--default', '--as', 'Today.dc.html')
  eq([same.code, json(same).written, json(same).removed, snapshot(dir)], [0, [], [], before], 'the fixture\'s today is what today writes: filled again, nothing changes')
  const refusals = [
    [['--state', 'screens-settings--default'], 'the app canvas of garden has no state screens-settings--default: check the id, or run sigma update to bring the canvas to main', 'an unknown state'],
    [['--state', 'screens-reminders--empty'], 'screens-reminders--empty has no artboard on the app canvas of garden: failed on ios (timeout: never settled)', 'a state sigma could not capture'],
    [['--state', 'atoms-button--primary'], 'atoms-button--primary is a component state of garden: today is a screen\'s artboard', 'a component state'],
    [['--state', 'screens-reminders--default', '--as', 'Main.dc.html'], 'Main.dc.html is already an artboard of the design, changed of sigma://garden/ios/screens-reminders--default: name the copy with --as', 'a name the changed artboard has'],
    [['--state', 'screens-reminders--default', '--as', 'Today.dc.html', '--changed', 'Main.dc.html'], 'Main.dc.html is already an artboard of the design: name another, or leave --changed out', 'a changed copy over an artboard'],
  ]
  for (const [extra, message, what] of refusals) {
    const r = run(...extra)
    eq([r.code, r.out, r.err, snapshot(dir)], [1, '', `design today: ${message}\n`, before], `refused, ${what}: says so, writes nothing`)
  }
  const other = folder((d) => editJson(d, 'canvas.json', (c) => { c.designSystems[0].title = 'orchard components' }))
  const otherBefore = snapshot(other)
  const clash = cli('today', other, '--hub', hub, '--app', 'garden', '--state', 'screens-reminders--default', '--as', 'Today.dc.html')
  eq([clash.code, clash.err, snapshot(other)], [1, 'design today: ds/garden/ holds another system, "orchard components": the design cannot install "garden components" there\n', otherBefore], 'refused, another system in the folder')

  // a second today board: placed after the others; an install file the app canvas no longer has is removed
  write(dir, 'ds/garden/old.css', 'body{}\n')
  const second = run('--state', 'screens-reminders--default')
  eq([second.code, json(second).written, json(second).removed], [0, ['canvas.json', 'design.json', 'screens-reminders--default.dc.html'], ['ds/garden/old.css']], 'a new board: its copy, the index and the sidecar; the stale install file removed')
  const index = JSON.parse(read(dir, 'canvas.json'))
  eq([index.boards['screens-reminders--default.dc.html'], index.order, index.designSystems.length], [{ x: 940, y: 0, w: 390, h: 844, title: 'Today · /reminders · Default' }, ['Today.dc.html', 'Main.dc.html', 'screens-reminders--default.dc.html'], 1], 'placed right of the others, one record of the system')
  eq(cli('check', dir, '--hub', hub).code, 0, 'the folder still passes')
}
{
  // the fixture is roast's design of a change: today as real elements, no picture of today
  eq(filesOf(FIXTURE), ['Main.dc.html', 'Today.dc.html', 'assets/leaf.svg', 'canvas.json', 'design.json', 'ds/garden/components/bundle.js', 'ds/garden/tokens.css', 'ds/garden/tokens.json'], 'the fixture holds no raster image, and today\'s artboard is markup')
  eq(cli('check', FIXTURE, '--hub', HUB_FIXTURE).code, 0, 'and it passes check against its hub')
}

// ── usage ──
console.log('usage')
eq(cli().code, 2, 'no command: usage')
eq(cli('draw', 'x').code, 2, 'an unknown command: usage')
eq(cli('render', 'x').code, 2, 'render takes a folder and an out folder')
eq(cli('record', folder()).code, 2, 'record needs --slug and --version')
eq([cli('today', folder(), '--hub', TMP, '--app', 'garden').code, cli('today', folder(), '--hub', TMP, '--app', 'garden').err.split('\n')[0]], [2, 'design today: today needs --hub, --app and --state'], 'today needs --hub, --app and --state')
eq(cli('today', folder(), '--hub', TMP, '--app', 'garden', '--state', 's', '--as', 'flows/Today.dc.html').err.split('\n')[0], 'design today: --as flows/Today.dc.html: an artboard at the design\'s root: a name that ends .dc.html, starts with a letter, a digit or _, then only those, "." and "-"', 'a copy goes at the design\'s root, where its ds/ links resolve')
eq(cli('today', folder(), '--hub', TMP, '--app', 'garden', '--state', 's', '--changed', 'Main.html').code, 2, '--changed names an artboard')

rmSync(TMP, { recursive: true, force: true })
console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
