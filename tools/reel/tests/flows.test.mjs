// grimoire · tests for the user flows video out films (src/reel/flows.ts, spec D13): `reel facts out` on
// a run whose landed files reach some maps of a fixture project (fixtures/flows/docs/architecture). The
// maps are in the user flows format the code graph reads (tools/graph/lib/flows.mjs); a map names how
// it is filmed in its `film` field: a UI test ({ test, project, scheme }) or a walk file ({ walk }).
//   • reached or not: a map is reached when a changed file is one of its states' or steps' sources, or a
//     screen's file; a screen named by its route needs the code graph's index, and the facts say so;
//   • a reached map with a test or a walk is a clip to film: its command is printed, and once its clip
//     is on disk it is a clip scene in "See it run"; a clip older than the run's last landing is stale,
//     filmed again like one never filmed;
//   • a reached map with neither, or with a film field that is refused, is a row, and the missing test
//     is named; a map that does not validate is named and never chosen;
//   • a film field's project or walk that lies outside the project, or links out of it, is refused;
//   • no landed.jsonl: the changed files are not known; no map reached: said.
//   Run:  node tools/reel/tests/flows.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, readFileSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { FIXTURES, REEL, reel, runCli, temp } from './support.mjs'

const RUN = '20261205-120000-shop-flows'
const TEST = 'ShopUITests/CheckoutFlowTests/testCheckout'
const CHECKOUT = 'Checkout: from the cart to a paid order'
const SEARCH = 'Search: from the home page to the results'
const PROFILE = 'Profile: your details'
const WISHLIST = 'Wishlist: what you keep for later'
const NO_FILM = 'no UI test and no walk file: name one in its map, under film'

/** The fixture project in a temp root, with a stand-in Xcode project and a finished run whose one task changed `files`. */
function project(files = ['ios/Shop/CartView.swift', 'ios/Shop/ProfileForm.swift — the save button', 'web/app/search/page.tsx', 'ios/Shop/WishlistView.swift']) {
  const root = temp('flows')
  cpSync(path.join(FIXTURES, 'flows'), root, { recursive: true })
  mkdirSync(path.join(root, 'ios', 'Shop.xcodeproj'), { recursive: true })
  const run = path.join(root, '.grimoire', 'runs', RUN)
  mkdirSync(path.join(run, 'events'), { recursive: true })
  writeFileSync(path.join(run, 'run.json'), JSON.stringify({ runId: RUN, project: 'acme/shop#3', status: 'done' }))
  const events = [
    { seq: 1, attempt: 1, type: 'run.start', at: '2026-12-05T12:00:00.000Z', project: 'acme/shop#3' },
    { seq: 2, attempt: 1, type: 'dispatch', at: '2026-12-05T12:01:00.000Z', task: '#31', repo: 'shop' },
    { seq: 3, attempt: 1, type: 'settle', at: '2026-12-05T12:20:00.000Z', task: '#31', status: 'DONE' },
    { seq: 4, attempt: 1, type: 'run.end', at: '2026-12-05T12:21:00.000Z', status: 'done' },
  ]
  writeFileSync(path.join(run, 'events', '00000001.jsonl'), `${events.map((e) => JSON.stringify(e)).join('\n')}\n`)
  if (files) writeFileSync(path.join(run, 'landed.jsonl'), `${JSON.stringify({ id: '#31', repo: 'shop', title: 'Pay from the cart', status: 'DONE', files, declared: files })}\n`)
  const out = path.join(root, '.grimoire', 'reels', `${RUN}-out`)
  return { root, run, out }
}

/** `reel facts out` on the project's run; its three files, read back. */
async function factsOut(p, env = {}) {
  const r = await runCli(['facts', 'out', '--run', p.run, '--root', p.root], { ...process.env, CLAUDE_CONFIG_DIR: temp('claude'), REEL_DEVICE: '', ...env })
  assert.equal(r.code, 0, r.stderr)
  const read = (name) => JSON.parse(readFileSync(path.join(p.out, name), 'utf8'))
  return { r, facts: read('facts.json'), skeleton: read('skeleton.json'), cards: read('cards.json') }
}

