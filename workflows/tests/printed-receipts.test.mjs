// ════════════════════════════════════════════════════════════════════════════
//  A mechanical step replies with what its script printed; the engine reads the receipt
//  (orchestrate-loop.js)
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node workflows/tests/printed-receipts.test.mjs
//
//  Run #10 (0.49.0 + the fast path first): a scribe that mapped its script's lines onto per-step fields
//  got 6 receipts of 13 wrong. It reported a failed PR step for `PR ok=1` (the run stopped updating its
//  PR), a DELTA receipt for a ship with no DELTA step, and `landed: 1` for flushes that printed no
//  LANDED line. Copying the lines interprets nothing; the engine reads them.
//
//  What this locks down:
//    • every mechanical dispatch (journal, ship, seal, SYNC, env, ledger) asks for one shape, `output`
//    • the receipts the engine reads from printed lines, for the outputs run #10 got wrong and the rest
//    • a run whose writers return their real scripts' output verbatim writes its whole journal
//    • a reply in the older per-step shape is still read as before
import { childWorkflow } from './support/child-workflow.mjs'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { body, scriptOf } from './support/script-harness.mjs'

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` — got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`}`)

const { printedReceipt, SCRIBE_SCHEMA } = new Function(`${body.slice(body.indexOf('const printedText'), body.indexOf("// {status: 'ok', mode, head}"))}
${body.slice(body.indexOf('const SCRIBE_SCHEMA'), body.indexOf('const PRINTED_REPLY'))}
return { printedReceipt, SCRIBE_SCHEMA }`)()
const URL = 'https://github.com/acme/tallyx/pull/53'
const SHA = '555c945daa74b878e45fb5f206677bb2cd721bac'

console.log('\n── R-1 · the outputs run #10 misread, read by the engine')
{
  const ship = printedReceipt('ship', { output: `PULL ok\nLOCK ok\nPUSH ok=1 remote=${SHA}\nPR ok=1 url=${URL} action=created\nDRAFT true\n`, pull: 'ok' })
  eq([ship.pushed, ship.remoteHead, ship.prUrl, ship.draft, ship.failedStep, 'delta' in ship, ship.pull], [true, SHA, URL, true, undefined, false, 'ok'], 'PR ok=1: no failed step, and no DELTA receipt without a DELTA line')
  const flush = printedReceipt('journal', { output: 'PULL ok\nWRITER ok\nLINES 3\nBYTES 674\nRUNJSON_BYTES 1051\nRUNJSON ok\nRUNDIR /x/.grimoire/runs/r10\n' })
  eq([flush.writer, flush.lines, flush.bytes, flush.runJson, flush.runJsonBytes, flush.landed, flush.runDir, 'costSoFar' in flush], ['ok', 3, 674, 'ok', 1051, 0, '/x/.grimoire/runs/r10', false], 'no LANDED line: landed 0')
}

console.log('\n── R-2 · every other line a mechanical script prints')
{
  const failedPr = printedReceipt('ship', { output: `LOCK ok\nPUSH ok=1 remote=${SHA}\nPR ok=0 url=${URL} step=edit\nHTTP 502: Bad Gateway\nretry later\nDRAFT true\n` })
  eq([failedPr.failedStep, failedPr.detail, failedPr.prUrl], ['pr', 'HTTP 502: Bad Gateway\nretry later', URL], 'PR ok=0: the pr step, and the lines under it')
  const hook = printedReceipt('ship', { output: 'LOCK ok\nPUSH ok=0 hook=1 exit=1\npre-push: the gate stamp is missing\n' })
  eq([hook.pushed, hook.hookBlocked, hook.failedStep, hook.detail], [false, true, 'push', 'pre-push: the gate stamp is missing'], 'a hook that refused the push')
  const ready = printedReceipt('ship', { output: `LOCK ok\nREADY url=${URL}\nPUSH skipped\n` })
  eq([ready.ready, ready.pushed, ready.prUrl], [true, false, URL], 'a PR out of draft: READY, nothing pushed')
  eq([printedReceipt('ship', { output: 'LOCK busy: held by the gate\n' }).lockBusy, printedReceipt('ship', { output: 'LOCK missing: /x/ship-lock.sh\n' }).lockMissing, printedReceipt('ship', { output: `LOCK ok\nUNKNOWN url=${URL}: the PR could not be read\n` }).unknown], [true, true, true], 'LOCK busy, LOCK missing, UNKNOWN')
  const delta = printedReceipt('ship', { output: `LOCK ok\nDELTA ok added=2 already=1 refused=1 commit=abcdef1\nDELTA refused api:db/x: no such table\nPUSH ok=1 remote=${SHA}\n` })
  eq([delta.delta, delta.deltaAdded, delta.deltaAlready, delta.deltaRefused, delta.deltaCommit, delta.deltaDetail], ['ok', 2, 1, 1, 'abcdef1', 'DELTA refused api:db/x: no such table'], 'a DELTA step: its counts, its commit and what it refused')
  const seal = printedReceipt('seal', { output: `LOCK ok\nSEAL ok=1 url=${URL} already=1\n` })
  eq([seal.sealed, seal.already, seal.prUrl, seal.failedStep], [true, true, URL, undefined], 'SEAL ok=1 already=1')
  const sealBad = printedReceipt('seal', { output: `LOCK ok\nSEAL ok=0 url=${URL} step=edit\ngh: rate limited\n` })
  eq([sealBad.sealed, sealBad.failedStep, sealBad.detail], [false, 'edit', 'gh: rate limited'], 'SEAL ok=0: its step and the lines under it')
  eq(printedReceipt('sync', { output: 'PULL ok\nSYNC ok mode=ff head=abcdef1\n' }), { line: 'SYNC ok mode=ff head=abcdef1', detail: '', pull: 'ok' }, 'SYNC: its line, for parseSync')
  const env = printedReceipt('env', { output: "CHECK commit:api EXIT 0\n  | signing: commit.gpgsign=true gpg.format=ssh\nCHECK push:api EXIT 128\n  | fatal: '/x/gone.git' does not appear to be a git repository\nCHECK shell:cd EXIT 0\n" })
  eq(env.results, [{ name: 'commit:api', exit: 0, output: 'signing: commit.gpgsign=true gpg.format=ssh' }, { name: 'push:api', exit: 128, output: "fatal: '/x/gone.git' does not appear to be a git repository" }, { name: 'shell:cd', exit: 0, output: '' }], 'CHECK lines and the | lines under each')
  eq(printedReceipt('ledger', { output: 'PULL ok\nLEDGER runs/2026-12-01-acme-49.json harness/run-2026-12-01-acme-49\n' }), { path: 'runs/2026-12-01-acme-49.json', branch: 'harness/run-2026-12-01-acme-49', pull: 'ok' }, 'LEDGER <path> <branch>')
  eq(printedReceipt('ledger', { output: 'LEDGER bad: the push was refused\n' }), { path: '', branch: '' }, 'LEDGER bad: nothing')
  const crlf = printedReceipt('journal', { output: 'WRITER ok\r\nLINES 2   \r\nBYTES 10\r\nLANDED ok 1\r\nCOST 1234\r\n' })
  eq([crlf.lines, crlf.bytes, crlf.landed, crlf.costSoFar], [2, 10, 1, 1234], 'carriage returns and trailing blanks do not matter')
  const old = { pushed: true, remoteHead: SHA, prUrl: URL, draft: true }
  ok(printedReceipt('ship', old) === old && printedReceipt('journal', null) === null, 'a reply in the older shape, or none, is passed on as it is')
  ok(SCRIBE_SCHEMA.required.join() === 'output' && Object.keys(SCRIBE_SCHEMA.properties).join() === 'output,pull', 'one shape: output (and pull)')
}

console.log('\n── R-3 · a run whose writers return their real scripts\' output verbatim')
{
  const TMP = mkdtempSync(join(tmpdir(), 'grimoire-printed-'))
  const tel = join(TMP, 'tel')
  mkdirSync(tel, { recursive: true })
  const T = (i) => ({ id: `PROJ-${i}`, ticket: `PROJ-${i}`, repo: 'api', agent: 'backend-engineer', slice: 1, sliceLabel: 'v', order: i, taskText: `Build ${i}`, deferred: false, files: [`src/f${i}.ts — add ${i}`], dependsOn: i > 1 ? [`PROJ-${i - 1}`] : [] })
  const tasks = [T(1), T(2), T(3)]
  const calls = []
  const agent = async (prompt, opts = {}) => {
    const label = opts.label || '?'
    calls.push({ label, prompt, opts })
    if (label === 'parse-index') return { slices: [{ slice: 1, sliceLabel: 'v', issues: tasks.map((t) => ({ id: t.id, title: `Title of ${t.id}`, repo: 'api', state: 'todo', assignee: '', dependsOn: t.dependsOn })) }], hookProblems: [] }
    if (label.startsWith('hydrate:')) return { tasks: tasks.filter((t) => prompt.includes(`- ${t.id} `)) }
    if (label.startsWith('harness-context')) return { harnessMemory: '', agentMemory: {}, priorLearnings: [], priorLedgers: [] }
    // the writer runs the full script and copies everything it printed, as a scribe does
    if (label.startsWith('journal#')) return { output: spawnSync('bash', ['-c', scriptOf(prompt)], { encoding: 'utf8' }).stdout, pull: 'none' }
    if (label.startsWith('ledger')) return { output: 'LEDGER runs/x.json harness/run-x\n' }
    if (label.startsWith('impl:')) { const i = +label.split('-')[1]; return { status: 'DONE', summary: `built ${i}`, commits: [`a${i}aaaaa`], baseSha: '0000000', startSha: '0000000', headSha: `a${i}aaaaa`, filesChanged: [`src/f${i}.ts`] } }
    if (label.startsWith('gate:')) return { status: 'DONE', summary: 'green', prUrl: 'https://github.com/x/y/pull/9' }
    if (label.startsWith('ship:')) return { output: `LOCK ok\nPUSH ok=1 remote=${/landed head `([0-9a-f]+)`/.exec(prompt)[1]}\nPR ok=1 url=https://github.com/x/y/pull/9 action=edited\nDRAFT true\n` }
    return { verdict: 'PASS', findings: [], summary: 'PASS' }
  }
  const parallel = (thunks) => Promise.all(thunks.map((t) => Promise.resolve().then(t).catch(() => null)))
  const logs = []
  const fn = new AsyncFunction('agent', 'parallel', 'pipeline', 'log', 'phase', 'args', 'budget', 'workflow', body)
  const result = await fn(agent, parallel, async () => {}, (m) => logs.push(m), () => {}, {
    specPath: 'docs/specs/x.md', planPath: 'docs/plans/x.md', project: 'PROJ-700', execute: true, precheck: false, verifyFindings: false,
    repos: [{ name: 'api', path: 'repositories/api', agent: 'backend-engineer', tags: ['backend'], gate: null }],
    runId: 'run-p', telemetry: { dir: tel, flushEvery: 4 }, pullPayloads: false,
  }, { total: null, spent: () => 0, remaining: () => Infinity }, childWorkflow)
  const mech = calls.filter((c) => /^(journal#|ship:|ledger)/.test(c.label))
  ok(mech.length > 3 && mech.every((c) => c.opts.schema && c.opts.schema.required.join() === 'output'), `every mechanical dispatch asks for the printed lines (${[...new Set(mech.map((c) => c.label.replace(/[#:].*/, '')))].join(', ')})`)
  ok(mech.every((c) => /Then return EVERY line it printed, verbatim and in order, as `output`/.test(c.prompt)), 'and says so in its header')
  const j = result.telemetry.journal
  ok(j.mismatches === 0 && (j.runJsonLost || 0) === 0, `the engine read every flush's receipt from its lines: nothing mismatched, no run.json lost (${JSON.stringify({ mismatches: j.mismatches, runJsonLost: j.runJsonLost })})`)
  const dir = join(tel, 'run-p')
  const events = existsSync(join(dir, 'events')) ? readdirSync(join(dir, 'events')).flatMap((f) => readFileSync(join(dir, 'events', f), 'utf8').trim().split('\n')) : []
  ok(events.length > 10 && JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8')).checkpoint.lastSeq > 0, `the journal is on disk (${events.length} events) with its checkpoint`)
  ok(result.done.length === 3 && result.shipped.api.prUrl === 'https://github.com/x/y/pull/9' && result.harness.ledger.path === 'runs/x.json', 'the ships and the ledger were read from their lines too')
}

console.log(`\n${PASS} passed · ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
