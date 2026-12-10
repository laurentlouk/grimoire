// grimoire · reel's tests: video in's facts (`reel facts in --prototype <dir> [--sigma <hub>]`), from a
// prototype folder (fixtures/prototypes): prototype.json, decisions.json and the variant specs.
//   • D8's nine chapters, in order, each item under one of them, every item a card;
//   • the opening's title scene carries the intent as its prompt, and no prompt when none is recorded;
//   • sourced decisions apart from recommendations, B's runner-ups, at most three one-way doors;
//   • the bill: the median per task of this machine's run journals (the workspace's own and every
//     loop launch Claude Code recorded), times each variant's slices, with the spec's risks and non-goals;
//   • no B, a variant stopped by its cap or a failure, no journal, no Sigma hub: each says so;
//   • with --sigma, each variant's screens from its own worktree, read through a fake `sigma`
//     (fixtures/sigma/fake-sigma.mjs, as REEL_SIGMA): `sigma states` only, never a capture;
//   • the shared chapter opens on the drawings of the change review (change-review.mjs before) both
//     variants share, today then with the change; --review names another; no review, no drawing;
//   • a bad call exits 2.
//   Run:  node tools/reel/tests/facts-in.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { FIXTURES, reel, runCli, temp } from './support.mjs'

const EXPORT = path.join(FIXTURES, 'prototypes', '2026-12-06-export')
const SOLO = path.join(FIXTURES, 'prototypes', '2026-12-06-solo')
const CAPTURE = path.join(FIXTURES, 'sigma', 'capture')
const FAKE = path.join(FIXTURES, 'sigma', 'fake-sigma.mjs')
const NO_HUB = 'no Sigma hub was given: facts in reads the screens with --sigma <hub>'
const CHAPTERS = [
  ['summary', 'In 45 seconds'],
  ['ask', 'The ask'],
  ['shared', 'What A and B share'],
  ['a', 'A'],
  ['b', 'B'],
  ['side', 'Side by side'],
  ['doors', 'One-way doors'],
  ['bill', 'The bill'],
  ['call', 'Your call'],
]

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))
const minutesLater = (iso, min) => new Date(Date.parse(iso) + min * 60000).toISOString().replace(/\.000Z$/, 'Z')

/** A run journal: run.json with the tasks done, the tokens spent and its start and last write. */
function journal(root, runId, done, tokens, minutes, dir = path.join('.grimoire', 'runs')) {
  const at = path.join(root, dir, runId)
  mkdirSync(at, { recursive: true })
  const startedAt = '2026-12-01T10:00:00Z'
  writeFileSync(path.join(at, 'run.json'), JSON.stringify({ runId, project: 'SHOP', startedAt, updatedAt: minutesLater(startedAt, minutes), status: 'drained', summary: { done, failed: 0, tokens } }))
}

/** A loop launch as Claude Code records it: <config>/projects/<p>/<session>/workflows/wf_<n>.json. */
function launch(claude, name, args) {
  const dir = path.join(claude, 'projects', 'p', 's', 'workflows')
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, `wf_${name}.json`), JSON.stringify({ runId: `wf-${name}`, scriptPath: `${args.root}/.grimoire/engine-0.73.0/dist/orchestrate-loop.js`, args }))
}

/** A workspace holding a copy of the prototype folder, its run journals, and one more on this machine. */
function workspace(fixture = EXPORT, { journals = true } = {}) {
  const root = temp('root')
  const dir = path.join(root, 'docs', 'prototypes', path.basename(fixture))
  cpSync(fixture, dir, { recursive: true })
  const claude = temp('claude')
  if (journals) {
    journal(root, 'r1', 2, 300000, 60) // 150k and 30 min a task
    journal(root, 'r2', 1, 170000, 35) // 170k and 35 min
    journal(root, 'r3', 4, 640000, 100) // 160k and 25 min
    journal(root, 'r4', 0, 90000, 20) // no task done: not counted
    const elsewhere = temp('elsewhere')
    journal(elsewhere, 'r5', 2, 400000, 80, path.join('.grimoire', 'journal')) // 200k and 40 min, in its configured folder
    launch(claude, 'one', { runId: 'r5', root: elsewhere, telemetry: { dir: '.grimoire/journal' } })
    launch(claude, 'two', { runId: 'r1', root }) // the workspace's own run again: counted once
    launch(claude, 'three', { runId: 'gone', root: temp('gone') }) // a launch whose journal is gone
  }
  return { root, dir, env: { ...process.env, CLAUDE_CONFIG_DIR: claude } }
}

