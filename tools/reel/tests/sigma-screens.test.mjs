// grimoire · tests for video out's screens from Sigma (src/reel/sigma-screens.ts, changes-canvas.ts):
// `reel facts out --sigma <hub> --design <folder>`, with a fake `sigma` (fixtures/sigma/fake-sigma.mjs,
// run as REEL_SIGMA) that copies the fixture capture (fixtures/sigma/capture: latest.json, one clip)
// and writes the app's canvas again as Sigma does, each changed frame left to draw
// (fixtures/sigma/design/branch); it lists those frames with their briefs (`to-draw`). The session's
// model pass is the fixture's drawings (fixtures/sigma/design/drawn), copied over the frames left to
// draw, then `facts out --drawn`. The hub is a temp git repo whose HEAD holds main's canvas
// (fixtures/sigma/design/main); its shop app is a git repo on the run branch, its board captured
// before the run, its watch app of kind none. Real Sigma never runs.
//   • the recapture leaves the changed frames to draw: the canvas shows their boxes, the chapter has
//     rows, and the frames are printed with their briefs; --drawn with no recapture before it;
//   • after the model pass, --drawn: the changes canvas in the design folder (before from git, after
//     from the hub, what changed outlined, a new screen, a failed one noted), one side-by-side scene
//     per drawn screen from its artboards, its clip after it, the rest as rows; no picture kept;
//     Sigma's gate lock held through the recapture only, never called again but for its list of
//     frames to draw; design.mjs check passes on it and on the design around it;
//   • a preview: the scenes in its order, and what it left to the gate as one row;
//   • a state with no earlier tree that is not new; a component's own story; no app canvas; no --design;
//   • no hub, Sigma not set up, an app of kind none, an app named like an option: the chapter says why;
//   • the gate lock held by a live gate (waited for), by a dead one (broken); a busy machine;
//   • a signal mid-recapture: Sigma and its children killed, the gate lock removed, exit 130 or 143;
//   • a checkout off the run branch, a run that landed nothing there, no base recorded;
//   • nothing to capture again, a board not built, a failed recapture, a record from an earlier one;
//   • a bad --sigma.
//   Run:  node tools/reel/tests/sigma-screens.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { FIXTURES, REEL, ROOT, reel, runCli, temp } from './support.mjs'

/** A folder's entries but a released lock's aside (`.<name>.lock.gone-<token>`), which the run lock keeps an hour (src/sigma/gate/run-lock.ts). */
const listed = (dir) => readdirSync(dir).filter((entry) => !/\.lock\.gone-[0-9a-f]{16}$/.test(entry))


const RUN = '20261201-090000-ledger-clean'
const CAPTURE = path.join(FIXTURES, 'sigma', 'capture')
const FAKE = path.join(FIXTURES, 'sigma', 'fake-sigma.mjs')
const MAIN_CANVAS = path.join(FIXTURES, 'sigma', 'design', 'main')
const BRANCH_CANVAS = path.join(FIXTURES, 'sigma', 'design', 'branch')
const DRAWN_CANVAS = path.join(FIXTURES, 'sigma', 'design', 'drawn')
const TO_DRAW_MARK = 'data-sigma-draw="to draw"'
const DESIGN = path.join('docs', 'specs', '2026-12-10-shop.design')
const DESIGN_CLI = path.join(ROOT, 'scripts', 'design.mjs')
const RUN_BRANCH = 'grimoire/shop-run'
const FACTS_USAGE = 'reel facts out --run <run dir> [--recap <recap.json>] [--root <dir>] [--sigma <hub> --design <folder> [--drawn]]'
const NO_HUB = 'no Sigma hub was given: facts out reads the screens with --sigma <hub>'
const KIND_NONE = 'its kind is none: Sigma captures React Native, Next and Vite apps only'
const SHOP = { name: 'shop', repo: 'shop', kind: 'react-native', build: 'sigma/shop.build.json', capture: 'sigma/shop.capture.json' }
const WATCH = { name: 'watch', repo: '.', kind: 'none', build: 'sigma/watch.build.json' }
const STATE = (id, via) => ({ id, platforms: ['ios'], via: [via] })
const STATES = JSON.stringify({
  shop: {
    changed: ['src/cart/Cart.tsx', 'src/checkout/Promo.tsx', 'src/checkout/Summary.tsx'],
    states: [STATE('checkout--summary', 'src/checkout/Summary.tsx'), STATE('checkout--promo', 'src/checkout/Promo.tsx'), STATE('cart--empty', 'src/cart/Cart.tsx'), STATE('cart--full', 'src/cart/Cart.tsx')],
    unreached: [],
    unmapped: [],
  },
})

/** The board as it stood before the run: the summary and the cart captured, the promo code no state yet. */
const STORY = (id, title, name, hash, extra = {}) => ({ id, title, name, level: 'screen', platform: 'ios', status: 'captured', image: hash ? { hash, width: 9, height: 16 } : null, failure: null, clip: null, ...extra })
const BOARD = [STORY('checkout--summary', 'Checkout', 'Summary', '51174918fc0d1b7e'), STORY('cart--empty', 'Cart', 'Empty', 'a116d80a41fe6372'), STORY('cart--full', 'Cart', 'Full', '5255d41ade7b3f79')]

function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}

/** The short sha of `ref` in `cwd`, as the changes canvas names its before. */
const shortSha = (cwd, ref) => git(cwd, 'rev-parse', '--short', `${ref}^{commit}`)

/**
 * A hub: its config (`sigma: false` leaves the block out), the shop app's repo on the run branch one
 * commit past main, and its board's manifest (`board`). The hub is a git repo whose HEAD holds main's
 * canvas of the shop app (`canvas: false`: none) in `designAt`; `design`, the design folder the sigma
 * block names (a function of the hub: an absolute one), else none.
 */
function makeHub({ sigma = true, apps = [SHOP, WATCH], board = BOARD, canvas = true, design = null, designAt = 'sigma/design' } = {}) {
  const hub = temp('hub')
  git(hub, 'init', '-q', '-b', 'main')
  writeFileSync(path.join(hub, '.gitignore'), '/shop/\n/sigma/captures/\n')
  if (canvas) cpSync(MAIN_CANVAS, path.join(hub, ...designAt.split('/')), { recursive: true })
  const shop = path.join(hub, 'shop')
  mkdirSync(path.join(shop, 'src'), { recursive: true })
  git(shop, 'init', '-q', '-b', 'main')
  writeFileSync(path.join(shop, 'src', 'Summary.tsx'), 'export const total = 1\n')
  git(shop, 'add', '.')
  git(shop, 'commit', '-q', '-m', 'the base')
  git(shop, 'checkout', '-q', '-b', RUN_BRANCH)
  writeFileSync(path.join(shop, 'src', 'Summary.tsx'), 'export const total = 2\n')
  git(shop, 'commit', '-q', '-am', 'the run')
  const named = typeof design === 'function' ? design(hub) : design
  const config = { repos: [{ name: 'shop', path: 'shop' }], ...(sigma ? { sigma: { out: 'sigma/captures', apps, ...(named === null ? {} : { design: named }) } } : {}) }
  writeFileSync(path.join(hub, 'grimoire.config.json'), JSON.stringify(config))
  mkdirSync(path.join(hub, 'sigma'), { recursive: true })
  writeFileSync(path.join(hub, 'sigma', 'shop.capture.json'), JSON.stringify({ outDir: 'sigma/captures/shop' }))
  mkdirSync(path.join(hub, 'sigma', 'captures', 'shop'), { recursive: true })
  writeFileSync(path.join(hub, 'sigma', 'captures', 'shop', 'manifest.json'), JSON.stringify({ version: 1, stories: board }))
  git(hub, 'add', '.')
  git(hub, 'commit', '-q', '-m', "main's canvas")
  return { hub, shop }
}

/** The clean run's folder, its tasks landed in `repo` on `runBranch` (null: not recorded), and a recap naming `base` (null: none). */
function makeRun({ repo = 'shop', runBranch = RUN_BRANCH, base = 'main' } = {}) {
  const dir = path.join(temp('runs'), RUN)
  cpSync(path.join(FIXTURES, 'runs', RUN), dir, { recursive: true })
  const file = path.join(dir, 'landed.jsonl')
  const landed = readFileSync(file, 'utf8').trim().split('\n').map((l) => ({ ...JSON.parse(l), repo, ...(runBranch ? { runBranch } : {}) }))
  writeFileSync(file, `${landed.map((r) => JSON.stringify(r)).join('\n')}\n`)
  const recap = path.join(temp('recap'), 'recap.json')
  writeFileSync(recap, JSON.stringify({ schema: 1, kind: 'recap', id: RUN, title: 'Shop', ...(base ? { base } : {}), drift: [], counts: {} }))
  return { dir, recap }
}

