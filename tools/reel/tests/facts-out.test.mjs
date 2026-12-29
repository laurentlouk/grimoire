// grimoire · tests for video out's facts (src/reel/facts-out.ts, src/reel/run-folder.ts): `reel facts
// out` on hand-made run folders (fixtures/runs), each one's facts.json and skeleton.json checked field
// by field, and cards.json holding every item:
//   • a clean run: three tasks landed first try, the bill and each task's times from the transcripts,
//     the recap found where the skill writes it;
//   • a rough run: a failed precheck, fix rounds, a failed task, a replan, an unrunnable precheck, a
//     blocked task and a halt; more items than a chapter shows;
//   • a run with unplanned changes (the recap) and files changed outside the declared ones;
//   • a run older than the journal's causes, and the same run resumed to its end; a run with no
//     result.json;
//   • the calls: the owner's decisions first, many pull requests in one row, none cut without a word;
//   • a halted run under its estimate; a row's first word; a cost script that throws;
//   • a run with a delta: "How it's built" opens on the recap's drawings, each before the run then as
//     built, in light colours, as html scenes with the drawing inline; a run with no delta gets none;
//     a drawing whose file is missing, empty, no SVG, badly named or outside the recap's folder, and a
//     recap older than the today forms;
//   • a run with a design: What changed on screen opens on each designed screen beside what was built,
//     a state the capture lacks shown missing; a design the recap could not draw is one row;
//   • a factory's run (its spec carries a prototype's marker): no video before its feature is done, as
//     scripts/done.mjs check says, unless --unfinished, which the facts then say;
//   • a bad call.
//   Run:  node tools/reel/tests/facts-out.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { FIXTURES, makePng, reel, runCli, temp } from './support.mjs'

const RUNS = path.join(FIXTURES, 'runs')
const CLEAN = '20261201-090000-ledger-clean'
const ROUGH = '20261202-100000-ledger-rough'
const ADDED = '20261203-110000-ledger-added'
const OLD = '20261015-080000-ledger-old'
const NO_RESULT = '20261016-080000-ledger-noresult'
const POLISH = '20261210-080000-ledger-polish' // NO_RESULT's run, journaled by 0.109.0: review events count `polish`
const FOUND = '20261210-090000-ledger-found' // a journal whose review, verify and left events name their findings
const DRAWN = '20261211-090000-ledger-drawn' // a run with a delta: its recap's drawings beside it (fixtures/runs/changes)

const NO_CAUSE = "no cause recorded: the run is older than the journal's causes (0.65.0)"
const NO_RECAP = 'no recap: run change-review.mjs recap for this run'
const NO_FILM = 'no user flows map in docs/architecture: nothing names the flows to film'
const NO_SIGMA = 'no Sigma hub was given: facts out reads the screens with --sigma <hub>'
const CHAPTERS = [
  ['got', 'What you got'],
  ['run', 'See it run'],
  ['screens', 'What changed on screen'],
  ['built', "How it's built"],
  ['plan', 'Changes to the plan'],
  ['well-wrong', 'Went well and went wrong'],
  ['added', 'What was added'],
  ['hard', 'What was hard'],
  ['quality', 'Quality'],
  ['bill', 'The bill and your call'],
]

/** Claude Code's project dir name for a working directory. */
const slugOf = (p) => p.replace(/[^A-Za-z0-9]/g, '-')
const at = (hms) => `2026-12-01T${hms}.000Z`

/**
 * A Claude config dir holding one run's transcripts, as Claude Code writes them: each agent's first
 * message carries its whole usage (all input, so its effective tokens), its last one none.
 */
function writeTranscripts(claude, root, runId, agents) {
  const session = path.join(claude, 'projects', slugOf(root), 's1')
  mkdirSync(path.join(session, 'workflows'), { recursive: true })
  writeFileSync(path.join(session, 'workflows', 'wf_v1.json'), JSON.stringify({ runId: 'wf_v1', args: { execute: true, runId } }))
  const dir = path.join(session, 'subagents', 'workflows', 'wf_v1')
  mkdirSync(dir, { recursive: true })
  agents.forEach(([label, effective, first, last], n) => {
    const message = (id, timestamp, input) => JSON.stringify({ type: 'assistant', timestamp, message: { id, model: 'claude-sonnet-5-5', content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: input, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 0 } } })
    const lines = [JSON.stringify({ type: 'user', timestamp: first, message: { content: 'the brief' } }), message(`m${n}a`, first, effective), ...(last ? [message(`m${n}b`, last, 0)] : [])]
    writeFileSync(path.join(dir, `agent-${n}.jsonl`), `${lines.join('\n')}\n`)
    writeFileSync(path.join(dir, `agent-${n}.meta.json`), JSON.stringify({ agentType: 'x', description: label, model: 'sonnet' }))
  })
}

/** `reel facts out` on a run folder; its three files, read back. */
async function factsOut(runDir, { root = temp('root'), recap = null, claude = temp('claude') } = {}) {
  const r = await runCli(['facts', 'out', '--run', runDir, '--root', root, ...(recap ? ['--recap', recap] : [])], { ...process.env, CLAUDE_CONFIG_DIR: claude })
  assert.equal(r.code, 0, r.stderr)
  const dir = path.join(root, '.grimoire', 'reels', `${path.basename(runDir)}-out`)
  const read = (name) => JSON.parse(readFileSync(path.join(dir, name), 'utf8'))
  return { r, facts: read('facts.json'), skeleton: read('skeleton.json'), cards: read('cards.json') }
}

/** A group's items, compact: [kind, task, text, why] (why: the cause, else the detail, else what is missing). */
const itemsOf = (facts, group) => facts.items.filter((i) => i.group === group).map((i) => [i.kind, i.task, i.text, i.cause ?? i.detail ?? i.missing])
const sceneOf = (skeleton, id) => skeleton.chapters.flatMap((c) => c.scenes).find((s) => s.id === id)
const rowsOf = (skeleton, id) => sceneOf(skeleton, id).rows.map((r) => [r.mark, r.text, r.why ?? null])

/** Every item is a card under its chapter, once, with the scene that shows it (or none). */
function assertCards(facts, skeleton, cards) {
  assert.deepEqual(cards.chapters.map((c) => c.id), CHAPTERS.map(([id]) => id))
  const all = cards.chapters.flatMap((c) => c.cards)
  assert.deepEqual(all.map((c) => c.id).sort(), facts.items.map((i) => i.id).sort())
  for (const chapter of cards.chapters) {
    const groups = facts.chapters.find((c) => c.id === chapter.id).groups
    for (const card of chapter.cards) {
      assert.ok(groups.includes(card.group), `${card.id} sits under ${chapter.id}`)
      if (card.scene === null) continue
      const [, c, s] = /^chapters\[(\d+)\]\.scenes\[(\d+)\]$/.exec(card.path)
      assert.equal(skeleton.chapters[c].scenes[s].id, card.scene)
      assert.equal(skeleton.chapters[c].id, chapter.id)
    }
  }
}

