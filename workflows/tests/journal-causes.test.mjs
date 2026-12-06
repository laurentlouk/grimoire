// ════════════════════════════════════════════════════════════════════════════
//  The journal records causes (0.65.0) — orchestrate-loop.js
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node workflows/tests/journal-causes.test.mjs
//
//  A run's journal said that a task failed and that a fix round ran, never why. A report made from
//  the journal after the run (the dark factory's video out) had no cause to show.
//
//  What this locks down:
//    • a `settle` whose status is not a landed one carries `reason`, the text the engine holds when
//      it settles: the implementer's concerns (else its summary), the findings that failed its review
//      gate, the precheck's problems, or the harness error (an agent that returned nothing, reviewers
//      that never answered);
//    • a landed task's `settle` has no `reason`, even one that landed with concerns;
//    • a `fix` carries `issues`: the gating findings' issue texts, at most five, each clipped to
//      160 characters, beside the count it always had;
//    • emit's own clipping (300 characters a string) leaves both fields as they were built;
//    • (0.75.0) a failed repository slot says why the same way: a `gate` event that is not a landed
//      one carries `reason` (the failing step and what the gate said, a gate that returned nothing, or
//      the reason a slot that could not ship reports), and so does a `terminal` event that did not
//      pass (the sweep's gating findings, or the lenses that never answered); a green slot has none;
//    • (0.76.0) a slot that dies says what it threw, on its DIED terminal event and its GATE_FAILED settle.
//  Each journal flush is read as its writer reads it: the `.chunk` payload, decoded.
import { run, by, T, impl, payloadOf, QUIET, API } from './support/script-harness.mjs'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (got ${JSON.stringify(a)})`}`)

// The journal on, and nothing else the scenarios do not need: no ship per landing, no tracker moves,
// no replan (a failure stays the task's last settle).
const ARGS = (runId, extra = {}) => ({ ...QUIET, telemetry: { enabled: true }, runId, deliver: 'end', builtinEnvChecks: false, trackerStatus: false, maxReplans: 0, ...extra })

