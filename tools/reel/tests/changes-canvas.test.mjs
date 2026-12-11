// grimoire · tests for the changes canvas's parts (src/reel/changes-canvas.ts), through the reel's
// exports: what an after artboard outlines against its before (cvOutline), each state's frame as
// Sigma writes it (drawn by a model, or still to draw; alone, or on a sheet), the folder written whole
// or not at all (cvWriteFolder), and a canvas with nothing to show (changesCanvas). The artboards are
// invented, a few elements each. No browser, no Sigma.
//   Run:  node tools/reel/tests/changes-canvas.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { reel, temp } from './support.mjs'



const OUTLINE = '[data-sigma-changed]{outline:3px solid #e5484d;outline-offset:-3px}'

/** An artboard: the skeleton Sigma writes, its body, and its script's values (none, since #283). */
const board = (body, values = {}) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Home</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<style>
body{margin:0}
</style>
</helmet>
${body}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":390,"height":844}}'>
class Component extends DCLogic {
renderVals() {
return ${JSON.stringify(values)};
}
}
</script>
</body>
</html>
`
const row = (text) => `  <div style="padding: 12px">${text}</div>`
const list = (...rows) => `<div style="display: flex; flex-direction: column">\n${rows.join('\n')}\n</div>`
/** The after, marked as cvOutline marks it: each [from, to] replacement, then the outline rule. */
const marked = (after, ...edits) => edits.reduce((html, [from, to]) => html.replace(from, to), after).replace('body{margin:0}\n</style>', `body{margin:0}\n${OUTLINE}\n</style>`)

test('an element moved among its siblings outlines nothing: a rotation and a swap', () => {
  for (const [before, after] of [
    [list(row('Apples'), row('Bread'), row('Cheese')), list(row('Cheese'), row('Apples'), row('Bread'))],
    [list(row('Apples'), row('Bread')), list(row('Bread'), row('Apples'))],
  ]) {
    const drawn = reel.cvOutline(board(before), board(after))
    assert.deepEqual(drawn, { html: board(after), outlined: [], coarse: false })
  }
})

test('an element removed marks its parent changed, and nothing new', () => {
  const after = board(list(row('Apples'), row('Cheese')))
  const drawn = reel.cvOutline(board(list(row('Apples'), row('Bread'), row('Cheese'))), after)
  assert.deepEqual(drawn.outlined, ['0'])
  assert.equal(drawn.html, marked(after, ['<div style="display: flex', '<div data-sigma-changed="changed" style="display: flex']))
})

test('a moved element changed besides is paired by its kind, and outlined changed', () => {
  const after = board(list(row('Cheese'), row('Apples'), row('Bread, sliced')))
  const drawn = reel.cvOutline(board(list(row('Apples'), row('Bread'), row('Cheese'))), after)
  assert.deepEqual(drawn.outlined, ['0.2'])
  assert.equal(drawn.html, marked(after, ['<div style="padding: 12px">Bread, sliced', '<div data-sigma-changed="changed" style="padding: 12px">Bread, sliced']))
})

test('a reference is left aside: a row added above shifts the others, and only it is outlined', () => {
  const ref = (path) => `data-sigma-ref="sigma://shop/ios/home#${path}"`
  const before = board(list(`  <div ${ref('0.0')} style="padding: 12px">Apples</div>`, `  <div ${ref('0.1')} style="padding: 12px">Bread</div>`))
  const after = board(list(`  <div ${ref('0.0')} style="padding: 12px">New</div>`, `  <div ${ref('0.1')} style="padding: 12px">Apples</div>`, `  <div ${ref('0.2')} style="padding: 12px">Bread</div>`))
  const drawn = reel.cvOutline(before, after)
  assert.deepEqual(drawn.outlined, ['0.0'])
  assert.equal(drawn.html, marked(after, [`<div ${ref('0.0')} style="padding: 12px">New`, `<div data-sigma-changed="new" ${ref('0.0')} style="padding: 12px">New`]))
})

/** A frame as Sigma writes one: drawn (its markup inside), or still to draw (its dashed box). */
const frame = (state, inside, { toDraw = false, w = 390, h = 844 } = {}) =>
  toDraw
    ? `<div data-sigma-state="${state}" data-sigma-draw="to draw" style="width: ${w}px; height: ${h}px; border: 1px dashed #8a8a8a">To draw: ${state}</div>`
    : `<div data-sigma-state="${state}" style="width: ${w}px; height: ${h}px">\n${inside}\n</div>`
/** One app's canvas files: sigma.json, the screens' index and the artboards, each `[state, artboard file, html, w, h]`. */
const appFiles = (boards, systems = new Map()) =>
  new Map([
    ['sigma.json', Buffer.from(JSON.stringify({ platform: 'ios', states: boards.map(([id, file]) => ({ id, kind: 'screen', artboard: `screens/project/${file}`, treeHash: `t-${id}` })) }))],
    ['screens/project/canvas.json', Buffer.from(JSON.stringify({ boards: Object.fromEntries(boards.map(([id, file, , w = 390, h = 844]) => [file, { x: 0, y: 0, w, h, title: `Title of ${id}` }])), designSystems: [] }))],
    ...boards.map(([, file, html]) => [`screens/project/${file}`, Buffer.from(html)]),
    ...systems,
  ])
const pickOf = (id, isNew = false) => ({ id, platform: 'ios', title: `Pick ${id}`, treeBefore: isNew ? null : `t-${id}`, isNew })
const AT = { at: '2026-12-10T10:00:00.000Z' }
const noteOf = (files) => JSON.parse(files.get('canvas.json').toString('utf8')).notes['left-shop'].text

test('an after still to draw is shown as its box, never outlined, its brief named; a before main never drew is no before', () => {
  const home = board(frame('home', list(row('Apples'))))
  const homeToDraw = board(frame('home', '', { toDraw: true }))
  const cart = board(frame('cart', list(row('Bread'))))
  const cartToDraw = board(frame('cart', '', { toDraw: true }))
  const main = appFiles([['home', 'home.dc.html', home], ['cart', 'cart.dc.html', cartToDraw]])
  const branch = appFiles([['home', 'home.dc.html', homeToDraw], ['cart', 'cart.dc.html', cart]])
  const briefs = new Map([['home', '/hub/captures/shop/draw/home/index.json']])
  const { files, outcomes } = reel.changesCanvas([{ app: 'shop', rel: 'apps/shop/sigma', main, mainFrom: 'main at 1a2b3c4', branch, picks: [pickOf('home'), pickOf('cart')], failed: [], briefs }], AT)
  assert.deepEqual(Object.fromEntries(outcomes), {
    'shop/ios/home': { shown: true, before: 'changes/shop.home.before.dc.html', noBefore: null, after: 'changes/shop.home.after.dc.html', artboard: 'screens/project/home.dc.html', w: 390, h: 844, outlined: [], toDraw: true, brief: '/hub/captures/shop/draw/home/index.json' },
    'shop/ios/cart': { shown: true, before: null, noBefore: 'main never drew it', after: 'changes/shop.cart.after.dc.html', artboard: 'screens/project/cart.dc.html', w: 390, h: 844, outlined: [], toDraw: false, brief: null },
  })
  // both sides as they are: the box Sigma wrote, unmarked; main's own box is never a before
  assert.equal(files.get('shop.home.before.dc.html').toString('utf8'), home)
  assert.equal(files.get('shop.home.after.dc.html').toString('utf8'), homeToDraw)
  assert.equal(files.get('shop.cart.after.dc.html').toString('utf8'), cart)
  assert.equal(files.has('shop.cart.before.dc.html'), false)
  assert.equal(noteOf(files), "Before: main at 1a2b3c4\nTo draw, by the model pass:\n- Title of home (ios): brief /hub/captures/shop/draw/home/index.json\nNo before:\n- Title of cart (ios): main's frame of it was never drawn")

  // a frame with no brief, and briefs Sigma could not list: each says so
  const none = reel.changesCanvas([{ app: 'shop', rel: 'apps/shop/sigma', main, mainFrom: 'main at 1a2b3c4', branch, picks: [pickOf('home')], failed: [], briefs: new Map([['home', null]]) }], AT)
  assert.equal(noteOf(none.files), 'Before: main at 1a2b3c4\nTo draw, by the model pass:\n- Title of home (ios): no brief: run sigma init again, or capture the state')
  const unknown = reel.changesCanvas([{ app: 'shop', rel: 'apps/shop/sigma', main, mainFrom: 'main at 1a2b3c4', branch, picks: [pickOf('home')], failed: [], briefs: 'sigma to-draw failed (exit 1): no sigma block' }], AT)
  assert.equal(noteOf(unknown.files), 'Before: main at 1a2b3c4\nTo draw, by the model pass:\n- Title of home (ios): its brief is not known: sigma to-draw failed (exit 1): no sigma block')
})

test('a frame that shares its artboard (a sheet) is taken out alone, sized from its own tag; one missing is left off', () => {
  const sheet = (inside) => board(`<div style="width: 860px; height: 900px; display: flex; gap: 80px">\n  ${frame('list--a', list(row('One')), { w: 390, h: 844 })}\n  ${inside}\n</div>`)
  const before = sheet(frame('list--b', list(row('Two')), { w: 390, h: 900 }))
  const after = sheet(frame('list--b', list(row('Two, edited')), { w: 390, h: 900 }))
  const app = (html) => appFiles([['list--a', 'list.dc.html', html, 860, 900], ['list--b', 'list.dc.html', html, 860, 900]])
  const { files, outcomes } = reel.changesCanvas([{ app: 'shop', rel: 'apps/shop/sigma', main: app(before), mainFrom: 'main at 1a2b3c4', branch: app(after), picks: [pickOf('list--b')], failed: [], briefs: new Map() }], AT)
  const alone = (inside) =>
    board(frame('list--b', inside, { w: 390, h: 900 }))
      .replace(`data-props='{"$preview":{"width":390,"height":844}}'`, `data-props='{"$preview":{"width":390,"height":900}}'`)
  assert.equal(files.get('shop.list--b.before.dc.html').toString('utf8'), alone(list(row('Two'))))
  assert.equal(files.get('shop.list--b.after.dc.html').toString('utf8'), marked(alone(list(row('Two, edited'))), ['<div style="padding: 12px">Two, edited', '<div data-sigma-changed="changed" style="padding: 12px">Two, edited']))
  assert.deepEqual(outcomes.get('shop/ios/list--b'), { shown: true, before: 'changes/shop.list--b.before.dc.html', noBefore: null, after: 'changes/shop.list--b.after.dc.html', artboard: 'screens/project/list.dc.html', w: 390, h: 900, outlined: ['0.0.0'], toDraw: false, brief: null })

  // main's canvas names an artboard that holds no frame of the state: no before, and the note says why
  const unreadable = reel.changesCanvas([{ app: 'shop', rel: 'apps/shop/sigma', main: app(sheet('')), mainFrom: 'main at 1a2b3c4', branch: app(after), picks: [pickOf('list--b')], failed: [] }], AT)
  assert.deepEqual([unreadable.outcomes.get('shop/ios/list--b').before, unreadable.outcomes.get('shop/ios/list--b').noBefore], [null, 'unreadable on main'])
  assert.equal(noteOf(unreadable.files), 'Before: main at 1a2b3c4\nNo before:\n- Title of list--b (ios): on main, its artboard screens/project/list.dc.html holds no frame of it')
  // with main's canvas not read at all, and with no state of it on main: each says so in a few words
  const notRead = reel.changesCanvas([{ app: 'shop', rel: 'apps/shop/sigma', main: 'the hub has no main branch', branch: app(after), picks: [pickOf('list--b')], failed: [] }], AT)
  assert.equal(notRead.outcomes.get('shop/ios/list--b').noBefore, "main's canvas not read")
  const absent = reel.changesCanvas([{ app: 'shop', rel: 'apps/shop/sigma', main: appFiles([]), mainFrom: 'main at 1a2b3c4', branch: app(after), picks: [pickOf('list--b'), pickOf('list--a', true)], failed: [] }], AT)
  assert.deepEqual([absent.outcomes.get('shop/ios/list--b').noBefore, absent.outcomes.get('shop/ios/list--a').noBefore], ["not on main's canvas", 'none, a new screen'])

  // the canvas names an artboard that holds no frame of the state: left off, with why
  const lost = reel.changesCanvas([{ app: 'shop', rel: 'apps/shop/sigma', main: app(before), mainFrom: 'main at 1a2b3c4', branch: app(sheet('')), picks: [pickOf('list--b')], failed: [] }], AT)
  assert.deepEqual(lost.outcomes.get('shop/ios/list--b'), { shown: false, kind: 'not-shown', why: 'its artboard screens/project/list.dc.html holds no frame of it: run sigma init again' })
  assert.equal(noteOf(lost.files), 'Before: main at 1a2b3c4\nLeft off:\n- Pick list--b (ios): its artboard screens/project/list.dc.html holds no frame of it: run sigma init again')
})

test('the folder is written whole: the old one put aside, then put back when the new one cannot go in', () => {
  const design = temp('design')
  const dir = path.join(design, 'changes')
  mkdirSync(dir)
  writeFileSync(path.join(dir, 'canvas.json'), 'the old canvas')
  const files = new Map([['canvas.json', Buffer.from('the new canvas')], ['ds/shop/tokens.css', Buffer.from(':root{}')]])
  // the rename of the new folder into place fails: the old one is back, and no temp folder is left
  const failing = (from, to) => {
    if (path.basename(from).startsWith('.changes.part-')) throw new Error('EXDEV: a rename failed')
    renameSync(from, to)
  }
  assert.throws(() => reel.cvWriteFolder(dir, files, { rename: failing }), /EXDEV: a rename failed/)
  assert.equal(readFileSync(path.join(dir, 'canvas.json'), 'utf8'), 'the old canvas')
  assert.deepEqual(readdirSync(design), ['changes'])
  // and once it can, the new folder takes its place, whole
  reel.cvWriteFolder(dir, files)
  assert.equal(readFileSync(path.join(dir, 'canvas.json'), 'utf8'), 'the new canvas')
  assert.ok(existsSync(path.join(dir, 'ds', 'shop', 'tokens.css')))
  assert.deepEqual(readdirSync(design), ['changes'])
})

test('a restore that fails too keeps the first error, names the second, and the next write puts the old canvas back', () => {
  const design = temp('design')
  const dir = path.join(design, 'changes')
  mkdirSync(dir)
  writeFileSync(path.join(dir, 'canvas.json'), 'the old canvas')
  const files = new Map([['canvas.json', Buffer.from('the new canvas')]])
  const failing = (from, to) => {
    if (path.basename(from).startsWith('.changes.part-')) throw new Error('EXDEV: the new canvas could not go in')
    if (path.basename(from).startsWith('.changes.old-')) throw new Error('EBUSY: the old canvas could not come back')
    renameSync(from, to)
  }
  assert.throws(() => reel.cvWriteFolder(dir, files, { rename: failing }), (error) => {
    assert.match(error.message, /^EXDEV: the new canvas could not go in; the old canvas could not be put back either, it waits in \S+\.changes\.old-\d+-[0-9a-f]{8}-\d+ for the next run: EBUSY: the old canvas could not come back$/)
    return true
  })
  assert.ok(!existsSync(dir))
  // the next run's recovery (this process has ended by then) puts it back before anything else
  reel.cvRecover(dir, { isAlive: () => false })
  assert.equal(readFileSync(path.join(dir, 'canvas.json'), 'utf8'), 'the old canvas')
  assert.deepEqual(readdirSync(design), ['changes'])
})

test('an old copy that cannot be removed once the canvas is in place is a warning, and the next run removes it', () => {
  const design = temp('design')
  const dir = path.join(design, 'changes')
  mkdirSync(dir)
  writeFileSync(path.join(dir, 'canvas.json'), 'the old canvas')
  const warned = []
  const remove = () => {
    throw new Error('EPERM: not removed')
  }
  reel.cvWriteFolder(dir, new Map([['canvas.json', Buffer.from('the new canvas')]]), { remove, warn: (line) => warned.push(line) })
  assert.equal(readFileSync(path.join(dir, 'canvas.json'), 'utf8'), 'the new canvas')
  assert.equal(warned.length, 1)
  assert.match(warned[0], /^reel: the changes canvas is written, but its old copy \S+\.changes\.old-\d+-[0-9a-f]{8}-\d+ could not be removed \(the next run removes it\): EPERM: not removed$/)
  // this run still runs: its old copy is kept; the next run removes it
  reel.cvRecover(dir)
  assert.equal(readdirSync(design).length, 2)
  reel.cvRecover(dir, { isAlive: () => false })
  assert.deepEqual(readdirSync(design), ['changes'])
  assert.equal(readFileSync(path.join(dir, 'canvas.json'), 'utf8'), 'the new canvas')
})

/** A leftover folder named `name` beside the canvas, holding `text`, its mtime set when given. */
const leftover = (design, name, text, mtime) => {
  mkdirSync(path.join(design, name))
  writeFileSync(path.join(design, name, 'canvas.json'), text)
  if (mtime) utimesSync(path.join(design, name), mtime, mtime)
}
/** The pid of a process that has ended. */
const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid
const nobodyRuns = { isAlive: () => false }

test("a killed run's leftovers: with no canvas, the newest old copy comes back; beside a canvas, every leftover goes", () => {
  const design = temp('design')
  const dir = path.join(design, 'changes')
  leftover(design, '.changes.old-101-1765360800000', 'an older canvas')
  leftover(design, '.changes.old-102-1765447200000', 'the newest canvas')
  leftover(design, '.changes.part-103', 'half a canvas')
  reel.cvRecover(dir, nobodyRuns)
  assert.equal(readFileSync(path.join(dir, 'canvas.json'), 'utf8'), 'the newest canvas')
  assert.deepEqual(readdirSync(design), ['changes'])
  leftover(design, '.changes.old-104-1765447200001', 'a stale copy')
  leftover(design, '.changes.part-105', 'half a canvas')
  reel.cvRecover(dir, nobodyRuns)
  assert.equal(readFileSync(path.join(dir, 'canvas.json'), 'utf8'), 'the newest canvas')
  assert.deepEqual(readdirSync(design), ['changes'])
})

test('a leftover of a run that still runs is its write in progress: never put back, never removed', () => {
  assert.deepEqual([reel.processAlive(process.pid), reel.processAlive(deadPid()), reel.processAlive(0), reel.processAlive(Number.NaN)], [true, false, false, false])
  const design = temp('design')
  const dir = path.join(design, 'changes')
  const dead = deadPid()
  // this process's write: it renamed the canvas aside and is writing the new one
  leftover(design, `.changes.old-${process.pid}-1765447200000`, 'the live run\'s old canvas')
  leftover(design, `.changes.part-${process.pid}`, 'the live run\'s new canvas')
  leftover(design, `.changes.old-${dead}-1765360800000`, 'a dead run\'s old canvas')
  leftover(design, `.changes.part-${dead}`, 'half a canvas')
  reel.cvRecover(dir)
  // the dead run's old copy is the only one recovery may take: it comes back; the live run's stay
  assert.equal(readFileSync(path.join(dir, 'canvas.json'), 'utf8'), "a dead run's old canvas")
  assert.deepEqual(readdirSync(design).sort(), ['.changes.old-' + process.pid + '-1765447200000', '.changes.part-' + process.pid, 'changes'].sort())
  // with no dead run's copy and no canvas, nothing comes back: the live run puts its own back
  const other = temp('design')
  leftover(other, `.changes.old-${process.pid}-1765447200000`, 'the live run\'s old canvas')
  reel.cvRecover(path.join(other, 'changes'))
  assert.deepEqual(readdirSync(other), [`.changes.old-${process.pid}-1765447200000`])
})

test('the newest old copy: by its stamp, not its mtime; a tie, or the form without a stamp, by mtime then by name', () => {
  const restored = (...made) => {
    const design = temp('design')
    for (const args of made) leftover(design, ...args)
    reel.cvRecover(path.join(design, 'changes'), nobodyRuns)
    assert.deepEqual(readdirSync(design), ['changes'])
    return readFileSync(path.join(design, 'changes', 'canvas.json'), 'utf8')
  }
  const day = (d) => new Date(`2026-12-${d}T10:00:00Z`)
  // the later stamp wins over a later mtime (a copy touched since)
  assert.equal(restored(['.changes.old-7-1765447200000', 'stamped later', day('01')], ['.changes.old-8-1765360800000', 'touched later', day('10')]), 'stamped later')
  // the same stamp: the greater name
  assert.equal(restored(['.changes.old-21-1765447200000', 'pid 21', day('10')], ['.changes.old-22-1765447200000', 'pid 22', day('01')]), 'pid 22')
  // no stamp (the form before stamps): the later mtime, then, on a tie, the greater name
  assert.equal(restored(['.changes.old-31', 'older', day('01')], ['.changes.old-32', 'newer', day('10')]), 'newer')
  assert.equal(restored(['.changes.old-41', 'pid 41', day('05')], ['.changes.old-42', 'pid 42', day('05')]), 'pid 42')
})

test('an entry that is no folder, a dangling link, is never put back, and does not stop the recovery', () => {
  const design = temp('design')
  symlinkSync(path.join(design, 'gone'), path.join(design, '.changes.old-51-1765447200009'))
  leftover(design, '.changes.old-52-1765447200000', 'the real old canvas')
  reel.cvRecover(path.join(design, 'changes'), nobodyRuns)
  assert.equal(readFileSync(path.join(design, 'changes', 'canvas.json'), 'utf8'), 'the real old canvas')
  assert.deepEqual(readdirSync(design), ['changes'])
})

test('past the pairing cap, a sibling list is compared whole: the same marks nothing, a difference marks the parent', () => {
  const rows = (n, changedAt = -1) => Array.from({ length: n }, (_, i) => row(i === changedAt ? 'Changed' : `Row ${i}`))
  assert.ok(600 * 600 > reel.CV_PAIR_CAP && 400 * 400 < reel.CV_PAIR_CAP)
  const same = board(list(...rows(600)))
  assert.deepEqual(reel.cvOutline(same, same).outlined, [])
  assert.deepEqual(reel.cvOutline(same, board(list(...rows(600, 300)))).outlined, ['0'])
  // under the cap, the one row is found
  assert.deepEqual(reel.cvOutline(board(list(...rows(400))), board(list(...rows(400, 300)))).outlined, ['0.300'])
  assert.deepEqual([reel.cvOutline(same, board(list(...rows(600, 300)))).coarse, reel.cvOutline(same, same).coarse, reel.cvOutline(board(list(...rows(400))), board(list(...rows(400, 300)))).coarse], [true, false, false])
  // the page's note says the screen is outlined whole
  const app = (body) =>
    new Map([
      ['sigma.json', Buffer.from(JSON.stringify({ platform: 'ios', states: [{ id: 'list--long', kind: 'screen', artboard: 'screens/project/list--long.dc.html', treeHash: 'a1' }] }))],
      ['screens/project/canvas.json', Buffer.from(JSON.stringify({ boards: { 'list--long.dc.html': { x: 0, y: 0, w: 390, h: 844, title: 'List · Long' } }, designSystems: [] }))],
      ['screens/project/list--long.dc.html', Buffer.from(body)],
    ])
  const pick = { id: 'list--long', platform: 'ios', title: 'List · Long', treeBefore: 'a1', isNew: false }
  const framed = (n, changedAt) => board(frame('list--long', list(...rows(n, changedAt))))
  const { files } = reel.changesCanvas([{ app: 'shop', rel: 'apps/shop/sigma', main: app(framed(600)), mainFrom: 'origin/main at 1a2b3c4', branch: app(framed(600, 300)), picks: [pick], failed: [] }], { at: '2026-12-10T10:00:00.000Z' })
  assert.equal(JSON.parse(files.get('canvas.json').toString('utf8')).notes['left-shop'].text, 'Before: origin/main at 1a2b3c4\nOutlined whole:\n- List · Long (ios): a list too long to pair: the whole list is outlined')
})

test('a canvas with nothing to draw is a note, and keeps the canvas it was published as', () => {
  const synced = { slug: 'c0ffee', version: 'v3', synced: {} }
  const { files, outcomes } = reel.changesCanvas([], { at: '2026-12-10T10:00:00.000Z', synced })
  assert.deepEqual([...files.keys()], ['canvas.json', 'design.json'])
  assert.equal(outcomes.size, 0)
  assert.deepEqual(JSON.parse(files.get('canvas.json').toString('utf8')).notes, { nothing: { x: 0, y: 0, w: 360, text: reel.CV_NOTHING } })
  assert.deepEqual(JSON.parse(files.get('design.json').toString('utf8')), { schema: 1, spec: null, canvas: synced, assets: {}, boards: {} })
})

test("a second model pass's noise outlines nothing: properties reordered, colour case and short hex, spacing, re-wrapped text; a colour changed is outlined", () => {
  const before = board(list('  <div style="padding: 12px; color: #FFF; background-color:#1A2B3C">Apples and\n    pears</div>', row('Bread')))
  const after = board(list('  <div style="BACKGROUND-COLOR: #1a2b3c;color:#ffffff ;  padding:12px;">Apples   and pears</div>', row('Bread')))
  assert.deepEqual(reel.cvOutline(before, after), { html: after, outlined: [], coarse: false })
  // a colour that is another colour, short or long, is a change
  const recoloured = board(list('  <div style="padding: 12px; color: #FFE; background-color:#1A2B3C">Apples and pears</div>', row('Bread')))
  const drawn = reel.cvOutline(before, recoloured)
  assert.deepEqual(drawn.outlined, ['0.0'])
  assert.equal(drawn.html, marked(recoloured, ['<div style="padding: 12px; color: #FFE', '<div data-sigma-changed="changed" style="padding: 12px; color: #FFE']))
  // so is a word changed, or one property more
  assert.deepEqual(reel.cvOutline(before, board(list('  <div style="padding: 12px; color: #fff; background-color: #1a2b3c">Apples and plums</div>', row('Bread')))).outlined, ['0.0'])
  assert.deepEqual(reel.cvOutline(before, board(list('  <div style="padding: 12px; color: #fff; background-color: #1a2b3c; margin: 0">Apples and pears</div>', row('Bread')))).outlined, ['0.0'])
})

test('a frame Sigma writes to draw is read as Sigma writes it: its mark, its escaped name, its size; once drawn, it waits no more', async () => {
  const sigma = await import('../../sigma/sigma.mjs')
  assert.equal(reel.CV_TO_DRAW, sigma.TO_DRAW_MARK)
  const box = sigma.toDrawFrame('promo&code', 'Checkout · Promo <code>', 390, 900)
  const html = board(box)
  assert.deepEqual(reel.cvFrame(html, 'promo&code'), { html: box, toDraw: true })
  assert.equal(reel.cvWaits(html), true)
  assert.equal(sigma.frameToDraw(html, 'promo&code'), true)
  // on a sheet, beside a drawn frame, it is taken out alone at its own size
  const sheet = board(`<div style="width: 860px; height: 900px; display: flex; gap: 80px">\n  ${frame('home', list(row('Apples')))}\n  ${box}\n</div>`)
  const app = appFiles([['home', 'list.dc.html', sheet, 860, 900], ['promo&code', 'list.dc.html', sheet, 860, 900]])
  const { outcomes } = reel.changesCanvas([{ app: 'shop', rel: 'apps/shop/sigma', main: appFiles([]), mainFrom: 'main at 1a2b3c4', branch: app, picks: [pickOf('promo&code', true)], failed: [], briefs: new Map() }], AT)
  assert.deepEqual(outcomes.get('shop/ios/promo&code'), { shown: true, before: null, noBefore: 'none, a new screen', after: 'changes/shop.promo-code.after.dc.html', artboard: 'screens/project/list.dc.html', w: 390, h: 900, outlined: [], toDraw: true, brief: null })
  // the model drew it: the mark is gone from its tag, and the artboard waits on nothing
  const drawn = html.replace(` ${sigma.TO_DRAW_MARK}`, '')
  assert.deepEqual(reel.cvFrame(drawn, 'promo&code'), { html: box.replace(` ${sigma.TO_DRAW_MARK}`, ''), toDraw: false })
  assert.equal(reel.cvWaits(drawn), false)
  assert.equal(sigma.frameToDraw(drawn, 'promo&code'), false)
})

test('the outline reads a style as CSS does: !important however spaced, a property declared twice, rgb() and hex, calc() spacing; a shorthand against its longhands still reads as a change', () => {
  const styled = (style) => board(list(`  <div style="${style}">Apples</div>`, row('Bread')))
  const same = (a, b) => assert.deepEqual(reel.cvOutline(styled(a), styled(b)).outlined, [], `${a} | ${b}`)
  const changed = (a, b) => assert.deepEqual(reel.cvOutline(styled(a), styled(b)).outlined, ['0.0'], `${a} | ${b}`)
  same('color: red !important', 'color:red!important')
  same('color: red !important', 'color: red ! IMPORTANT')
  changed('color: red !important', 'color: red')
  // declared twice: the last wins, but an important one over a later plain one
  same('color: #000; color: #fff', 'color: #fff')
  same('color: #fff; color: #fff', 'color: #fff')
  same('color: #fff !important; color: #000', 'color: #fff !important')
  // rgb(), rgba() and hex, in one form; an opaque alpha is none
  same('color: rgb(255, 255, 255)', 'color: #FFF')
  same('color: rgba(255 255 255 / 1)', 'color: #ffffffff')
  same('color: rgba(0,0,0,.5)', 'color: #00000080')
  same('color: rgb(100%, 0%, 0%)', 'color: #f00')
  changed('color: rgba(0,0,0,.5)', 'color: rgba(0,0,0,0.4)')
  // calc() and other brackets: their spaces collapsed
  same('width: calc( 100% - 8px )', 'width: calc(100%  -  8px)')
  same('transform: translate(1px,2px)', 'transform: translate( 1px , 2px )')
  changed('width: calc(100% - 8px)', 'width: calc(100% - 9px)')
  // a shorthand against its longhands is compared as written, never expanded
  changed('margin: 0 4px', 'margin-top: 0; margin-right: 4px; margin-bottom: 0; margin-left: 4px')
})

test('the outline keeps what quotes and url() hold as written: their spaces are the value’s', () => {
  const styled = (style) => board(list(`  <div style='${style}'>Apples</div>`, row('Bread')))
  const outlined = (a, b) => reel.cvOutline(styled(a), styled(b)).outlined
  assert.deepEqual(outlined('font-family: "Open   Sans", serif', 'font-family: "Open Sans", serif'), ['0.0'])
  assert.deepEqual(outlined('font-family: "Open Sans" ,  serif', 'font-family:"Open Sans",serif'), [])
  assert.deepEqual(outlined('background: url(a  b.png)', 'background: url(a b.png)'), ['0.0'])
  assert.deepEqual(outlined('background: url(a.png)  no-repeat', 'background: url(a.png) no-repeat'), [])
  // a ; inside quotes is the value's own
  assert.deepEqual(outlined('content: "a; b"; color: #fff', 'color: #FFF; content: "a; b"'), [])
})

/** A tag a leftover's name carries for a start no process had. */
const NO_START = '00000000'

test('a leftover named after a live pid that started at another time (the pid reused) is a stopped run’s; one whose start cannot be read is left alone', () => {
  const own = reel.processStartOf(process.pid)
  assert.match(own, /^[0-9a-f]{8}$/)
  assert.notEqual(own, NO_START)
  assert.equal(reel.processStartOf(deadPid()), null)
  // a pid that runs, but the leftover's start is another's: the run that left it stopped
  const design = temp('design')
  leftover(design, `.changes.old-${process.pid}-${NO_START}-1765447200000`, 'a stopped run’s old canvas')
  leftover(design, `.changes.part-${process.pid}-${NO_START}`, 'half a canvas')
  reel.cvRecover(path.join(design, 'changes'))
  assert.deepEqual(readdirSync(design), ['changes'])
  assert.equal(readFileSync(path.join(design, 'changes', 'canvas.json'), 'utf8'), 'a stopped run’s old canvas')
  // the same pid and start: this run's write, left alone
  const live = temp('design')
  leftover(live, `.changes.old-${process.pid}-${own}-1765447200000`, 'the live run’s old canvas')
  reel.cvRecover(path.join(live, 'changes'))
  assert.deepEqual(readdirSync(live), [`.changes.old-${process.pid}-${own}-1765447200000`])
  // a start that cannot be read is no proof the run stopped: left alone
  const unknown = temp('design')
  leftover(unknown, `.changes.old-${process.pid}-${NO_START}-1765447200000`, 'maybe a live run’s')
  reel.cvRecover(path.join(unknown, 'changes'), { startOf: () => null })
  assert.deepEqual(readdirSync(unknown), [`.changes.old-${process.pid}-${NO_START}-1765447200000`])
})

/** A process that runs `ms` and is no child of this one (its end is seen while this one waits): its pid. */
const writerFor = (ms) =>
  Number(
    spawnSync(process.execPath, ['-e', `const c = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${ms})'], { detached: true, stdio: 'ignore' }); c.unref(); process.stdout.write(String(c.pid))`], { encoding: 'utf8' }).stdout,
  )