/** The reel CLI, its stderr readable while it runs (`said()`). */
function startReel(args, env) {
  const child = spawn(process.execPath, [REEL, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (d) => (stdout += d))
  child.stderr.on('data', (d) => (stderr += d))
  const done = new Promise((resolve) => child.on('close', (code) => resolve({ code, stdout, stderr, child })))
  return { child, done, said: () => stderr }
}

/** Resolves once `ready()` holds, checking every 50 ms; fails past 60 s. */
async function until(ready, what) {
  for (const t0 = Date.now(); !ready(); await new Promise((r) => setTimeout(r, 50))) assert.ok(Date.now() - t0 < 60000, `never: ${what}`)
}

/**
 * The session's model pass, as the fixture draws it: each artboard of the hub's shop canvas whose
 * frame is still to draw takes the fixture's drawing. Returns the artboards it drew.
 */
function modelPass(hub) {
  const dir = path.join(hub, 'sigma', 'design', 'shop', 'screens', 'project')
  const drawn = path.join(DRAWN_CANVAS, 'shop', 'screens', 'project')
  if (!existsSync(dir)) return []
  const waiting = readdirSync(dir).filter((file) => file.endsWith('.dc.html') && readFileSync(path.join(dir, file), 'utf8').includes(TO_DRAW_MARK) && existsSync(path.join(drawn, file)))
  for (const file of waiting) cpSync(path.join(drawn, file), path.join(dir, file))
  return waiting.sort()
}

/**
 * `reel facts out` with the fake sigma: its three files, the calls Sigma got, and where the gate lock
 * is. When it prints frames to draw, the model pass draws them and `facts out --drawn` runs, as the
 * skill does (`pass: false`: it stops before). `first`: the files the first run wrote, its stderr and
 * what the model pass drew; `drawnRun`: the second run. `design`: the design folder, from the root
 * (null: no --design). `root`: a root made beforehand. `beside` runs while it does.
 */
async function screensOut({ hub = null, run = makeRun(), env = noEnv, beside = null, design = DESIGN, root = temp('root'), pass = true } = {}) {
  const log = path.join(temp('log'), 'calls.jsonl')
  const lock = path.join(temp('lock'), 'gate.lock')
  const args = ['facts', 'out', '--run', run.dir, '--root', root, '--recap', run.recap, ...(hub ? ['--sigma', hub] : []), ...(hub && design ? ['--design', path.join(root, design)] : [])]
  const fullEnv = {
    ...process.env,
    CLAUDE_CONFIG_DIR: temp('claude'),
    REEL_SIGMA: FAKE,
    REEL_WAIT_LOCKS: '',
    REEL_WAIT_TIMEOUT: '',
    FAKE_SIGMA_LOG: log,
    FAKE_SIGMA_CAPTURE: CAPTURE,
    FAKE_SIGMA_STATES: STATES,
    FAKE_SIGMA_DESIGN: BRANCH_CANVAS,
    SIGMA_GATE_LOCK_DIR: lock,
    ...env(lock),
  }
  const reelRun = startReel(args, fullEnv)
  if (beside) await beside(lock, reelRun.said)
  const r = await reelRun.done
  assert.equal(r.code, 0, r.stderr)
  const dir = path.join(root, '.grimoire', 'reels', `${RUN}-out`)
  const read = (name) => JSON.parse(readFileSync(path.join(dir, name), 'utf8'))
  const first = { stderr: r.stderr, facts: read('facts.json'), skeleton: read('skeleton.json'), drew: [] }
  let drawnRun = null
  if (pass && r.stderr.includes('reel: to draw:')) {
    first.drew = modelPass(hub)
    drawnRun = await startReel([...args, '--drawn'], fullEnv).done
    assert.equal(drawnRun.code, 0, drawnRun.stderr)
  }
  const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []
  // the same call again: its arguments edited, its environment added to
  const rerun = (edit = (a) => a, more = {}) => runCli(edit(args), { ...fullEnv, ...more })
  return { r, drawnRun, first, rerun, dir, root, lock, calls, changes: path.join(root, DESIGN, 'changes'), facts: read('facts.json'), skeleton: read('skeleton.json'), cards: read('cards.json') }
}
const noEnv = () => ({})

/** The screens items, compact: [kind, text, why] (why: the cause, else the detail, else what is missing). */
const screensOf = (facts) => facts.items.filter((i) => i.group === 'screens').map((i) => [i.kind, i.text, i.cause ?? i.detail ?? i.missing])
const chapterOf = (skeleton) => skeleton.chapters.find((c) => c.id === 'screens').scenes
const callsOf = (calls) => calls.map((c) => [c.cmd, ...c.args])
const fixtureBytes = (name) => readFileSync(path.join(CAPTURE, name))
/** Every file under a folder, from it, sorted. */
const filesUnder = (dir, under = '') => readdirSync(path.join(dir, under), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(dir, path.join(under, e.name)) : [path.join(under, e.name)])).sort()
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))
const canvasText = (side, file) => readFileSync(path.join({ main: MAIN_CANVAS, branch: BRANCH_CANVAS, drawn: DRAWN_CANVAS }[side], 'shop', 'screens', 'project', file), 'utf8')
/** `design.mjs check` on a folder: its exit code and what it printed. */
const designCheck = (folder) => spawnSync(process.execPath, [DESIGN_CLI, 'check', folder], { encoding: 'utf8' })
const FROM_REEL = `../../../${DESIGN}/changes`
const SUMMARY = { before: 'shop.checkout--summary.before.dc.html', after: 'shop.checkout--summary.after.dc.html' }
const PROMO = 'shop.checkout--promo.after.dc.html'
const OUTLINE = '[data-sigma-changed]{outline:3px solid #e5484d;outline-offset:-3px}'
const FAILED_WHY = 'timeout: did not settle: 40 screenshots in 20000 ms without 3 identical in a row'

/** A root whose design folder already holds a canvas of its own: one artboard, the changes canvas beside it. */
function rootWithDesign() {
  const root = temp('root')
  const folder = path.join(root, DESIGN)
  mkdirSync(folder, { recursive: true })
  writeFileSync(path.join(folder, 'Main.dc.html'), canvasText('branch', 'cart--empty.dc.html').replace('<link rel="stylesheet" href="ds/shop/tokens.css">\n', ''))
  writeFileSync(path.join(folder, 'canvas.json'), JSON.stringify({ v: 3, title: 'Shop', boards: { 'Main.dc.html': { x: 0, y: 0, w: 390, h: 844 } }, order: ['Main.dc.html'], notes: {}, designSystems: [] }))
  writeFileSync(path.join(folder, 'design.json'), JSON.stringify({ schema: 1, spec: null, canvas: null, assets: {}, boards: { 'Main.dc.html': { role: 'new', state: null, route: null } } }))
  return root
}