const outOf = (root, id) => path.join(root, '.grimoire', 'reels', `${id}-in`)
const scenesOf = (skeleton, chapter) => skeleton.chapters.find((c) => c.id === chapter).scenes
const rowsOf = (skeleton, chapter) => scenesOf(skeleton, chapter).flatMap((s) => (s.kind === 'status' ? s.rows : []))
const withWords = (skeleton) => JSON.parse(JSON.stringify(skeleton), (k, v) => (['say', 'heading', 'label', 'sub'].includes(k) && v === '' ? 'Words' : v))

test('facts in: the nine chapters of a prototype with A and B, its decisions apart from its recommendations, and the bill', async () => {
  const { root, dir, env } = workspace()
  const r = await runCli(['facts', 'in', '--prototype', dir], env)
  assert.equal(r.code, 0, r.stderr)
  const out = outOf(root, '2026-12-06-export')
  assert.match(r.stdout, /reel: wrote facts\.json, skeleton\.json and cards\.json to /)
  const facts = readJson(path.join(out, 'facts.json'))
  const skeleton = readJson(path.join(out, 'skeleton.json'))
  const cards = readJson(path.join(out, 'cards.json'))

  assert.equal(facts.video, 'in')
  assert.equal(facts.prototype, '2026-12-06-export')
  assert.equal(facts.intent, 'Let a shop owner export the orders of a month as a CSV file')
  assert.deepEqual(facts.chapters.map((c) => [c.id, c.title]), CHAPTERS)
  assert.deepEqual(skeleton.chapters.map((c) => [c.id, c.title]), CHAPTERS)
  assert.match(skeleton.title, /^Video in · /)
  // the opening types the intent live: the summary chapter's title scene carries it as its prompt, whole
  assert.deepEqual(scenesOf(skeleton, 'summary')[0], { kind: 'title', id: 'summary-title', persona: 'po', say: '', tab: 'Video in', heading: '', sub: '', prompt: 'Let a shop owner export the orders of a month as a CSV file' })
  assert.deepEqual(skeleton.chapters.flatMap((c) => c.scenes).filter((s) => 'prompt' in s).map((s) => s.id), ['summary-title'])
  assert.deepEqual(facts.decisions, { total: 6, sourced: 3, recommendations: 3, oneWay: 2, kinds: { doc: 1, code: 1, note: 1, recommendation: 3 } })

  // what A and B share: the sourced decisions only, each with its source
  const shared = facts.items.filter((i) => i.group === 'shared')
  assert.deepEqual(shared.map((i) => [i.decision, i.kind]), [['d1', 'doc'], ['d2', 'code'], ['d3', 'note']])
  assert.equal(shared[0].detail, 'doc · docs/orders.md:12')
  assert.ok(rowsOf(skeleton, 'shared').every((row) => row.mark === 'done'))

  // A: its recommendations, marked apart; B: the runner-up on each decision it differs on
  const recsA = facts.items.filter((i) => i.group === 'a' && i.kind === 'recommendation')
  assert.deepEqual(recsA.map((i) => i.decision), ['d4', 'd5', 'd6'], 'least sure first')
  assert.match(recsA[0].text, /In the request, streamed/)
  assert.match(recsA[0].detail, /low confidence/)
  assert.match(recsA[0].detail, /checked: docs\/, src\/orders\/, memory\/harness\.md/)
  const runnersUp = facts.items.filter((i) => i.group === 'b' && i.kind === 'runner-up')
  assert.deepEqual(runnersUp.map((i) => i.decision), ['d4', 'd5', 'd6'])
  assert.match(runnersUp[0].text, /A background job, emailed when ready/)
  const recRows = rowsOf(skeleton, 'a').filter((row) => /streamed|paid|orders-/.test(row.text))
  assert.ok(recRows.length > 0 && recRows.every((row) => row.mark === 'hard'), 'a recommendation has its own mark')
  assert.ok(rowsOf(skeleton, 'b').some((row) => row.mark === 'extra' && /background job/.test(row.text)), "B's runner-up has its own mark")

  // how far each got: A built, B stopped by its cap, with why
  const progress = (g) => facts.items.find((i) => i.group === g && i.kind === 'progress')
  assert.match(progress('a').text, /Built 3 of 3 slices/)
  assert.match(progress('b').text, /Built 2 of 4 slices/)
  assert.match(progress('b').cause, /maxMinutes: the export job's queue took most of the hour/)
  assert.ok(rowsOf(skeleton, 'b').some((row) => row.mark === 'stop' && /2 of 4/.test(row.text)))

  // side by side: what differs, A against B
  const differs = facts.items.filter((i) => i.group === 'side' && i.kind === 'differs')
  assert.deepEqual(differs.map((i) => i.decision), ['d4', 'd5', 'd6'])
  assert.match(differs[0].detail, /^A: In the request, streamed · B: A background job, emailed when ready$/)

  // the one-way doors: at most three, red, recommendations least sure first, then the sourced ones
  const doors = scenesOf(skeleton, 'doors').filter((s) => s.kind === 'decision')
  assert.deepEqual(doors.map((s) => s.question), ['Is the export built in the request or by a background job?', 'Which columns does the file hold?'])
  assert.ok(doors.every((s) => s.oneWay === true && s.label === ''))
  assert.equal(doors[0].choice, 'In the request, streamed')
  assert.deepEqual(doors[0].rejected, [{ name: 'A background job, emailed when ready', why: 'More moving parts for a month of orders' }])
  assert.ok(doors[0].why.some((w) => /low confidence/.test(w)))
  assert.ok(doors[1].why.some((w) => /code · src\/orders\/table\.ts:40/.test(w)))

  // the bill: the median per task over four runs (r4 did no task, r1 is counted once, the gone one is skipped)
  assert.deepEqual(facts.bill.basis, { runs: 4, tokensPerTask: 165000, minutesPerTask: 32.5 })
  assert.deepEqual(facts.bill.a, { slices: 3, tokens: 495000, minutes: 97.5 })
  assert.deepEqual(facts.bill.b, { slices: 4, tokens: 660000, minutes: 130 })
  const billOf = (kind) => facts.items.filter((i) => i.group === 'bill' && i.kind === kind)
  assert.deepEqual(billOf('slice').map((i) => i.text), [
    'A · S1. The button and an empty file.', 'A · S2. The rows, streamed.', "A · S3. The file's name.",
    'B · S1. The button and an empty file.', 'B · S2. The job.', 'B · S3. The email.', "B · S4. The file's name.",
  ])
  assert.ok(billOf('risk').some((i) => i.text === 'B · The queue is down.' && i.detail === 'The owner is told to try later.'))
  assert.ok(billOf('out-of-scope').some((i) => /Exports of other tables/.test(i.text)))
  const billStats = scenesOf(skeleton, 'bill').filter((s) => s.kind === 'stats').flatMap((s) => s.items)
  assert.ok(billStats.some((x) => x.value === '495' && x.unit === 'k'), 'A: 495k tokens')
  assert.ok(billStats.some((x) => x.value === '2.2' && x.unit === 'h'), 'B: 130 min')

  // your call: A, B or neither, as a question in the session
  const ask = scenesOf(skeleton, 'call').find((s) => s.kind === 'ask')
  assert.deepEqual(ask.items.map((x) => x.split(':')[0]), ['Pick A', 'Pick B', 'Neither'])

  // no Sigma hub: each variant says so
  for (const g of ['a', 'b']) assert.ok(facts.items.some((i) => i.group === g && i.kind === 'no-screens' && i.missing === NO_HUB))

  // the words are empty, and with them the skeleton holds as a storyboard
  const scenes = skeleton.chapters.flatMap((c) => c.scenes)
  assert.ok(scenes.every((s) => s.say === '' && (s.heading === undefined || s.heading === '') && (s.label === undefined || s.label === '')))
  assert.deepEqual(reel.checkReel(withWords(skeleton)).problems, [])

  // every item is a card once, under its chapter; a placed one names its scene and that scene's path
  assert.equal(cards.reel, '2026-12-06-export-in')
  const all = cards.chapters.flatMap((c) => c.cards)
  assert.deepEqual(all.map((c) => c.id).sort(), facts.items.map((i) => i.id).sort())
  for (const c of cards.chapters) for (const card of c.cards) assert.ok(facts.chapters.find((x) => x.id === c.id).groups.includes(card.group))
  const placed = all.filter((c) => c.scene !== null)
  assert.ok(placed.length > 10)
  for (const c of placed) {
    const [, ci, si] = /^chapters\[(\d+)\]\.scenes\[(\d+)\]$/.exec(c.path)
    assert.equal(skeleton.chapters[Number(ci)].scenes[Number(si)].id, c.scene)
  }
})

test('facts in: no B, a variant that failed, no journal and no one-way door, each said', async () => {
  const { root, dir, env } = workspace(SOLO, { journals: false })
  const r = await runCli(['facts', 'in', '--prototype', dir], env)
  assert.equal(r.code, 0, r.stderr)
  const facts = readJson(path.join(outOf(root, '2026-12-06-solo'), 'facts.json'))
  const skeleton = readJson(path.join(outOf(root, '2026-12-06-solo'), 'skeleton.json'))
  assert.deepEqual(skeleton.chapters.map((c) => c.id), CHAPTERS.map(([id]) => id))
  assert.equal(facts.variants.b, null)
  assert.ok(rowsOf(skeleton, 'b').some((row) => /No B/.test(row.text)))
  assert.ok(rowsOf(skeleton, 'side').some((row) => /A stands alone/.test(row.text)))
  assert.ok(rowsOf(skeleton, 'doors').some((row) => row.mark === 'done' && /No one-way door/.test(row.text)))
  const a = facts.items.find((i) => i.group === 'a' && i.kind === 'progress')
  assert.match(a.text, /Built 0 of 1 slice/)
  assert.match(a.cause, /failed: the smoke check failed twice/)
  assert.equal(facts.bill.basis, null)
  assert.ok(facts.missing.some((m) => m.what === 'the bill' && /no run journal/.test(m.why)))
  assert.ok(rowsOf(skeleton, 'bill').some((row) => row.mark === 'missing'))
  const ask = scenesOf(skeleton, 'call').find((s) => s.kind === 'ask')
  assert.deepEqual(ask.items.map((x) => x.split(':')[0]), ['Pick A', 'Neither'])
  assert.deepEqual(reel.checkReel(withWords(skeleton)).problems, [])
  assert.match(r.stdout, /reel: missing: the bill: /)
})

test('facts in: a prototype that records no intent has no prompt to type, and its storyboard still holds', async () => {
  const { root, dir, env } = workspace(SOLO, { journals: false })
  const file = path.join(dir, 'prototype.json')
  const { intent, ...rest } = readJson(file)
  assert.equal(intent, 'Show the order count on the dashboard')
  writeFileSync(file, JSON.stringify(rest))
  const r = await runCli(['facts', 'in', '--prototype', dir], env)
  assert.equal(r.code, 0, r.stderr)
  const skeleton = readJson(path.join(outOf(root, '2026-12-06-solo'), 'skeleton.json'))
  assert.deepEqual(scenesOf(skeleton, 'summary')[0], { kind: 'title', id: 'summary-title', persona: 'po', say: '', tab: 'Video in', heading: '', sub: '' })
  assert.deepEqual(reel.checkReel(withWords(skeleton)).problems, [])
})

const REVIEW = path.join(FIXTURES, 'prototypes', 'changes', '2026-12-06-export') // the spec's change review, its drawings beside it
const lightOf = (file) => readFileSync(path.join(REVIEW, file), 'utf8').replace(/@media \(prefers-color-scheme: dark\)\{svg\{[^}]*\}\}/, '')
const drawnBeat = (id, title, file, alt) => ({ kind: 'html', id, persona: 'arch', say: '', html: `<figure class="drawing"><figcaption>${title}</figcaption><img src="data:image/svg+xml;base64,${Buffer.from(lightOf(file)).toString('base64')}" alt="${alt}"></figure>`, css: reel.DRAWING_CSS })