test('a clean run: every task landed first try, the bill and the times from the transcripts', async () => {
  // the run folder and its recap where the skill leaves them: <root>/.grimoire/runs/<id>, .grimoire/changes/<id>/recap.json
  const root = temp('root')
  cpSync(path.join(RUNS, CLEAN), path.join(root, '.grimoire', 'runs', CLEAN), { recursive: true })
  mkdirSync(path.join(root, '.grimoire', 'changes', CLEAN), { recursive: true })
  cpSync(path.join(RUNS, 'recaps', `${CLEAN}.json`), path.join(root, '.grimoire', 'changes', CLEAN, 'recap.json'))
  const claude = temp('claude')
  writeTranscripts(claude, root, CLEAN, [
    ['journal#1', 2000, at('09:00:00'), null],
    ['impl:#13', 120000, at('09:01:00'), at('09:09:30')],
    ['impl:#14', 80000, at('09:01:05'), at('09:06:05')],
    ['spec-hawk:#13#1', 10000, at('09:10:00'), null],
    ['impl:#15', 150000, at('09:12:00'), at('09:21:00')],
    ['security:ledger:final', 30000, at('09:22:00'), at('09:25:00')],
  ])
  const { r, facts, skeleton, cards } = await factsOut(path.join(root, '.grimoire', 'runs', CLEAN), { root, claude })
  assert.match(r.stdout, /wrote facts\.json, skeleton\.json and cards\.json to .*20261201-090000-ledger-clean-out: 18 items, 10 chapters, 17 scenes/)
  assert.doesNotMatch(r.stdout, /missing:/)

  assert.equal(facts.schema, 1)
  assert.equal(facts.video, 'out')
  assert.equal(facts.runId, CLEAN)
  assert.equal(facts.project, 'acme/ledger#12')
  assert.equal(facts.status, 'done')
  assert.equal(facts.halt, null)
  // the resent chunk's repeated event is read once
  assert.deepEqual(facts.read, { run: true, events: 16, chunks: 2, landed: true, preview: true, result: true, recap: `.grimoire/changes/${CLEAN}/recap.json`, transcripts: 6 })
  assert.deepEqual(facts.missing, [])
  const files = (name) => [`src/${name}.js`, `test/${name}.test.js`]
  const task = (id, title, slice, start, end, minutes, effective, name) => ({ id, repo: 'ledger', title, slice, status: 'DONE_PENDING_GATE', landed: true, dispatches: 1, fixes: 0, fixRounds: 0, start: at(start), end: at(end), minutes, effective, files: files(name), declared: files(name), outside: [] })
  assert.deepEqual(facts.tasks, [
    task('#13', 'Parse the ledger (src/ledger.js)', 1, '09:01:00', '09:09:30', 8.5, 130000, 'ledger'), // its spec review's tokens included
    task('#14', 'Format money (src/money.js)', 1, '09:01:05', '09:06:05', 5, 80000, 'money'),
    task('#15', 'Summarize a month (src/summary.js)', 2, '09:12:00', '09:21:00', 9, 150000, 'summary'),
  ])
  assert.deepEqual(facts.prs, [{ repo: 'ledger', url: 'https://github.com/acme/ledger/pull/16', draft: false }])
  assert.deepEqual(facts.quality, { reviews: 4, passed: 4, failed: 0, fixRounds: 0, overturned: 0, advisory: 1, classes: [] })
  assert.deepEqual(facts.bill, { effective: 392000, maxCost: 4000000, wallClockMin: 25, wallClockFrom: 'transcripts', estimateHours: { low: 1.2, high: 3.4 }, underEstimate: true, underCap: true })
  assert.deepEqual(facts.chapters.map((c) => [c.id, c.title]), CHAPTERS)

  const item = (id, group, kind, fields) => ({ id, group, kind, task: null, text: '', cause: null, detail: null, missing: null, from: null, seq: null, ...fields })
  const landed = (n, id, text) => item(`got-${n}`, 'got', 'landed', { task: id, text, detail: 'landed, its gate still to pass', from: 'landed.jsonl' })
  const built = (n, id, text, detail) => item(`built-${n}`, 'built', 'task', { task: id, text, detail, from: 'landed.jsonl' })
  const first = (n, id, text, from, seq) => item(`well-${n}`, 'well', 'first-try', { task: id, text, detail: 'landed on its first dispatch, with no fix round', from, seq })
  assert.deepEqual(facts.items, [
    landed(1, '#13', '#13 Parse the ledger'),
    landed(2, '#14', '#14 Format money'),
    landed(3, '#15', '#15 Summarize a month'),
    item('run-1', 'run', 'no-map', { text: 'No film of the app', missing: NO_FILM }),
    item('screens-1', 'screens', 'not-read', { text: 'No before and after', missing: NO_SIGMA }),
    built(1, '#13', '#13 Parse the ledger', '9 min of work · 2 files declared or changed: src/ledger.js, test/ledger.test.js'),
    built(2, '#14', '#14 Format money', '5 min of work · 2 files declared or changed: src/money.js, test/money.test.js'),
    built(3, '#15', '#15 Summarize a month', '9 min of work · 2 files declared or changed: src/summary.js, test/summary.test.js'),
    item('well-1', 'well', 'under-estimate', { text: 'The run took 25 min', detail: "under the preview's estimate of 1.2–3.4 h", from: 'preview.json' }),
    item('well-2', 'well', 'under-cap', { text: 'It cost 392k effective tokens', detail: 'under the cost cap of 4M', from: 'transcripts' }),
    first(3, '#13', '#13 Parse the ledger', 'events/00000001.jsonl', 8),
    first(4, '#14', '#14 Format money', 'events/00000001.jsonl', 10),
    first(5, '#15', '#15 Summarize a month', 'events/00000013.jsonl', 13),
    item('quality-1', 'quality', 'advisory', { task: '#13', text: '#13: the parser error names no line number', detail: 'Spec Hawk · src/ledger.js:40', from: 'result.json' }),
    item('bill-1', 'bill', 'spent', { text: 'Spent 392k effective tokens', detail: 'the cost cap is 4M', from: 'transcripts' }),
    item('bill-2', 'bill', 'took', { text: 'Took 25 min of wall-clock', detail: 'the preview estimated 1.2–3.4 h', from: 'transcripts' }),
    item('call-1', 'call', 'merge-pr', { text: 'Review and merge pull request #16 of ledger', detail: 'https://github.com/acme/ledger/pull/16', from: 'result.json' }),
    item('call-2', 'call', 'triage', { text: 'Triage the advisory note', from: 'result.json' }),
  ])

  // the skeleton: every data field filled, every word empty, each scene spoken by its chapter's persona
  const words = { say: '', label: '', heading: '' }
  const status = (id, persona, rows) => ({ kind: 'status', id, persona, ...words, rows: rows.map(([mark, text, why]) => ({ mark, text, ...(why ? { why } : {}) })) })
  const stats = (id, persona, items) => ({ kind: 'stats', id, persona, ...words, items: items.map(([value, unit, label, tone]) => ({ value, ...(unit ? { unit } : {}), label, tone })) })
  assert.deepEqual(skeleton, {
    title: 'Video out · acme/ledger#12',
    chapters: [
      { id: 'got', title: 'What you got', scenes: [
        { kind: 'title', id: 'got-title', persona: 'po', say: '', tab: 'Video out', heading: '', sub: '' },
        stats('got-stats', 'po', [['3', null, 'tasks landed', 'green'], ['0', null, 'tasks still open', 'mute'], ['1', null, 'pull request ready', 'slate'], ['25', 'min', 'of wall-clock', 'violet']]),
        status('got-1', 'po', [['done', '#13 Parse the ledger', 'Landed, its gate still to pass'], ['done', '#14 Format money', 'Landed, its gate still to pass'], ['done', '#15 Summarize a month', 'Landed, its gate still to pass']]),
      ] },
      { id: 'run', title: 'See it run', scenes: [status('run-1', 'design', [['missing', 'No film of the app', 'No user flows map in docs/architecture: nothing names the flows to film']])] },
      { id: 'screens', title: 'What changed on screen', scenes: [status('screens-1', 'design', [['missing', 'No before and after', 'No Sigma hub was given: facts out reads the screens with --sigma <hub>']])] },
      { id: 'built', title: "How it's built", scenes: [status('built-1', 'arch', [
        ['done', '#13 Parse the ledger', '9 min of work · 2 files declared or changed: src/ledger.js, test/ledger.test.js'],
        ['done', '#14 Format money', '5 min of work · 2 files declared or changed: src/money.js, test/money.test.js'],
        ['done', '#15 Summarize a month', '9 min of work · 2 files declared or changed: src/summary.js, test/summary.test.js'],
      ])] },
      { id: 'plan', title: 'Changes to the plan', scenes: [status('plan-1', 'lead', [['done', 'Built as planned: no change to the plan']])] },
      { id: 'well-wrong', title: 'Went well and went wrong', scenes: [
        status('well-1', 'po', [
          ['done', 'The run took 25 min', "Under the preview's estimate of 1.2–3.4 h"],
          ['done', 'It cost 392k effective tokens', 'Under the cost cap of 4M'],
          ['done', '#13 Parse the ledger', 'Landed on its first dispatch, with no fix round'],
          ['done', '#14 Format money', 'Landed on its first dispatch, with no fix round'],
        ]),
        status('well-2', 'po', [['done', '#15 Summarize a month', 'Landed on its first dispatch, with no fix round']]),
        status('wrong-1', 'lead', [['done', 'Nothing went wrong']]),
      ] },
      { id: 'added', title: 'What was added', scenes: [status('added-1', 'arch', [['done', 'Nothing was added without a plan line']])] },
      { id: 'hard', title: 'What was hard', scenes: [status('hard-1', 'lead', [['done', 'Nothing was hard']])] },
      { id: 'quality', title: 'Quality', scenes: [
        stats('quality-stats', 'qa', [['4', null, 'reviews passed', 'green'], ['0', null, 'reviews failed', 'mute'], ['0', null, 'fix rounds', 'mute'], ['0', null, 'findings overturned', 'violet']]),
        status('quality-1', 'qa', [['other', '#13: the parser error names no line number', 'Spec Hawk · src/ledger.js:40']]),
      ] },
      { id: 'bill', title: 'The bill and your call', scenes: [
        stats('bill-1', 'lead', [['392', 'k', 'effective tokens spent', 'green'], ['4', 'M', 'the cost cap (maxCost)', 'slate']]),
        stats('bill-2', 'lead', [['25', 'min', 'wall-clock, from the transcripts', 'green'], ['1.2–3.4', 'h', "the preview's estimate", 'slate']]),
        { kind: 'ask', id: 'call-1', persona: 'po', say: '', heading: '', items: ['Review and merge pull request #16 of ledger', 'Triage the advisory note'] },
      ] },
    ],
  })
  assertCards(facts, skeleton, cards)
  assert.deepEqual(cards.chapters[5].cards.map((c) => [c.id, c.scene, c.path]), [
    ['well-1', 'well-1', 'chapters[5].scenes[0]'],
    ['well-2', 'well-1', 'chapters[5].scenes[0]'],
    ['well-3', 'well-1', 'chapters[5].scenes[0]'],
    ['well-4', 'well-1', 'chapters[5].scenes[0]'],
    ['well-5', 'well-2', 'chapters[5].scenes[1]'],
  ])
})

// two long causes: a row keeps the sentences that fit, else the start and an ellipsis; the card keeps them whole
const QUALITY_WHY = "the quality review failed after 2 fix rounds: fee rounding on negative amounts. The last round changed src/fees.js:14 and src/fees.js:30, and both reviewers still found the half-cent"
const BLOCKED_WHY = "the rounding rule is the owner's call: half-up or half-even, and the fee report and the monthly summary both depend on whichever one the owner picks"