/** What the facts say is missing, past the run folder's own gaps (this run has no preview, result, recap or transcript). */
const flowGaps = (facts) => facts.missing.filter((m) => !['preview.json', 'result.json', 'recap.json', 'transcripts'].includes(m.what))
const runItems = (facts) => facts.items.filter((i) => i.group === 'run').map((i) => [i.id, i.kind, i.text, i.cause ?? i.detail ?? i.missing, i.from])
const runChapter = (skeleton) => skeleton.chapters.find((c) => c.id === 'run').scenes
const map = (name) => `docs/architecture/${name}.flows.json`

test('the flows a run reaches: by a source, a step\'s code or a screen\'s file; each with its test, its walk, or neither', async () => {
  const p = project()
  const { r, facts, skeleton } = await factsOut(p)
  const iosCommand = ['node', REEL, 'film', 'ios', '--project', path.join(p.root, 'ios', 'Shop.xcodeproj'), '--scheme', 'Shop', '--test', TEST, '--device', 'booted', '--out', path.join(p.out, 'clips', 'checkout.mp4')]
  const walkCommand = ['node', REEL, 'walk', path.join(p.root, 'docs', 'architecture', 'search.walk.json'), path.join(p.out, 'clips', 'search.mp4')]
  assert.deepEqual(facts.flows, {
    dir: 'docs/architecture',
    maps: 7,
    index: false,
    changed: 4,
    flows: [
      { id: 'checkout', title: CHECKOUT, map: map('checkout'), reached: ['ios/Shop/CartView.swift'], touched: ['state "Your cart, with its items"'], film: { how: 'ios', test: TEST, project: 'ios/Shop.xcodeproj', scheme: 'Shop', device: null }, problem: null, clip: 'clips/checkout.mp4', filmed: false, stale: false, command: iosCommand },
      { id: 'profile', title: PROFILE, map: map('profile'), reached: ['ios/Shop/ProfileForm.swift'], touched: ['step "you save your details"'], film: null, problem: null, clip: null, filmed: false, stale: false, command: null },
      { id: 'search', title: SEARCH, map: map('search'), reached: ['web/app/search/page.tsx'], touched: ['state "Products that match"'], film: { how: 'walk', walk: 'docs/architecture/search.walk.json' }, problem: null, clip: 'clips/search.mp4', filmed: false, stale: false, command: walkCommand },
      { id: 'wishlist', title: WISHLIST, map: map('wishlist'), reached: ['ios/Shop/WishlistView.swift'], touched: ['state "Your wishlist"'], film: null, problem: 'film.scheme: is missing', clip: null, filmed: false, stale: false, command: null },
    ],
    notReached: ['orders', 'settings'],
    refused: [{ map: map('broken'), why: 'states: none is a start (start: true): say where the user comes in' }],
    routes: 1,
  })
  // nothing is filmed yet: each flow is a row, and the commands that film them are printed
  assert.deepEqual(runItems(facts), [
    ['run-1', 'unfilmed', `${CHECKOUT}: not filmed yet`, 'no clip at clips/checkout.mp4: run its film command, then facts out again', map('checkout')],
    ['run-2', 'no-test', `${PROFILE}: nothing films it`, NO_FILM, map('profile')],
    ['run-3', 'unfilmed', `${SEARCH}: not filmed yet`, 'no clip at clips/search.mp4: run its film command, then facts out again', map('search')],
    ['run-4', 'no-test', `${WISHLIST}: nothing films it`, 'its film field is refused: film.scheme: is missing', map('wishlist')],
  ])
  assert.deepEqual(runChapter(skeleton), [
    { kind: 'status', id: 'run-1', persona: 'design', say: '', label: '', heading: '', rows: [
      { mark: 'missing', text: `${CHECKOUT}: not filmed yet`, why: 'No clip at clips/checkout.mp4: run its film command, then facts out again' },
      { mark: 'missing', text: `${PROFILE}: nothing films it`, why: 'No UI test and no walk file: name one in its map, under film' },
      { mark: 'missing', text: `${SEARCH}: not filmed yet`, why: 'No clip at clips/search.mp4: run its film command, then facts out again' },
      { mark: 'missing', text: `${WISHLIST}: nothing films it`, why: 'Its film field is refused: film.scheme: is missing' },
    ] },
  ])
  // the report names the missing test, the refused film field, the map that does not validate, and the index
  assert.deepEqual(flowGaps(facts), [
    { what: `the film of "${CHECKOUT}"`, why: 'not filmed yet: run its command (facts.json, flows), then facts out again' },
    { what: `a UI test for "${PROFILE}"`, why: `the run reaches this flow, and nothing films it: add a UI test (a native iOS app) or a walk file (a web app), and name it under film in ${map('profile')}` },
    { what: `the film of "${SEARCH}"`, why: 'not filmed yet: run its command (facts.json, flows), then facts out again' },
    { what: `the film of "${WISHLIST}"`, why: `its film field in ${map('wishlist')} is refused: film.scheme: is missing` },
    { what: map('broken'), why: 'this user flows map does not validate, so no flow of it is chosen: states: none is a start (start: true): say where the user comes in' },
    { what: "the code graph's index", why: '1 screen of the user flows maps is named by its route: without the index, a change to its file is not seen (node tools/graph/graph.mjs index builds it)' },
  ])
  const shell = (argv) => argv.map((a) => (/^[\w./=:@%+,-]+$/.test(a) ? a : `'${a}'`)).join(' ')
  assert.deepEqual(r.stdout.split('\n').filter((l) => l.startsWith('reel: film: ')), [`reel: film: ${shell(iosCommand)}`, `reel: film: ${shell(walkCommand)}`])
  assert.match(r.stdout, /reel: missing: a UI test for "Profile: your details": the run reaches this flow, and nothing films it/)
})