/** The lock of the folder `changes` in `design`: out of the working tree, in the lock home (src/sigma/gate/run-lock.ts). */
const lockOf = (design) => {
  mkdirSync(design, { recursive: true })
  return reel.folderLockOf(path.join(design, 'changes'))
}
/** The lock `lock` as a run holds it: a folder, its owner `text` inside. */
const holdLock = (lock, text) => {
  mkdirSync(lock, { recursive: true })
  writeFileSync(path.join(lock, 'owner'), `${text}\n`)
  return lock
}
/** What stands of the lock `lock` in its home: `` the lock itself, `.gone-<token>` an aside, `.tmp-…` a folder made to be renamed into place. */
const lockEntries = (lock) =>
  existsSync(path.dirname(lock))
    ? readdirSync(path.dirname(lock))
        .filter((entry) => entry.startsWith(path.basename(lock)))
        .map((entry) => entry.slice(path.basename(lock).length))
        .sort()
    : []
/** What a writer refused says: who holds the lock, and how to remove it safely. */
const refused = (dir, lock, pid) =>
  `another video out is writing the changes canvas ${dir} (pid ${pid}): run facts out again once it is done. Its lock is ${lock}: if pid ${pid} is not that run (ps -p ${pid} says what it is), remove that folder, then try again`