test('a rough run: each failure with its cause, what was hard, and what a chapter cannot show on the review page', async () => {
  const { r, facts, skeleton, cards } = await factsOut(path.join(RUNS, ROUGH))
  assert.match(r.stdout, /missing: recap\.json: /)
  assert.match(r.stdout, /missing: transcripts: no transcript of this run was found under the Claude config dir/)
  assert.equal(facts.status, 'halted')
  assert.deepEqual(facts.halt, { reason: "owner: #22 needs the owner's rounding rule", kind: 'owner' })
  assert.deepEqual(facts.missing.map((m) => m.what), ['recap.json', 'transcripts'])
  assert.deepEqual(facts.tasks.map((t) => [t.id, t.slice, t.status, t.landed, t.dispatches, t.fixes, t.fixRounds, t.start]), [
    ['#21', 1, 'DONE_PENDING_GATE', true, 1, 0, 0, null],
    ['#22', 1, 'BLOCKED', false, 2, 3, 2, null],
    ['#23', 2, 'DONE_PENDING_GATE', true, 1, 0, 0, null],
  ])
  assert.deepEqual(facts.quality, { reviews: 5, passed: 2, failed: 3, fixRounds: 3, overturned: 1, advisory: 0, classes: [{ class: 'wrong-rounding', severity: 'blocker', count: 1 }, { class: 'missing-edge-case', severity: 'major', count: 2 }] })
  // no transcripts: the wall-clock from the journal, over the estimate's high end
  assert.deepEqual(facts.bill, { effective: null, maxCost: 2000000, wallClockMin: 150, wallClockFrom: 'journal', estimateHours: { low: 1, high: 2 }, underEstimate: false, underCap: null })
  assert.deepEqual(facts.prs, [{ repo: 'ledger', url: 'https://github.com/acme/ledger/pull/25', draft: true }])

  assert.deepEqual(itemsOf(facts, 'got'), [
    ['landed', '#21', '#21 Read fee rules', 'landed, its gate still to pass'],
    ['open', '#22', '#22 Round fees', BLOCKED_WHY],
    ['landed', '#23', '#23 Store fees', 'landed, its gate still to pass'],
  ])
  assert.deepEqual(itemsOf(facts, 'well'), [
    ['first-try', '#21', '#21 Read fee rules', 'landed on its first dispatch, with no fix round'],
    ['first-try', '#23', '#23 Store fees', 'landed on its first dispatch, with no fix round'], // an unrunnable precheck is no failure
  ])
  // the run's own items first, then each task's by slice, the terminal review last; a replan that halts is the halt
  assert.deepEqual(itemsOf(facts, 'wrong'), [
    ['replan', null, 'Replan 1: the plan was revised', "#22's rounding needs a design decision; #24 waits on it"],
    ['halt', null, 'The run halted (owner)', "#22 needs the owner's rounding rule"], // the kind the reason starts with is the text's
    ['precheck-failed', '#22', '#22 Round fees: its precheck failed', "test/fees.test.js does not run: Cannot find module '../src/fees.js'"],
    ['fix-round', '#22', '#22 Round fees: sent back by its precheck', 'the test imports a module that does not exist yet'],
    ['fix-round', '#22', '#22 Round fees: fix round 1 after its quality review', 'fee rounding drops the last cent on negative amounts'],
    ['fix-round', '#22', '#22 Round fees: fix round 2 after its quality review', 'fee rounding still drops a cent on -0.005'],
    ['task-failed', '#22', '#22 Round fees: failed its quality review', QUALITY_WHY],
    ['task-failed', '#22', '#22 Round fees: was blocked', BLOCKED_WHY],
    ['fix-round', 'ledger:final', 'The terminal review of ledger: fix round 1 after its quality review', 'the CLI prints fees with three decimals'],
  ])
  assert.deepEqual(itemsOf(facts, 'hard'), [
    ['replan', null, 'Replan 1: the plan was revised', "#22's rounding needs a design decision; #24 waits on it"],
    ['halt', null, 'The run halted (owner)', "#22 needs the owner's rounding rule"],
    ['fix-rounds', '#22', '#22 Round fees: 2 fix rounds', 'fee rounding still drops a cent on -0.005'],
    ['impossible', '#23', '#23 Store fees: its precheck could not run', 'the test command needs a database the sandbox does not have'],
    ['blocked', '#24', '#24: blocked, never reached', 'waiting on #22'],
  ])
  assert.deepEqual(itemsOf(facts, 'quality'), [
    ['needs-attention', '#22', '#22 Round fees: was blocked', BLOCKED_WHY],
    ['ungated', null, 'ledger: its work was never gated', 'no gate passed before the run ended'],
    ['overturned', '#22', '#22: a major finding was overturned', 'src/fees.js:14 already handles negatives'],
    ['finding-class', null, 'wrong-rounding', 'blocker, 1 time'],
    ['finding-class', null, 'missing-edge-case', 'major, 2 times'],
  ])
  assert.deepEqual(itemsOf(facts, 'plan'), [['no-recap', null, 'The changes to the plan are not known', NO_RECAP]])
  assert.deepEqual(itemsOf(facts, 'bill'), [
    ['spent', null, 'The effective tokens are not known', 'no transcripts: no transcript of this run was found under the Claude config dir'],
    ['took', null, 'Took 2.5 h of wall-clock', 'the preview estimated 1–2 h'],
  ])
  // what waits for the owner: the decisions first, then the pull requests, then the rest
  assert.deepEqual(itemsOf(facts, 'call'), [
    ['decide', null, 'Decide on #22: resume, replan or drop', null],
    ['resume', null, "Fix the halt's cause, then resume the run", "#22 needs the owner's rounding rule"],
    ['read-draft', null, 'Read the draft pull request #25 of ledger: its work is not gated yet', 'https://github.com/acme/ledger/pull/25'],
    ['recap', null, 'Run the recap to see what drifted from the plan', NO_RECAP],
  ])
  const wrong = facts.items.find((i) => i.kind === 'precheck-failed')
  assert.deepEqual([wrong.from, wrong.seq], ['events/00000001.jsonl', 7])

  // nine went-wrong items: two scenes of four rows show seven, and say how many are on the review page
  assert.deepEqual(rowsOf(skeleton, 'wrong-1'), [
    ['other', 'Replan 1: the plan was revised', "#22's rounding needs a design decision; #24 waits on it"],
    ['stop', 'The run halted (owner)', "#22 needs the owner's rounding rule"],
    ['missing', '#22 Round fees: its precheck failed', "test/fees.test.js does not run: Cannot find module '../src/fees.js'"],
    ['other', '#22 Round fees: sent back by its precheck', 'The test imports a module that does not exist yet'],
  ])
  assert.deepEqual(rowsOf(skeleton, 'wrong-2'), [
    ['other', '#22 Round fees: fix round 1 after its quality review', 'fee rounding drops the last cent on negative amounts'], // a cause's first word as written
    ['other', '#22 Round fees: fix round 2 after its quality review', 'fee rounding still drops a cent on -0.005'],
    ['missing', '#22 Round fees: failed its quality review', 'The quality review failed after 2 fix rounds: fee rounding on negative amounts.'], // the sentences that fit
    ['other', '2 more on the review page', null],
  ])
  assert.equal(sceneOf(skeleton, 'wrong-3'), undefined)
  assert.deepEqual(rowsOf(skeleton, 'got-1')[1], ['missing', '#22 Round fees', "The rounding rule is the owner's call: half-up or half-even, and the fee report and the monthly summary both…"])
  assert.deepEqual(rowsOf(skeleton, 'hard-1').map((r) => r[0]), ['hard', 'stop', 'hard', 'stop'])
  assert.deepEqual(rowsOf(skeleton, 'hard-2'), [['stop', '#24: blocked, never reached', 'Waiting on #22']])
  assert.deepEqual(sceneOf(skeleton, 'got-stats').items, [
    { value: '2', label: 'tasks landed', tone: 'green' },
    { value: '1', label: 'task still open', tone: 'red' },
    { value: '1', label: 'draft pull request', tone: 'amber' },
    { value: '2.5', unit: 'h', label: 'of wall-clock', tone: 'violet' },
  ])
  assert.deepEqual(sceneOf(skeleton, 'bill-1').items, [
    { value: '?', label: 'effective tokens: no transcripts', tone: 'mute' },
    { value: '2', unit: 'M', label: 'the cost cap (maxCost)', tone: 'slate' },
  ])
  assert.deepEqual(sceneOf(skeleton, 'bill-2').items[0], { value: '2.5', unit: 'h', label: 'wall-clock, from the journal', tone: 'red' })
  assertCards(facts, skeleton, cards)
  const hidden = cards.chapters.find((c) => c.id === 'well-wrong').cards.filter((c) => c.scene === null)
  assert.deepEqual(hidden.map((c) => [c.id, c.text]), [
    ['wrong-8', '#22 Round fees: was blocked'],
    ['wrong-9', 'The terminal review of ledger: fix round 1 after its quality review'],
  ])
})