test('a clip older than the run\'s last landing is stale: never a clip scene, a row that says to film it again', async () => {
  const p = project()
  mkdirSync(path.join(p.out, 'clips'), { recursive: true })
  for (const name of ['checkout', 'search']) writeFileSync(path.join(p.out, 'clips', `${name}.mp4`), 'a clip')
  // checkout's clip was filmed an hour before the run's last landing, search's after it
  const landed = statSync(path.join(p.run, 'landed.jsonl')).mtimeMs
  const before = new Date(landed - 3600e3)
  utimesSync(path.join(p.out, 'clips', 'checkout.mp4'), before, before)
  const { r, facts, skeleton } = await factsOut(p)
  assert.deepEqual(facts.flows.flows.map((f) => [f.id, f.filmed, f.stale]), [['checkout', false, true], ['profile', false, false], ['search', true, false], ['wishlist', false, false]])
  assert.deepEqual(runItems(facts)[0], ['run-1', 'unfilmed', `${CHECKOUT}: filmed before the run's last change`, "its clip at clips/checkout.mp4 is older than the run's last landing: run its film command again, then facts out again", map('checkout')])
  assert.deepEqual(runChapter(skeleton).filter((s) => s.kind === 'clip').map((s) => s.clip), ['clips/search.mp4'])
  assert.deepEqual(flowGaps(facts).find((m) => m.what === `the film of "${CHECKOUT}"`), { what: `the film of "${CHECKOUT}"`, why: "its clip is older than the run's last landing: run its command again (facts.json, flows), then facts out again" })
  // its command is printed again; the fresh clip's is not
  assert.deepEqual(r.stdout.split('\n').filter((l) => l.startsWith('reel: film: ')).map((l) => /--out (\S+)$/.exec(l)?.[1] ?? l), [path.join(p.out, 'clips', 'checkout.mp4')])
})