const lockOptions = { busy: 'another writer has it', again: 'wait for it' }
const ownerOf = (lock) => readFileSync(path.join(lock, 'owner'), 'utf8')
/** Runs `run` the first time only: a hook a contender reaches again on its next round. */
const once = (run) => {
  let left = run
  return () => {
    const go = left
    left = () => {}
    go()
  }
}

test('two writers never swap at once: a live writer’s lock is waited for, then refused, naming the lock; one that ends is waited out; a stopped one’s, or a reused pid’s, is broken', () => {
  const design = temp('design')
  const dir = path.join(design, 'changes')
  const lock = lockOf(design)
  const files = (text) => new Map([['canvas.json', Buffer.from(text)]])
  // a live writer holds it: refused once the wait is over, nothing written, its lock kept
  holdLock(lock, `${process.pid} ${reel.processStartOf(process.pid)} a1`)
  assert.throws(() => reel.cvWriteFolder(dir, files('refused'), { wait: 0 }), { message: refused(dir, lock, process.pid) })
  assert.deepEqual(readdirSync(design), [])
  assert.deepEqual(lockEntries(lock), [''])
  // a lock with no start (one `ps` could not read) is a live run's while its pid runs: the message says how to remove it
  rmSync(lock, { recursive: true })
  holdLock(lock, `${process.pid} - a2`)
  assert.throws(() => reel.cvWriteFolder(dir, files('refused'), { wait: 0 }), { message: refused(dir, lock, process.pid) })
  rmSync(lock, { recursive: true })
  // a writer that ends while this one waits, its lock left: broken then, and set aside by its token, as this run's own once released
  const writer = writerFor(400)
  holdLock(lock, `${writer} ${reel.processStartOf(writer)} a3`)
  reel.cvWriteFolder(dir, files('after the wait'), { wait: 20000 })
  assert.equal(readFileSync(path.join(dir, 'canvas.json'), 'utf8'), 'after the wait')
  assert.deepEqual(readdirSync(design), ['changes'])
  assert.deepEqual(lockEntries(lock).filter((entry) => !/^\.gone-[0-9a-f]{16}$/.test(entry)), ['.gone-a3'])
  // a stopped writer's lock, and a live pid that is another process than the lock's: broken, set aside by its token
  for (const holder of [`${deadPid()} ${NO_START} a4`, `${process.pid} ${NO_START} a5`]) {
    holdLock(lock, holder)
    reel.cvWriteFolder(dir, files(holder), { wait: 0 })
    assert.equal(readFileSync(path.join(dir, 'canvas.json'), 'utf8'), holder)
  }
  assert.deepEqual(readdirSync(design), ['changes'])
  assert.deepEqual(lockEntries(lock).filter((entry) => !/^\.gone-[0-9a-f]{16}$/.test(entry)), ['.gone-a3', '.gone-a4', '.gone-a5'])
  assert.equal(ownerOf(`${lock}.gone-a5`), `${process.pid} ${NO_START} a5\n`)
})