test('the recapture leaves the changed frames to draw: their boxes on the canvas, rows in the chapter, each printed with its brief', async () => {
  const { hub } = makeHub()
  const { r, dir, facts, skeleton, calls, changes, first } = await screensOut({ hub, root: rootWithDesign(), pass: false })
  const brief = path.join(realpathSync(hub), 'sigma', 'captures', 'shop', 'draw', 'checkout--summary', 'index.json')
  const artboard = (id) => path.join(realpathSync(hub), 'sigma', 'design', 'shop', 'screens', 'project', `${id}.dc.html`)
  const noBrief = 'no brief: run sigma init again, or capture the state'
  const toDraw = (why) => `its frame is still to draw (${why}): run the model pass on it, then facts out again with --drawn`
  assert.deepEqual(screensOf(facts), [
    ['changed', 'Checkout · Summary (shop, ios)', 'changed, reached by src/checkout/Summary.tsx'],
    ['new', 'Checkout · Promo code (shop, ios)', 'a new state, reached by src/checkout/Promo.tsx'],
    ['capture-failed', 'Cart · Full (shop, ios)', FAILED_WHY],
    ['unchanged', 'shop: 1 state captured again, unchanged', 'Cart · Empty (ios)'],
    ['cannot-capture', 'watch: no screens', KIND_NONE],
  ])
  const items = facts.items.filter((i) => i.group === 'screens')
  assert.deepEqual(items.slice(0, 2).map((i) => [i.missing, i.screen ?? null]), [
    [toDraw(`brief ${brief}`), null],
    [toDraw(noBrief), null],
  ])
  // the session is told which frames to draw, each with its artboard (frames that share one go to one
  // subagent), and what to run after
  assert.deepEqual(r.stderr.split('\n').filter((line) => line.startsWith('reel: to draw') || line.startsWith('reel: draw ')), [
    `reel: to draw: shop/checkout--summary (ios): brief ${brief}; artboard ${artboard('checkout--summary')}`,
    `reel: to draw: shop/checkout--promo (ios): ${noBrief}; artboard ${artboard('checkout--promo')}`,
    "reel: draw them with the sigma skill's model pass, then run facts out again with --drawn: it captures nothing, and shows the frames as drawn",
  ])
  assert.deepEqual(first.drew, [])
  // no scene yet: every item is a row
  assert.deepEqual(chapterOf(skeleton).map((scene) => scene.kind), ['status', 'status'])

  // the canvas: main's drawing before, the box Sigma left after, never outlined; the note names the briefs
  assert.equal(readFileSync(path.join(changes, SUMMARY.before), 'utf8'), canvasText('main', 'checkout--summary.dc.html').replaceAll('"ds/shop/', '"ds/shop-main/'))
  assert.equal(readFileSync(path.join(changes, SUMMARY.after), 'utf8'), canvasText('branch', 'checkout--summary.dc.html'))
  assert.equal(readFileSync(path.join(changes, PROMO), 'utf8'), canvasText('branch', 'checkout--promo.dc.html'))
  assert.equal(
    readJson(path.join(changes, 'canvas.json')).notes['left-shop'].text,
    `Before: main at ${shortSha(hub, 'main')}\nTo draw, by the model pass:\n- Checkout · Summary (ios): brief ${brief}\n- Checkout · Promo code (ios): ${noBrief}\nLeft off:\n- Cart · Full (ios): its capture failed: ${FAILED_WHY}`,
  )
  assert.equal(designCheck(changes).status, 0)

  // what the recapture found is kept beside the reel; Sigma listed the frames to draw once
  const args = ['--hub', hub, '--app', 'shop']
  assert.deepEqual(callsOf(calls), [['states', ...args, '--since', 'main', '--preview'], ['recapture', ...args, '--since', 'main', '--preview'], ['to-draw', ...args, '--json']])
  assert.ok(existsSync(path.join(dir, 'sigma-pass.json')))
})

test('--drawn with no recapture before it says so, and captures nothing; without --design it is refused', async () => {
  const { hub } = makeHub()
  const run = makeRun()
  const root = temp('root')
  const log = path.join(temp('log'), 'calls.jsonl')
  const env = { ...process.env, CLAUDE_CONFIG_DIR: temp('claude'), REEL_SIGMA: FAKE, REEL_WAIT_LOCKS: '', REEL_WAIT_TIMEOUT: '', FAKE_SIGMA_LOG: log }
  const base = ['facts', 'out', '--run', run.dir, '--root', root, '--recap', run.recap, '--sigma', hub]
  const r = await runCli([...base, '--design', path.join(root, DESIGN), '--drawn'], env)
  assert.equal(r.code, 0, r.stderr)
  const facts = readJson(path.join(root, '.grimoire', 'reels', `${RUN}-out`, 'facts.json'))
  assert.deepEqual(screensOf(facts), [['not-read', 'No before and after', 'no facts out with --sigma and --design recorded what its recapture found here: run it without --drawn first']])
  assert.ok(!existsSync(log), 'Sigma is never called')
  const refused = await runCli([...base, '--drawn'], env)
  assert.equal(refused.code, 2)
  assert.equal(refused.stderr, `reel: --drawn is read with --sigma and --design: it draws the changes canvas again from the frames the model pass drew\nusage: ${FACTS_USAGE}\n`)
})