test('a run with unplanned changes: the recap\'s, and each file changed outside the declared ones', async () => {
  const recap = path.join(RUNS, 'recaps', `${ADDED}.json`)
  const { facts, skeleton, cards } = await factsOut(path.join(RUNS, ADDED), { recap })
  assert.equal(facts.read.recap, recap)
  assert.deepEqual(facts.missing.map((m) => m.what), ['preview.json', 'transcripts'])
  // declared entries carry a dash and its words, or backticks: their path is what counts
  assert.deepEqual(facts.tasks.map((t) => [t.id, t.declared, t.outside]), [
    ['#31', ['src/export.js', 'test/export.test.js'], ['src/util.js']],
    ['#32', ['src/import.js'], ['README.md']],
  ])
  assert.deepEqual(itemsOf(facts, 'added'), [
    ['kept-unplanned', null, 'A shared date helper in src/util.js', null],
    ['unplanned', null, 'A --quiet flag on the CLI', null],
    ['outside-declared', '#31', '#31 Export a month as CSV: changed src/util.js', 'outside its declared files'],
    ['outside-declared', '#32', '#32 Import a bank file: changed README.md', 'outside its declared files'],
  ])
  assert.ok(facts.items.filter((i) => i.group === 'added' && i.task === null).every((i) => i.from === recap))
  // reach-outside is the recap's, not a change to the plan nor an addition
  assert.deepEqual(itemsOf(facts, 'plan'), [
    ['built-differently', null, 'The export writes TSV, not the CSV the design names', null],
    ['not-built', null, "The import's dry-run flag was not built", null],
    ['task-not-done', null, '#33 Import a second bank format was not done', null],
    ['replanned', null, '#33 was replanned out of the run', null],
  ])
  assert.deepEqual(itemsOf(facts, 'call').map((i) => i[2]), [
    'Keep or remove the 4 changes added without a plan line',
    'Acknowledge or send back the 4 changes to the plan',
    'Review and merge pull request #34 of ledger',
  ])
  assert.deepEqual(rowsOf(skeleton, 'added-1'), [
    ['extra', 'A shared date helper in src/util.js', null],
    ['extra', 'A --quiet flag on the CLI', null],
    ['extra', '#31 Export a month as CSV: changed src/util.js', 'Outside its declared files'],
    ['extra', '#32 Import a bank file: changed README.md', 'Outside its declared files'],
  ])
  assert.deepEqual(rowsOf(skeleton, 'plan-1').map((r) => r[0]), ['other', 'missing', 'missing', 'other'])
  assert.deepEqual(sceneOf(skeleton, 'bill-2').items, [
    { value: '30', unit: 'min', label: 'wall-clock, from the journal', tone: 'slate' }, // no estimate to be under
    { value: '?', label: 'no preview estimate', tone: 'mute' },
  ])
  assertCards(facts, skeleton, cards)
})

test('a run older than the journal\'s causes: each failure says its cause was not recorded', async () => {
  const { r, facts, skeleton, cards } = await factsOut(path.join(RUNS, OLD))
  assert.match(r.stdout, /missing: the journal's causes: the run is older than 0\.65\.0/)
  assert.deepEqual(facts.missing.map((m) => m.what), ['preview.json', 'recap.json', 'transcripts', "the journal's causes", 'declared files'])
  assert.deepEqual(itemsOf(facts, 'wrong'), [
    ['halt', null, 'The run halted (budget)', 'the run reached its cost cap'],
    ['fix-round', '#42', '#42: fix round 1 after its quality review', "no issues recorded: the run is older than the journal's causes (0.65.0)"],
    ['task-failed', '#42', '#42: failed its quality review', NO_CAUSE],
  ])
  assert.deepEqual(facts.items.filter((i) => i.task === '#42').map((i) => [i.group, i.cause, i.missing === null]), [
    ['got', null, false],
    ['wrong', null, false],
    ['wrong', null, false],
    ['quality', null, false],
  ])
  assert.deepEqual(itemsOf(facts, 'added'), [
    ['no-declared', null, 'Files changed outside the declared ones are not known', 'landed.jsonl holds no declared files: the run is older than the field'],
    ['no-recap', null, 'Unplanned changes to the design are not known', NO_RECAP],
  ])
  assert.deepEqual(rowsOf(skeleton, 'wrong-1')[2], ['missing', '#42: failed its quality review', "No cause recorded: the run is older than the journal's causes (0.65.0)"])
  assert.deepEqual(itemsOf(facts, 'quality')[1], ['ungated', null, 'ledger: its work was never gated', 'the run halted before its terminal sweep'])
  assertCards(facts, skeleton, cards)
})

test('a resumed run: the halt of its first session is history, not its end', async () => {
  const run = path.join(temp('resumed'), OLD)
  cpSync(path.join(RUNS, OLD), run, { recursive: true })
  rmSync(path.join(run, 'result.json')) // the first session's, read back before the resume
  const run2 = JSON.parse(readFileSync(path.join(run, 'run.json'), 'utf8'))
  writeFileSync(path.join(run, 'run.json'), JSON.stringify({ ...run2, attempt: 2, status: 'done', summary: { done: 2, failed: 0, blocked: 0, prs: 0, halt: null } }))
  const t = (m) => `2026-10-15T09:${m}:00Z`
  const e = (seq, m, type, f = {}) => JSON.stringify({ seq, type, at: t(m), attempt: 2, ...f })
  writeFileSync(path.join(run, 'events', '00000001.a2.jsonl'), [
    e(1, '00', 'run.start', { project: 'acme/ledger#12', resumed: true }),
    e(2, '01', 'dispatch', { task: '#42', repo: 'ledger', cycle: 1 }),
    e(3, '20', 'review', { task: '#42', stage: 'quality', verdict: 'PASS', gating: 0, advisory: 0, round: 0 }),
    e(4, '20', 'settle', { task: '#42', repo: 'ledger', status: 'DONE' }),
    e(5, '20', 'run.end', { status: 'done', done: 2, failed: 0 }),
  ].join('\n') + '\n')
  const { facts } = await factsOut(run)
  assert.equal(facts.status, 'done')
  assert.equal(facts.halt, null)
  assert.deepEqual(itemsOf(facts, 'got').map((i) => [i[1], i[3]]), [['#41', 'landed'], ['#42', 'landed']])
  assert.deepEqual(itemsOf(facts, 'well').map((i) => i[1]), ['#41']) // #42 failed once before it landed
  assert.deepEqual(itemsOf(facts, 'wrong')[0], ['halt', null, 'The run halted (budget)', 'the run reached its cost cap'])
  assert.ok(!facts.items.some((i) => i.kind === 'resume' || i.kind === 'needs-attention'))
  assert.equal(facts.bill.wallClockMin, 60) // each session's span: 40 min, then 20
})

test('a run with no result.json: run.json\'s summary and the events, and what is missing', async () => {
  const { r, facts, skeleton, cards } = await factsOut(path.join(RUNS, NO_RESULT))
  assert.match(r.stdout, /missing: result\.json: the run was not read back through the skill/)
  assert.deepEqual(facts.missing.map((m) => m.what), ['preview.json', 'result.json', 'recap.json', 'transcripts'])
  assert.equal(facts.read.result, false)
  // what needs attention, the ungated repos and the pull request: from the journal
  assert.deepEqual(itemsOf(facts, 'quality'), [
    ['needs-attention', '#52', '#52: failed its spec review', 'the spec review found the export skips empty months'],
    ['ungated', null, 'ledger: its work was never gated', 'no gate passed before the run ended'],
    ['advisory', null, '2 advisory findings', 'no result.json: their texts are not on disk'],
    ['no-result', null, 'This run was not read back through the skill', 'no result.json: what needs attention and the ungated repos come from the journal'],
  ])
  assert.deepEqual(facts.items.filter((i) => i.group === 'quality').map((i) => i.from), ['events', 'events', 'events', null])
  // the blocked tasks: counted in run.json's summary, not named
  assert.deepEqual(itemsOf(facts, 'hard'), [['blocked', null, '2 tasks blocked, never reached', 'no result.json: the blocked tasks are counted, not named']])
  assert.equal(facts.items.find((i) => i.kind === 'blocked').from, 'run.json')
  assert.deepEqual(facts.prs, [{ repo: 'ledger', url: 'https://github.com/acme/ledger/pull/53', draft: true }])
  assert.deepEqual(itemsOf(facts, 'call').map((i) => i[2]), [
    'Decide on #52: resume, replan or drop',
    'Read the draft pull request #53 of ledger: its work is not gated yet',
    'Triage the 2 advisory notes',
    'Run the recap to see what drifted from the plan',
  ])
  assert.deepEqual(sceneOf(skeleton, 'call-1').items, itemsOf(facts, 'call').map((i) => i[2]))
  assertCards(facts, skeleton, cards)
})

test('a journal that only counts `polish` with no result.json: "up to" its sum, since it cannot tell repeats or what was left', async () => {
  const { facts, skeleton, cards } = await factsOut(path.join(RUNS, POLISH))
  // read from `polish`, which replaced `advisory` in 0.109.0: a sum over every round, repeats included
  assert.equal(facts.quality.advisory, 3)
  assert.deepEqual(itemsOf(facts, 'quality').find((i) => i[0] === 'advisory'), ['advisory', null, 'up to 3 minor/nit findings raised', 'no result.json: this journal counts them per round, repeats included, and does not say which ones a fix cleared'])
  assert.ok(itemsOf(facts, 'call').map((i) => i[2]).includes('Check which of up to 3 minor/nit findings were left for a person'))
  assertCards(facts, skeleton, cards)
})

test('a journal that names its findings, with no result.json: each counted once, follow-ups, harness and overturned ones apart', async () => {
  const { facts, skeleton, cards } = await factsOut(path.join(RUNS, FOUND))
  // the `left` event names the one finding no fix cleared: #51's, raised twice (its line moved, its words kept)
  assert.equal(facts.quality.advisory, 1)
  const quality = itemsOf(facts, 'quality')
  assert.deepEqual(quality.filter((i) => i[0] === 'advisory'), [['advisory', '#51', '#51: the month names are not localised', 'minor · src/months.js:6']])
  // raised: #51's and #52's minors. Not the follow-up, the overturned nit, the harness finding, nor the repeat
  assert.deepEqual(quality.filter((i) => i[0] === 'polish-fixed'), [['polish-fixed', null, '1 minor/nit finding raised and fixed', null]])
  assert.ok(itemsOf(facts, 'call').map((i) => i[2]).includes('Triage the finding left for a person'))
  assertCards(facts, skeleton, cards)
})

/** The rough run, copied, with fields of its result.json and preview.json replaced. */
function roughWith({ result = {}, preview = {} } = {}) {
  const run = path.join(temp('rough'), ROUGH)
  cpSync(path.join(RUNS, ROUGH), run, { recursive: true })
  for (const [name, change] of [['result.json', result], ['preview.json', preview]]) {
    const file = path.join(run, name)
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), ...change }))
  }
  return run
}
const prUrl = (repo, n) => `https://github.com/acme/${repo}/pull/${n}`
const NOTE = { task: '#21', repo: 'ledger', persona: 'Spec Hawk', where: 'src/rules.js:3', issue: 'a rule file with no fee reads as zero' }