test("facts in: the shared chapter opens on the spec's drawings, each today then with the change, before the sourced decisions", async () => {
  const { root, dir, env } = workspace()
  cpSync(REVIEW, path.join(root, '.grimoire', 'changes', '2026-12-06-export'), { recursive: true })
  const r = await runCli(['facts', 'in', '--prototype', dir], env)
  assert.equal(r.code, 0, r.stderr)
  assert.doesNotMatch(r.stdout, /reel: drawings:/)
  const out = outOf(root, '2026-12-06-export')
  const facts = readJson(path.join(out, 'facts.json'))
  const skeleton = readJson(path.join(out, 'skeleton.json'))
  const cards = readJson(path.join(out, 'cards.json'))
  const from = (file) => `.grimoire/changes/2026-12-06-export/${file}`
  assert.equal(facts.read.review, from('before.json'))
  const FLOWS = 'shop: what this plan changes'
  assert.deepEqual(facts.items.filter((i) => i.group === 'shared' && !i.decision), [
    {
      id: 'shared-1', group: 'shared', kind: 'drawing', decision: null, text: FLOWS, cause: null, detail: 'shop, user flows: 1 added', missing: null, from: from('before.flows-shop.svg'),
      drawing: { kind: 'flows', today: { title: 'shop: today', alt: 'shop, user flows, with no change marked', image: 'drawings/before.flows-shop.today.svg' }, change: { title: FLOWS, alt: 'shop, user flows: 1 added', image: 'drawings/before.flows-shop.svg' }, empty: false },
    },
    {
      id: 'shared-2', group: 'shared', kind: 'drawing', decision: null, text: 'The table this plan adds', cause: null, detail: 'exports: 1 added', missing: null, from: from('before.tables.svg'),
      drawing: { kind: 'tables', today: null, change: { title: 'The table this plan adds', alt: 'exports: 1 added', image: 'drawings/before.tables.svg' }, empty: true },
    },
  ])
  assert.deepEqual(facts.items.filter((i) => i.group === 'shared' && i.decision).map((i) => [i.id, i.decision]), [['shared-3', 'd1'], ['shared-4', 'd2'], ['shared-5', 'd3']])
  const shared = scenesOf(skeleton, 'shared')
  assert.deepEqual(shared.slice(0, 4), [
    drawnBeat('shared-draw-1-today', 'shop: today', 'before.flows-shop.today.svg', 'shop, user flows, with no change marked'),
    drawnBeat('shared-draw-1-change', FLOWS, 'before.flows-shop.svg', 'shop, user flows: 1 added'),
    { kind: 'html', id: 'shared-draw-2-today', persona: 'arch', say: '', html: '<figure class="drawing none"><figcaption>The tables: today</figcaption><p>None of it is there today: the change adds all of it.</p></figure>', css: reel.DRAWING_CSS },
    drawnBeat('shared-draw-2-change', 'The table this plan adds', 'before.tables.svg', 'exports: 1 added'),
  ])
  assert.deepEqual(shared.slice(4).map((s) => [s.kind, s.id, s.rows.map((row) => row.mark)]), [['status', 'shared-1', ['done', 'done', 'done']]])
  assert.deepEqual(readdirSync(path.join(out, 'drawings')).sort(), ['before.flows-shop.svg', 'before.flows-shop.today.svg', 'before.tables.svg'])
  for (const f of readdirSync(path.join(out, 'drawings'))) assert.equal(readFileSync(path.join(out, 'drawings', f), 'utf8'), lightOf(f), f)
  assert.deepEqual(cards.chapters.find((c) => c.id === 'shared').cards.map((c) => [c.id, c.scene, c.path]), [
    ['shared-1', 'shared-draw-1-today', 'chapters[2].scenes[0]'],
    ['shared-2', 'shared-draw-2-today', 'chapters[2].scenes[2]'],
    ['shared-3', 'shared-1', 'chapters[2].scenes[4]'],
    ['shared-4', 'shared-1', 'chapters[2].scenes[4]'],
    ['shared-5', 'shared-1', 'chapters[2].scenes[4]'],
  ])
  assert.deepEqual(reel.checkReel(withWords(skeleton)).problems, [])

  // --review names another one: a review whose drawing cannot be read is a row that says why; no review, no drawing
  const other = temp('review')
  cpSync(REVIEW, other, { recursive: true })
  rmSync(path.join(other, 'before.tables.svg'))
  const given = await runCli(['facts', 'in', '--prototype', dir, '--review', path.join(other, 'before.json')], env)
  assert.equal(given.code, 0, given.stderr)
  const again = readJson(path.join(out, 'facts.json'))
  assert.deepEqual(again.items.filter((i) => i.group === 'shared' && !i.decision).map((i) => [i.kind, i.missing]), [['drawing', null], ['no-drawing', 'before.tables.svg, its change, is not beside the review']])
  assert.deepEqual(readdirSync(path.join(out, 'drawings')).sort(), ['before.flows-shop.svg', 'before.flows-shop.today.svg'])
  assert.match(given.stdout, /reel: drawings: The table this plan adds: before\.tables\.svg, its change, is not beside the review/)
  rmSync(path.join(root, '.grimoire', 'changes'), { recursive: true })
  const none = await runCli(['facts', 'in', '--prototype', dir], env)
  assert.equal(none.code, 0, none.stderr)
  const bare = readJson(path.join(out, 'facts.json'))
  assert.equal(bare.read.review, null)
  assert.deepEqual(bare.items.filter((i) => i.group === 'shared').map((i) => i.decision), ['d1', 'd2', 'd3'])
  assert.equal(existsSync(path.join(out, 'drawings')), false)
})