test('after the model pass, --drawn: the changes canvas in the design folder, a side-by-side scene per drawn screen, its clip after it, the rest as rows', async () => {
  const { hub } = makeHub()
  const out = await screensOut({ hub, root: rootWithDesign() })
  const { r, drawnRun, first, facts, skeleton, cards, calls, dir, lock, changes } = out
  assert.deepEqual(first.drew, ['checkout--promo.dc.html', 'checkout--summary.dc.html'])
  assert.ok(!drawnRun.stderr.includes('reel: to draw'), drawnRun.stderr)
  const before = `Before: main at ${shortSha(hub, 'main')}`
  assert.deepEqual(screensOf(facts), [
    ['changed', 'Checkout · Summary (shop, ios)', 'changed, reached by src/checkout/Summary.tsx; 3 elements outlined'],
    ['new', 'Checkout · Promo code (shop, ios)', 'a new state, reached by src/checkout/Promo.tsx'],
    ['capture-failed', 'Cart · Full (shop, ios)', FAILED_WHY],
    ['unchanged', 'shop: 1 state captured again, unchanged', 'Cart · Empty (ios)'],
    ['cannot-capture', 'watch: no screens', KIND_NONE],
  ])
  const items = facts.items.filter((i) => i.group === 'screens')
  assert.deepEqual(items[0].screen, { app: 'shop', platform: 'ios', state: 'checkout--summary', title: 'Checkout · Summary', before: `${FROM_REEL}/${SUMMARY.before}`, noBefore: null, after: `${FROM_REEL}/${SUMMARY.after}`, outlined: ['0.1.1', '0.2', '0.3.0'], isNew: false, clip: 'screens/66c572b45e87e16b.mp4', tall: false, scene: 'screens-shot-1' })
  assert.deepEqual(items[1].screen, { app: 'shop', platform: 'ios', state: 'checkout--promo', title: 'Checkout · Promo code', before: null, noBefore: 'none, a new screen', after: `${FROM_REEL}/${PROMO}`, outlined: [], isNew: true, clip: null, tall: false, scene: 'screens-shot-2' })
  assert.deepEqual(items.slice(0, 2).map((i) => i.missing), [null, null])
  const record = path.join('sigma', 'captures', 'shop', 'recaptures', 'latest.json')
  assert.deepEqual(items.map((i) => i.from.endsWith(i.kind === 'cannot-capture' ? path.join(path.basename(hub), 'grimoire.config.json') : record)), Array(5).fill(true), items.map((i) => i.from).join('\n'))

  // the changes canvas: before from main's canvas in git, after from the hub, both systems installed
  assert.deepEqual(filesUnder(changes), [
    'canvas.json',
    'design.json',
    'ds/shop-main/components/bundle.js',
    'ds/shop-main/tokens.css',
    'ds/shop/components/bundle.js',
    'ds/shop/tokens.css',
    PROMO,
    SUMMARY.after,
    SUMMARY.before,
  ].sort())
  const index = readJson(path.join(changes, 'canvas.json'))
  assert.ok(Date.parse(index.createdOnFiles.at) > 0)
  const system = { artifact: null, version: null, copiedAt: '2026-12-10T10:00:00.000Z' }
  assert.deepEqual({ ...index, createdOnFiles: { ...index.createdOnFiles, at: 'now' } }, {
    v: 3,
    createdOnFiles: { v: 1, at: 'now' },
    title: 'Changes',
    launch: { view: 'canvas' },
    pages: [{ id: 'shop', name: 'shop' }],
    boards: {
      [SUMMARY.before]: { x: 0, y: 0, w: 390, h: 844, title: 'Before · Checkout · Summary', page: 'shop' },
      [SUMMARY.after]: { x: 470, y: 0, w: 390, h: 844, title: 'After · Checkout · Summary', page: 'shop' },
      [PROMO]: { x: 0, y: 964, w: 390, h: 844, title: 'New · Checkout · Promo code', page: 'shop' },
    },
    order: [SUMMARY.before, SUMMARY.after, PROMO],
    notes: { 'left-shop': { x: 0, y: 1928, w: 360, text: `${before}\nLeft off:\n- Cart · Full (ios): its capture failed: ${FAILED_WHY}`, page: 'shop' } },
    designSystems: [
      { title: 'shop components', namespace: 'shop', ...system },
      { title: 'shop components (main)', namespace: 'shop-main', ...system },
    ],
  })
  assert.deepEqual(readJson(path.join(changes, 'design.json')), {
    schema: 1,
    spec: null,
    canvas: null,
    assets: {},
    boards: {
      [SUMMARY.before]: { role: 'today', state: 'sigma://shop/ios/checkout--summary', route: null, source: { artboard: 'sigma/design/shop/screens/project/checkout--summary.dc.html', treeHash: '5151515151515151' } },
      [SUMMARY.after]: { role: 'changed', state: 'sigma://shop/ios/checkout--summary', route: null },
      [PROMO]: { role: 'new', state: 'sigma://shop/ios/checkout--promo', route: null },
    },
  })
  // before: main's drawing, linked to main's system; after: the model's, what changed outlined
  const read = (name) => readFileSync(path.join(changes, name), 'utf8')
  assert.equal(read(SUMMARY.before), canvasText('main', 'checkout--summary.dc.html').replaceAll('"ds/shop/', '"ds/shop-main/'))
  const ref = (at) => `data-sigma-ref="sigma://shop/ios/checkout--summary#${at}"`
  const outlined = canvasText('drawn', 'checkout--summary.dc.html')
    .replace('body{margin:0}\n</style>', `body{margin:0}\n${OUTLINE}\n</style>`)
    .replace(`<div ${ref('0.1.1')}`, `<div data-sigma-changed="changed" ${ref('0.1.1')}`)
    .replace(`<div ${ref('0.2')}`, `<div data-sigma-changed="new" ${ref('0.2')}`)
    .replace(`<div ${ref('0.3.0')}`, `<div data-sigma-changed="changed" ${ref('0.3.0')}`)
  assert.equal(read(SUMMARY.after), outlined)
  assert.equal((outlined.match(/data-sigma-changed=/g) ?? []).length, 3)
  assert.equal(read(PROMO), canvasText('drawn', 'checkout--promo.dc.html'))
  assert.equal(read('ds/shop-main/tokens.css'), canvasText('main', 'ds/shop/tokens.css'))
  assert.equal(read('ds/shop/tokens.css'), canvasText('branch', 'ds/shop/tokens.css'))

  // the design folder checks clean: the changes canvas as its own, and the folder around it
  for (const folder of [changes, path.dirname(changes)]) {
    const checked = designCheck(folder)
    assert.equal(checked.status, 0, `${folder}: ${checked.stdout}${checked.stderr}`)
  }

  // the chapter: each drawn screen side by side from its artboards, the clip after it, then the rows
  const persona = { persona: 'design', say: '', label: '', heading: '' }
  assert.deepEqual(chapterOf(skeleton), [
    { kind: 'stills', id: 'screens-shot-1', ...persona, a: { label: 'Before', canvas: `${FROM_REEL}/${SUMMARY.before}` }, b: { label: 'After', canvas: `${FROM_REEL}/${SUMMARY.after}` } },
    { kind: 'clip', id: 'screens-motion-1', ...persona, clip: 'screens/66c572b45e87e16b.mp4' },
    { kind: 'stills', id: 'screens-shot-2', ...persona, a: { label: 'Before: none, a new screen' }, b: { label: 'After', canvas: `${FROM_REEL}/${PROMO}` } },
    {
      kind: 'status',
      id: 'screens-1',
      ...persona,
      rows: [
        { mark: 'missing', text: 'Cart · Full (shop, ios)', why: FAILED_WHY },
        { mark: 'done', text: 'shop: 1 state captured again, unchanged', why: 'Cart · Empty (ios)' },
        { mark: 'missing', text: 'watch: no screens', why: 'Its kind is none: Sigma captures React Native, Next and Vite apps only' },
      ],
    },
  ])
  const screensCards = cards.chapters.find((c) => c.id === 'screens').cards
  assert.deepEqual(screensCards.map((c) => c.scene), ['screens-shot-1', 'screens-shot-2', 'screens-1', 'screens-1', 'screens-1'])

  // no picture is kept: only the clip sits beside the reel
  assert.deepEqual(readdirSync(path.join(dir, 'screens')), ['66c572b45e87e16b.mp4'])
  assert.deepEqual(readFileSync(path.join(dir, 'screens', '66c572b45e87e16b.mp4')), fixtureBytes(path.join('clips', '66c572b45e87e16b.mp4')))

  // Sigma: the preview's states first, then its recapture under the gate lock (this process's), released
  // after; the list of frames to draw while some are, and nothing once the model pass drew them all
  const args = ['--hub', hub, '--app', 'shop']
  const since = ['--since', 'main', '--preview']
  assert.deepEqual(callsOf(calls), [['states', ...args, ...since], ['recapture', ...args, ...since], ['to-draw', ...args, '--json']])
  assert.equal(calls[0].gate, null)
  assert.equal(calls[1].gate.pid, r.child.pid)
  assert.equal(calls[1].gate.hub, hub)
  assert.equal(calls[2].gate, null)
  assert.ok(!existsSync(lock), 'the gate lock is released')

  // with its words, the skeleton holds as a storyboard, its artboards found from it, in the scenes' order
  const words = JSON.parse(JSON.stringify(skeleton), (k, v) => (['say', 'heading', 'label', 'sub', 'tab'].includes(k) && v === '' ? 'Words' : v))
  assert.deepEqual(reel.checkReel(words).problems, [])
  const planned = reel.planScenes(words, dir).filter((t) => t.scene.id.startsWith('screens-shot'))
  assert.deepEqual(planned.map((t) => t.stills.map((k) => [k.slot, k.canvas])), [
    [['a', path.join(changes, SUMMARY.before)], ['b', path.join(changes, SUMMARY.after)]],
    [['b', path.join(changes, PROMO)]],
  ])
})

test("--drawn reads only its own recapture: another design folder's, or one a recapture ran after, is refused; Sigma's list failing and a clip gone are named", async () => {
  const { hub } = makeHub()
  const out = await screensOut({ hub, pass: false, env: () => ({ FAKE_SIGMA_TO_DRAW: 'error' }) })
  const { root, dir, rerun } = out
  const factsNow = () => readJson(path.join(dir, 'facts.json'))
  // Sigma could not list the briefs: the rows and the lines say so, never "no brief"
  const unknown = 'its brief is not known: sigma to-draw failed (exit 1): sigma to-draw: the hub has no sigma block'
  const artboard = (id) => path.join(realpathSync(hub), 'sigma', 'design', 'shop', 'screens', 'project', `${id}.dc.html`)
  assert.deepEqual(out.r.stderr.split('\n').filter((line) => line.startsWith('reel: to draw:')), [
    `reel: to draw: shop/checkout--summary (ios): ${unknown}; artboard ${artboard('checkout--summary')}`,
    `reel: to draw: shop/checkout--promo (ios): ${unknown}; artboard ${artboard('checkout--promo')}`,
  ])
  assert.equal(out.facts.items.find((i) => i.text.startsWith('Checkout · Summary')).missing, `its frame is still to draw (${unknown}): run the model pass on it, then facts out again with --drawn`)

  // another design folder than the recapture's: refused, nothing written for it
  const design = path.join(root, DESIGN)
  const elsewhere = path.join(root, 'docs', 'specs', 'other.design')
  const foreign = await rerun((a) => [...a.map((x) => (x === design ? elsewhere : x)), '--drawn'])
  assert.equal(foreign.code, 0, foreign.stderr)
  assert.deepEqual(screensOf(factsNow()), [['not-read', 'No before and after', `the last facts out with --sigma here was for ${hub} and ${design}: run it without --drawn for this one first`]])
  assert.ok(!existsSync(path.join(elsewhere, 'changes')))

  // a recapture ran since the one recorded: refused
  const recordFile = path.join(hub, 'sigma', 'captures', 'shop', 'recaptures', 'latest.json')
  const recorded = readJson(recordFile)
  writeFileSync(recordFile, JSON.stringify({ ...recorded, at: '2099-01-01T00:00:00.000Z' }))
  const later = await rerun((a) => [...a, '--drawn'])
  assert.equal(later.code, 0, later.stderr)
  assert.deepEqual(screensOf(factsNow()), [['not-read', 'No before and after', `a recapture ran since the one facts out recorded (${path.join(realpathSync(hub), 'sigma', 'captures', 'shop', 'recaptures', 'latest.json')}, at 2099-01-01T00:00:00.000Z, not ${recorded.at}): run facts out without --drawn first`]])
  writeFileSync(recordFile, JSON.stringify(recorded))

  // the hub's HEAD moved since the recapture: refused
  const head = git(hub, 'rev-parse', 'HEAD')
  git(hub, 'commit', '-q', '--allow-empty', '-m', 'the hub moved on')
  const moved = await rerun((a) => [...a, '--drawn'])
  assert.equal(moved.code, 0, moved.stderr)
  assert.deepEqual(screensOf(factsNow()), [['not-read', 'No before and after', `the hub's HEAD moved since the recapture facts out recorded (from ${head.slice(0, 12)} to ${git(hub, 'rev-parse', 'HEAD').slice(0, 12)}): run facts out without --drawn first`]])
  git(hub, 'reset', '-q', '--soft', head)

  // the model pass drew the frames, and the summary's clip went meanwhile: its scene plays none, and the log says why
  rmSync(path.join(hub, 'sigma', 'captures', 'shop', 'clips', '66c572b45e87e16b.mp4'))
  assert.deepEqual(modelPass(hub), ['checkout--promo.dc.html', 'checkout--summary.dc.html'])
  const drawn = await rerun((a) => [...a, '--drawn'])
  assert.equal(drawn.code, 0, drawn.stderr)
  assert.match(drawn.stderr, /reel: the clip of Checkout · Summary \(shop, ios\) could not be copied beside the reel: ENOENT/)
  const summary = factsNow().items.find((i) => i.text.startsWith('Checkout · Summary'))
  assert.deepEqual([summary.missing, summary.screen.clip, summary.screen.outlined], [null, null, ['0.1.1', '0.2', '0.3.0']])
  assert.deepEqual(chapterOf(readJson(path.join(dir, 'skeleton.json'))).map((scene) => scene.id), ['screens-shot-1', 'screens-shot-2', 'screens-1'])
})

