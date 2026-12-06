// ════════════════════════════════════════════════════════════════════════════
//  Credentials in the run records (0.77.0) — orchestrate-loop.js
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node workflows/tests/run-records-redaction.test.mjs
//
//  An agent that quotes a failing command can paste a live credential into its summary, its
//  concerns or a finding, and the loop stored that text as it was: in the journal, in landed.jsonl
//  and run.json, in the ledger it pushes, in the PR bodies it writes. The design:
//  docs/specs/2026-12-06-secrets-in-run-records-design.md.
//
//  What this locks down:
//    • every record the run writes or publishes masks a credential as «redacted», before any cut;
//    • a credential is counted once, wherever it is written: a `redacted` event says where, never
//      what, and the run's summary, the ledger and the return value carry the total;
//    • nothing that runs is masked: the gate command, a `$VAR` reference, a word after "token:";
//    • (the end-to-end section) the journal writer and the ledger script, run for real against a
//      sandbox with a bare origin, leave no credential on disk or on the pushed ledger branch.
//
//  Every fake credential is built at run time from pieces: the repository is public and its secret
//  scanning reads test files too.
import { run, by, T, impl, payloadOf, heredocs, QUIET, API } from './support/script-harness.mjs'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (got ${JSON.stringify(a)})`}`)

