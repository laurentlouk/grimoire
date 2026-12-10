// grimoire · tests for video out's screens from Sigma (src/reel/sigma-screens.ts): `reel facts out
// --sigma <hub>`, with a fake `sigma` (fixtures/sigma/fake-sigma.mjs, run as REEL_SIGMA) that copies
// the fixture capture (fixtures/sigma/capture: latest.json, small PNGs, one clip). The hub is a temp
// folder; its shop app is a git repo on the run branch, its board captured before the run, its watch
// app of kind none. Real Sigma never runs.
//   • the fixture capture: one side-by-side scene per changed state, its clip after it, the rest as
//     rows; Sigma's gate lock held through the recapture only; the files copied beside the reel;
//   • a preview: the scenes in its order, and what it left to the gate as one row;
//   • a state with no earlier picture that is not new; a picture over 16 MB, one that cannot be copied;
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
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { FIXTURES, REEL, reel, runCli, temp } from './support.mjs'

const RUN = '20261201-090000-ledger-clean'
const CAPTURE = path.join(FIXTURES, 'sigma', 'capture')
const FAKE = path.join(FIXTURES, 'sigma', 'fake-sigma.mjs')
const RUN_BRANCH = 'grimoire/shop-run'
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

/** A hub: its config (`sigma: false` leaves the block out), the shop app's repo on the run branch one commit past main, and its board's manifest (`board`). */
function makeHub({ sigma = true, apps = [SHOP, WATCH], board = BOARD } = {}) {
  const hub = temp('hub')
  const shop = path.join(hub, 'shop')
  mkdirSync(path.join(shop, 'src'), { recursive: true })
  git(shop, 'init', '-q', '-b', 'main')
  writeFileSync(path.join(shop, 'src', 'Summary.tsx'), 'export const total = 1\n')
  git(shop, 'add', '.')
  git(shop, 'commit', '-q', '-m', 'the base')
  git(shop, 'checkout', '-q', '-b', RUN_BRANCH)
  writeFileSync(path.join(shop, 'src', 'Summary.tsx'), 'export const total = 2\n')
  git(shop, 'commit', '-q', '-am', 'the run')
  const config = { repos: [{ name: 'shop', path: 'shop' }], ...(sigma ? { sigma: { out: 'sigma/captures', apps } } : {}) }
  writeFileSync(path.join(hub, 'grimoire.config.json'), JSON.stringify(config))
  mkdirSync(path.join(hub, 'sigma'), { recursive: true })
  writeFileSync(path.join(hub, 'sigma', 'shop.capture.json'), JSON.stringify({ outDir: 'sigma/captures/shop' }))
  mkdirSync(path.join(hub, 'sigma', 'captures', 'shop'), { recursive: true })
  writeFileSync(path.join(hub, 'sigma', 'captures', 'shop', 'manifest.json'), JSON.stringify({ version: 1, stories: board }))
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

/** `reel facts out` with the fake sigma: its three files, the calls Sigma got, and where the gate lock is. `beside` runs while it does. */
async function screensOut({ hub = null, run = makeRun(), env = noEnv, beside = null } = {}) {
  const root = temp('root')
  const log = path.join(temp('log'), 'calls.jsonl')
  const lock = path.join(temp('lock'), 'gate.lock')
  const reelRun = startReel(['facts', 'out', '--run', run.dir, '--root', root, '--recap', run.recap, ...(hub ? ['--sigma', hub] : [])], {
    ...process.env,
    CLAUDE_CONFIG_DIR: temp('claude'),
    REEL_SIGMA: FAKE,
    REEL_WAIT_LOCKS: '',
    REEL_WAIT_TIMEOUT: '',
    FAKE_SIGMA_LOG: log,
    FAKE_SIGMA_CAPTURE: CAPTURE,
    FAKE_SIGMA_STATES: STATES,
    SIGMA_GATE_LOCK_DIR: lock,
    ...env(lock),
  })
  if (beside) await beside(lock, reelRun.said)
  const r = await reelRun.done
  assert.equal(r.code, 0, r.stderr)
  const dir = path.join(root, '.grimoire', 'reels', `${RUN}-out`)
  const read = (name) => JSON.parse(readFileSync(path.join(dir, name), 'utf8'))
  const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []
  return { r, dir, lock, calls, facts: read('facts.json'), skeleton: read('skeleton.json'), cards: read('cards.json') }
}
const noEnv = () => ({})

/** The screens items, compact: [kind, text, why] (why: the cause, else the detail, else what is missing). */
const screensOf = (facts) => facts.items.filter((i) => i.group === 'screens').map((i) => [i.kind, i.text, i.cause ?? i.detail ?? i.missing])
const chapterOf = (skeleton) => skeleton.chapters.find((c) => c.id === 'screens').scenes
const callsOf = (calls) => calls.map((c) => [c.cmd, ...c.args])
const fixtureBytes = (name) => readFileSync(path.join(CAPTURE, name))

test('the fixture capture: a side-by-side scene per changed state, its clip after it, the rest as rows', async () => {
  const { hub } = makeHub()
  const out = await screensOut({ hub })
  const { r, facts, skeleton, cards, calls, dir, lock } = out
  assert.deepEqual(screensOf(facts), [
    ['changed', 'Checkout · Summary (shop, ios)', 'changed, reached by src/checkout/Summary.tsx'],
    ['new', 'Checkout · Promo code (shop, ios)', 'a new state, reached by src/checkout/Promo.tsx'],
    ['capture-failed', 'Cart · Full (shop, ios)', 'timeout: did not settle: 40 screenshots in 20000 ms without 3 identical in a row'],
    ['unchanged', 'shop: 1 state captured again, unchanged', 'Cart · Empty (ios)'],
    ['cannot-capture', 'watch: no screens', KIND_NONE],
  ])
  const items = facts.items.filter((i) => i.group === 'screens')
  assert.deepEqual(items[0].screen, { app: 'shop', platform: 'ios', state: 'checkout--summary', title: 'Checkout · Summary', before: 'screens/51174918fc0d1b7e.png', after: 'screens/6934936a5bdb64a8.png', isNew: false, clip: 'screens/66c572b45e87e16b.mp4', tall: false, scene: 'screens-shot-1' })
  assert.deepEqual(items[1].screen, { app: 'shop', platform: 'ios', state: 'checkout--promo', title: 'Checkout · Promo code', before: null, after: 'screens/d732b8355aa8d3d6.png', isNew: true, clip: null, tall: false, scene: 'screens-shot-2' })
  const record = path.join('sigma', 'captures', 'shop', 'recaptures', 'latest.json')
  assert.deepEqual(items.map((i) => i.from.endsWith(i.kind === 'cannot-capture' ? path.join(path.basename(hub), 'grimoire.config.json') : record)), Array(5).fill(true), items.map((i) => i.from).join('\n'))

  // the chapter: each changed state side by side, the clip after its state, then the rows
  const persona = { persona: 'design', say: '', label: '', heading: '' }
  assert.deepEqual(chapterOf(skeleton), [
    { kind: 'stills', id: 'screens-shot-1', ...persona, a: { label: 'Before', image: 'screens/51174918fc0d1b7e.png' }, b: { label: 'After', image: 'screens/6934936a5bdb64a8.png' } },
    { kind: 'clip', id: 'screens-motion-1', ...persona, clip: 'screens/66c572b45e87e16b.mp4' },
    { kind: 'stills', id: 'screens-shot-2', ...persona, a: { label: 'Before: none, a new state' }, b: { label: 'After', image: 'screens/d732b8355aa8d3d6.png' } },
    {
      kind: 'status',
      id: 'screens-1',
      ...persona,
      rows: [
        { mark: 'missing', text: 'Cart · Full (shop, ios)', why: 'timeout: did not settle: 40 screenshots in 20000 ms without 3 identical in a row' },
        { mark: 'done', text: 'shop: 1 state captured again, unchanged', why: 'Cart · Empty (ios)' },
        { mark: 'missing', text: 'watch: no screens', why: 'Its kind is none: Sigma captures React Native, Next and Vite apps only' },
      ],
    },
  ])
  const screensCards = cards.chapters.find((c) => c.id === 'screens').cards
  assert.deepEqual(screensCards.map((c) => c.scene), ['screens-shot-1', 'screens-shot-2', 'screens-1', 'screens-1', 'screens-1'])

  // the pictures and the clip sit beside the reel, as Sigma captured them
  assert.deepEqual(readdirSync(path.join(dir, 'screens')).sort(), ['51174918fc0d1b7e.png', '66c572b45e87e16b.mp4', '6934936a5bdb64a8.png', 'd732b8355aa8d3d6.png'])
  for (const [name, from] of [['51174918fc0d1b7e.png', 'images'], ['6934936a5bdb64a8.png', 'images'], ['d732b8355aa8d3d6.png', 'images'], ['66c572b45e87e16b.mp4', 'clips']]) assert.deepEqual(readFileSync(path.join(dir, 'screens', name)), fixtureBytes(path.join(from, name)))

  // Sigma: the preview's states first, then its recapture under the gate lock (this process's), released after
  const args = ['--hub', hub, '--app', 'shop', '--since', 'main', '--preview']
  assert.deepEqual(callsOf(calls), [['states', ...args], ['recapture', ...args]])
  assert.equal(calls[0].gate, null)
  assert.equal(calls[1].gate.pid, r.child.pid)
  assert.equal(calls[1].gate.hub, hub)
  assert.ok(!existsSync(lock), 'the gate lock is released')

  // with its words, the skeleton holds as a storyboard, its pictures found beside it
  const words = JSON.parse(JSON.stringify(skeleton), (k, v) => (['say', 'heading', 'label', 'sub', 'tab'].includes(k) && v === '' ? 'Words' : v))
  assert.deepEqual(reel.checkReel(words).problems, [])
  assert.ok(reel.planScenes(words, dir).every((t) => (t.stills ?? []).every((s) => existsSync(s.file)) && t.clips.every((c) => existsSync(c.file))))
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
  const { facts, skeleton } = await screensOut({ hub: makeHub().hub, env: () => ({ FAKE_SIGMA_STATES: preview, FAKE_SIGMA_RECORD: record }) })
  assert.deepEqual(screensOf(facts), [
    ['new', 'Checkout · Promo code (shop, ios)', 'a new state, reached by src/checkout/Promo.tsx'],
    ['changed', 'Checkout · Summary (shop, ios)', 'changed, reached by src/checkout/Summary.tsx'],
    ['capture-failed', 'Cart · Full (shop, ios)', 'timeout: did not settle: 40 screenshots in 20000 ms without 3 identical in a row'],
    ['unchanged', 'shop: 1 state captured again, unchanged', 'Cart · Empty (ios)'],
    ['preview-left', 'shop: 2 more states reached, not captured again', 'the gate captures them before merge: a preview takes at most 4 states, on ios. Left: cart--saved (ios), checkout--summary (android)'],
    ['cannot-capture', 'watch: no screens', KIND_NONE],
  ])
  assert.deepEqual(chapterOf(skeleton).filter((s) => s.kind === 'stills').map((s) => [s.id, s.b.image]), [
    ['screens-shot-1', 'screens/d732b8355aa8d3d6.png'],
    ['screens-shot-2', 'screens/6934936a5bdb64a8.png'],
  ])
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

test('no earlier picture is not a new state; a picture over 16 MB and one that cannot be copied are named', async () => {
  // the board held the promo code before, but its capture had failed: it is no new state
  const failedBefore = [...BOARD, STORY('checkout--promo', 'Checkout', 'Promo code', null, { status: 'failed', failure: { class: 'crash', reason: 'the story threw' } })]
  const earlier = await screensOut({ hub: makeHub({ board: failedBefore }).hub })
  const promo = earlier.facts.items.find((i) => i.text.startsWith('Checkout · Promo code'))
  assert.deepEqual([promo.kind, promo.detail, promo.screen.isNew], ['changed', 'no earlier picture (its last capture: failed), reached by src/checkout/Promo.tsx', false])
  assert.deepEqual(chapterOf(earlier.skeleton).find((s) => s.id === promo.screen.scene).a, { label: 'Before: no earlier picture' })

  // the summary's after picture is over 16 MB: never carried, its reason named, no scene for it
  const huge = await screensOut({ hub: makeHub().hub, env: () => ({ FAKE_SIGMA_HUGE: '6934936a5bdb64a8' }) })
  const summary = huge.facts.items.find((i) => i.text.startsWith('Checkout · Summary'))
  assert.equal(summary.screen, undefined)
  assert.match(summary.missing, /^its picture 6934936a5bdb64a8\.png is over 16 MB \(16777217 bytes\): too large to show in a scene$/)
  assert.ok(!existsSync(path.join(huge.dir, 'screens', '6934936a5bdb64a8.png')))
  assert.deepEqual(chapterOf(huge.skeleton).filter((s) => s.kind === 'stills').map((s) => s.b.image), ['screens/d732b8355aa8d3d6.png'])
  assert.match(huge.r.stdout, /reel: screens: Checkout · Summary \(shop, ios\): its picture 6934936a5bdb64a8\.png is over 16 MB/)

  // one that cannot be read: the copy's error is named in the chapter, and facts out still writes
  const locked = await screensOut({ hub: makeHub().hub, env: () => ({ FAKE_SIGMA_UNREADABLE: 'd732b8355aa8d3d6' }) })
  const shut = locked.facts.items.find((i) => i.text.startsWith('Checkout · Promo code'))
  assert.equal(shut.screen, undefined)
  assert.match(shut.missing, /^its pictures could not be copied beside the reel: EACCES: permission denied/)
})

test('no hub, Sigma not set up, an app of kind none: the chapter says why, and Sigma is not called', async () => {
  const none = await screensOut()
  assert.deepEqual(screensOf(none.facts), [['not-read', 'No before and after', NO_HUB]])
  assert.deepEqual(none.calls, [])
  assert.match(none.r.stdout, /reel: screens: No before and after: no Sigma hub was given/)

  const bare = await screensOut({ hub: makeHub({ sigma: false }).hub })
  assert.deepEqual(screensOf(bare.facts).map(([k, t]) => [k, t]), [['not-read', 'No before and after']])
  assert.match(screensOf(bare.facts)[0][2], /^Sigma is not set up in .*: its grimoire\.config\.json has no sigma block \(sigma setup --hub .*\)$/)
  assert.deepEqual(bare.calls, [])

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
  assert.equal(live.calls.at(-1).gate.pid, live.r.child.pid)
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
  assert.equal(broken.calls.at(-1).gate.pid, broken.r.child.pid)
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
    const reelRun = startReel(['facts', 'out', '--run', run.dir, '--root', temp('root'), '--recap', run.recap, '--sigma', hub], {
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

test('a bad --sigma is refused with the usage, and writes nothing', async () => {
  const run = makeRun()
  const root = temp('root')
  const r = await runCli(['facts', 'out', '--run', run.dir, '--root', root, '--sigma', path.join(root, 'no-such-hub')], { ...process.env, CLAUDE_CONFIG_DIR: temp('claude') })
  assert.equal(r.code, 2)
  assert.match(r.stderr, /reel: --sigma .*no-such-hub: no such folder/)
  assert.ok(!existsSync(path.join(root, '.grimoire')))
  const twice = await runCli(['facts', 'out', '--run', run.dir, '--sigma', root, '--sigma', root], { ...process.env })
  assert.equal(twice.code, 2)
  assert.match(twice.stderr, /--sigma is given twice\nusage: reel facts out --run <run dir> \[--recap <recap\.json>\] \[--root <dir>\] \[--sigma <hub>\]/)
})