test("a preview: the scenes follow its order, and what it reached and left to the gate is one row", async () => {
  // the preview puts the promo code first (its component's own story), then the summary's screen
  const preview = JSON.stringify({
    shop: {
      changed: ['src/cart/Cart.tsx', 'src/checkout/Promo.tsx', 'src/checkout/Summary.tsx'],
      preview: { platform: 'ios', max: 4, catalog: 'rebuilt' },
      states: [
        { ...STATE('checkout--promo', 'src/checkout/Promo.tsx'), why: 'own story', added: true },
        { ...STATE('checkout--summary', 'src/checkout/Summary.tsx'), why: 'screen' },
        { ...STATE('cart--full', 'src/cart/Cart.tsx'), why: 'file reach' },
        { ...STATE('cart--empty', 'src/cart/Cart.tsx'), why: 'file reach' },
      ],
      left: [{ ...STATE('cart--saved', 'src/cart/Cart.tsx'), why: 'file reach' }],
      stale: [STATE('cart--saved', 'src/cart/Cart.tsx'), { id: 'checkout--summary', platforms: ['android'], via: ['src/checkout/Summary.tsx'] }],
      gone: [],
      unreached: [],
      unmapped: [],
      uncaptured: [],
    },
  })
  const record = JSON.stringify({ preview: { platform: 'ios', max: 4 }, left: [{ ...STATE('cart--saved', 'src/cart/Cart.tsx'), why: 'file reach' }], stale: [STATE('cart--saved', 'src/cart/Cart.tsx'), { id: 'checkout--summary', platforms: ['android'], via: ['src/checkout/Summary.tsx'] }] })
  const { facts, skeleton, changes } = await screensOut({ hub: makeHub().hub, env: () => ({ FAKE_SIGMA_STATES: preview, FAKE_SIGMA_RECORD: record }) })
  assert.deepEqual(screensOf(facts), [
    ['new', 'Checkout · Promo code (shop, ios)', 'a new state, reached by src/checkout/Promo.tsx'],
    ['changed', 'Checkout · Summary (shop, ios)', 'changed, reached by src/checkout/Summary.tsx; 3 elements outlined'],
    ['capture-failed', 'Cart · Full (shop, ios)', 'timeout: did not settle: 40 screenshots in 20000 ms without 3 identical in a row'],
    ['unchanged', 'shop: 1 state captured again, unchanged', 'Cart · Empty (ios)'],
    ['preview-left', 'shop: 2 more states reached, not captured again', 'the gate captures them before merge: a preview takes at most 4 states, on ios. Left: cart--saved (ios), checkout--summary (android)'],
    ['cannot-capture', 'watch: no screens', KIND_NONE],
  ])
  assert.deepEqual(chapterOf(skeleton).filter((s) => s.kind === 'stills').map((s) => [s.id, s.b.canvas]), [
    ['screens-shot-1', `${FROM_REEL}/${PROMO}`],
    ['screens-shot-2', `${FROM_REEL}/${SUMMARY.after}`],
  ])
  // the changes canvas lays the screens out in the same order
  assert.deepEqual(readJson(path.join(changes, 'canvas.json')).order, [PROMO, SUMMARY.before, SUMMARY.after])
  assert.deepEqual(chapterOf(skeleton).at(-1).rows[2], { mark: 'other', text: 'shop: 2 more states reached, not captured again', why: 'The gate captures them before merge: a preview takes at most 4 states, on ios.' })

  // past six, the rest is counted; a record with no preview settings still says what was left
  const many = JSON.stringify({ stale: Array.from({ length: 8 }, (_, i) => STATE(`cart--saved-${i + 1}`, 'src/cart/Cart.tsx')) })
  const long = await screensOut({ hub: makeHub().hub, env: () => ({ FAKE_SIGMA_STATES: preview, FAKE_SIGMA_RECORD: many }) })
  assert.deepEqual(screensOf(long.facts).find(([kind]) => kind === 'preview-left'), [
    'preview-left',
    'shop: 8 more states reached, not captured again',
    'the gate captures them before merge: a preview takes a few states. Left: cart--saved-1 (ios), cart--saved-2 (ios), cart--saved-3 (ios), cart--saved-4 (ios), cart--saved-5 (ios), cart--saved-6 (ios), and 2 more',
  ])
})

test("no earlier tree is not a new state; a component's own story, no app canvas, no --design are named", async () => {
  // the board held the promo code before, but its capture had failed: it is no new state
  const failedBefore = [...BOARD, STORY('checkout--promo', 'Checkout', 'Promo code', null, { status: 'failed', failure: { class: 'crash', reason: 'the story threw' } })]
  const earlier = await screensOut({ hub: makeHub({ board: failedBefore }).hub })
  const promo = earlier.facts.items.find((i) => i.text.startsWith('Checkout · Promo code'))
  assert.deepEqual([promo.kind, promo.detail, promo.screen.isNew, promo.screen.before], ['changed', 'no earlier tree (its last capture: failed), reached by src/checkout/Promo.tsx', false, null])
  assert.deepEqual(chapterOf(earlier.skeleton).find((s) => s.id === promo.screen.scene).a, { label: "Before: not on main's canvas" })
  assert.deepEqual(readJson(path.join(earlier.changes, 'canvas.json')).boards[PROMO].title, 'After · Checkout · Promo code')
  assert.deepEqual(readJson(path.join(earlier.changes, 'design.json')).boards[PROMO], { role: 'changed', state: 'sigma://shop/ios/checkout--promo', route: null })

  // a component's own story: named, never drawn, a note on the canvas
  const records = readJson(path.join(CAPTURE, 'recaptures', 'latest.json')).states
  const pill = { id: 'pill--primary', platform: 'ios', title: 'Pill', name: 'Primary', via: ['src/ui/Pill.tsx'], before: null, after: null, trees: { before: 'c0ffee0000000001', after: 'c0ffee0000000002' }, status: 'captured', changed: true }
  const ownHub = makeHub().hub
  const own = await screensOut({ hub: ownHub, env: () => ({ FAKE_SIGMA_RECORD: JSON.stringify({ states: [...records, pill] }) }) })
  const story = own.facts.items.find((i) => i.text === 'Pill · Primary (shop, ios)')
  const why = "a component's own story: the changes canvas shows screens, and the screens that render it show it"
  assert.deepEqual([story.kind, story.missing, story.screen], ['component', why, undefined])
  assert.equal(readJson(path.join(own.changes, 'canvas.json')).notes['left-shop'].text, `Before: main at ${shortSha(ownHub, 'main')}\nLeft off:\n- Cart · Full (ios): its capture failed: ${FAILED_WHY}\n- Pill · Primary (ios): ${why}`)
  assert.deepEqual(chapterOf(own.skeleton).filter((s) => s.kind === 'stills').map((s) => s.id), ['screens-shot-1', 'screens-shot-2'])
  assert.deepEqual(chapterOf(own.skeleton).at(-1).rows.find((row) => row.text === 'Pill · Primary (shop, ios)').mark, 'other')

  // main's frame of the summary is still to draw: no before, named on the label and in the note
  const undrawnHub = makeHub()
  const mainSummary = path.join(undrawnHub.hub, 'sigma', 'design', 'shop', 'screens', 'project', 'checkout--summary.dc.html')
  writeFileSync(mainSummary, canvasText('branch', 'checkout--summary.dc.html'))
  git(undrawnHub.hub, 'commit', '-q', '-am', "main's summary to draw")
  const undrawn = await screensOut({ hub: undrawnHub.hub })
  assert.deepEqual(chapterOf(undrawn.skeleton)[0].a, { label: 'Before: main never drew it' })
  assert.equal(readJson(path.join(undrawn.changes, 'canvas.json')).notes['left-shop'].text, `Before: main at ${shortSha(undrawnHub.hub, 'main')}
No before:
- Checkout · Summary (ios): main's frame of it was never drawn
Left off:
- Cart · Full (ios): its capture failed: ${FAILED_WHY}`)

  // main holds no app canvas: each screen is drawn after only; the hub's app canvas gone: nothing is drawn
  const bare = await screensOut({ hub: makeHub({ canvas: false }).hub })
  const summary = bare.facts.items.find((i) => i.text.startsWith('Checkout · Summary'))
  assert.deepEqual([summary.screen.before, summary.screen.outlined], [null, []])
  assert.deepEqual(chapterOf(bare.skeleton)[0].a, { label: "Before: not on main's canvas" })
  assert.deepEqual(filesUnder(bare.changes), ['canvas.json', 'design.json', 'ds/shop/components/bundle.js', 'ds/shop/tokens.css', PROMO, SUMMARY.after].sort())
  const gone = await screensOut({ hub: makeHub().hub, env: () => ({ FAKE_SIGMA_DESIGN: '' }) })
  const lost = gone.facts.items.find((i) => i.text.startsWith('Checkout · Summary'))
  assert.deepEqual([lost.kind, lost.missing, lost.screen], ['changed', 'the app has no canvas at sigma/design/shop: run sigma init on main', undefined])
  assert.deepEqual(chapterOf(gone.skeleton).filter((s) => s.kind === 'stills'), [])

  // no design folder: nothing is captured again, and the chapter says where the changes canvas goes
  const nowhere = await screensOut({ hub: makeHub().hub, design: null })
  assert.deepEqual(screensOf(nowhere.facts)[0], ['not-read', 'shop: no before and after', "no design folder was given: facts out writes the changes canvas into the feature's, with --design <folder>"])
  assert.deepEqual(callsOf(nowhere.calls).map((c) => c[0]), ['states'])
})