/** Every call is shown by the ask scene, or counted in its last row: none goes without a word. */
function assertNoCallLost(facts, skeleton, cards) {
  const calls = cards.chapters.find((c) => c.id === 'bill').cards.filter((c) => c.group === 'call')
  assert.equal(calls.length, itemsOf(facts, 'call').length)
  const more = /^(\d+) more on the review page$/.exec(sceneOf(skeleton, 'call-1').items.at(-1))
  assert.equal(calls.filter((c) => c.scene === 'call-1').length + (more ? Number(more[1]) : 0), calls.length)
  assert.ok(calls.every((c) => c.scene === 'call-1' || c.scene === null))
}

test("the calls: the owner's decisions first, many pull requests in one row, none cut without a word", async () => {
  // five draft pull requests: one row names those that fit, and each one stays a card the scene shows
  const five = await factsOut(roughWith({ result: { advisoryNotes: [NOTE], draftPrs: Object.fromEntries(['ledger', 'api', 'web', 'cli', 'docs'].map((repo, n) => [repo, prUrl(repo, 25 + n)])) } }))
  assert.deepEqual(itemsOf(five.facts, 'call').map((i) => i[0]), ['decide', 'resume', 'read-draft', 'read-draft', 'read-draft', 'read-draft', 'read-draft', 'triage', 'recap'])
  assert.deepEqual(sceneOf(five.skeleton, 'call-1').items, [
    'Decide on #22: resume, replan or drop',
    "Fix the halt's cause, then resume the run",
    'Read the 5 draft pull requests: #25 of ledger, #26 of api, #27 of web, #28 of cli, …',
    'Triage the advisory note',
    'Run the recap to see what drifted from the plan',
  ])
  assertNoCallLost(five.facts, five.skeleton, five.cards)
  assertCards(five.facts, five.skeleton, five.cards)

  // two of each kind are rows of their own: eight rows, more than the scene holds; the decision is shown
  const eight = await factsOut(roughWith({ result: { advisoryNotes: [NOTE], prs: [{ repo: 'ledger', pr: prUrl('ledger', 30) }, { repo: 'api', pr: prUrl('api', 31) }], draftPrs: { web: prUrl('web', 32), cli: prUrl('cli', 33) } } }))
  assert.equal(itemsOf(eight.facts, 'call').length, 8)
  assert.deepEqual(sceneOf(eight.skeleton, 'call-1').items, [
    'Decide on #22: resume, replan or drop',
    "Fix the halt's cause, then resume the run",
    'Review and merge pull request #30 of ledger',
    'Review and merge pull request #31 of api',
    'Read the draft pull request #32 of web: its work is not gated yet',
    '3 more on the review page',
  ])
  assertNoCallLost(eight.facts, eight.skeleton, eight.cards)
  assert.deepEqual(eight.cards.chapters.find((c) => c.id === 'bill').cards.filter((c) => c.scene === null).map((c) => c.kind), ['read-draft', 'triage', 'recap'])
  assertCards(eight.facts, eight.skeleton, eight.cards)
})

test('a halted run under its estimate: being quick is no success', async () => {
  const { facts, skeleton } = await factsOut(roughWith({ preview: { estimate: { tasks: 4, hours: { low: 3, high: 5 } } } }))
  assert.equal(facts.bill.underEstimate, true) // the fact stays
  assert.ok(!facts.items.some((i) => i.kind === 'under-estimate'))
  assert.equal(sceneOf(skeleton, 'bill-2').items[0].tone, 'slate')
})

test("a row capitalises only the engine's own first words: a tool's name or a cause's word stays as written", () => {
  assert.equal(reel.rowLine("no cause recorded: the run is older than the journal's causes", 110), "No cause recorded: the run is older than the journal's causes")
  assert.equal(reel.rowLine('landed', 110), 'Landed')
  assert.equal(reel.rowLine('npm test failed: 2 assertions', 110), 'npm test failed: 2 assertions')
  assert.equal(reel.rowLine('fee rounding drops a cent', 110), 'fee rounding drops a cent')
  assert.equal(reel.rowLine('api: its work was never gated', 110), 'api: its work was never gated')
})

test('a cost script that throws: the transcripts are a named gap, not a failed call', async () => {
  const dir = temp('economy')
  const script = path.join(dir, 'runs.mjs')
  writeFileSync(script, [
    'export const rootsOf = (root) => [root]',
    'export const labelContext = () => ({})',
    "export const attributeIn = () => ({ kind: 'impl', task: null })",
    "export function runBill() { throw new Error('EACCES: permission denied, scandir projects') }",
  ].join('\n'))
  const cost = await reel.readRunCost(ROUGH, [], { root: dir, runDir: path.join(RUNS, ROUGH), script })
  assert.deepEqual(cost, { bill: null, why: 'the transcripts could not be read: EACCES: permission denied, scandir projects' })
})

/** A drawing of the fixture recap, in its light form: the dark block of its style dropped. */
const light = (file) => readFileSync(path.join(RUNS, 'changes', DRAWN, file), 'utf8').replace(/@media \(prefers-color-scheme: dark\)\{svg\{[^}]*\}\}/, '')
/** A drawing beat as the skeleton holds it: the drawing inline, as a data: URL, under its title. */
const beat = (id, title, file, alt) => ({ kind: 'html', id, persona: 'arch', say: '', html: `<figure class="drawing"><figcaption>${title}</figcaption><img src="data:image/svg+xml;base64,${Buffer.from(light(file)).toString('base64')}" alt="${alt}"></figure>`, css: reel.DRAWING_CSS })
const picture = (title, alt, file) => ({ title, alt, image: `drawings/${file}` })

/** A root holding the run with a delta, and its recap with its drawings, where the skill leaves them. */
function drawnRoot() {
  const root = temp('root')
  cpSync(path.join(RUNS, DRAWN), path.join(root, '.grimoire', 'runs', DRAWN), { recursive: true })
  cpSync(path.join(RUNS, 'changes', DRAWN), path.join(root, '.grimoire', 'changes', DRAWN), { recursive: true })
  return { root, run: path.join(root, '.grimoire', 'runs', DRAWN), changes: path.join(root, '.grimoire', 'changes', DRAWN) }
}