test('once a flow\'s clip is on disk, it is a clip scene in "See it run"; the flows with none stay rows', async () => {
  const p = project()
  mkdirSync(path.join(p.out, 'clips'), { recursive: true })
  for (const name of ['checkout', 'search']) writeFileSync(path.join(p.out, 'clips', `${name}.mp4`), 'a clip')
  const { r, facts, skeleton, cards } = await factsOut(p, { REEL_DEVICE: 'iPhone 17 Pro' })
  assert.deepEqual(facts.flows.flows.map((f) => [f.id, f.filmed]), [['checkout', true], ['profile', false], ['search', true], ['wishlist', false]])
  // REEL_DEVICE names the simulator when the map names none
  assert.deepEqual(facts.flows.flows[0].command.slice(-4), ['--device', 'iPhone 17 Pro', '--out', path.join(p.out, 'clips', 'checkout.mp4')])
  assert.deepEqual(runItems(facts), [
    ['run-1', 'film', CHECKOUT, `filmed from its UI test ${TEST}`, map('checkout')],
    ['run-2', 'no-test', `${PROFILE}: nothing films it`, NO_FILM, map('profile')],
    ['run-3', 'film', SEARCH, 'filmed from its walk docs/architecture/search.walk.json', map('search')],
    ['run-4', 'no-test', `${WISHLIST}: nothing films it`, 'its film field is refused: film.scheme: is missing', map('wishlist')],
  ])
  const clip = (id, file) => ({ kind: 'clip', id, persona: 'design', say: '', label: '', heading: '', clip: file })
  assert.deepEqual(runChapter(skeleton), [
    clip('run-clip-1', 'clips/checkout.mp4'),
    clip('run-clip-2', 'clips/search.mp4'),
    { kind: 'status', id: 'run-1', persona: 'design', say: '', label: '', heading: '', rows: [
      { mark: 'missing', text: `${PROFILE}: nothing films it`, why: 'No UI test and no walk file: name one in its map, under film' },
      { mark: 'missing', text: `${WISHLIST}: nothing films it`, why: 'Its film field is refused: film.scheme: is missing' },
    ] },
  ])
  assert.deepEqual(cards.chapters.find((c) => c.id === 'run').cards.map((c) => [c.id, c.scene]), [['run-1', 'run-clip-1'], ['run-2', 'run-1'], ['run-3', 'run-clip-2'], ['run-4', 'run-1']])
  assert.deepEqual(flowGaps(facts).map((m) => m.what), [`a UI test for "${PROFILE}"`, `the film of "${WISHLIST}"`, map('broken'), "the code graph's index"])
  assert.doesNotMatch(r.stdout, /reel: film: /)
  // the storyboard holds once the words are in, and each clip is found beside it
  const reelJson = JSON.parse(JSON.stringify(skeleton))
  for (const s of reelJson.chapters.flatMap((c) => c.scenes)) for (const slot of ['say', 'heading', 'sub', 'label']) if (slot in s) s[slot] = 'Words'
  assert.deepEqual(reel.checkReel(reelJson).problems, [])
  assert.deepEqual(reel.planScenes(reelJson, p.out).flatMap((t) => t.clips.map((k) => k.file)), [path.join(p.out, 'clips', 'checkout.mp4'), path.join(p.out, 'clips', 'search.mp4')])
})

test('a run that reaches no flow, and a run whose changed files are not known', async () => {
  const none = project(['src/ledger.js'])
  const { facts } = await factsOut(none)
  assert.deepEqual([facts.flows.flows, facts.flows.notReached], [[], ['checkout', 'orders', 'profile', 'search', 'settings', 'wishlist']])
  assert.deepEqual(runItems(facts), [['run-1', 'not-reached', 'No user flow is reached by this change', 'the 1 file the run changed reaches none of the 6 user flows maps', null]])
  assert.deepEqual(runChapter((await factsOut(none)).skeleton)[0].rows, [{ mark: 'other', text: 'No user flow is reached by this change', why: 'The 1 file the run changed reaches none of the 6 user flows maps' }])

  const unknown = project(null)
  const { facts: f2 } = await factsOut(unknown)
  assert.deepEqual([f2.flows.changed, f2.flows.flows, f2.flows.notReached], [null, [], []])
  assert.deepEqual(runItems(f2), [['run-1', 'not-reached', 'The user flows the run reaches are not known', "no landed.jsonl: the files the run changed are not known", null]])
})