test("main's canvas is read from the hub's main, never its checkout; with no main, no before and a note says so", async () => {
  const mainSummary = canvasText('main', 'checkout--summary.dc.html').replaceAll('"ds/shop/', '"ds/shop-main/')
  const canvasFile = (hub) => path.join(hub, 'sigma', 'design', 'shop', 'screens', 'project', 'checkout--summary.dc.html')
  const commitCanvas = (hub, total) => {
    writeFileSync(canvasFile(hub), readFileSync(canvasFile(hub), 'utf8').replace('12.00', total))
    git(hub, 'commit', '-q', '-am', `a canvas with ${total}`)
  }
  // the hub on a feature branch, its canvas committed there
  const feature = makeHub()
  git(feature.hub, 'checkout', '-q', '-b', 'feature')
  commitCanvas(feature.hub, '77.00')
  const onFeature = await screensOut({ hub: feature.hub })
  assert.equal(readFileSync(path.join(onFeature.changes, SUMMARY.before), 'utf8'), mainSummary)
  // the page names where the before was read: the ref and its commit, never the feature branch
  assert.match(readJson(path.join(onFeature.changes, 'canvas.json')).notes['left-shop'].text, new RegExp(`^Before: main at ${shortSha(feature.hub, 'main')}\n`))

  // the hub's main holds a canvas commit not pushed yet: the remote's default branch is main
  const ahead = makeHub()
  const remote = path.join(temp('remote'), 'hub.git')
  git(ahead.hub, 'clone', '-q', '--bare', ahead.hub, remote)
  git(ahead.hub, 'remote', 'add', 'origin', remote)
  git(ahead.hub, 'fetch', '-q', 'origin')
  git(ahead.hub, 'remote', 'set-head', 'origin', 'main')
  commitCanvas(ahead.hub, '88.00')
  const unpushed = await screensOut({ hub: ahead.hub })
  assert.equal(readFileSync(path.join(unpushed.changes, SUMMARY.before), 'utf8'), mainSummary)
  // an origin/main fetched before main moved on: the page says which commit its before is, and names
  // origin/HEAD as the branch it points at
  assert.match(readJson(path.join(unpushed.changes, 'canvas.json')).notes['left-shop'].text, new RegExp(`^Before: origin/main at ${shortSha(ahead.hub, 'origin/main')}\n`))
  assert.notEqual(shortSha(ahead.hub, 'origin/main'), shortSha(ahead.hub, 'main'))

  // no main at all: each screen is drawn after only, and the page's note says why
  const trunk = makeHub()
  git(trunk.hub, 'branch', '-m', 'main', 'trunk')
  const noMain = await screensOut({ hub: trunk.hub })
  const summary = noMain.facts.items.find((i) => i.text.startsWith('Checkout · Summary'))
  assert.deepEqual([summary.screen.before, summary.screen.outlined], [null, []])
  assert.equal(readJson(path.join(noMain.changes, 'canvas.json')).notes['left-shop'].text, `No before: the hub has no main branch (origin/HEAD, origin/main, main): main's canvas cannot be read\nLeft off:\n- Cart · Full (ios): its capture failed: ${FAILED_WHY}`)
})

test("--drawn reads main at the commit the recapture's run read, never at a ref a fetch moved since", async () => {
  const { hub } = makeHub()
  const remote = path.join(temp('remote'), 'hub.git')
  git(hub, 'clone', '-q', '--bare', hub, remote)
  git(hub, 'remote', 'add', 'origin', remote)
  git(hub, 'fetch', '-q', 'origin')
  git(hub, 'remote', 'set-head', 'origin', 'main')
  const read = shortSha(hub, 'origin/main')
  const out = await screensOut({ hub, pass: false })
  // main moves on at the remote, and the hub fetches it: its checkout's HEAD stays where it was
  const elsewhere = temp('elsewhere')
  git(elsewhere, 'clone', '-q', remote, 'hub')
  const other = path.join(elsewhere, 'hub')
  const summary = path.join(other, 'sigma', 'design', 'shop', 'screens', 'project', 'checkout--summary.dc.html')
  writeFileSync(summary, readFileSync(summary, 'utf8').replace('12.00', '99.00'))
  git(other, 'commit', '-q', '-am', 'main moves on')
  git(other, 'push', '-q', 'origin', 'main')
  git(hub, 'fetch', '-q', 'origin')
  assert.notEqual(shortSha(hub, 'origin/main'), read)
  assert.deepEqual(modelPass(hub), ['checkout--promo.dc.html', 'checkout--summary.dc.html'])
  const drawn = await out.rerun((a) => [...a, '--drawn'])
  assert.equal(drawn.code, 0, drawn.stderr)
  // the before and its label: main as the first run read it
  assert.equal(readFileSync(path.join(out.changes, SUMMARY.before), 'utf8'), canvasText('main', 'checkout--summary.dc.html').replaceAll('"ds/shop/', '"ds/shop-main/'))
  assert.match(readJson(path.join(out.changes, 'canvas.json')).notes['left-shop'].text, new RegExp(`^Before: origin/main at ${read}\n`))
})

test("the sigma block's design folder, as Sigma resolves it from the hub: with ./, through .., absolute; one outside the hub is refused", async () => {
  const mainSummary = canvasText('main', 'checkout--summary.dc.html').replaceAll('"ds/shop/', '"ds/shop-main/')
  for (const design of ['./art/', 'sigma/../art', (hub) => path.join(hub, 'art')]) {
    const { hub } = makeHub({ design, designAt: 'art' })
    const { r, changes } = await screensOut({ hub, pass: false })
    // main's drawing from git and the branch's from the hub, both read in the one folder
    assert.equal(readFileSync(path.join(changes, SUMMARY.before), 'utf8'), mainSummary)
    assert.equal(readFileSync(path.join(changes, SUMMARY.after), 'utf8'), canvasText('branch', 'checkout--summary.dc.html'))
    assert.equal(readJson(path.join(changes, 'design.json')).boards[SUMMARY.before].source.artboard, 'art/shop/screens/project/checkout--summary.dc.html')
    assert.match(readJson(path.join(changes, 'canvas.json')).notes['left-shop'].text, new RegExp(`^Before: main at ${shortSha(hub, 'main')}\n`))
    assert.ok(r.stderr.includes(`; artboard ${path.join(realpathSync(hub), 'art', 'shop', 'screens', 'project', 'checkout--summary.dc.html')}\n`), r.stderr)
  }
  // a design folder outside the hub: refused before Sigma is called
  for (const design of ['../elsewhere', (hub) => path.join(path.dirname(hub), 'elsewhere')]) {
    const { hub } = makeHub({ design })
    const named = typeof design === 'function' ? design(hub) : design
    const outside = await screensOut({ hub })
    assert.deepEqual(screensOf(outside.facts), [['not-read', 'No before and after', `the sigma block's design folder ${named} is outside the hub ${hub}: Sigma keeps the app canvases in the hub, where git holds main's`]])
    assert.deepEqual(outside.calls, [])
  }
})