test('facts in: a bad call exits 2 and says why', async () => {
  const { dir, env } = workspace(SOLO, { journals: false })
  const noFlag = await runCli(['facts', 'in'], env)
  assert.equal(noFlag.code, 2)
  assert.match(noFlag.stderr, /facts in needs --prototype <dir>/)
  const unknown = await runCli(['facts', 'in', '--prototype', dir, '--run', dir], env)
  assert.equal(unknown.code, 2)
  assert.match(unknown.stderr, /--run is not an option of facts in/)
  const nothing = await runCli(['facts', 'in', '--prototype', path.join(dir, 'nope')], env)
  assert.equal(nothing.code, 2)
  assert.match(nothing.stderr, /no such folder/)
  const empty = temp('empty')
  const noLog = await runCli(['facts', 'in', '--prototype', empty], env)
  assert.equal(noLog.code, 2)
  assert.match(noLog.stderr, /decisions\.json/)
  writeFileSync(path.join(dir, 'decisions.json'), '{ not json')
  const broken = await runCli(['facts', 'in', '--prototype', dir], env)
  assert.equal(broken.code, 2)
  assert.match(broken.stderr, /decisions\.json/)
  const hub = await runCli(['facts', 'in', '--prototype', EXPORT, '--root', temp('r'), '--sigma', path.join(dir, 'no-hub')], env)
  assert.equal(hub.code, 2)
  assert.match(hub.stderr, /--sigma .*: no such folder/)
  const review = await runCli(['facts', 'in', '--prototype', EXPORT, '--root', temp('r'), '--review', path.join(dir, 'nope.json')], env)
  assert.equal(review.code, 2)
  assert.match(review.stderr, /--review .*nope\.json: no such file/)
})

