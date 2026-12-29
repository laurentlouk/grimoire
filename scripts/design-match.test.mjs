// grimoire · tests for `design.mjs match` (built from src/design/match.ts): is each built screen the
// one that was drawn? No Chrome here: the artboards' pictures are drawn by the test, or kept beside it
// (fixtures/design/match: two screens drawn once by Chrome, compared with a phone's own screenshots of
// the same two, in tools/sigma/tests/fixtures/model-canvas). So it runs in seconds.
//   Run:  node scripts/design-match.test.mjs
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

const CLI = fileURLToPath(new URL('./design.mjs', import.meta.url))
const DRAWN = fileURLToPath(new URL('./fixtures/design/match', import.meta.url))
const PHONE = fileURLToPath(new URL('../tools/sigma/tests/fixtures/model-canvas', import.meta.url))
const TMP = realpathSync(mkdtempSync(join(tmpdir(), 'grimoire-design-match-test-')))
after(() => rmSync(TMP, { recursive: true, force: true }))
let n = 0
const dir = (name) => { const d = join(TMP, `${name}${n++}`); mkdirSync(d, { recursive: true }); return d }
const put = (file, value) => { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)) }
const cli = (...args) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', timeout: 60000 })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

// ── a picture ──
// zlib.crc32 is Node 22's; the suite runs on it (.nvmrc).
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body) >>> 0, body.length + 4)
  return out
}
/** A PNG of `w` × `h`, white, with `boxes` ([x, y, w, h, [r, g, b]]) painted on it, at `scale` pixels per point. */
function png(w, h, boxes, scale = 1, hair = []) {
  const [W, H] = [Math.round(w * scale), Math.round(h * scale)]
  const raw = Buffer.alloc(H * (W * 3 + 1), 255)
  for (let y = 0; y < H; y++) raw[y * (W * 3 + 1)] = 0
  for (const [x, y, bw, bh, rgb] of boxes)
    for (let py = Math.round(y * scale); py < Math.min(H, Math.round((y + bh) * scale)); py++)
      for (let px = Math.round(x * scale); px < Math.min(W, Math.round((x + bw) * scale)); px++) raw.set(rgb, py * (W * 3 + 1) + 1 + px * 3)
  // a hairline: one pixel of the phone, at the foot of its point ([x, y, w, [r, g, b]])
  for (const [x, y, lw, rgb] of hair) for (let px = Math.round(x * scale); px < Math.round((x + lw) * scale); px++) raw.set(rgb, (Math.round((y + 1) * scale) - 1) * (W * 3 + 1) + 1 + px * 3)
  const head = Buffer.alloc(13)
  head.writeUInt32BE(W, 0)
  head.writeUInt32BE(H, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const BLUE = [40, 90, 220]
const GREY = [120, 120, 120]
const SCREEN = [[0, 0, 200, 40, BLUE], [20, 60, 48, 48, GREY], [20, 140, 160, 30, BLUE]]
const PAGE = '<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc></x-dc></body></html>\n'

/** A design folder of `boards` ({ Name: { role, state, route, ignore?, w?, h? } }), with the pictures an earlier render drew. */
function design(boards, pictures = {}) {
  const root = dir('design')
  const folder = join(root, 'topic.design')
  const render = join(root, 'render')
  const names = Object.keys(boards)
  put(join(folder, 'canvas.json'), { v: 3, boards: Object.fromEntries(names.map((name, i) => [`${name}.dc.html`, { x: i * 300, y: 0, w: boards[name].w ?? 200, h: boards[name].h ?? 300, title: name }])), order: names.map((name) => `${name}.dc.html`), pages: [], notes: {} })
  put(join(folder, 'design.json'), { schema: 1, spec: null, canvas: null, assets: {}, boards: Object.fromEntries(names.map((name) => { const { w, h, ...meta } = boards[name]; return [`${name}.dc.html`, { state: null, route: null, ...meta }] })) })
  for (const name of names) put(join(folder, `${name}.dc.html`), PAGE)
  put(join(render, 'render.json'), { schema: 1, folder, chrome: null, artboards: names.map((name) => {
    const picture = pictures[name] === undefined ? png(boards[name].w ?? 200, boards[name].h ?? 300, SCREEN) : pictures[name]
    if (picture !== null) put(join(render, `${name}.png`), picture)
    return { file: `${name}.dc.html`, title: name, w: boards[name].w ?? 200, h: boards[name].h ?? 300, page: false, png: picture === null ? null : `${name}.png`, size: null, cause: picture === null ? { kind: 'script-error', text: 'Total is not defined' } : null, fallbacks: [] }
  }) })
  return { folder, render }
}
/** A hub whose app `shop` was captured: { <state>: { picture, window?, insets?, held? } }. `held`: where its safe area view's one child sits. */
function hub(states, platform = 'ios') {
  const root = dir('hub')
  put(join(root, 'grimoire.config.json'), { repos: [], sigma: { apps: [{ name: 'shop', root: 'apps/shop', kind: 'react-native' }] } })
  const captures = join(root, 'sigma/captures/shop')
  const stories = Object.entries(states).map(([id, { picture, window = { width: 200, height: 300, scale: 3, fontScale: 1 }, insets = null, held = null, failure = 'threw' }], i) => {
    const hash = String(i).repeat(8)
    if (picture) put(join(captures, 'images', `${hash}.png`), picture)
    const box = held ?? { x: 0, y: insets?.top ?? 0, width: window.width, height: window.height - (insets ? insets.top + insets.bottom : 0) }
    put(join(captures, `trees/${platform}/${id}.json`), { storyId: id, platform, window, root: { type: insets || held ? 'RNCSafeAreaView' : 'RCTView', box: { x: 0, y: 0, width: window.width, height: window.height }, style: {}, children: insets || held ? [{ type: 'RCTView', box, style: {}, children: [] }] : [] } })
    return { id, platform, status: picture ? 'captured' : 'failed', failure: picture ? null : { class: failure, reason: 'render-error' }, tree: `trees/${platform}/${id}.json`, image: picture ? { hash, width: 600, height: 900 } : null }
  })
  put(join(captures, 'manifest.json'), { version: 1, commit: 'x', treeHash: 'x', dirty: false, platforms: {}, stories })
  return root
}
const match = (d, ...more) => {
  const out = dir('out')
  const r = cli('match', d.folder, out, '--render', d.render, ...more)
  return { ...r, dir: out, result: existsSync(join(out, 'match.json')) ? JSON.parse(readFileSync(join(out, 'match.json'), 'utf8')) : null }
}
const CART = 'sigma://shop/ios/screens-cart--default'
const cart = (picture, more = {}) => hub({ 'screens-cart--default': { picture, ...more } })

test('a screen built as drawn matches, at any pixels per point', () => {
  const d = design({ Cart: { role: 'changed', state: CART } })
  for (const scale of [1, 2, 3]) {
    const r = match(d, '--hub', cart(png(200, 300, SCREEN, scale), { window: { width: 200, height: 300, scale, fontScale: 1 } }))
    assert.equal(r.code, 0, r.err)
    assert.deepEqual(r.result.boards.map((b) => [b.file, b.verdict, b.regions, b.picture]), [['Cart.dc.html', 'match', [], null]])
  }
})

// Each is something a person sees at once, and a share of the screen would hide.
for (const [what, boxes, where] of [
  ['an icon is missing', [SCREEN[0], SCREEN[2]], { x: 20, y: 60 }],
  ['an icon sits 4 points to the right', [SCREEN[0], [24, 60, 48, 48, GREY], SCREEN[2]], { x: 20, y: 60 }],
  ['a button is 6 points lower', [SCREEN[0], SCREEN[1], [20, 146, 160, 30, BLUE]], { x: 20, y: 140 }],
  ['a colour is another one', [SCREEN[0], SCREEN[1], [20, 140, 160, 30, [40, 90, 180]]], { x: 20, y: 140 }],
  ['something was added', [...SCREEN, [20, 220, 60, 12, GREY]], { x: 20, y: 220 }],
  ['a dot of 5 points was added', [...SCREEN, [20, 220, 5, 5, GREY]], { x: 20, y: 220 }],
  ['a button is 1 point lower', [SCREEN[0], SCREEN[1], [20, 141, 160, 30, BLUE]], { x: 20, y: 140 }],
  ['an icon is 1 point wider', [SCREEN[0], [20, 60, 49, 48, GREY], SCREEN[2]], { x: 68, y: 60 }],
  ['a button’s blue is slightly off', [SCREEN[0], SCREEN[1], [20, 140, 160, 30, [52, 102, 206]]], { x: 20, y: 140 }],
  ['a pale field was added', [...SCREEN, [20, 220, 160, 40, [250, 250, 250]]], { x: 20, y: 220 }],
]) {
  test(`${what}: it differs, there, and a picture shows it`, () => {
    const r = match(design({ Cart: { role: 'changed', state: CART } }), '--hub', cart(png(200, 300, boxes, 3)))
    assert.equal(r.code, 1)
    const [board] = r.result.boards
    assert.equal(board.verdict, 'differs')
    assert.ok(board.regions.some((g) => Math.abs(g.x - where.x) <= 4 && Math.abs(g.y - where.y) <= 4), JSON.stringify(board.regions))
    assert.ok(existsSync(board.picture))
    const size = readFileSync(board.picture)
    assert.deepEqual([size.readUInt32BE(16), size.readUInt32BE(20)], [200 * 3 + 24, 300], 'designed, built and what differs, side by side')
  })
}

test('a page built on another white, or without its cards, is not the one drawn', () => {
  const [page, card] = [[0, 0, 200, 300, [242, 242, 247]], [16, 200, 168, 80, [255, 255, 255]]]
  const drawn = design({ Cart: { role: 'changed', state: CART } }, { Cart: png(200, 300, [page, ...SCREEN, card]) })
  const verdict = (boxes) => match(drawn, '--hub', cart(png(200, 300, boxes, 3))).result.boards[0].verdict
  assert.deepEqual([[page, ...SCREEN, card], [page, ...SCREEN], SCREEN].map(verdict), ['match', 'differs', 'differs'])
})

test('a phone rounds to a third of a point, and Chrome to a whole one: that is no difference', () => {
  const d = design({ Cart: { role: 'changed', state: CART } })
  for (const by of [1 / 3, -1 / 3]) assert.equal(match(d, '--hub', cart(png(200, 300, SCREEN.map(([x, y, w, h, c]) => [x, y && y + by, w, h, c]), 3))).result.boards[0].verdict, 'match', String(by))
})

test('a thin line is the one drawn, though a phone draws it thinner or a third of a point away', () => {
  const [LINE, DEEP] = [[198, 198, 200], [142, 142, 147]]
  const row = (y, rgb) => [0, y, 200, 1, rgb]
  const drawn = design({ Cart: { role: 'changed', state: CART } }, { Cart: png(200, 300, [...SCREEN, row(200, LINE), row(240, DEEP)]) })
  const verdict = (boxes, scale, hair) => match(drawn, '--hub', cart(png(200, 300, [...SCREEN, ...boxes], scale, hair), { window: { width: 200, height: 300, scale, fontScale: 1 } })).result.boards[0].verdict
  for (const scale of [2, 2.625, 3]) assert.equal(verdict([], scale, [[0, 200, 200, LINE], [0, 240, 200, DEEP]]), 'match', `a hairline at ${scale}`)
  for (const by of [1 / 3, -1 / 3]) assert.equal(verdict([row(200 + by, LINE), row(240 + by, DEEP)], 3), 'match', String(by))
  // one that is not there, or in another colour, is still a difference
  assert.equal(verdict([row(200, LINE)], 3), 'differs')
  assert.equal(verdict([], 3, [[0, 200, 200, LINE], [0, 240, 200, BLUE]]), 'differs')
})

test('the engines’ own difference is not one: two screens Chrome drew, and a phone’s screenshots of them', () => {
  const d = design({ SignIn: { role: 'new', route: '/sign-in', w: 390, h: 844 }, Article: { role: 'new', route: '/article', w: 390, h: 844 } }, { SignIn: readFileSync(join(DRAWN, 'SignIn.png')), Article: readFileSync(join(DRAWN, 'Article.png')) })
  const shots = dir('shots')
  put(join(shots, 'SignIn.png'), readFileSync(join(PHONE, 'screenshot.png')))
  put(join(shots, 'Article.png'), readFileSync(join(PHONE, 'article.png')))
  const r = match(d, '--shots', shots, '--insets', '54,34')
  assert.deepEqual(r.result.boards.map((b) => [b.file, b.verdict, b.regions]), [['SignIn.dc.html', 'match', []], ['Article.dc.html', 'match', []]])
  assert.equal(r.code, 0)
  // the same two, each as the other: nothing like it
  put(join(shots, 'SignIn.png'), readFileSync(join(PHONE, 'article.png')))
  assert.equal(match(d, '--shots', shots, '--insets', '54,34').result.boards[0].verdict, 'differs')
})

test('what the device draws is left out: the capture’s own insets, else --insets, else it says so', () => {
  const d = design({ Cart: { role: 'changed', state: CART } })
  const clock = png(200, 300, [...SCREEN, [80, 8, 40, 16, [255, 255, 255]]], 3)
  assert.equal(match(d, '--hub', cart(clock, { insets: { top: 30, bottom: 20 } })).result.boards[0].verdict, 'match')
  const bare = match(d, '--hub', cart(clock))
  assert.equal(bare.result.boards[0].verdict, 'differs')
  assert.match(bare.result.boards[0].why, /--insets/)
  assert.equal(match(d, '--hub', cart(clock), '--insets', '30,20').code, 0)
})

// A safe area view says where its content sits. On a screen whose content is short, or centred, that is
// far from what the device draws: taking it for the device's once hid everything below and around it.
test('content that does not fill the screen hides nothing: the insets are the device’s, as most screens say', () => {
  const tall = { width: 390, height: 844, scale: 1, fontScale: 1 }
  const of = (boxes) => png(390, 844, boxes)
  const list = [[0, 60, 390, 60, BLUE]]
  const full = { picture: of(list), window: tall, insets: { top: 59, bottom: 34 } }
  const at = (id) => `sigma://shop/ios/${id}`
  // a short list, its button at the bottom missing; a card in the middle, with nothing around it
  for (const [what, held, drawn, built] of [
    ['short', { x: 0, y: 59, width: 390, height: 148 }, [...list, [20, 740, 350, 50, BLUE]], list],
    ['centred', { x: 95, y: 350, width: 200, height: 120 }, [[95, 350, 200, 120, GREY], [20, 80, 350, 40, BLUE]], [[95, 350, 200, 120, GREY]]],
  ]) {
    const d = design({ Cart: { role: 'changed', state: at('cart'), w: 390, h: 844 } }, { Cart: of(drawn) })
    const alone = match(d, '--hub', hub({ cart: { picture: of(built), window: tall, held } })).result.boards[0]
    assert.deepEqual([alone.verdict, alone.regions.length], ['differs', 1], what)
    assert.match(alone.why, /nothing says where .*the home indicator is/)
    const among = match(d, '--hub', hub({ cart: { picture: of(built), window: tall, held }, list: full, other: full })).result.boards[0]
    assert.deepEqual([among.verdict, among.insets], ['differs', { top: 59, right: 0, bottom: 34, left: 0 }], `${what}, among others`)
    assert.equal(match(d, '--hub', hub({ cart: { picture: of(drawn), window: tall, held }, list: full })).code, 0, `${what}, built as drawn`)
  }
  // another device size says nothing of this one
  const d = design({ Cart: { role: 'changed', state: at('cart'), w: 390, h: 844 } }, { Cart: of(list) })
  const tablet = { picture: png(800, 1100, []), window: { width: 800, height: 1100, scale: 1, fontScale: 1 }, insets: { top: 24, bottom: 20 } }
  assert.equal(match(d, '--hub', hub({ cart: { picture: of(list), window: tall }, wide: tablet })).result.boards[0].insets, null)
})

test('a screen is dated by its own capture, not by the board’s last one', () => {
  const root = cart(png(200, 300, SCREEN, 3))
  const before = new Date(Date.now() - 3600000)
  utimesSync(join(root, 'sigma/captures/shop/trees/ios/screens-cart--default.json'), before, before)
  // another state captured again writes the manifest again, and this one's picture is an hour old
  assert.equal(match(design({ Cart: { role: 'changed', state: CART } }), '--hub', root).result.boards[0].built.at, before.toISOString())
})

test('--shots: an artboard in a folder has its picture there, and another phone’s picture is refused', () => {
  const d = design({ 'cart/Paid': { role: 'new', route: '/paid' }, 'gift/Paid': { role: 'new', route: '/gift' } })
  const shots = dir('shots')
  put(join(shots, 'cart/Paid.png'), png(200, 300, SCREEN, 2))
  put(join(shots, 'gift/Paid.png'), png(200, 300, [], 2))
  assert.deepEqual(match(d, '--shots', shots).result.boards.map((b) => [b.file, b.verdict]), [['cart/Paid.dc.html', 'match'], ['gift/Paid.dc.html', 'differs']])
  // the same shape, other points: every size on it would be a little off
  const one = design({ Cart: { role: 'changed', state: CART } })
  const other = dir('shots')
  put(join(other, 'Cart.png'), png(624, 936, [], 1))
  const [b] = match(one, '--shots', other).result.boards
  assert.deepEqual([b.verdict, /no phone has 3\.12 pixels per point/.test(b.why)], ['size', true], b.why)
})

test('a screen that matches now leaves no picture of when it did not', () => {
  const d = design({ Cart: { role: 'changed', state: CART } })
  const out = dir('again')
  const go = (boxes) => cli('match', d.folder, out, '--render', d.render, '--hub', cart(png(200, 300, boxes, 3))).code
  assert.equal(go([]), 1)
  assert.ok(existsSync(join(out, 'Cart.match.png')))
  assert.equal(go(SCREEN), 0)
  assert.ok(!existsSync(join(out, 'Cart.match.png')))
})

test('what the app does not control is left out, by an ignore box with its reason, and reported', () => {
  const ignore = [{ x: 16, y: 56, w: 56, h: 56, why: 'a map tile' }]
  const built = cart(png(200, 300, [SCREEN[0], [20, 60, 48, 48, [10, 200, 10]], SCREEN[2]], 3))
  const r = match(design({ Cart: { role: 'changed', state: CART, ignore } }), '--hub', built)
  assert.equal(r.result.boards[0].verdict, 'match')
  assert.deepEqual(r.result.boards[0].ignored, ignore)
})

test('a screen that cannot be compared never matches: each says why', () => {
  const states = { role: 'changed', state: CART }
  const why = (r) => { assert.equal(r.code, 1, r.err); const [b] = r.result.boards; return [b.verdict, b.why] }
  // the size
  const tall = why(match(design({ Cart: states }), '--hub', cart(png(220, 320, SCREEN, 3), { window: { width: 220, height: 320, scale: 3, fontScale: 1 } })))
  assert.deepEqual(tall, ['size', 'drawn at 200×300, captured at 220×320: draw the artboard at the captured size'])
  // no drawing
  assert.deepEqual(why(match(design({ Cart: states }, { Cart: null }), '--hub', cart(png(200, 300, SCREEN, 3)))), ['not-drawn', 'Total is not defined'])
  // no capture of the state, a failed one, a new screen nobody built
  assert.equal(why(match(design({ Cart: { role: 'changed', state: 'sigma://shop/ios/screens-paid--default' } }), '--hub', cart(png(200, 300, SCREEN, 3))))[0], 'not-captured')
  assert.deepEqual(why(match(design({ Cart: states }), '--hub', cart(null))), ['broken', 'its capture is failed: render-error'])
  // a capture that only ran out of time is taken again
  assert.equal(why(match(design({ Cart: states }), '--hub', cart(null, { failure: 'timeout' })))[0], 'not-captured')
  assert.match(why(match(design({ Paid: { role: 'new', route: '/paid' } }), '--hub', cart(png(200, 300, SCREEN, 3))))[1], /a new screen: no state of the catalog has its route \/paid yet/)
  // with --shots
  assert.match(why(match(design({ Cart: states }), '--shots', dir('empty')))[1], /Cart\.png: no such picture/)
})

test('two artboards that stand for one state are not both compared with it', () => {
  const r = match(design({ Cart: { role: 'changed', state: CART }, Empty: { role: 'changed', state: CART } }), '--hub', cart(png(200, 300, SCREEN, 3)))
  assert.deepEqual(r.result.boards.map((b) => [b.verdict, b.why]), [['not-captured', 'Empty.dc.html stands for the same state: name each one\'s state in design.json'], ['not-captured', 'Cart.dc.html stands for the same state: name each one\'s state in design.json']])
})

test('today’s artboards are not compared, and the answer names the design it read', () => {
  const d = design({ Today: { role: 'today', state: CART, source: { artboard: 'sigma/design/shop/Cart.dc.html', treeHash: 'abc' } }, Cart: { role: 'changed', state: CART } })
  const built = cart(png(200, 300, SCREEN, 3))
  const first = match(d, '--hub', built).result
  assert.deepEqual(first.boards.map((b) => b.file), ['Cart.dc.html'])
  assert.match(first.design, /^[0-9a-f]{64}$/)
  assert.ok(first.boards[0].built.at, 'when the capture was taken')
  put(join(d.folder, 'changes/canvas.json'), '{}')
  assert.equal(match(d, '--hub', built).result.design, first.design, 'the changes canvas is not the design')
  put(join(d.folder, 'Cart.dc.html'), PAGE.replace('<x-dc>', '<x-dc><p>hi</p>'))
  assert.notEqual(match(d, '--hub', built).result.design, first.design)
})

test('an earlier answer never survives a comparison that could not run', () => {
  const d = design({ Cart: { role: 'changed', state: CART } })
  const out = dir('stale')
  put(join(out, 'match.json'), { boards: [] })
  const r = cli('match', d.folder, out, '--render', join(TMP, 'nowhere'), '--shots', TMP)
  assert.equal(r.code, 2)
  assert.match(r.err, /render\.json: missing or not JSON/)
  assert.ok(!existsSync(join(out, 'match.json')))
})

test('a wrong call is exit 2, never 1', () => {
  const d = design({ Cart: { role: 'changed', state: CART } })
  for (const args of [[], ['--hub', TMP, '--shots', TMP], ['--shots', TMP, '--insets', '54'], ['--shots', TMP, '--insets', '54,-1'], ['--shots', TMP, '--insets', ',5']]) assert.equal(cli('match', d.folder, dir('out'), '--render', d.render, ...args).code, 2, args.join(' '))
})

test('the states to capture hold those the design knows by a route, captured before or not', () => {
  const root = cart(png(200, 300, SCREEN, 3))
  put(join(root, 'sigma/captures/shop/catalog.json'), { screens: [{ route: '/paid', variants: [{ storyId: 'screens-paid--default' }, { storyId: 'screens-paid--late' }] }] })
  const { folder } = design({ Cart: { role: 'changed', state: CART }, Paid: { role: 'new', route: '/paid' }, Gift: { role: 'new', route: '/gift' } })
  const r = JSON.parse(cli('pair', folder, '--hub', root).out)
  assert.deepEqual(r.states, [{ app: 'shop', platform: 'ios', ids: ['screens-cart--default', 'screens-paid--default'] }])
  assert.match(r.boards.find((b) => b.file === 'Gift.dc.html').built.missing, /no state of the catalog has its route \/gift yet/)
})

// ── check ──
const check = (folder, ...more) => JSON.parse(cli('check', folder, '--json', ...more).out)

test('check: an ignore box has a size and a reason, on an artboard that is compared, and never covers it all', () => {
  const bad = (ignore, role = 'changed') => check(design({ Cart: { role, state: CART, ignore, ...(role === 'today' ? { source: { artboard: 'a.dc.html', treeHash: 'x' } } : {}) } }).folder).faults
  assert.deepEqual(bad([{ x: 0, y: 0, w: 10, h: 10, why: 'a map' }]), [])
  for (const ignore of [[], 'all', [{ x: 0, y: 0, w: 10, h: 10 }], [{ x: 0, y: 0, w: 0, h: 10, why: 'a map' }], [{ x: -1, y: 0, w: 10, h: 10, why: 'a map' }], [{ x: 0, y: 0, w: 10, h: 10, why: ' ' }]]) assert.match(bad(ignore)[0] ?? '', /ignore must list boxes/, JSON.stringify(ignore))
  assert.match(bad([{ x: 0, y: 0, w: 10, h: 10, why: 'a map' }], 'today')[0], /a today artboard is not compared/)
  assert.match(bad([{ x: 0, y: 0, w: 200, h: 150, why: 'a map' }, { x: 0, y: 140, w: 200, h: 160, why: 'a map' }])[0], /ignore covers the whole artboard/)
})

test('check --hub: an artboard drawn at another size than the phone its app is captured on is a warning', () => {
  const built = cart(png(200, 300, SCREEN, 3))
  const sizes = (boards) => check(design(boards).folder, '--hub', built).warnings.filter((w) => /drawn at/.test(w))
  assert.deepEqual(sizes({ Cart: { role: 'changed', state: CART }, Paid: { role: 'new', route: '/paid' } }), [])
  assert.deepEqual(sizes({ Paid: { role: 'new', route: '/paid', w: 180, h: 320 } }), ['Paid.dc.html is drawn at 180×320, and the app is captured at 200×300: draw it at that size, so the built screen can be compared with it'])
  assert.equal(sizes({ Cart: { role: 'changed', state: CART, w: 180, h: 320 } }).length, 1)
  // a page as wide as a desktop is not a phone's screen
  assert.deepEqual(sizes({ Admin: { role: 'new', route: '/admin', w: 1280, h: 800 } }), [])
})