test('a later video out that draws nothing rewrites the older changes canvas: a note, its publish record kept', async () => {
  const root = rootWithDesign()
  const first = await screensOut({ hub: makeHub().hub, root })
  const record = { slug: 'c0ffee', version: 'v2', synced: {} }
  const sidecar = path.join(first.changes, 'design.json')
  writeFileSync(sidecar, JSON.stringify({ ...readJson(sidecar), canvas: record }))
  const none = JSON.stringify({ shop: { changed: ['package.json'], states: [], unreached: ['package.json'], unmapped: [] } })
  const later = await screensOut({ hub: makeHub().hub, root, env: () => ({ FAKE_SIGMA_STATES: none }) })
  assert.deepEqual(filesUnder(later.changes), ['canvas.json', 'design.json'])
  const index = readJson(path.join(later.changes, 'canvas.json'))
  assert.deepEqual([index.boards, index.order, index.notes], [{}, [], { nothing: { x: 0, y: 0, w: 360, text: reel.CV_NOTHING } }])
  assert.deepEqual(readJson(path.join(later.changes, 'design.json')), { schema: 1, spec: null, canvas: record, assets: {}, boards: {} })
  assert.equal(designCheck(path.dirname(later.changes)).status, 0)
  // with no older canvas, nothing is written
  const fresh = await screensOut({ hub: makeHub().hub, env: () => ({ FAKE_SIGMA_STATES: none }) })
  assert.ok(!existsSync(fresh.changes))
})

test("a run killed mid-write: its old canvas, under another run's pid, is put back with its publish record, and every leftover is removed", async () => {
  const root = rootWithDesign()
  const first = await screensOut({ hub: makeHub().hub, root })
  const record = { slug: 'c0ffee', version: 'v3', synced: {} }
  const sidecar = path.join(first.changes, 'design.json')
  writeFileSync(sidecar, JSON.stringify({ ...readJson(sidecar), canvas: record }))
  // the killed run had renamed the canvas aside, and had half written the new one
  const design = path.dirname(first.changes)
  const killed = spawnSync(process.execPath, ['-e', '']).pid
  renameSync(first.changes, path.join(design, `.changes.old-${killed}-1765447200000`))
  mkdirSync(path.join(design, `.changes.part-${killed}`))
  writeFileSync(path.join(design, `.changes.part-${killed}`, 'canvas.json'), '{')
  const none = JSON.stringify({ shop: { changed: ['package.json'], states: [], unreached: ['package.json'], unmapped: [] } })
  const later = await screensOut({ hub: makeHub().hub, root, env: () => ({ FAKE_SIGMA_STATES: none }) })
  assert.equal(readJson(path.join(later.changes, 'design.json')).canvas.slug, 'c0ffee')
  assert.deepEqual(readJson(path.join(later.changes, 'canvas.json')).notes, { nothing: { x: 0, y: 0, w: 360, text: reel.CV_NOTHING } })
  assert.deepEqual(listed(design).filter((entry) => entry.startsWith('.changes')), [])
  // leftovers beside a live canvas: both go, the canvas stays
  mkdirSync(path.join(design, `.changes.old-${killed}-1765447200001`))
  mkdirSync(path.join(design, `.changes.part-${killed}`))
  const again = await screensOut({ hub: makeHub().hub, root, env: () => ({ FAKE_SIGMA_STATES: none }) })
  assert.equal(readJson(path.join(again.changes, 'design.json')).canvas.slug, 'c0ffee')
  assert.deepEqual(listed(design).filter((entry) => entry.startsWith('.changes')), [])
  assert.equal(designCheck(design).status, 0)
})

/** A root whose reel folder holds a pass an earlier facts out kept: it never stands for a later one. */
function rootWithPass() {
  const root = temp('root')
  const dir = path.join(root, '.grimoire', 'reels', `${RUN}-out`)
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'sigma-pass.json'), '{"version":1,"items":[],"waiting":[],"apps":[]}\n')
  return root
}

test('no hub, Sigma not set up, a block not valid, an app of kind none: the chapter says why, Sigma is not called, and an older pass is gone', async () => {
  const none = await screensOut({ root: rootWithPass() })
  assert.deepEqual(screensOf(none.facts), [['not-read', 'No before and after', NO_HUB]])
  assert.deepEqual(none.calls, [])
  assert.match(none.r.stdout, /reel: screens: No before and after: no Sigma hub was given/)
  assert.ok(!existsSync(path.join(none.dir, 'sigma-pass.json')))

  const bare = await screensOut({ hub: makeHub({ sigma: false }).hub, root: rootWithPass() })
  assert.deepEqual(screensOf(bare.facts).map(([k, t]) => [k, t]), [['not-read', 'No before and after']])
  assert.match(screensOf(bare.facts)[0][2], /^Sigma is not set up in .*: its grimoire\.config\.json has no sigma block \(sigma setup --hub .*\)$/)
  assert.deepEqual(bare.calls, [])
  assert.ok(!existsSync(path.join(bare.dir, 'sigma-pass.json')))

  const invalid = await screensOut({ hub: makeHub({ apps: [] }).hub, root: rootWithPass() })
  assert.deepEqual(screensOf(invalid.facts).map(([k, t]) => [k, t]), [['not-read', 'No before and after']])
  assert.match(screensOf(invalid.facts)[0][2], /^the sigma block of .*grimoire\.config\.json is not valid: it lists no app$/)
  assert.deepEqual(invalid.calls, [])
  assert.ok(!existsSync(path.join(invalid.dir, 'sigma-pass.json')))
  // so --drawn finds none to read
  const drawn = await invalid.rerun((a) => [...a, '--drawn'])
  assert.equal(drawn.code, 0, drawn.stderr)
  assert.deepEqual(screensOf(readJson(path.join(invalid.dir, 'facts.json'))), [['not-read', 'No before and after', 'no facts out with --sigma and --design recorded what its recapture found here: run it without --drawn first']])

  const watch = await screensOut({ hub: makeHub({ apps: [WATCH] }).hub })
  assert.deepEqual(screensOf(watch.facts), [['cannot-capture', 'watch: no screens', KIND_NONE]])
  assert.deepEqual(chapterOf(watch.skeleton).map((s) => [s.kind, s.id]), [['status', 'screens-1']])
  assert.deepEqual(watch.calls, [])

  // an app named like an option never reaches Sigma's command line
  const dashed = await screensOut({ hub: makeHub({ apps: [{ ...SHOP, name: '--files' }] }).hub })
  assert.deepEqual(screensOf(dashed.facts), [['not-read', '--files: no before and after', 'its name starts with "-": Sigma\'s command line would read it as an option; rename the app in the sigma block']])
  assert.deepEqual(dashed.calls, [])
})

test("Sigma's gate lock: a live gate is waited for, a dead one's lock is broken, a busy machine is named", async () => {
  const { hub } = makeHub()
  // a live gate holds the lock, then lets it go
  const holder = spawn('sleep', ['30'])
  const live = await screensOut({
    hub,
    env: (lock) => {
      mkdirSync(lock, { recursive: true })
      writeFileSync(path.join(lock, 'owner'), JSON.stringify({ pid: holder.pid, hub: '/elsewhere', since: '2026-12-06T10:00:00.000Z' }))
      return {}
    },
    // the gate lets it go once facts out waits for it
    beside: async (lock, said) => {
      await until(() => said().includes("reel: waiting for Sigma's gate lock"), 'facts out waits for the gate lock')
      rmSync(lock, { recursive: true, force: true })
    },
  })
  holder.kill()
  assert.match(live.r.stderr, new RegExp(`reel: waiting for Sigma's gate lock .*gate\\.lock: pid ${holder.pid}, gating /elsewhere since 2026-12-06T10:00:00\\.000Z`))
  assert.equal(live.calls.find((c) => c.cmd === 'recapture').gate.pid, live.r.child.pid)
  assert.equal(screensOf(live.facts)[0][0], 'changed')

  // a gate that died holding it
  const dead = spawnSync('true').pid
  const broken = await screensOut({
    hub,
    env: (lock) => {
      mkdirSync(lock, { recursive: true })
      writeFileSync(path.join(lock, 'owner'), JSON.stringify({ pid: dead, hub: '/elsewhere', since: null }))
      return {}
    },
  })
  assert.match(broken.r.stderr, new RegExp(`reel: breaking Sigma's gate lock .*: its holder, pid ${dead}, is gone`))
  assert.equal(broken.calls.find((c) => c.cmd === 'recapture').gate.pid, broken.r.child.pid)
  assert.ok(!existsSync(broken.lock))

  // the machine stays busy past the wait: nothing is captured again
  const busy = path.join(temp('busy'), 'heavy.lock')
  writeFileSync(busy, '')
  const waited = await screensOut({ hub, env: () => ({ REEL_WAIT_LOCKS: busy, REEL_WAIT_TIMEOUT: '0.02' }) })
  assert.deepEqual(screensOf(waited.facts).slice(0, 1), [['not-read', 'shop: no before and after', 'the machine stayed busy: a lock REEL_WAIT_LOCKS names was still held, so nothing was captured again']])
  assert.deepEqual(callsOf(waited.calls).map((c) => c[0]), ['states'])
})