test("a run with a delta: How it's built shows each drawing before the run, then as built against the plan", async () => {
  const { root, run } = drawnRoot()
  const { r, facts, skeleton, cards } = await factsOut(run, { root })
  assert.doesNotMatch(r.stdout, /reel: drawings:/)
  const from = (file) => `.grimoire/changes/${DRAWN}/${file}`
  const FLOWS = 'ledger: what was built against the plan'
  const TABLES = 'The table this run changed: as built, against the plan'
  assert.deepEqual(facts.items.filter((i) => i.group === 'built'), [
    {
      id: 'built-1', group: 'built', kind: 'drawing', task: null, text: FLOWS, cause: null, detail: 'ledger, user flows: 1 planned and built', missing: null, from: from('recap.flows-ledger.svg'), seq: null,
      drawing: { kind: 'flows', today: picture('ledger: before the run', 'ledger, user flows, with no change marked', 'recap.flows-ledger.today.svg'), change: picture(FLOWS, 'ledger, user flows: 1 planned and built', 'recap.flows-ledger.svg'), empty: false },
    },
    {
      id: 'built-2', group: 'built', kind: 'drawing', task: null, text: TABLES, cause: null, detail: 'entries: 1 planned and built; 1 neighbour in gray', missing: null, from: from('recap.tables.svg'), seq: null,
      drawing: { kind: 'tables', today: picture('The table this run changed: before the run', 'entries, with no change marked; 1 neighbour in gray', 'recap.tables.today.svg'), change: picture(TABLES, 'entries: 1 planned and built; 1 neighbour in gray', 'recap.tables.svg'), empty: false },
    },
    // nothing of it was there before the run: its today is said in words
    {
      id: 'built-3', group: 'built', kind: 'drawing', task: null, text: FLOWS, cause: null, detail: 'ledger, architecture: 1 planned and built', missing: null, from: from('recap.arch.svg'), seq: null,
      drawing: { kind: 'arch', today: null, change: picture(FLOWS, 'ledger, architecture: 1 planned and built', 'recap.arch.svg'), empty: true },
    },
    { id: 'built-4', group: 'built', kind: 'task', task: '#22', text: '#22 Tag each entry', cause: null, detail: '2 files declared or changed: src/tags.js, db/0002_tags.sql', missing: null, from: 'landed.jsonl', seq: null },
  ])
  const built = skeleton.chapters.find((c) => c.id === 'built')
  assert.deepEqual(built.scenes, [
    beat('built-draw-1-today', 'ledger: before the run', 'recap.flows-ledger.today.svg', 'ledger, user flows, with no change marked'),
    beat('built-draw-1-change', FLOWS, 'recap.flows-ledger.svg', 'ledger, user flows: 1 planned and built'),
    beat('built-draw-2-today', 'The table this run changed: before the run', 'recap.tables.today.svg', 'entries, with no change marked; 1 neighbour in gray'),
    beat('built-draw-2-change', TABLES, 'recap.tables.svg', 'entries: 1 planned and built; 1 neighbour in gray'),
    { kind: 'html', id: 'built-draw-3-today', persona: 'arch', say: '', html: '<figure class="drawing none"><figcaption>The architecture: before the run</figcaption><p>None of it was there before the run: the run added all of it.</p></figure>', css: reel.DRAWING_CSS },
    beat('built-draw-3-change', FLOWS, 'recap.arch.svg', 'ledger, architecture: 1 planned and built'),
    { kind: 'status', id: 'built-1', persona: 'arch', say: '', label: '', heading: '', rows: [{ mark: 'done', text: '#22 Tag each entry', why: '2 files declared or changed: src/tags.js, db/0002_tags.sql' }] },
  ])
  assert.ok(!light('recap.tables.svg').includes('prefers-color-scheme') && readFileSync(path.join(RUNS, 'changes', DRAWN, 'recap.tables.svg'), 'utf8').includes('prefers-color-scheme'), 'the fixture has a dark block, its light form none')
  // the reel keeps each picture, in its light form, for the review page
  const dir = path.join(root, '.grimoire', 'reels', `${DRAWN}-out`)
  const kept = ['recap.arch.svg', 'recap.flows-ledger.svg', 'recap.flows-ledger.today.svg', 'recap.tables.svg', 'recap.tables.today.svg']
  assert.deepEqual(readdirSync(path.join(dir, 'drawings')).sort(), kept)
  for (const f of kept) assert.equal(readFileSync(path.join(dir, 'drawings', f), 'utf8'), light(f), f)
  // a card seeks to its drawing's first beat; the storyboard holds as a reel
  assert.deepEqual(cards.chapters.find((c) => c.id === 'built').cards.map((c) => [c.id, c.scene, c.path]), [['built-1', 'built-draw-1-today', 'chapters[3].scenes[0]'], ['built-2', 'built-draw-2-today', 'chapters[3].scenes[2]'], ['built-3', 'built-draw-3-today', 'chapters[3].scenes[4]'], ['built-4', 'built-1', 'chapters[3].scenes[6]']])
  assertCards(facts, skeleton, cards)
  assert.deepEqual(reel.checkReel(skeleton).problems.filter((p) => !/must be a non-empty string/.test(p)), [])
})

test("a drawing's light form: every dark block of its style dropped, whatever it holds; a block left open stays", () => {
  const dark = '@media (prefers-color-scheme: dark){svg{--ink:#fff}.m-add .box{stroke:var(--ok)}}'
  assert.equal(reel.lightForm(`<svg><style>a{b:c}${dark}d{e:f}${dark}</style></svg>`), '<svg><style>a{b:c}d{e:f}</style></svg>')
  assert.equal(reel.lightForm('<svg><style>a{b:c}</style></svg>'), '<svg><style>a{b:c}</style></svg>')
  assert.equal(reel.lightForm('<svg><style>@media (prefers-color-scheme: dark){svg{</style></svg>'), '<svg><style>@media (prefers-color-scheme: dark){svg{</style></svg>')
})

test("past four drawings, the rest are rows of How it's built, and cards", async () => {
  const { root, run, changes } = drawnRoot()
  const recap = JSON.parse(readFileSync(path.join(changes, 'recap.json'), 'utf8'))
  recap.diagrams = Array.from({ length: 5 }, () => recap.diagrams[0])
  writeFileSync(path.join(changes, 'recap.json'), JSON.stringify(recap))
  const { facts, skeleton, cards } = await factsOut(run, { root })
  assert.equal(reel.OUT_DRAWINGS, 4)
  const built = skeleton.chapters.find((c) => c.id === 'built')
  assert.deepEqual(built.scenes.map((s) => s.id), [1, 2, 3, 4].flatMap((n) => [`built-draw-${n}-today`, `built-draw-${n}-change`]).concat('built-1'))
  assert.deepEqual(rowsOf(skeleton, 'built-1'), [['other', recap.diagrams[0].title, 'ledger, user flows: 1 planned and built'], ['done', '#22 Tag each entry', '2 files declared or changed: src/tags.js, db/0002_tags.sql']])
  assert.deepEqual(cards.chapters.find((c) => c.id === 'built').cards.map((c) => c.scene), ['built-draw-1-today', 'built-draw-2-today', 'built-draw-3-today', 'built-draw-4-today', 'built-1', 'built-1'])
  assertCards(facts, skeleton, cards)
})

test('a run with no delta gets no drawing: its recap draws none, and a run with no recap neither', async () => {
  const { root, run, changes } = drawnRoot()
  writeFileSync(path.join(changes, 'recap.json'), JSON.stringify({ schema: 1, kind: 'recap', id: DRAWN, title: 'Ledger tags', drift: [], counts: {}, diagrams: [] }))
  const none = await factsOut(run, { root })
  assert.deepEqual(none.facts.items.filter((i) => i.group === 'built').map((i) => i.kind), ['task'])
  assert.deepEqual(none.skeleton.chapters.flatMap((c) => c.scenes).filter((s) => s.kind === 'html'), [])
  assert.equal(readdirSync(path.join(root, '.grimoire', 'reels', `${DRAWN}-out`)).includes('drawings'), false)
  const clean = await factsOut(path.join(RUNS, CLEAN))
  assert.deepEqual(clean.facts.items.filter((i) => i.group === 'built').map((i) => i.kind), ['task', 'task', 'task'])
})