// A writer that confirms what it was sent and keeps each event once (a resent chunk repeats its seqs).
function journal() {
  const bySeq = new Map()
  const lines = (s) => (s || '').split('\n').filter((l) => l.trim())
  const write = (p) => {
    const chunk = payloadOf(p, 'chunk') || ''
    const rj = payloadOf(p, 'runjson')
    for (const l of lines(chunk)) {
      const e = JSON.parse(l)
      if (!bySeq.has(e.seq)) bySeq.set(e.seq, e)
    }
    return { writer: 'ok', runDir: '.grimoire/runs/jc', lines: lines(chunk).length, bytes: Buffer.byteLength(chunk), runJson: rj ? 'ok' : 'kept', runJsonBytes: rj ? Buffer.byteLength(rj) : 0, landed: lines(payloadOf(p, 'landed')).length }
  }
  const events = () => [...bySeq.values()].sort((a, b) => a.seq - b.seq)
  return { events, write, all: (type, task) => events().filter((e) => e.type === type && e.task === task), last: (type, task) => events().filter((e) => e.type === type && e.task === task).pop() || null }
}
// Every journal flush goes to the writer; `answer` may answer any other label (undefined: not it);
// the rest as `map` says, else the happy path.
const respond = (J, map = {}, answer = () => undefined) => (label, p, o, calls) => {
  if (/^journal#/.test(label)) return J.write(p)
  const a = answer(label, p, o)
  return a !== undefined ? a : by(map)(label, p, o, calls)
}

// ── 1 · a task its implementer could not do ──
{
  const J = journal()
  const concerns = 'the orders table has no owner column to scope the query by'
  await run('J1 · a BLOCKED task: its settle carries its implementer\'s concerns', [T('PROJ-1')],
    respond(J, { 'impl:PROJ-1': { status: 'BLOCKED', summary: 'stopped before the migration', concerns } }), { args: ARGS('jc-1') })
  const s = J.last('settle', 'PROJ-1')
  eq(s && [s.repo, s.status, s.reason], ['api', 'BLOCKED', concerns], 'settled BLOCKED, with the concerns as its reason')
}
{
  const J = journal()
  const summary = 'the spec and the plan disagree on the route name'
  await run('J1b · a BLOCKED task with no concerns: its summary is the reason', [T('PROJ-1')],
    respond(J, { 'impl:PROJ-1': { status: 'BLOCKED', summary } }), { args: ARGS('jc-1b') })
  const s = J.last('settle', 'PROJ-1')
  eq(s && [s.status, s.reason], ['BLOCKED', summary], 'the summary, when there are no concerns')
}

// ── 1c · a cut never splits a character (0.76.0): a cut that lands inside a pair of UTF-16 units
//    drops the first half, so no lone surrogate reaches the journal ──
const FACE = String.fromCodePoint(0x1f600) // two UTF-16 units
const lone = (t) => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(t) || t.includes('\uFFFD')
{
  const J = journal()
  const concerns = `${'a'.repeat(298)}${FACE}${'b'.repeat(20)}` // settle's 300-unit cut lands between the face's two units
  await run('J1c · a reason cut inside a two-unit character: the character goes whole', [T('PROJ-1')],
    respond(J, { 'impl:PROJ-1': { status: 'BLOCKED', summary: 'stopped', concerns } }), { args: ARGS('jc-1c') })
  const s = J.last('settle', 'PROJ-1')
  eq(s && s.reason, `${'a'.repeat(298)}…`, 'the reason stops before the face, with no half of it left')
}
{
  const J = journal()
  const reason = `${'g'.repeat(296)}${FACE}${'h'.repeat(20)}` // emit's 300-character clip lands between the face's two units
  await run('J1d · an event field emit clips inside a two-unit character: the character goes whole', [T('PROJ-1')],
    respond(J, { 'fix:PROJ-1:quality#1': impl('bbbbbbb', 'aaaaaaa', 'fixed'), 'guard:PROJ-1#1': { decision: 'RE_REVIEW', reason } },
      (label) => (/^break-it:PROJ-1\b/.test(label) ? { verdict: 'FAIL', findings: [{ severity: 'major', file: 'src/PROJ1.ts', line: 1, issue: 'it retries forever' }], summary: 'one' } : undefined)),
    { args: ARGS('jc-1d', { maxFixAttempts: 1 }) })
  const g = J.last('guard', 'PROJ-1')
  ok(g && typeof g.reason === 'string' && !lone(g.reason) && g.reason === `${'g'.repeat(296)}…`, `the guard's reason stops before the face (${g && JSON.stringify(g.reason.slice(-4))})`)
}

// ── 2 · a review gate that fails, and the fix round it bought ──
{
  // One quality lens fails the task with the same seven gating findings each round. One fix round
  // (maxFixAttempts 1), then the stage is out of fixes and the task settles QUALITY_FAILED.
  const J = journal()
  const first = 'the retry loop never stops when the upstream keeps answering 503'
  const long = (n) => `finding ${n}: ${'the handler swallows the error, logs nothing and retries at once; '.repeat(4)}`
  const findings = [{ severity: 'major', file: 'src/PROJ1.ts', line: 12, issue: first }]
    .concat([2, 3, 4, 5, 6, 7].map((n) => ({ severity: n % 2 ? 'blocker' : 'major', file: 'src/PROJ1.ts', line: n * 10, issue: long(n) })))
  const { result } = await run('J2 · a failing review gate: seven gating findings, one fix round, then QUALITY_FAILED', [T('PROJ-1')],
    respond(J, { 'fix:PROJ-1:quality#1': impl('bbbbbbb', 'aaaaaaa', 'fixed'), 'guard:PROJ-1#1': { decision: 'RE_REVIEW', reason: 'the loop still retries' } },
      (label) => (/^break-it:PROJ-1\b/.test(label) ? { verdict: 'FAIL', findings, summary: 'seven problems' } : undefined)),
    { args: ARGS('jc-2', { maxFixAttempts: 1 }) })
  ok(result.needsAttention.some((r) => r.id === 'PROJ-1' && r.status === 'QUALITY_FAILED'), 'the task failed its quality gate')

  const fixes = J.all('fix', 'PROJ-1')
  eq(fixes.map((f) => [f.stage, f.findings]), [['quality', 7]], 'one fix round, for the seven findings')
  const issues = (fixes[0] && fixes[0].issues) || []
  ok(Array.isArray(issues) && issues.length === 5, `the fix carries five issues, not seven (${issues.length})`)
  ok(issues.every((i) => typeof i === 'string' && i.length <= 160), `each issue at most 160 characters (${issues.map((i) => i.length).join(', ')})`)
  eq(issues[0], first, 'a short issue is kept whole')
  ok(issues[1] && issues[1].length === 160 && issues[1].endsWith('…') && issues[1].startsWith('finding 2: the handler swallows'), 'a long one is clipped to 160, its start kept: emit\'s 300-character clip left it alone')

  const s = J.last('settle', 'PROJ-1')
  ok(s && s.status === 'QUALITY_FAILED', `the task settled QUALITY_FAILED (${s && s.status})`)
  ok(s && typeof s.reason === 'string' && s.reason.startsWith(`src/PROJ1.ts:12 — ${first}; src/PROJ1.ts:20 — finding 2:`), `its reason is the gate's failure: the gating findings, where each is (${s && s.reason})`)
  ok(s && typeof s.reason === 'string' && s.reason.length <= 300, `the reason fits emit's clip, so it reads as built (${s && s.reason && s.reason.length})`)
}

// ── 3 · landed tasks ──
{
  const J = journal()
  const withConcerns = { ...impl('bbbbbbb', 'aaaaaaa'), status: 'DONE_WITH_CONCERNS', concerns: 'the cache is cold on the first call' }
  const { result } = await run('J3 · landed tasks: no reason, even one that landed with concerns', [T('PROJ-1'), T('PROJ-2', { dependsOn: ['PROJ-1'] })],
    respond(J, { 'impl:PROJ-2': withConcerns }), { args: ARGS('jc-3') })
  eq(result.done.map((d) => d.id), ['PROJ-1', 'PROJ-2'], 'both landed')
  const settles = ['PROJ-1', 'PROJ-2'].map((id) => J.last('settle', id))
  eq(settles.map((s) => s && s.status), ['DONE', 'DONE_WITH_CONCERNS'], 'settled DONE and DONE_WITH_CONCERNS')
  ok(settles.every((s) => s && !('reason' in s)), 'neither settle has a reason')
}

// ── 4 · a precheck that keeps failing, and an agent that returns nothing ──
{
  const J = journal()
  const problem = { check: 'stub', file: 'src/PROJ1.ts', line: 3, issue: 'the handler returns a hard-coded list' }
  await run('J4 · a precheck that fails after its fix: the settle carries the precheck\'s problems', [T('PROJ-1')],
    respond(J, { 'fix:PROJ-1:precheck#1': impl('bbbbbbb', 'aaaaaaa', 'fixed') }, (label) => (/^precheck:PROJ-1\b/.test(label) ? { verdict: 'FAIL', problems: [problem], summary: 'a stub' } : undefined)),
    { args: ARGS('jc-4', { precheck: true }) })
  eq(J.all('fix', 'PROJ-1').map((f) => [f.stage, f.issues]), [['precheck', [problem.issue]]], 'the precheck\'s fix carries its problem as its issue')
  const s = J.last('settle', 'PROJ-1')
  eq(s && [s.status, s.reason], ['PRECHECK_FAILED', `src/PROJ1.ts:3 — ${problem.issue}`], 'PRECHECK_FAILED, with the problem and where it is')
}
{
  const J = journal()
  await run('J4b · an implementer that returns nothing: the settle says the agent returned nothing', [T('PROJ-1')],
    respond(J, { 'impl:PROJ-1': null }), { args: ARGS('jc-4b') })
  const s = J.last('settle', 'PROJ-1')
  ok(s && s.status === 'DIED' && /^the agent returned nothing/.test(s.reason || ''), `DIED, with the harness error (${s && s.reason})`)
}

// ── 5 · the other settle site: reviewers that never answered ──
{
  const J = journal()
  await run('J5 · reviewers that never answer: the settle carries the harness failure', [T('PROJ-1')],
    respond(J, {}, (label, p, o) => (/^(Spec|Quality) review$/.test(o.phase || '') && !/^guard:/.test(label) ? null : undefined)), { args: ARGS('jc-5') })
  const s = J.last('settle', 'PROJ-1')
  ok(s && s.status === 'REVIEWERS_UNAVAILABLE' && /lens\(es\) .+ returned nothing, 2 time\(s\)$/.test(s.reason || ''), `REVIEWERS_UNAVAILABLE, with which lens never answered (${s && s.reason})`)
}

// ── 6 · the repository's terminal slot (0.75.0): a failed gate or sweep says why ──
const GATED = [{ ...API, gate: { kind: 'command', run: 'make e2e' } }]
const lastOf = (J, type) => J.events().filter((e) => e.type === type).pop() || null
{
  const J = journal()
  const said = '2 tests fail: orders.test.ts › scopes the query by owner'
  await run('J6 · a gate command that fails: the gate event carries the step and what the gate said', [T('PROJ-1')],
    respond(J, { 'gate:api': { status: 'BLOCKED', summary: said, failedStep: 'gate' } }), { args: ARGS('jc-6', { repos: GATED }) })
  const g = lastOf(J, 'gate')
  eq(g && [g.repo, g.status, g.reason], ['api', 'GATE_FAILED', `the gate step failed: ${said}`], 'GATE_FAILED, with the failing step and the gate\'s own words')
  const t = lastOf(J, 'terminal')
  ok(t && t.verdict === 'PASS' && !('reason' in t), 'the sweep before it passed: its terminal event has no reason')
}
{
  const J = journal()
  await run('J6b · a gate that returns nothing: the gate event says so', [T('PROJ-1')],
    respond(J, { 'gate:api': null }), { args: ARGS('jc-6b', { repos: GATED }) })
  const g = lastOf(J, 'gate')
  ok(g && g.status === 'GATE_FAILED' && /^no gate result: /.test(g.reason || ''), `GATE_FAILED, with no result to quote (${g && g.reason})`)
}
{
  const J = journal()
  const said = 'the remote refused the push: a protected branch'
  await run('J6c · a push that fails: the slot ends SHIP_FAILED, its gate event carries the reason the slot reports', [T('PROJ-1')],
    respond(J, { 'gate:api': { status: 'BLOCKED', summary: said, failedStep: 'push' } }), { args: ARGS('jc-6c', { repos: GATED }) })
  const g = lastOf(J, 'gate')
  eq(g && [g.status, g.reason], ['SHIP_FAILED', `the push step failed: ${said}`], 'SHIP_FAILED, with the step and the gate\'s words')
}
{
  const J = journal()
  const issue = 'the export reads every row into memory before it writes one'
  await run('J7 · a terminal sweep that fails: the terminal event carries its gating findings', [T('PROJ-1')],
    respond(J, {}, (label) => (/^reliability-sre:api:final\b/.test(label) ? { verdict: 'FAIL', findings: [{ severity: 'blocker', file: 'src/export.ts', line: 40, issue }], summary: 'one blocker' } : undefined)),
    { args: ARGS('jc-7', { maxFixAttempts: 0 }) })
  const t = lastOf(J, 'terminal')
  eq(t && [t.repo, t.verdict, t.reason], ['api', 'FAIL', `src/export.ts:40 — ${issue}`], 'FAIL, with the finding and where it is')
  ok(!lastOf(J, 'gate'), 'no gate ran after a failed sweep')
}
{
  const J = journal()
  await run('J7b · terminal reviewers that never answer: the terminal event carries the harness failure', [T('PROJ-1')],
    respond(J, {}, (label, p, o) => (o.phase === 'Terminal review' ? null : undefined)), { args: ARGS('jc-7b') })
  const t = lastOf(J, 'terminal')
  ok(t && t.verdict === 'UNAVAILABLE' && /returned nothing/.test(t.reason || ''), `UNAVAILABLE, with which lens never answered (${t && t.reason})`)
}
{
  const J = journal()
  await run('J8 · a green slot: neither its terminal nor its gate event has a reason', [T('PROJ-1')], respond(J), { args: ARGS('jc-8', { repos: GATED }) })
  const t = lastOf(J, 'terminal'), g = lastOf(J, 'gate')
  ok(t && t.verdict === 'PASS' && !('reason' in t) && g && g.status === 'DONE' && !('reason' in g), `PASS and DONE, no reason on either (${JSON.stringify([t, g].map((e) => e && (e.verdict || e.status)))})`)
}

{
  // The slot's own code throws (here: reading the gate's result): the slot dies, and its DIED
  // terminal event and its GATE_FAILED settle both say what was thrown.
  const J = journal()
  const thrown = { status: 'DONE', summary: 'ok', get failedStep() { throw new Error('the gate result could not be read') } }
  await run('J9 · a terminal slot that throws: its DIED event and its settle carry the error', [T('PROJ-1')],
    respond(J, { 'gate:api': thrown }), { args: ARGS('jc-9', { repos: GATED }) })
  const t = J.events().filter((e) => e.type === 'terminal' && e.verdict === 'DIED').pop()
  ok(t && t.repo === 'api' && /^the terminal slot failed: the gate result could not be read$/.test(t.reason || ''), `DIED, with what the slot threw (${t && t.reason})`)
  const g = lastOf(J, 'gate')
  ok(g && g.status === 'GATE_FAILED' && /the gate result could not be read/.test(g.reason || ''), `GATE_FAILED, with the same cause (${g && g.reason})`)
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
if (FAIL) process.exit(1)