test('a map\'s own simulator, and a walk file that is missing or refused, are read from its film field', async () => {
  const p = project()
  const edit = (name, film) => {
    const file = path.join(p.root, 'docs', 'architecture', `${name}.flows.json`)
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), film }))
  }
  edit('checkout', { test: TEST, project: 'ios/Shop.xcodeproj', scheme: 'Shop', device: 'iPad Pro 13-inch' })
  edit('search', { walk: 'gone.walk.json' })
  edit('profile', { walk: '../../ios/Shop.xcodeproj', test: TEST })
  writeFileSync(path.join(p.root, 'docs', 'architecture', 'bad.walk.json'), JSON.stringify({ url: 'http://127.0.0.1:3000/', width: 1281, height: 720, seconds: 2, steps: [{ at: 0, to: 0 }] }))
  edit('wishlist', { walk: 'bad.walk.json' })
  const { facts } = await factsOut(p, { REEL_DEVICE: 'iPhone 17 Pro' })
  const [checkout, profile, search, wishlist] = facts.flows.flows
  assert.deepEqual(checkout.film.device, 'iPad Pro 13-inch')
  assert.deepEqual(checkout.command.slice(-4, -2), ['--device', 'iPad Pro 13-inch'])
  assert.deepEqual([profile.problem, search.problem, wishlist.problem], [
    'film: give a test or a walk, not both',
    'film.walk: no such file docs/architecture/gone.walk.json',
    'film.walk: docs/architecture/bad.walk.json is refused: width and height: must be even (the video\'s colour format halves them)',
  ])
  assert.deepEqual([profile.command, search.command, wishlist.command], [null, null, null])
})

test('a film\'s project or walk outside the project is refused, and so is a walk that links out of it', async () => {
  const p = project()
  const arch = path.join(p.root, 'docs', 'architecture')
  const outside = temp('outside')
  mkdirSync(path.join(outside, 'Other.xcodeproj'), { recursive: true })
  const far = path.join(outside, 'far.walk.json')
  writeFileSync(far, JSON.stringify({ url: 'http://127.0.0.1:3000/', width: 1280, height: 720, seconds: 2, steps: [{ at: 0, to: 0 }] }))
  symlinkSync(far, path.join(arch, 'linked.walk.json'))
  const edit = (name, film) => {
    const file = path.join(arch, `${name}.flows.json`)
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), film }))
  }
  const upProject = path.relative(p.root, path.join(outside, 'Other.xcodeproj'))
  const upWalk = path.relative(arch, far)
  edit('checkout', { test: TEST, project: upProject, scheme: 'Shop' })
  edit('profile', { walk: 'linked.walk.json' })
  edit('search', { walk: upWalk })
  edit('wishlist', { test: TEST, project: path.join(outside, 'Other.xcodeproj'), scheme: 'Shop' })
  const { facts } = await factsOut(p)
  const [checkout, profile, search, wishlist] = facts.flows.flows
  assert.deepEqual([checkout.problem, profile.problem, search.problem, wishlist.problem], [
    `film.project: ${upProject} lies outside the project`,
    'film.walk: linked.walk.json lies outside the project',
    `film.walk: ${upWalk} lies outside the project`,
    `film.project: ${path.join(outside, 'Other.xcodeproj')} lies outside the project`,
  ])
  assert.deepEqual([checkout.command, profile.command, search.command, wishlist.command], [null, null, null, null])
})
