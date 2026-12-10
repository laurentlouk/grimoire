// grimoire · tests for the changes canvas's parts (src/reel/changes-canvas.ts), through the reel's
// exports: what an after artboard outlines against its before (cvOutline), each state's frame as
// Sigma writes it (drawn by a model, or still to draw; alone, or on a sheet), the folder written whole
// or not at all (cvWriteFolder), and a canvas with nothing to show (changesCanvas). The artboards are
// invented, a few elements each. No browser, no Sigma.
//   Run:  node tools/reel/tests/changes-canvas.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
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
    'shop/ios/home': { shown: true, before: 'changes/shop.home.before.dc.html', noBefore: null, after: 'changes/shop.home.after.dc.html', w: 390, h: 844, outlined: [], toDraw: true, brief: '/hub/captures/shop/draw/home/index.json' },
    'shop/ios/cart': { shown: true, before: null, noBefore: 'main never drew it', after: 'changes/shop.cart.after.dc.html', w: 390, h: 844, outlined: [], toDraw: false, brief: null },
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
  assert.deepEqual(outcomes.get('shop/ios/list--b'), { shown: true, before: 'changes/shop.list--b.before.dc.html', noBefore: null, after: 'changes/shop.list--b.after.dc.html', w: 390, h: 900, outlined: ['0.0.0'], toDraw: false, brief: null })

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
    assert.match(error.message, /^EXDEV: the new canvas could not go in; the old canvas could not be put back either, it waits in \S+\.changes\.old-\d+-\d+ for the next run: EBUSY: the old canvas could not come back$/)
    return true
  })
  assert.ok(!existsSync(dir))
  // the next run's recovery (this process has ended by then) puts it back before anything else
  reel.cvRecover(dir, { alive: () => false })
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
  assert.match(warned[0], /^reel: the changes canvas is written, but its old copy \S+\.changes\.old-\d+-\d+ could not be removed \(the next run removes it\): EPERM: not removed$/)
  // this run still runs: its old copy is kept; the next run removes it
  reel.cvRecover(dir)
  assert.equal(readdirSync(design).length, 2)
  reel.cvRecover(dir, { alive: () => false })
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
const nobodyRuns = { alive: () => false }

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
  assert.deepEqual([reel.cvPidAlive(process.pid), reel.cvPidAlive(deadPid()), reel.cvPidAlive(0), reel.cvPidAlive(Number.NaN)], [true, false, false, false])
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