test("a run's lock and its asides stay out of the hub's working tree: git sees nothing, the gate's repo state stays clean, two folders get two locks", async () => {
  const hub = temp('hub')
  const git = (...args) => spawnSync('git', ['-C', hub, ...args], { encoding: 'utf8' })
  git('init', '-q')
  const design = path.join(hub, 'sigma', 'design')
  mkdirSync(path.join(design, 'changes'), { recursive: true })
  writeFileSync(path.join(design, 'changes', 'canvas.json'), '{}')
  git('add', '-A')
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'a hub')
  const lock = lockOf(design)
  const common = path.resolve(hub, git('rev-parse', '--git-common-dir').stdout.trim())
  assert.equal(path.dirname(lock), path.join(realpathSync(common), 'grimoire', 'locks'))
  // taken and released, then a stopped run's broken: an aside each, all in the git dir
  reel.takeFolderLock(path.join(design, 'changes'), { ...lockOptions, wait: 0 })()
  const stopped = deadPid()
  holdLock(lock, `${stopped} ${NO_START} stopped`)
  reel.cvWriteFolder(path.join(design, 'changes'), new Map([['canvas.json', Buffer.from('{}')]]), { wait: 0 })
  assert.equal(lockEntries(lock).length, 3)
  assert.equal(ownerOf(`${lock}.gone-stopped`), `${stopped} ${NO_START} stopped\n`)
  assert.equal(git('status', '--porcelain', '--untracked-files=all').stdout, '')
  assert.deepEqual(readdirSync(design), ['changes'])
  // the gate's own check of the hub: nothing uncommitted
  assert.deepEqual((await import('../../sigma/sigma.mjs')).repoState(design).dirty, [])
  // another folder of the same hub: a lock of its own; its owner names the folder it locks
  const other = reel.folderLockOf(path.join(hub, 'sigma', 'design', 'mobile'))
  assert.notEqual(other, lock)
  assert.equal(path.dirname(other), path.dirname(lock))
  const release = reel.takeFolderLock(path.join(design, 'mobile'), { ...lockOptions, wait: 0 })
  assert.equal(ownerOf(other).split('\n')[1], path.join(realpathSync(design), 'mobile'))
  release()
})