function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}

test('facts in --sigma: each variant shows the screens its worktree reaches, and side by side what both reach', async () => {
  const id = '2026-12-06-export'
  const shop = realpathSync(temp('shop'))
  const STATE = (state) => ({ id: state, platforms: ['ios'], via: ['src/checkout/Summary.tsx'] })
  writeFileSync(path.join(shop, 'grimoire.config.json'), JSON.stringify({ repos: [{ name: 'shop', path: '.' }], sigma: { out: 'sigma/captures', apps: [{ name: 'shop', repo: '.', kind: 'react-native', build: 'sigma/shop.build.json', capture: 'sigma/shop.capture.json' }] } }))
  mkdirSync(path.join(shop, 'sigma'), { recursive: true })
  writeFileSync(path.join(shop, 'sigma', 'shop.capture.json'), JSON.stringify({ outDir: 'sigma/captures/shop' }))
  writeFileSync(path.join(shop, '.gitignore'), '.worktrees/\n.grimoire/\nsigma/captures/\n.fake-sigma-states.json\n')
  git(shop, 'init', '-q', '-b', 'main')
  git(shop, 'add', '.')
  git(shop, 'commit', '-q', '-m', 'the base')
  const dir = path.join(shop, 'docs', 'prototypes', id)
  cpSync(EXPORT, dir, { recursive: true })
  for (const [v, states] of [['a', ['cart--empty', 'checkout--summary']], ['b', ['checkout--summary', 'checkout--promo']]]) {
    const wt = path.join(shop, '.worktrees', `proto-${id}-${v}`)
    git(shop, 'worktree', 'add', '-q', '-b', `proto/${id}-${v}`, wt, 'main')
    cpSync(CAPTURE, path.join(wt, 'sigma', 'captures', 'shop'), { recursive: true }) // what `sigma capture` left in the worktree
    writeFileSync(path.join(wt, '.fake-sigma-states.json'), JSON.stringify({ shop: { changed: ['src/checkout/Summary.tsx'], states: states.map(STATE), unreached: [], unmapped: [] } }))
  }
  const calls = path.join(temp('log'), 'calls.jsonl')
  const env = { ...process.env, CLAUDE_CONFIG_DIR: temp('claude'), REEL_SIGMA: FAKE, FAKE_SIGMA_LOG: calls, FAKE_SIGMA_STATES: '{}' }
  const r = await runCli(['facts', 'in', '--prototype', dir, '--sigma', shop], env)
  assert.equal(r.code, 0, r.stderr)
  const out = outOf(shop, id)
  const facts = readJson(path.join(out, 'facts.json'))
  const skeleton = readJson(path.join(out, 'skeleton.json'))

  // Sigma is asked for each worktree's preview since the base (what the factory's step 2 captured); nothing is captured
  const logged = readFileSync(calls, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  const wtOf = (v) => path.join(shop, '.worktrees', `proto-${id}-${v}`)
  assert.deepEqual(logged.map((c) => c.cmd), ['states', 'states'])
  assert.deepEqual(logged.map((c) => c.args), ['a', 'b'].map((v) => ['--hub', wtOf(v), '--app', 'shop', '--since', 'main', '--preview']))

  // A's chapter: its two screens side by side, then the summary's motion clip
  const stillsA = scenesOf(skeleton, 'a').filter((s) => s.kind === 'stills')
  assert.equal(stillsA.length, 1)
  assert.deepEqual([stillsA[0].a.image, stillsA[0].b.image], ['screens/a116d80a41fe6372.png', 'screens/6934936a5bdb64a8.png'])
  assert.match(stillsA[0].a.label, /Cart · Empty/)
  // two different screens, not one before and after: nothing to compare or ring
  assert.equal(stillsA[0].ring, false)
  assert.ok(scenesOf(skeleton, 'a').some((s) => s.kind === 'clip' && s.clip === 'screens/66c572b45e87e16b.mp4'))

  // side by side: the state both reach, A against B, still and motion; the others, a row each
  const side = scenesOf(skeleton, 'side')
  const pair = side.find((s) => s.kind === 'stills')
  assert.deepEqual([pair.a.label.split(':')[0], pair.b.label.split(':')[0], pair.a.image, pair.b.image], ['A', 'B', 'screens/6934936a5bdb64a8.png', 'screens/6934936a5bdb64a8.png'])
  // one state in A and in B: the page compares them and rings what differs
  assert.equal(pair.ring, undefined)
  const motion = side.find((s) => s.kind === 'compare')
  assert.deepEqual([motion.a.clip, motion.b.clip], ['screens/66c572b45e87e16b.mp4', 'screens/66c572b45e87e16b.mp4'])
  const only = facts.items.filter((i) => i.group === 'side' && i.kind.startsWith('only-'))
  assert.deepEqual(only.map((i) => [i.kind, i.text]), [['only-a', 'Cart · Empty (shop, ios)'], ['only-b', 'Checkout · Promo code (shop, ios)']])

  // the pictures sit beside the reel, and the storyboard finds them
  assert.deepEqual(readdirSync(path.join(out, 'screens')).sort(), ['66c572b45e87e16b.mp4', '6934936a5bdb64a8.png', 'a116d80a41fe6372.png', 'd732b8355aa8d3d6.png'])
  const words = withWords(skeleton)
  assert.deepEqual(reel.checkReel(words).problems, [])
  assert.ok(reel.planScenes(words, out).every((t) => (t.stills ?? []).every((s) => existsSync(s.file)) && t.clips.every((c) => existsSync(c.file))))
})

test('facts in: a base Sigma would read as an option never reaches sigma states', async () => {
  for (const base of ['--output=/tmp/x', 'main with space']) {
    const { root, dir, env } = workspace(SOLO, { journals: false })
    const hub = temp('hub')
    writeFileSync(path.join(hub, 'grimoire.config.json'), JSON.stringify({ sigma: { apps: [{ name: 'shop', repo: '.', kind: 'vite', build: 'b.json' }] } }))
    const file = path.join(dir, 'prototype.json')
    writeFileSync(file, JSON.stringify({ ...readJson(file), base, sigma: { hub, a: { hub, at: '2026-12-06T10:00:00Z' }, b: null } }))
    const calls = path.join(temp('log'), 'calls.jsonl')
    const r = await runCli(['facts', 'in', '--prototype', dir], { ...env, REEL_SIGMA: FAKE, FAKE_SIGMA_LOG: calls, FAKE_SIGMA_STATES: '{}' })
    assert.equal(r.code, 0, r.stderr)
    assert.equal(existsSync(calls), false, `sigma was called with the base ${base}`)
    const facts = readJson(path.join(outOf(root, '2026-12-06-solo'), 'facts.json'))
    const none = facts.items.find((i) => i.group === 'a' && i.kind === 'no-screens')
    assert.match(none.missing, /base .* is no revision/)
  }
})

test('facts in --sigma: a variant with no worktree, and a hub outside the variant repository, say why', async () => {
  const { root, dir, env } = workspace(SOLO, { journals: false })
  const hub = temp('hub')
  writeFileSync(path.join(hub, 'grimoire.config.json'), JSON.stringify({ sigma: { apps: [{ name: 'shop', repo: '.', kind: 'vite', build: 'b.json' }] } }))
  const r = await runCli(['facts', 'in', '--prototype', dir, '--sigma', hub], { ...env, REEL_SIGMA: FAKE, FAKE_SIGMA_STATES: '{}' })
  assert.equal(r.code, 0, r.stderr)
  const facts = readJson(path.join(outOf(root, '2026-12-06-solo'), 'facts.json'))
  const none = facts.items.find((i) => i.group === 'a' && i.kind === 'no-screens')
  assert.match(none.missing, /no worktree/)
})