/** Whether a process lives (a zombie not yet reaped counts as gone once it is). */
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim().charAt(0) !== 'Z'
  } catch {
    return false
  }
}

test('a signal mid-recapture kills Sigma and its children, removes the gate lock, and exits 130 or 143', async () => {
  for (const [signal, code] of [['SIGTERM', 143], ['SIGINT', 130]]) {
    const { hub } = makeHub()
    const run = makeRun()
    const pids = path.join(temp('pids'), 'pids')
    const lock = path.join(temp('lock'), 'gate.lock')
    const root = temp('root')
    const reelRun = startReel(['facts', 'out', '--run', run.dir, '--root', root, '--recap', run.recap, '--sigma', hub, '--design', path.join(root, DESIGN)], {
      ...process.env,
      CLAUDE_CONFIG_DIR: temp('claude'),
      REEL_SIGMA: FAKE,
      REEL_WAIT_LOCKS: '',
      FAKE_SIGMA_CAPTURE: CAPTURE,
      FAKE_SIGMA_STATES: STATES,
      FAKE_SIGMA_RECAPTURE: 'sleep',
      FAKE_SIGMA_PIDS: pids,
      SIGMA_GATE_LOCK_DIR: lock,
    })
    await until(() => existsSync(pids) && readFileSync(pids, 'utf8').includes(' '), 'the fake recapture starts')
    assert.ok(existsSync(lock), 'the gate lock is held through the recapture')
    const [sigma, child] = readFileSync(pids, 'utf8').split(' ').map(Number)
    reelRun.child.kill(signal)
    const r = await reelRun.done
    assert.equal(r.code, code, `${signal}: ${r.stderr}`)
    assert.match(r.stderr, new RegExp(`reel: stopped by ${signal}`))
    await until(() => !alive(sigma) && !alive(child), `${signal}: Sigma (pid ${sigma}) and its child (pid ${child}) are killed`)
    assert.ok(!existsSync(lock), `${signal}: the gate lock is removed`)
  }
})

test("the run's own checkout: off the run branch, a repo the run never landed in, no run branch, no base", async () => {
  const off = makeHub()
  git(off.shop, 'checkout', '-q', 'main')
  const a = await screensOut({ hub: off.hub })
  assert.deepEqual(screensOf(a.facts)[0].slice(0, 2), ['not-read', 'shop: no before and after'])
  assert.match(screensOf(a.facts)[0][2], new RegExp(`^${off.shop.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} is on main, not the run branch grimoire/shop-run: check the run branch out there, then run facts out again$`))
  assert.deepEqual(a.calls, [])

  const { hub } = makeHub()
  const elsewhere = await screensOut({ hub, run: makeRun({ repo: 'ledger' }) })
  assert.deepEqual(screensOf(elsewhere.facts)[0], ['no-change', 'shop: no screen changed', 'the run landed nothing in shop'])
  assert.deepEqual(elsewhere.calls, [])

  const unnamed = await screensOut({ hub, run: makeRun({ runBranch: null }) })
  assert.deepEqual(screensOf(unnamed.facts)[0], ['not-read', 'shop: no before and after', 'landed.jsonl records no run branch for shop: the run is older than the field'])

  const baseless = await screensOut({ hub, run: makeRun({ base: null }) })
  assert.deepEqual(screensOf(baseless.facts)[0], ['not-read', 'shop: no before and after', "the run's base is not recorded: run the recap (change-review.mjs recap --base <baseBranch>) first"])
  assert.deepEqual(baseless.calls, [])
})

test('nothing to capture again, a board not built, a failed recapture, a record from an earlier one', async () => {
  const { hub } = makeHub()
  const none = await screensOut({ hub, env: () => ({ FAKE_SIGMA_STATES: JSON.stringify({ shop: { changed: ['package.json'], states: [], unreached: ['package.json'], unmapped: [], mayRender: ['package.json'] } }) }) })
  assert.deepEqual(screensOf(none.facts).slice(0, 2), [
    ['no-change', 'shop: no screen changed', '1 changed file since main, none reaches a captured state'],
    ['may-render', 'shop: package.json may still change what renders', 'no captured state reaches it through an import: the states keep their old capture'],
  ])
  assert.deepEqual(callsOf(none.calls).map((c) => c[0]), ['states'])
  assert.ok(!existsSync(none.lock))

  const unbuilt = await screensOut({ hub, env: () => ({ FAKE_SIGMA_STATES: JSON.stringify({ shop: { changed: ['src/a.tsx'], skipped: `its board is not built: run sigma build --hub ${hub}` } }) }) })
  assert.deepEqual(screensOf(unbuilt.facts)[0], ['not-read', 'shop: no before and after', `Sigma skipped it: its board is not built: run sigma build --hub ${hub}`])

  const broken = await screensOut({ hub, env: () => ({ FAKE_SIGMA_STATES: 'error' }) })
  assert.deepEqual(screensOf(broken.facts)[0], ['not-read', 'shop: no before and after', 'sigma states failed (exit 1): sigma states: git cannot compare with main: fatal: bad revision'])

  const failed = await screensOut({ hub, env: () => ({ FAKE_SIGMA_RECAPTURE: 'fail' }) })
  assert.deepEqual(screensOf(failed.facts)[0], ['not-read', 'shop: no before and after', 'the recapture failed (exit 1): shop: 3 changed files reach 4 states, the capture failed (exit 1): nothing recorded'])
  assert.ok(!existsSync(failed.lock), 'the gate lock is released after a failed recapture')

  const stale = await screensOut({ hub: makeHub().hub, env: () => ({ FAKE_SIGMA_RECAPTURE: 'stale' }) })
  assert.deepEqual(screensOf(stale.facts)[0].slice(0, 2), ['not-read', 'shop: no before and after'])
  assert.match(screensOf(stale.facts)[0][2], /latest\.json is from an earlier recapture \(since main, at 2026-12-04T12:40:00\.000Z\): this one recorded nothing$/)
})

test('a bad --sigma or --design is refused with the usage, and writes nothing', async () => {
  const run = makeRun()
  const root = temp('root')
  const r = await runCli(['facts', 'out', '--run', run.dir, '--root', root, '--sigma', path.join(root, 'no-such-hub')], { ...process.env, CLAUDE_CONFIG_DIR: temp('claude') })
  assert.equal(r.code, 2)
  assert.match(r.stderr, /reel: --sigma .*no-such-hub: no such folder/)
  assert.ok(!existsSync(path.join(root, '.grimoire')))
  const twice = await runCli(['facts', 'out', '--run', run.dir, '--sigma', root, '--sigma', root], { ...process.env })
  assert.equal(twice.code, 2)
  assert.match(twice.stderr, /--sigma is given twice\nusage: reel facts out --run <run dir> \[--recap <recap\.json>\] \[--root <dir>\] \[--sigma <hub> --design <folder> \[--drawn\]\]/)

  // a design folder outside the root, where the render could not read it; one with no hub
  const { hub } = makeHub()
  const outside = await runCli(['facts', 'out', '--run', run.dir, '--root', root, '--sigma', hub, '--design', temp('elsewhere')], { ...process.env, CLAUDE_CONFIG_DIR: temp('claude') })
  assert.equal(outside.code, 2)
  assert.match(outside.stderr, /reel: --design .*elsewhere.*: a folder inside the root \(.*\), where the render can read its artboards/)
  const alone = await runCli(['facts', 'out', '--run', run.dir, '--root', root, '--design', path.join(root, DESIGN)], { ...process.env, CLAUDE_CONFIG_DIR: temp('claude') })
  assert.equal(alone.code, 2)
  assert.match(alone.stderr, /reel: --design is read with --sigma/)
  assert.ok(!existsSync(path.join(root, '.grimoire')))
})