test('a folder outside a repo has its lock in the user’s state folder: $XDG_STATE_HOME, else the platform’s', () => {
  const state = temp('state')
  const was = process.env.XDG_STATE_HOME
  process.env.XDG_STATE_HOME = state
  try {
    const design = temp('design')
    const lock = lockOf(design)
    assert.equal(path.dirname(lock), path.join(state, 'grimoire', 'locks'))
    assert.match(path.basename(lock), /^[0-9a-f]{16}\.lock$/)
    reel.cvWriteFolder(path.join(design, 'changes'), new Map([['canvas.json', Buffer.from('{}')]]), { wait: 0 })
    assert.deepEqual(readdirSync(design), ['changes'])
    assert.equal(lockEntries(lock).length, 1)
  } finally {
    process.env.XDG_STATE_HOME = was
  }
  const outside = temp('outside')
  assert.equal(reel.lockHomeOf(outside, {}), process.platform === 'darwin' ? path.join(homedir(), 'Library', 'Application Support', 'grimoire', 'locks') : path.join(homedir(), '.local', 'state', 'grimoire', 'locks'))
  assert.equal(reel.lockHomeOf(outside, { XDG_STATE_HOME: 'relative/is/ignored' }), reel.lockHomeOf(outside, {}))
})

/** A repo of its own in a temp folder, with one commit: its path. */
const repoOf = (name) => {
  const hub = temp(name)
  const git = (...args) => assert.equal(spawnSync('git', ['-C', hub, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' }).status, 0)
  git('init', '-q')
  writeFileSync(path.join(hub, 'README'), 'a hub\n')
  git('add', '-A')
  git('commit', '-qm', 'a hub')
  return hub
}
/** Runs `run` with the environment's `vars` set (undefined: unset), then puts them back. */
const withEnv = (vars, run) => {
  const was = Object.fromEntries(Object.keys(vars).map((name) => [name, process.env[name]]))
  const put = (values) => {
    for (const [name, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
  put(vars)
  try {
    return run()
  } finally {
    put(was)
  }
}

test('a repo whose git dir cannot hold the locks has them in the user’s state folder; with neither, the take says which folder and both homes', { skip: process.getuid?.() === 0 ? 'root writes every folder' : false }, () => {
  const hub = repoOf('hub')
  const dotGit = path.join(hub, '.git')
  const target = path.join(hub, 'sigma', 'design', 'changes')
  const state = path.join(process.env.XDG_STATE_HOME, 'grimoire', 'locks')
  chmodSync(dotGit, 0o500)
  try {
    // the git dir is read-only: the lock goes to the state folder, where folderLockOf says it is
    const lock = reel.folderLockOf(target)
    assert.equal(path.dirname(lock), state)
    const release = reel.takeFolderLock(target, { ...lockOptions, wait: 0 })
    assert.match(ownerOf(lock), new RegExp(`^${process.pid} `))
    release()
    assert.deepEqual(lockEntries(lock).map((entry) => entry.replace(/[0-9a-f]{16}$/, '<token>')), ['.gone-<token>'])
    reel.clearFolderLock(target, {}, { now: Date.now() + 61 * 60 * 1000 })
    assert.deepEqual(lockEntries(lock), [])
    // the state folder cannot be made either: refused, naming the folder and both homes tried
    const shut = temp('shut')
    chmodSync(shut, 0o500)
    try {
      withEnv({ XDG_STATE_HOME: path.join(shut, 'state') }, () =>
        assert.throws(() => reel.takeFolderLock(target, { ...lockOptions, wait: 0 }), (error) => {
          assert.ok(error.message.startsWith(`run lock: the folder ${path.join(realpathSync(hub), 'sigma', 'design', 'changes')} has no home for its lock: `), error.message)
          for (const home of [path.join(realpathSync(dotGit), 'grimoire', 'locks'), path.join(shut, 'state', 'grimoire', 'locks')]) assert.ok(error.message.includes(home), `${error.message} names ${home}`)
          return true
        }),
      )
    } finally {
      chmodSync(shut, 0o755)
    }
  } finally {
    chmodSync(dotGit, 0o755)
  }
})

test('the lock home is the folder’s own repo, whatever GIT_DIR, GIT_COMMON_DIR, GIT_WORK_TREE and GIT_INDEX_FILE say (a hook, a submodule foreach)', () => {
  const hub = repoOf('hub')
  const other = repoOf('other')
  const target = path.join(hub, 'sigma', 'design', 'changes')
  mkdirSync(path.dirname(target), { recursive: true })
  const own = path.join(realpathSync(path.join(hub, '.git')), 'grimoire', 'locks')
  const otherGit = path.join(other, '.git')
  withEnv({ GIT_DIR: otherGit, GIT_COMMON_DIR: otherGit, GIT_WORK_TREE: other, GIT_INDEX_FILE: path.join(otherGit, 'index') }, () => {
    assert.equal(path.dirname(reel.folderLockOf(target)), own)
    assert.equal(reel.lockHomeOf(realpathSync(path.dirname(target))), own)
    reel.takeFolderLock(target, { ...lockOptions, wait: 0 })()
  })
  assert.equal(readdirSync(own).length, 1)
  assert.equal(existsSync(path.join(otherGit, 'grimoire')), false)
})

test('two spellings of one folder share one lock: a symlink to it and its real path; on a case-insensitive filesystem, two cases', () => {
  const design = temp('design')
  const real = path.join(design, 'changes')
  mkdirSync(real)
  const link = path.join(design, 'alias')
  symlinkSync(real, link)
  assert.equal(reel.folderLockOf(link), reel.folderLockOf(real))
  const release = reel.takeFolderLock(real, { ...lockOptions, wait: 0 })
  assert.equal(ownerOf(reel.folderLockOf(link)).split('\n')[1], realpathSync(real))
  assert.throws(() => reel.takeFolderLock(link, { ...lockOptions, wait: 0 }), /^Error: another writer has it \(pid \d+\): wait for it\. /)
  release()
  // a case-insensitive filesystem (macOS by default) finds a probe by its upper-cased name
  const folder = temp('case')
  writeFileSync(path.join(folder, 'probe'), '')
  if (!existsSync(path.join(folder, 'PROBE'))) return
  mkdirSync(path.join(folder, 'Plain', 'app'), { recursive: true })
  assert.equal(reel.folderLockOf(path.join(folder, 'plain', 'app')), reel.folderLockOf(path.join(folder, 'Plain', 'app')))
  assert.equal(reel.folderLockOf(path.join(folder, 'PLAIN', 'APP')), reel.folderLockOf(path.join(folder, 'Plain', 'app')))
  const held = reel.takeFolderLock(path.join(folder, 'Plain', 'app'), { ...lockOptions, wait: 0 })
  assert.throws(() => reel.takeFolderLock(path.join(folder, 'plain', 'app'), { ...lockOptions, wait: 0 }), /^Error: another writer has it \(pid \d+\): /)
  held()
})

test('folderLockOf names the lock the take will use, its folders not made yet, and makes nothing', () => {
  const hub = repoOf('hub')
  mkdirSync(path.join(hub, 'real'))
  symlinkSync(path.join(hub, 'real'), path.join(hub, 'link'))
  for (const target of [path.join(hub, 'sigma', 'design', 'changes'), path.join(hub, 'link', 'design', 'changes')]) {
    const lock = reel.folderLockOf(target)
    assert.equal(path.dirname(lock), path.join(realpathSync(path.join(hub, '.git')), 'grimoire', 'locks'))
    assert.equal(existsSync(path.dirname(target)), false)
    const before = lockEntries(lock)
    reel.takeFolderLock(target, { ...lockOptions, wait: 0 })()
    assert.deepEqual(lockEntries(lock).filter((entry) => !before.includes(entry)).map((entry) => entry.replace(/[0-9a-f]{16}$/, '<token>')), ['.gone-<token>'])
  }
  // outside a repo, with nothing of it there: the state folder's, the same once made
  const nowhere = path.join(temp('outside'), 'a', 'b', 'changes')
  const lock = reel.folderLockOf(nowhere)
  assert.equal(path.dirname(lock), path.join(process.env.XDG_STATE_HOME, 'grimoire', 'locks'))
  reel.takeFolderLock(nowhere, { ...lockOptions, wait: 0 })()
  assert.equal(lockEntries(lock).length, 1)
})

test('two breakers of a stopped run’s lock: one pauses between its read and its rename while the other breaks it and takes a new one; the paused one’s rename fails, and one run holds the lock', () => {
  const design = temp('design')
  const target = path.join(design, 'changes')
  const stopped = deadPid()
  const lock = holdLock(lockOf(design), `${stopped} ${NO_START} stopped`)
  let releaseC = null
  // B reads the stopped run's lock again, finds it the same, and pauses before its rename: C breaks it and takes it
  assert.throws(
    () => reel.takeFolderLock(target, { ...lockOptions, wait: 0, hooks: { beforeBreak: once(() => (releaseC = reel.takeFolderLock(target, { ...lockOptions, wait: 0 }))) } }),
    { message: `another writer has it (pid ${process.pid}): wait for it. Its lock is ${lock}: if pid ${process.pid} is not that run (ps -p ${process.pid} says what it is), remove that folder, then try again` },
  )
  assert.notEqual(releaseC, null)
  // B's rename aimed at the stopped run's aside, where C's break put it: it failed, and C's lock stands
  assert.match(ownerOf(lock), new RegExp(`^${process.pid} [0-9a-f]{8} [0-9a-f]{16}\n`))
  assert.equal(ownerOf(`${lock}.gone-stopped`), `${stopped} ${NO_START} stopped\n`)
  assert.deepEqual(lockEntries(lock), ['', '.gone-stopped'])
  const cToken = ownerOf(lock).split(' ')[2].split('\n')[0]
  releaseC()
  assert.deepEqual(lockEntries(lock), [`.gone-${cToken}`, '.gone-stopped'].sort())
  assert.deepEqual(readdirSync(design), [])
})

test('a breaker that judges a live run stopped and pauses after its read, while that run releases and another takes the lock, never moves the new lock: a released lock’s aside stays taken', () => {
  const design = temp('design')
  const target = path.join(design, 'changes')
  const lock = lockOf(design)
  // A: a live run with a pid of its own; B judges A's pid stopped (as from another pid namespace), and no other
  const aPid = process.ppid
  const releaseA = reel.takeFolderLock(target, { ...lockOptions, wait: 0, pid: aPid })
  const aOwns = ownerOf(lock)
  const aToken = aOwns.split(' ')[2].split('\n')[0]
  let releaseC = null
  assert.throws(
    () =>
      reel.takeFolderLock(target, {
        ...lockOptions,
        wait: 0,
        check: { isAlive: (pid) => pid !== aPid },
        hooks: {
          beforeBreak: once(() => {
            releaseA()
            releaseC = reel.takeFolderLock(target, { ...lockOptions, wait: 0 })
          }),
        },
      }),
    { message: `another writer has it (pid ${process.pid}): wait for it. Its lock is ${lock}: if pid ${process.pid} is not that run (ps -p ${process.pid} says what it is), remove that folder, then try again` },
  )
  // B's rename aimed at A's aside, which A's release left taken: it failed, and only C holds the lock
  assert.notEqual(releaseC, null)
  assert.match(ownerOf(lock), new RegExp(`^${process.pid} [0-9a-f]{8} [0-9a-f]{16}\n`))
  assert.equal(ownerOf(`${lock}.gone-${aToken}`), aOwns)
  assert.deepEqual(lockEntries(lock), ['', `.gone-${aToken}`])
  const cToken = ownerOf(lock).split(' ')[2].split('\n')[0]
  releaseC()
  assert.deepEqual(lockEntries(lock), [`.gone-${aToken}`, `.gone-${cToken}`].sort())
})

test('a folder made to be renamed into place goes when its owner cannot be written', () => {
  const design = temp('design')
  const target = path.join(design, 'changes')
  const lock = lockOf(design)
  const full = Object.assign(new Error('no space left on device'), { code: 'ENOSPC' })
  assert.throws(
    () =>
      reel.takeFolderLock(target, {
        ...lockOptions,
        wait: 0,
        hooks: {
          writeOwner: () => {
            throw full
          },
        },
      }),
    full,
  )
  assert.deepEqual(lockEntries(lock), [])
  assert.deepEqual(readdirSync(design), [])
})

test('a recovery never throws: a lock it cannot read is left as it is, with a warning', { skip: process.getuid?.() === 0 ? 'root reads every folder' : false }, () => {
  const design = temp('design')
  const target = path.join(design, 'changes')
  const lock = holdLock(lockOf(design), `${deadPid()} ${NO_START} stopped`)
  chmodSync(lock, 0o000)
  const warned = []
  try {
    reel.clearFolderLock(target, {}, { warn: (line) => warned.push(line) })
  } finally {
    chmodSync(lock, 0o755)
  }
  assert.equal(warned.length, 1)
  assert.match(warned[0], new RegExp(`^run lock: ${lock.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} is left as it is, it could not be read or removed: EACCES`))
  assert.deepEqual(lockEntries(lock), [''])
})

test('a breaker that read a stopped run’s lock while another broke it and took a new one reads it again, and never moves the new one', () => {
  const design = temp('design')
  const target = path.join(design, 'changes')
  const lock = holdLock(lockOf(design), `${deadPid()} ${NO_START} stopped`)
  let releaseC = null
  assert.throws(() => reel.takeFolderLock(target, { ...lockOptions, wait: 0, hooks: { staleSeen: once(() => (releaseC = reel.takeFolderLock(target, { ...lockOptions, wait: 0 }))) } }), /^Error: another writer has it \(pid \d+\): wait for it\. Its lock is /)
  assert.match(ownerOf(lock), new RegExp(`^${process.pid} `))
  releaseC()
  assert.deepEqual(lockEntries(lock).filter((entry) => !/^\.gone-[0-9a-f]{16}$/.test(entry)), ['.gone-stopped'])
})

test('an aside in the way of the very lock it should take is refused, naming both', () => {
  const design = temp('design')
  const target = path.join(design, 'changes')
  const lock = holdLock(lockOf(design), `${deadPid()} ${NO_START} stopped`)
  const aside = `${lock}.gone-stopped`
  mkdirSync(aside)
  writeFileSync(path.join(aside, 'owner'), 'another\n')
  assert.throws(() => reel.takeFolderLock(target, { ...lockOptions, wait: 0 }), {
    message: `another writer has it: its lock ${lock} was left by a run that stopped, and ${aside} stands where it is set aside: remove ${aside}, then try again`,
  })
  rmSync(aside, { recursive: true })
  reel.takeFolderLock(target, { ...lockOptions, wait: 0 })()
  assert.deepEqual(lockEntries(lock).filter((entry) => !/^\.gone-[0-9a-f]{16}$/.test(entry)), ['.gone-stopped'])
})

test('a lock folder with no owner (an earlier form’s) is waited for while young, then broken; nothing is ever renamed onto it', () => {
  const design = temp('design')
  const target = path.join(design, 'changes')
  const lock = lockOf(design)
  mkdirSync(lock, { recursive: true })
  assert.throws(() => reel.takeFolderLock(target, { ...lockOptions, wait: 0 }), {
    message: `another writer has it (a run starting up): wait for it. Its lock is ${lock}: if it is older than 30 s, remove that folder, then try again`,
  })
  assert.deepEqual(readdirSync(lock), [])
  const old = new Date(Date.now() - 60_000)
  utimesSync(lock, old, old)
  const release = reel.takeFolderLock(target, { ...lockOptions, wait: 0 })
  assert.match(ownerOf(lock), new RegExp(`^${process.pid} `))
  release()
  assert.deepEqual(lockEntries(lock).map((entry) => entry.replace(/[0-9a-f]{16}$/, '<token>')), ['.gone-<token>'])
  // one with something in it but no owner: set aside by its inode
  mkdirSync(lock)
  writeFileSync(path.join(lock, 'owner'), '')
  utimesSync(lock, old, old)
  reel.takeFolderLock(target, { ...lockOptions, wait: 0 })()
  assert.deepEqual(lockEntries(lock).filter((entry) => !/^\.gone-[0-9a-f]{16}$/.test(entry)).map((entry) => entry.replace(/\d+$/, '<inode>')), ['.gone-i<inode>'])
})

test("a process's start and state on Linux are /proc/<pid>/stat's fields 22 and 3, counted after the command's last bracket", () => {
  const rest = (state, start) => `${state} 1 4242 4242 0 -1 4194560 300 0 0 0 12 3 0 0 20 0 1 0 ${start} 10485760 900 18446744073709551615`
  assert.equal(reel.procStatStart(`4242 (node) ${rest('S', 987654)}`), '987654')
  // a command holding spaces and brackets
  assert.equal(reel.procStatStart(`4242 (my (odd) name ) ${rest('S', 123)}`), '123')
  assert.equal(reel.procStatStart(`4242 (a) b) c) ${rest('R', 55)}`), '55')
  assert.equal(reel.procStatStart('4242 (cut short) S 1'), null)
  assert.equal(reel.procStatStart('no brackets'), null)
  // the state: a zombie is Z
  assert.equal(reel.procStatState(`4242 (node) ${rest('S', 1)}`), 'S')
  assert.equal(reel.procStatState(`4242 (a) Z b) ${rest('Z', 1)}`), 'Z')
  assert.equal(reel.procStatState('4242 (gone)'), null)
  assert.equal(reel.procStatState('no brackets'), null)
})

test('a run whose start cannot be read is named `<pid>-nostart`, and what follows it is never read as a start', () => {
  assert.equal(reel.runName(4242, () => null), '4242-nostart')
  assert.equal(reel.runName(4242, () => '0a1b2c3d'), '4242-0a1b2c3d')
  assert.deepEqual(reel.leftoverName('4242-nostart-0a1b2c3d'), { pid: 4242, start: null, stamp: null })
  assert.deepEqual(reel.leftoverName('4242-nostart-1765447200000'), { pid: 4242, start: null, stamp: 1765447200000 })
  assert.deepEqual(reel.leftoverName('4242-0a1b2c3d-1765447200000'), { pid: 4242, start: '0a1b2c3d', stamp: 1765447200000 })
  assert.deepEqual(reel.leftoverName('4242-1765447200000'), { pid: 4242, start: null, stamp: 1765447200000 })
  // a folder made aside by a run with no start, then its pid reused: kept while its pid runs
  const design = temp('design')
  const lock = lockOf(design)
  mkdirSync(`${lock}.tmp-${process.pid}-nostart-0a1b2c3d`, { recursive: true })
  reel.clearFolderLock(path.join(design, 'changes'))
  assert.deepEqual(lockEntries(lock), [`.tmp-${process.pid}-nostart-0a1b2c3d`])
})

test('what stopped runs left of a lock goes on the next recovery: the lock, the folders made aside; a lock’s aside is kept an hour, even one a crash left before its cleanup', () => {
  const design = temp('design')
  const dir = path.join(design, 'changes')
  const lock = lockOf(design)
  const dead = deadPid()
  const own = reel.processStartOf(process.pid)
  holdLock(lock, `${dead} ${NO_START} stopped`)
  for (const name of [`.tmp-${dead}-${NO_START}-0a0b0c0d`, `.tmp-${dead}-nostart-0c0d0e0f`]) mkdirSync(`${lock}${name}`)
  const live = `.tmp-${process.pid}-${own}-2a2b2c2d`
  mkdirSync(`${lock}${live}`)
  // a crash between a release's rename aside and its cleanup
  const crashed = '.gone-0123456789abcdef'
  mkdirSync(`${lock}${crashed}`)
  writeFileSync(path.join(`${lock}${crashed}`, 'owner'), `${dead} ${NO_START} 0123456789abcdef\n`)
  reel.cvRecover(dir)
  assert.deepEqual(lockEntries(lock), [crashed, '.gone-stopped', live].sort())
  // a lock taken and released beside them: its aside is kept too
  reel.takeFolderLock(dir, { ...lockOptions, wait: 0 })()
  const released = lockEntries(lock).filter((entry) => ![crashed, '.gone-stopped', live].includes(entry))
  assert.equal(released.length, 1)
  assert.match(released[0], /^\.gone-[0-9a-f]{16}$/)
  // an hour on, the asides go
  reel.clearFolderLock(dir, {}, { now: Date.now() + 61 * 60 * 1000 })
  assert.deepEqual(lockEntries(lock), [live])
  assert.deepEqual(readdirSync(design), [])
})

test("main's canvas is read from git with its folder taken literally: a name that reads as pathspec magic; never from outside the hub", () => {
  const hub = temp('hub')
  const git = (...args) => assert.equal(spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd: hub }).status, 0)
  git('init', '-q', '-b', 'main')
  // `:art` read as a pathspec is `art`: its colon the start of magic
  for (const folder of [':art', 'art']) {
    mkdirSync(path.join(hub, folder, 'shop', 'screens', 'project'), { recursive: true })
    writeFileSync(path.join(hub, folder, 'shop', 'sigma.json'), `{"from":"${folder}"}`)
    writeFileSync(path.join(hub, folder, 'shop', 'screens', 'project', 'canvas.json'), '{}')
  }
  git('add', '.')
  git('commit', '-q', '-m', 'main')
  const read = reel.cvFromGit(hub, ':art/shop')
  assert.equal(typeof read, 'object', read)
  assert.deepEqual([...read.files.keys()].sort(), ['screens/project/canvas.json', 'sigma.json'])
  assert.equal(read.files.get('sigma.json').toString('utf8'), '{"from":":art"}')
  // a folder that climbs out of the hub, or an absolute one, is never read
  for (const rel of ['../shop', 'art/../../shop', '/shop']) assert.equal(reel.cvFromGit(hub, rel), `the app canvas's folder ${rel} is not inside the hub: main's canvas is read from the hub's git`)
})