test('a run with a design: What changed on screen opens on each designed screen beside what was built, a state the capture lacks shown missing', async () => {
  const { root, run, changes } = drawnRoot()
  // the recap's design, as change-review.mjs recap writes it: the pictures under its design/ folder
  mkdirSync(path.join(changes, 'design', 'built'), { recursive: true })
  makePng(path.join(changes, 'design', 'Home.png'), 120, 80, () => [255, 0, 0])
  makePng(path.join(changes, 'design', 'List.png'), 120, 80, () => [0, 255, 0])
  makePng(path.join(changes, 'design', 'built', 'garden-ios-screens-home--default.png'), 390, 844, () => [0, 0, 255])
  const recap = JSON.parse(readFileSync(path.join(changes, 'recap.json'), 'utf8'))
  const board = (file, title, role, state, png, built) => ({ file, title, role, state, route: null, designed: png ? { png, size: { width: 120, height: 80 }, cause: null } : { png: null, size: null, cause: { kind: 'unknown-tag', text: '<sc-switch> is not a tag of the format: the artboard cannot be drawn offline' } }, today: null, built })
  const shot = (state, image, missing = null) => ({ app: 'garden', platform: 'ios', state, image, size: image ? { width: 390, height: 844 } : null, missing })
  recap.design = {
    folder: 'docs/specs/2026-12-11-tags.design', canvas: 'canvas-slug-1', why: null,
    states: [{ app: 'garden', platform: 'ios', ids: ['screens-home--default', 'screens-list--default', 'screens-tags--default'] }],
    boards: [
      board('Home.dc.html', 'Home', 'changed', 'sigma://garden/ios/screens-home--default', 'design/Home.png', shot('screens-home--default', 'design/built/garden-ios-screens-home--default.png')),
      board('List.dc.html', 'List', 'changed', 'sigma://garden/ios/screens-list--default', 'design/List.png', shot('screens-list--default', null, 'the capture holds no state screens-list--default on ios: it was never captured, or it no longer exists')),
      board('Tags.dc.html', 'Tags', 'new', 'sigma://garden/ios/screens-tags--default', null, shot('screens-tags--default', null, 'the capture holds no state screens-tags--default on ios: it was never captured, or it no longer exists')),
      board('Today.dc.html', 'Today', 'today', 'sigma://garden/ios/screens-home--default', 'design/Home.png', null),
    ],
  }
  writeFileSync(path.join(changes, 'recap.json'), JSON.stringify(recap))
  const { facts, skeleton, cards } = await factsOut(run, { root })
  const from = `.grimoire/changes/${DRAWN}/recap.json`
  const pair = (file, title, role, state, designed, built, designedWhy, builtWhy, scene) => ({ file, title, role, state, designed, built, designedWhy, builtWhy, scene })
  const LIST_MISSING = 'the capture holds no state screens-list--default on ios: it was never captured, or it no longer exists'
  const TAGS_MISSING = 'the capture holds no state screens-tags--default on ios: it was never captured, or it no longer exists'
  const UNDRAWN = '<sc-switch> is not a tag of the format: the artboard cannot be drawn offline'
  assert.deepEqual(facts.items.filter((i) => i.group === 'screens'), [
    { id: 'screens-1', group: 'screens', kind: 'designed', task: null, text: 'Home: designed beside built', cause: null, detail: 'changed, sigma://garden/ios/screens-home--default', missing: null, from, seq: null, designed: pair('Home.dc.html', 'Home', 'changed', 'sigma://garden/ios/screens-home--default', 'designed/0-designed.png', 'designed/0-built.png', null, null, 'screens-designed-1') },
    { id: 'screens-2', group: 'screens', kind: 'designed-missing', task: null, text: 'List: designed beside built', cause: null, detail: null, missing: `built: ${LIST_MISSING}`, from, seq: null, designed: pair('List.dc.html', 'List', 'changed', 'sigma://garden/ios/screens-list--default', 'designed/1-designed.png', null, null, LIST_MISSING, 'screens-designed-2') },
    // neither side has a picture: a row, with why
    { id: 'screens-3', group: 'screens', kind: 'designed-missing', task: null, text: 'Tags: designed beside built', cause: null, detail: null, missing: `built: ${TAGS_MISSING}`, from, seq: null, designed: pair('Tags.dc.html', 'Tags', 'new', 'sigma://garden/ios/screens-tags--default', null, null, UNDRAWN, TAGS_MISSING, null) },
    { id: 'screens-4', group: 'screens', kind: 'not-read', task: null, text: 'No before and after', cause: null, detail: null, missing: NO_SIGMA, from: null, seq: null },
  ])
  const words = { persona: 'design', say: '', label: '', heading: '' }
  assert.deepEqual(skeleton.chapters.find((c) => c.id === 'screens').scenes, [
    { kind: 'stills', id: 'screens-designed-1', ...words, ring: false, a: { label: 'Designed', image: 'designed/0-designed.png' }, b: { label: 'Built', image: 'designed/0-built.png' } },
    { kind: 'stills', id: 'screens-designed-2', ...words, ring: false, a: { label: 'Designed', image: 'designed/1-designed.png' }, b: { label: 'Built: missing' } },
    { kind: 'status', id: 'screens-1', ...words, rows: [{ mark: 'missing', text: 'Tags: designed beside built', why: `built: ${TAGS_MISSING}` }, { mark: 'missing', text: 'No before and after', why: 'No Sigma hub was given: facts out reads the screens with --sigma <hub>' }] },
  ])
  // the pictures beside the reel, byte for byte
  const dir = path.join(root, '.grimoire', 'reels', `${DRAWN}-out`)
  assert.deepEqual(readdirSync(path.join(dir, 'designed')).sort(), ['0-built.png', '0-designed.png', '1-designed.png'])
  assert.ok(readFileSync(path.join(dir, 'designed', '0-built.png')).equals(readFileSync(path.join(changes, 'design', 'built', 'garden-ios-screens-home--default.png'))))
  assert.deepEqual(cards.chapters.find((c) => c.id === 'screens').cards.map((c) => [c.id, c.scene]), [['screens-1', 'screens-designed-1'], ['screens-2', 'screens-designed-2'], ['screens-3', 'screens-1'], ['screens-4', 'screens-1']])
  assertCards(facts, skeleton, cards)
  assert.deepEqual(reel.checkReel(skeleton).problems.filter((p) => !/must be a non-empty string/.test(p)), [])
  // the preview recaptures the states the design names, for its own app only
  assert.deepEqual(reel.sigmaDesignedStates(recap, 'garden'), ['screens-home--default', 'screens-list--default', 'screens-tags--default'])
  assert.deepEqual(reel.sigmaDesignedStates(recap, 'other'), [])
  assert.deepEqual(reel.sigmaDesignedStates({ design: { states: [{ app: 'garden', ids: ['-x', 'a,b', 'ok'] }] } }, 'garden'), ['ok'])
  assert.deepEqual(reel.sigmaDesignedStates({}, 'garden'), [])
})

test('a design the recap could not draw is one row that says why', async () => {
  const { root, run, changes } = drawnRoot()
  const recap = JSON.parse(readFileSync(path.join(changes, 'recap.json'), 'utf8'))
  recap.design = { folder: 'docs/specs/2026-12-11-tags.design', canvas: null, why: 'design.mjs render failed: no canvas.json', boards: [] }
  writeFileSync(path.join(changes, 'recap.json'), JSON.stringify(recap))
  // an earlier run's pictures, beside the reel: never shown again
  const designedDir = path.join(root, '.grimoire', 'reels', `${DRAWN}-out`, 'designed')
  mkdirSync(designedDir, { recursive: true })
  writeFileSync(path.join(designedDir, '0-designed.png'), 'an earlier render')
  const { facts } = await factsOut(run, { root })
  assert.deepEqual(itemsOf(facts, 'screens'), [['designed-unread', null, 'The designed screens', 'design.mjs render failed: no canvas.json'], ['not-read', null, 'No before and after', NO_SIGMA]])
  assert.equal(existsSync(designedDir), false, 'the stale designed/ is gone')
  // a recap with no design, and a run with no recap: the stale folder goes too
  delete recap.design
  writeFileSync(path.join(changes, 'recap.json'), JSON.stringify(recap))
  mkdirSync(designedDir, { recursive: true })
  writeFileSync(path.join(designedDir, '0-designed.png'), 'an earlier render')
  await factsOut(run, { root })
  assert.equal(existsSync(designedDir), false, 'no design: the stale designed/ is gone')
  rmSync(path.join(changes, 'recap.json'))
  mkdirSync(designedDir, { recursive: true })
  writeFileSync(path.join(designedDir, '0-designed.png'), 'an earlier render')
  await factsOut(run, { root })
  assert.equal(existsSync(designedDir), false, 'no recap: the stale designed/ is gone')
})

test('a drawing it cannot show is a row that says why; a today form it cannot show leaves the change alone', async () => {
  const { root, run, changes } = drawnRoot()
  const recap = JSON.parse(readFileSync(path.join(changes, 'recap.json'), 'utf8'))
  const [flows, tables, arch] = recap.diagrams
  writeFileSync(path.join(changes, 'recap.empty.svg'), '')
  writeFileSync(path.join(changes, 'recap.text.svg'), 'not a drawing')
  const outside = path.join(temp('outside'), 'recap.far.svg')
  writeFileSync(outside, readFileSync(path.join(changes, 'recap.arch.svg')))
  symlinkSync(outside, path.join(changes, 'recap.far.svg'))
  rmSync(path.join(changes, 'recap.tables.today.svg'))
  recap.diagrams = [
    { ...flows, today: undefined }, // a recap older than the today forms
    tables, // its today form is gone
    { ...arch, file: 'recap.gone.svg' },
    { ...arch, file: 'recap.empty.svg' },
    { ...arch, file: 'recap.text.svg' },
    { ...arch, file: '../recap.json' },
    { ...arch, file: 'recap.far.svg' },
  ]
  writeFileSync(path.join(changes, 'recap.json'), JSON.stringify(recap))
  const { r, facts, skeleton } = await factsOut(run, { root })
  const NO_TODAY = 'the recap holds no today form: it was written before change-review.mjs drew one (run it again): the change is shown alone'
  assert.deepEqual(itemsOf(facts, 'built'), [
    ['drawing', null, flows.title, 'ledger, user flows: 1 planned and built'],
    ['drawing', null, tables.title, 'entries: 1 planned and built; 1 neighbour in gray'],
    ['no-drawing', null, arch.title, 'recap.gone.svg, its change, is not beside the recap'],
    ['no-drawing', null, arch.title, 'recap.empty.svg, its change, is empty'],
    ['no-drawing', null, arch.title, 'recap.text.svg, its change, is no SVG'],
    ['no-drawing', null, arch.title, 'its change file "../recap.json" is no file name beside the recap'],
    ['no-drawing', null, arch.title, 'recap.far.svg, its change, leaves the folder of the recap: it is not read'],
    ['task', '#22', '#22 Tag each entry', '2 files declared or changed: src/tags.js, db/0002_tags.sql'],
  ])
  assert.deepEqual(facts.items.filter((i) => i.group === 'built').map((i) => i.missing), [
    NO_TODAY,
    'recap.tables.today.svg, its today form, is not beside the recap: the change is shown alone',
    'recap.gone.svg, its change, is not beside the recap',
    'recap.empty.svg, its change, is empty',
    'recap.text.svg, its change, is no SVG',
    'its change file "../recap.json" is no file name beside the recap',
    'recap.far.svg, its change, leaves the folder of the recap: it is not read',
    null,
  ])
  assert.deepEqual(facts.items.filter((i) => i.drawing).map((i) => [i.drawing.today, i.drawing.empty]), [[null, false], [null, false]])
  // the change alone, then the rest as rows: what it cannot show, then the task
  const built = skeleton.chapters.find((c) => c.id === 'built')
  assert.deepEqual(built.scenes.map((s) => s.id), ['built-draw-1-change', 'built-draw-2-change', 'built-1', 'built-2'])
  assert.deepEqual(rowsOf(skeleton, 'built-1').map(([mark, text]) => [mark, text]), [['missing', arch.title], ['missing', arch.title], ['missing', arch.title], ['missing', arch.title]])
  assert.match(r.stdout, /reel: drawings: ledger: what was built against the plan: the recap holds no today form: it was written before change-review\.mjs drew one/)
  assert.doesNotMatch(JSON.stringify(facts), /older than|0\.11\d\.0/)
})