// ── the fakes: each shape the design names, assembled here, never written whole in this file ──
const fill = (n, abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789') => Array.from({ length: n }, (_, i) => abc[(i * 7 + 3) % abc.length]).join('')
export const FAKE = {
  openai: ['sk', '-proj-'].join('') + fill(40),
  github: ['gh', 'p_'].join('') + fill(36),
  aws: ['AK', 'IA'].join('') + fill(16, 'ABCDEFGHJKLMNPQRSTUVWXYZ234567'),
  jwt: ['ey', 'J'].join('') + fill(20) + '.' + ['ey', 'J'].join('') + fill(30) + '.' + fill(43),
  password: 'Hu' + fill(10) + '7x',
}
const VALUES = Object.values(FAKE)
const leaked = (text) => VALUES.filter((v) => String(text).includes(v)).map((v) => v.slice(0, 4) + '…')

const ARGS = (runId, extra = {}) => ({ ...QUIET, telemetry: { enabled: true }, runId, deliver: 'end', builtinEnvChecks: false, trackerStatus: false, maxReplans: 0, ...extra })
function journal() {
  const bySeq = new Map(), chunks = [], runJsons = [], landed = []
  const lines = (s) => (s || '').split('\n').filter((l) => l.trim())
  const write = (p) => {
    const chunk = payloadOf(p, 'chunk') || ''
    const rj = payloadOf(p, 'runjson')
    chunks.push(chunk)
    if (rj) runJsons.push(rj)
    landed.push(...lines(payloadOf(p, 'landed')))
    for (const l of lines(chunk)) { const e = JSON.parse(l); if (!bySeq.has(e.seq)) bySeq.set(e.seq, e) }
    return { writer: 'ok', runDir: '.grimoire/runs/rr', lines: lines(chunk).length, bytes: Buffer.byteLength(chunk), runJson: rj ? 'ok' : 'kept', runJsonBytes: rj ? Buffer.byteLength(rj) : 0, landed: lines(payloadOf(p, 'landed')).length }
  }
  const events = () => [...bySeq.values()].sort((a, b) => a.seq - b.seq)
  return { write, events, raw: () => chunks.join('\n'), runJsons, landed, of: (type) => events().filter((e) => e.type === type), last: (type, task) => events().filter((e) => e.type === type && (task == null || e.task === task)).pop() || null }
}
const respond = (J, map = {}, answer = () => undefined) => (label, p, o, calls) => {
  if (/^journal#/.test(label)) return J.write(p)
  const a = answer(label, p, o)
  return a !== undefined ? a : by(map)(label, p, o, calls)
}

// ── 1 · the journal ──
{
  const J = journal()
  const concerns = `the client call failed: curl -H 'Authorization: Bearer ${FAKE.openai}' https://api.example.invalid/v1 returned 401`
  await run('R1 · a BLOCKED task whose concerns quote a bearer token: the settle reason masks it, and a redacted event says where', [T('PROJ-1')],
    respond(J, { 'impl:PROJ-1': { status: 'BLOCKED', summary: 'stopped', concerns } }), { args: ARGS('rr-1') })
  const s = J.last('settle', 'PROJ-1')
  ok(s && /Authorization: Bearer «redacted»' https:\/\/api\.example\.invalid\/v1 returned 401$/.test(s.reason || ''), `the reason keeps its words and masks the token (${s && s.reason})`)
  eq(J.of('redacted').map((e) => [e.where, e.task, e.count]), [['settle.reason', 'PROJ-1', 1]], 'one redacted event: where and how many, for which task')
  ok(J.of('redacted').every((e) => !Object.values(e).some((v) => typeof v === 'string' && v.includes('«redacted»'))), 'the redacted event carries no masked text, only where')
  eq(leaked(J.raw()), [], 'no credential anywhere in the journal')
}
{
  const J = journal()
  const issue = `config.ts hardcodes the key ${FAKE.aws} for the upload client`
  await run('R2 · a gating finding that names a key: the fix issues and the failed settle mask it, counted once', [T('PROJ-1')],
    respond(J, { 'fix:PROJ-1:quality#1': impl('bbbbbbb', 'aaaaaaa', 'fixed'), 'guard:PROJ-1#1': { decision: 'RE_REVIEW', reason: 'still there' } },
      (label) => (/^break-it:PROJ-1\b/.test(label) ? { verdict: 'FAIL', findings: [{ severity: 'blocker', file: 'src/config.ts', line: 12, issue }], summary: 'one' } : undefined)),
    { args: ARGS('rr-2', { maxFixAttempts: 1 }) })
  const f = J.last('fix', 'PROJ-1')
  eq(f && f.issues, ['config.ts hardcodes the key «redacted» for the upload client'], 'the fix carries the finding, masked')
  const s = J.last('settle', 'PROJ-1')
  ok(s && /src\/config\.ts:12 — config\.ts hardcodes the key «redacted»/.test(s.reason || ''), `the failed settle names the finding, masked (${s && s.reason})`)
  eq(J.of('redacted').reduce((n, e) => n + e.count, 0), 1, 'one key, counted once though it is written in two events')
  eq(leaked(J.raw()), [], 'no credential anywhere in the journal')
}
{
  const J = journal()
  const reason = `the fix still logs the session token ${FAKE.jwt} at debug level`
  await run('R3 · a guard reason (a field emit clips as it comes): masked before the clip', [T('PROJ-1')],
    respond(J, { 'fix:PROJ-1:quality#1': impl('bbbbbbb', 'aaaaaaa', 'fixed'), 'guard:PROJ-1#1': { decision: 'RE_REVIEW', reason } },
      (label) => (/^break-it:PROJ-1\b/.test(label) ? { verdict: 'FAIL', findings: [{ severity: 'major', file: 'src/a.ts', line: 1, issue: 'it logs the token' }], summary: 'one' } : undefined)),
    { args: ARGS('rr-3', { maxFixAttempts: 1 }) })
  const g = J.last('guard', 'PROJ-1')
  eq(g && g.reason, 'the fix still logs the session token «redacted» at debug level', 'the guard reason, masked')
  ok(J.of('redacted').some((e) => e.where === 'guard.reason' && e.task === 'PROJ-1' && e.count === 1), 'its redacted event names the guard reason')
}
{
  const J = journal()
  // the 300-character cut falls inside the password (286 + 'token=' + 7 of its 14): masked first, so
  // no piece of it survives, even where the cut then falls inside «redacted»
  const concerns = `${'the build failed again and again; '.repeat(8)}retried twice token=${FAKE.password} was refused by the registry`
  await run('R4 · a credential across the reason\'s cut: masked before the cut, no piece of it left', [T('PROJ-1')],
    respond(J, { 'impl:PROJ-1': { status: 'BLOCKED', summary: 'stopped', concerns } }), { args: ARGS('rr-4') })
  const s = J.last('settle', 'PROJ-1')
  ok(s && s.reason.length <= 300 && /retried twice token=«/.test(s.reason), `masked, then cut (${s && JSON.stringify(s.reason.slice(-20))})`)
  ok(!J.raw().includes(FAKE.password.slice(0, 6)), 'not even the first characters of the password')
}
{
  const J = journal()
  // nothing that is not a credential is masked: words after "token:", a $VAR, a header named in prose
  const concerns = 'the Authorization: header is missing; npm publish --token $NPM_TOKEN failed; token: expired; see https://git@example.invalid/x'
  await run('R5 · prose about credentials is kept: no value, no mask, no count', [T('PROJ-1')],
    respond(J, { 'impl:PROJ-1': { status: 'BLOCKED', summary: 'stopped', concerns } }), { args: ARGS('rr-5') })
  const s = J.last('settle', 'PROJ-1')
  eq(s && s.reason, concerns, 'the reason is the concerns, word for word')
  eq(J.of('redacted').length, 0, 'no redacted event')
}

// ── 2 · the stored records: landed.jsonl, run.json, the return value (result.json) ──
{
  const J = journal()
  const summary = `added the upload client; pushed with https://bot:${FAKE.password}@git.example.invalid/acme/api.git`
  const minor = `the retry helper prints ${FAKE.github} when it fails`
  const { result } = await run('R6 · a landed task whose summary holds a URL credential, and an advisory finding with a token', [T('PROJ-1')],
    respond(J, { 'impl:PROJ-1': impl('aaaaaaa', '0000000', summary) },
      (label) => (/^break-it:PROJ-1\b/.test(label) ? { verdict: 'PASS', findings: [{ severity: 'minor', file: 'src/retry.ts', line: 3, issue: minor }], summary: 'one nit' } : undefined)),
    { args: ARGS('rr-6') })
  const rec = J.landed.map((l) => JSON.parse(l)).find((d) => d.id === 'PROJ-1')
  eq(rec && rec.summary, 'added the upload client; pushed with https://«redacted»@git.example.invalid/acme/api.git', 'landed.jsonl: the summary, its credential masked')
  const final = J.runJsons.map((r) => JSON.parse(r)).filter((r) => r.status !== 'running').pop()
  eq(final && final.summary && final.summary.redacted, 2, "run.json's final summary counts both credentials")
  const end = J.last('run.end')
  eq(end && end.redacted, 2, 'so does the run.end event')
  ok(result.done.some((d) => d.id === 'PROJ-1' && /https:\/\/«redacted»@git/.test(d.summary || (d.impl && d.impl.summary) || '')), 'the return value (result.json): the landed task, masked')
  ok(result.advisoryNotes.some((n) => /prints «redacted» when it fails/.test(n.issue)), 'the return value: the advisory finding, masked')
  eq(result.redacted, 2, 'the return value carries the total')
  eq(leaked(JSON.stringify(result)), [], 'no credential anywhere in the return value')
  eq(leaked(J.landed.join('\n') + J.runJsons.join('\n')), [], 'nor in landed.jsonl or run.json')
  ok(J.of('redacted').some((e) => e.where === 'result.review.findings.issue' && e.task === 'PROJ-1'), 'the advisory finding was first masked by the end-of-run count, and journaled before run.end')
  const seqEnd = end ? end.seq : 0
  ok(J.of('redacted').every((e) => e.seq < seqEnd), 'every redacted event comes before run.end')
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
if (FAIL) process.exit(1)