test('only an explicit null today is a drawing with nothing before the run: a today that is no object, or names no file there, is missing, with why', async () => {
  const { root, run, changes } = drawnRoot()
  const recap = JSON.parse(readFileSync(path.join(changes, 'recap.json'), 'utf8'))
  const [flows] = recap.diagrams
  recap.diagrams = [
    { ...flows, today: 'recap.flows-ledger.today.svg' },
    { ...flows, today: ['recap.flows-ledger.today.svg'] },
    { ...flows, today: { ...flows.today, file: 'recap.flows-gone.today.svg' } },
    { ...flows, today: { title: 'ledger: before the run' } },
    { ...flows, today: null },
  ]
  writeFileSync(path.join(changes, 'recap.json'), JSON.stringify(recap))
  const { facts, skeleton } = await factsOut(run, { root })
  const alone = ': the change is shown alone'
  const drawn = facts.items.filter((i) => i.kind === 'drawing')
  assert.deepEqual(drawn.map((i) => [i.missing, i.drawing.today, i.drawing.empty]), [
    [`its today form "recap.flows-ledger.today.svg" is no object naming its file${alone}`, null, false],
    [`its today form ["recap.flows-ledger.today.svg"] is no object naming its file${alone}`, null, false],
    [`recap.flows-gone.today.svg, its today form, is not beside the recap${alone}`, null, false],
    [`its today form file null is no file name beside the recap${alone}`, null, false],
    [null, null, true],
  ])
  // a missing today leaves the change alone; only the explicit null says, in words, that nothing was there
  const built = skeleton.chapters.find((c) => c.id === 'built').scenes
  assert.deepEqual(built.filter((s) => s.kind === 'html').map((s) => s.id), ['built-draw-1-change', 'built-draw-2-change', 'built-draw-3-change', 'built-draw-4-change'])
  assert.deepEqual(rowsOf(skeleton, 'built-1').map(([mark, text]) => [mark, text]), [['other', flows.title], ['done', '#22 Tag each entry']])
})

test('an SVG may open with an XML prolog, a doctype or a comment: the reel keeps it from its <svg> root', async () => {
  const { root, run, changes } = drawnRoot()
  const svg = readFileSync(path.join(changes, 'recap.arch.svg'), 'utf8')
  const lead = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- drawn by change-review.mjs -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n'
  writeFileSync(path.join(changes, 'recap.arch.svg'), lead + svg)
  writeFileSync(path.join(changes, 'recap.flows-ledger.svg'), `<!DOCTYPE svg [<!ENTITY x "y">]>\n${readFileSync(path.join(changes, 'recap.flows-ledger.svg'), 'utf8')}`)
  writeFileSync(path.join(changes, 'recap.tables.svg'), `<!-- a comment left open <svg></svg>`)
  const { facts, skeleton } = await factsOut(run, { root })
  const [flows, tables, arch] = facts.items.filter((i) => i.group === 'built' && i.kind !== 'task')
  // a doctype that declares its own entities, and a comment left open, are not read as a drawing
  assert.deepEqual([flows.kind, flows.missing], ['no-drawing', 'recap.flows-ledger.svg, its change, is no SVG'])
  assert.deepEqual([tables.kind, tables.missing], ['no-drawing', 'recap.tables.svg, its change, is no SVG'])
  assert.deepEqual([arch.kind, arch.missing], ['drawing', null])
  const kept = readFileSync(path.join(root, '.grimoire', 'reels', `${DRAWN}-out`, 'drawings', 'recap.arch.svg'), 'utf8')
  assert.equal(kept, light('recap.arch.svg'))
  const change = skeleton.chapters.find((c) => c.id === 'built').scenes.find((s) => s.id === 'built-draw-1-change')
  assert.equal(change.html, beat('built-draw-1-change', arch.text, 'recap.arch.svg', arch.detail).html)
})

test("a factory's run has its video once its feature is done, and not before", async () => {
  // the clean run, built from a prototype's spec, with one note its review left
  const root = temp('factory')
  const run = path.join(root, '.grimoire', 'runs', CLEAN)
  cpSync(path.join(RUNS, CLEAN), run, { recursive: true })
  const put = (file, value) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)) }
  put(path.join(root, 'docs/prototypes/x/a-design.md'), '<!-- grimoire:prototype x a -->\n# Ledger\n\n## Goals\n- A line number in each error.\n')
  put(path.join(root, 'src/ledger.js'), 'export const a = 1\n')
  const result = JSON.parse(readFileSync(path.join(run, 'result.json'), 'utf8'))
  put(path.join(run, 'result.json'), { ...result, inputs: { specPath: 'docs/prototypes/x/a-design.md', planPath: 'p.md' } })
  const script = (...args) => spawnSync(process.execPath, [path.join(FIXTURES, '../../../../scripts/done.mjs'), ...args, '--run', run, '--root', root], { encoding: 'utf8' })
  const video = (...more) => runCli(['facts', 'out', '--run', run, '--root', root, ...more], { ...process.env, CLAUDE_CONFIG_DIR: temp('claude') })
  const out = path.join(root, '.grimoire', 'reels')

  // nothing checked it
  const first = await video()
  assert.equal(first.code, 1)
  assert.match(first.stderr, /is not done, so there is no video out yet: nothing has checked that the feature is done/)
  assert.equal(existsSync(out), false)

  // batch 1: the note is open, so is the spec's line
  const issue = (id, more = {}) => ({ id, title: id, state: 'done', labels: [], blocks: [], ...more })
  const files = (issues, judged) => { put(path.join(run, 'done/issues.json'), issues); put(path.join(run, 'done/judged.json'), { of: todo.of, ...judged }); put(path.join(run, 'done/prs.json'), todo.prs.map((p) => ({ ...p, state: 'open', checks: 'passed' }))) }
  const todo = JSON.parse(script('items').stdout)
  assert.deepEqual([todo.items.map((i) => i.id), todo.leftovers.map((l) => l.text)], [['goal-1'], ['the parser error names no line number']])
  const landed = [issue('#13', { state: 'open' }), issue('#14', { state: 'open' }), issue('#15', { state: 'open' })]
  files(landed, { spec: [{ id: 'goal-1', verdict: 'open', why: 'the parser error has none' }], leftovers: [], found: [] })
  const open = script('check')
  assert.equal(open.status, 1, open.stdout + open.stderr)
  assert.match(open.stdout, /not yet, 2 points open after batch 1/)
  const second = await video()
  assert.equal(second.code, 1)
  assert.match(second.stderr, /2 points are open: goal-1 A line number in each error/)

  // the owner wants to see it as it is: the video says it is not done
  const early = await video('--unfinished')
  assert.equal(early.code, 0, early.stderr)
  const facts = JSON.parse(readFileSync(path.join(out, `${CLEAN}-out`, 'facts.json'), 'utf8'))
  const call = facts.items.find((i) => i.group === 'call')
  assert.deepEqual([call.kind, call.text], ['unfinished', 'The feature is not done: finish it, or drop what is open'])
  assert.match(call.cause, /^2 points are open/)

  // batch 2 builds the issue filed for both, and the video is made
  for (const key of ['spec-goal-1', todo.leftovers[0].key]) assert.equal(script('filed', key, '#17').status, 0)
  writeFileSync(path.join(run, 'landed.jsonl'), `${readFileSync(path.join(run, 'landed.jsonl'), 'utf8')}${JSON.stringify({ id: '#17', repo: 'ledger', files: ['src/ledger.js'], declared: ['src/ledger.js'] })}\n`)
  put(path.join(run, 'result.json'), { ...result, inputs: { specPath: 'docs/prototypes/x/a-design.md' }, advisoryNotes: [], done: [{ id: '#17', repo: 'ledger', status: 'DONE_PENDING_GATE' }] })
  files([...landed, issue('#17', { state: 'open' })], { spec: [{ id: 'goal-1', verdict: 'done', evidence: ['src/ledger.js:1'] }], leftovers: [], found: [] })
  const stale = await video()
  assert.match(stale.stderr, /the run went on since the last check/)
  const done = script('check')
  assert.equal(done.status, 0, done.stdout + done.stderr)
  assert.match(done.stdout, /^done: yes[\s\S]*waiting for the merge: #13, #14, #15, #17/)
  const last = await video()
  assert.equal(last.code, 0, last.stderr)
  assert.equal(JSON.parse(readFileSync(path.join(out, `${CLEAN}-out`, 'facts.json'), 'utf8')).items.some((i) => i.kind === 'unfinished'), false)
})

test('a bad call is refused with the usage, and writes nothing', async () => {
  const root = temp('bad')
  const notARun = temp('not-a-run')
  const cases = [
    [['facts', 'out'], /facts out needs --run <run dir>/],
    [['facts', 'out', '--run'], /--run needs a value/],
    [['facts', 'out', '--run', path.join(RUNS, CLEAN), '--speed', '2'], /--speed is not an option of facts out/],
    [['facts', 'out', '--run', path.join(RUNS, CLEAN), '--unfinished', '--unfinished'], /--unfinished is given twice/],
    [['facts', 'out', '--run', notARun, '--root', root], /is not a run folder: it holds no run\.json and no events\//],
    [['facts', 'out', '--run', path.join(RUNS, CLEAN), '--recap', path.join(root, 'nope.json'), '--root', root], /--recap .*nope\.json: no such file/],
  ]
  for (const [args, message] of cases) {
    const r = await runCli(args, { ...process.env, CLAUDE_CONFIG_DIR: temp('claude') })
    assert.equal(r.code, 2, args.join(' '))
    assert.match(r.stderr, message)
  }
  assert.deepEqual(readdirSync(root), [])
})

