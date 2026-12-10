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
import { run, by, T, impl, payloadOf, heredocs, QUIET, API, sandbox, scriptOf, realRepo, receipt, readFileSync, join, spawnSync, body as ENGINE } from './support/script-harness.mjs'
import { readdirSync } from 'node:fs'
import { loadRuns, runOutcome } from '../../scripts/render-logs.mjs'
import { readRuns } from '../../scripts/manager.mjs'
const REPO = new URL('../..', import.meta.url).pathname.replace(/\/$/, '')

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
  const concerns = 'the Authorization: header is missing; npm publish --token $NPM_TOKEN failed; token: expired; see https://git@example.invalid/x; on grimoire/pk_migrate-users-table-2 the cookie: sessions expire after 30 days'
  await run('R5 · prose about credentials is kept, and a branch named like a token: no value, no mask, no count', [T('PROJ-1')],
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
  // every finding is fixed (0.100.0): the minor first meets the masking when the fix round records the
  // findings it was bought for; its fix died here, so it is left for a person as an advisory note
  ok(J.of('redacted').some((e) => e.where === 'gating.issue' && e.task === 'PROJ-1'), 'the minor was first masked when its fix round recorded it, and journaled before run.end')
  const seqEnd = end ? end.seq : 0
  ok(J.of('redacted').every((e) => e.seq < seqEnd), 'every redacted event comes before run.end')
}

// ── 3 · what leaves the machine: the ledger, the draft PR's body, the halt comment, the gate's data ──
{
  const J = journal()
  const summary = `built the header; pushed with https://bot:${FAKE.password}@git.example.invalid/acme/api.git`
  const reason = `the API contract is undecided: the staging call with ${FAKE.jwt} returned 403`
  const lesson = `the deploy script needs AWS_KEY=${FAKE.aws} exported first`
  const prior = `an earlier run pushed with token=${FAKE.github} in its remote URL`
  const { result, prompt, calls } = await run('R7 · a halt: its body, its comment and the ledger mask the summary, the reason, a lesson and an old ledger\'s learning',
    [T('#4'), T('#5', { dependsOn: ['#4'] })],
    respond(J, { 'impl:#4': impl('aaaaaaa', '0000000', summary), 'impl:#5': { status: 'BLOCKED', summary: 'stuck', concerns: 'cannot proceed' }, 'replan#1': { decision: 'HALT', reason, learnings: [lesson] } }),
    { args: { ...QUIET, telemetry: { enabled: true }, runId: 'rr-7', builtinEnvChecks: false, trackerStatus: false }, context: { priorLearnings: [{ text: prior, repos: ['api'] }] } })
  const [hb, hc] = heredocs(prompt('ship:api#halt'))
  ok(hb && hb.includes('⏸ **Halted:** the API contract is undecided: the staging call with «redacted» returned 403'), "the draft PR's body: the halt reason, masked")
  ok(hb && hb.includes('pushed with https://«redacted»@git.example.invalid/acme/api.git'), "the draft PR's body: the landed summary, masked")
  ok(hc && hc.includes('**Why:** the API contract is undecided: the staging call with «redacted» returned 403'), 'the halt comment: the reason, masked')
  const last = String(hb).trimEnd().split('\n').pop()
  ok(last.startsWith('<!-- grimoire:state v1 ') && last.endsWith(' -->'), 'the body still ends with its state marker, never masked (the resume reads it)')
  eq(leaked(hb + hc), [], 'no credential in the body or the comment')
  const ledger = heredocs(prompt('ledger')).map((h) => { try { return JSON.parse(h) } catch { return null } }).find((x) => x && x.projectSlug)
  ok(!!ledger, 'the ledger payload decodes')
  ok(ledger && ledger.halt && /staging call with «redacted» returned 403/.test(ledger.halt.reason), 'the ledger: the halt, masked')
  ok(ledger && ledger.learnings.some((l) => /AWS_KEY=«redacted» exported/.test(l.text || l)), 'the ledger: the lesson, masked')
  ok(ledger && ledger.priorLearningsUsed.some((t) => /token=«redacted» in its remote URL/.test(t)), "the ledger: the old ledger's learning it used, masked (D7)")
  eq(ledger && ledger.redacted, result.redacted, 'the ledger carries the run\'s total')
  eq(result.redacted, 4, 'four credentials: the summary\'s, the reason\'s, the lesson\'s, the old learning\'s')
  eq(J.last('run.end') && J.last('run.end').redacted, 4, 'run.end counts the same four')
  eq(leaked(JSON.stringify(ledger)), [], 'no credential anywhere in the ledger')
  const later = calls.filter((c) => /^(hydrate|replan|impl|fix)/.test(c.label)).map((c) => c.prompt).join('\n')
  ok(calls.some((c) => /^hydrate/.test(c.label) && c.prompt.includes('token=«redacted» in its remote URL')), 'the old learning still reaches the hydration, masked')
  ok(!later.includes(FAKE.github), "the old ledger's credential reaches no prompt (D7); this run's own text in a prompt is not a record")
  ok(J.of('redacted').some((e) => e.where === 'learnings.prior'), 'its redacted event names where it came in')
}
{
  const J = journal()
  const summary = `wired the uploader; the smoke test ran with Authorization: Bearer ${FAKE.openai}`
  const gateRun = `REGISTRY_PASSWORD=${FAKE.password} npm test -- --token $NPM_TOKEN`
  const { result, prompt } = await run('R8 · the gate: the landed summary it publishes is masked; the gate command runs exactly as configured',
    [T('PROJ-1')],
    respond(J, { 'impl:PROJ-1': impl('aaaaaaa', '0000000', summary) }),
    { args: { ...QUIET, telemetry: { enabled: true }, runId: 'rr-8', builtinEnvChecks: false, trackerStatus: false, repos: [{ ...API, gate: { run: gateRun } }] } })
  const g = prompt('gate:api')
  ok(g.includes('```bash\n  ' + gateRun + '\n  ```'), 'the gate command, verbatim: what runs is never masked (D2)')
  ok(g.includes('the smoke test ran with Authorization: Bearer «redacted»') && !g.includes(FAKE.openai), "the gate's publish data: the landed summary, masked")
  const [body] = heredocs(prompt('ship:api#1'))
  ok(body && body.includes('the gate `REGISTRY_PASSWORD=«redacted» npm test -- --token $NPM_TOKEN`'), "the draft PR's body names the gate with its password masked, its $VAR kept")
  eq(leaked(body), [], 'no credential in the published body')
  eq(result.redacted, 2, 'two credentials: the summary\'s and the gate command\'s, as published')
}

{
  const J = journal()
  const reason = `the seed script logs in with password=${FAKE.password} and needs the column`
  const kept = { target: 'api:db/books.k1', op: 'add', kept: true, reason, after: { type: 'TEXT', nullable: true } }
  const { prompt } = await run('R9 · a kept unplanned change: the delta entry the ship commits and the PR body mask its reason',
    [T('PROJ-1')],
    respond(J, { 'impl:PROJ-1': { ...impl('aaaaaaa'), modelChanges: [kept] } }),
    { args: { ...QUIET, telemetry: { enabled: true }, runId: 'rr-9', builtinEnvChecks: false, trackerStatus: false }, index: { deltaFound: true } })
  const ship = prompt('ship:api#1')
  const entries = heredocs(ship).map((h) => { try { return JSON.parse(h) } catch { return null } }).find((x) => Array.isArray(x) && x.some((e) => e && e.origin === 'unplanned'))
  eq(entries && entries.map((e) => e.why), ['the seed script logs in with password=«redacted» and needs the column'], 'the delta entry the ship commits: its why, masked')
  const body = heredocs(ship).find((h) => typeof h === 'string' && h.includes('Draft — built unattended')) || ''
  ok(body.includes('kept `api:db/books.k1` (add) — the seed script logs in with password=«redacted» and needs the column'), "the PR body's data model section: the reason, masked")
  eq(leaked(heredocs(ship).join('\n')), [], 'no credential in anything the ship pushes or posts')
}

{
  const J = journal()
  const issue = `config.ts hardcodes the key ${FAKE.aws} for the upload client`
  // the gating log cuts a finding at 300 characters: this key starts at 285, so the cut leaves 15 of
  // its characters, a piece no shape matches unless it is masked first
  const long = `${'the upload client is wired wrong; '.repeat(8)}and it sends ${FAKE.openai} in every request`
  let round = 0
  const { prompt, labels } = await run('R10 · the learning step, which writes a PR: the gating finding it is handed is masked, and counted only once',
    [T('PROJ-1')],
    respond(J, { 'fix:PROJ-1:quality#1': impl('bbbbbbb', 'aaaaaaa', 'fixed'), 'guard:PROJ-1#1': { decision: 'RE_REVIEW', reason: 'check it' } },
      (label) => (/^break-it:PROJ-1\b/.test(label) ? (round++ === 0 ? { verdict: 'FAIL', findings: [{ severity: 'blocker', file: 'src/config.ts', line: 12, issue }, { severity: 'major', file: 'src/upload.ts', line: 40, issue: long }], summary: 'two' } : { verdict: 'PASS', findings: [], summary: 'fixed' }) : undefined)),
    { args: { ...QUIET, telemetry: { enabled: true }, runId: 'rr-10', builtinEnvChecks: false, trackerStatus: false, crystallize: 'always' } })
  const learn = prompt('crystallize')
  ok(labels.includes('crystallize') && learn.includes('config.ts hardcodes the key «redacted» for the upload client'), 'its digest lists the finding a fix was bought for, masked')
  eq(leaked(learn), [], 'no credential in what it is handed')
  ok(long.indexOf(FAKE.openai) === 285 && !learn.includes(FAKE.openai.slice(0, 12)) && learn.includes('and it sends «redacted»'), 'a key across the cut: masked first, no piece of it handed on (D6)')
  eq([J.of('redacted').reduce((n, e) => n + e.count, 0), J.of('redacted').filter((e) => /^crystallize/.test(e.where)).length], [2, 0], 'two keys, each counted once, before: nothing new is counted there')
  eq(J.last('run.end') && J.last('run.end').redacted, 2, 'and run.end says two')
}

{
  // The learning step's prompt handed back in the return value ('after', the default) is an
  // instruction with a worktree command (review finding 3). A workspace path a shape would match:
  // the command keeps it, as built.
  const J = journal()
  const root = '/tmp/ws/token=abcd12345/grimoire'
  let round = 0
  const { result } = await run('R11 · the learning step\'s prompt in the return value: the command in it runs as built (D2)',
    [T('PROJ-1')],
    respond(J, { 'fix:PROJ-1:quality#1': impl('bbbbbbb', 'aaaaaaa', 'fixed'), 'guard:PROJ-1#1': { decision: 'RE_REVIEW', reason: 'check it' } },
      (label) => (/^break-it:PROJ-1\b/.test(label) ? (round++ === 0 ? { verdict: 'FAIL', findings: [{ severity: 'major', file: 'src/a.ts', line: 1, issue: 'the retry never stops' }], summary: 'one' } : { verdict: 'PASS', findings: [], summary: 'fixed' }) : undefined)),
    { args: { ...QUIET, telemetry: { enabled: true }, runId: 'rr-11', root, crystallizeIsolation: false, builtinEnvChecks: false, trackerStatus: false } })
  const next = result.harness && result.harness.next
  ok(!!next && next.prompt.includes(`git -C ${root} worktree add ${root}/.worktrees/crystallize-`), `the worktree command keeps the workspace path, unmasked${next ? '' : ' (no next step handed back)'}`)
}
{
  // A resumed run counts a credential once across its sessions (review finding 4): run.json's
  // checkpoint keeps a short key per masked value, never the value.
  const JA = journal()
  const concerns = `the client call failed: curl -H 'Authorization: Bearer ${FAKE.openai}' https://api.example.invalid/v1 returned 401`
  await run('R12 · session 1 masks a bearer token', [T('PROJ-1')],
    respond(JA, { 'impl:PROJ-1': { status: 'BLOCKED', summary: 'stuck', concerns } }), { args: ARGS('rr-12') })
  const cp = (JA.runJsons.map((r) => JSON.parse(r)).filter((r) => r.status !== 'running').pop() || {}).checkpoint || {}
  ok(cp.redacted && cp.redacted.total === 1 && cp.redacted.seen.length === 1 && /^[0-9a-f]{8}:\d+$/.test(cp.redacted.seen[0]), `the checkpoint keeps the total and a key per value (${JSON.stringify(cp.redacted)})`)
  eq(leaked(JSON.stringify(cp)), [], 'never the value')
  const JB = journal()
  await run('R12 · session 2 resumes: the same token again, and a new key', [T('PROJ-1')],
    respond(JB, { 'impl:PROJ-1': { status: 'BLOCKED', summary: 'stuck', concerns: `${concerns}; the upload used ${FAKE.aws}` } }), { args: ARGS('rr-12', { resumeState: cp }) })
  eq(JB.of('redacted').map((e) => [e.where, e.count]), [['settle.reason', 1]], 'session 2 counts only the new key: the token was counted in session 1')
  eq(JB.last('run.end') && JB.last('run.end').redacted, 2, "run.end carries the run's total across both sessions")
  const both = [...JA.of('redacted'), ...JB.of('redacted')].reduce((n, e) => n + e.count, 0)
  eq(both, 2, "the two sessions' redacted events sum to the same total, as the logs page reads them")
}
{
  // A cookie header holds name=value pairs (review finding 5): those are masked, to the end of the line.
  const J = journal()
  const cookie = `session=${'q'.repeat(4)}${['7', 'Lw'].join('')}${'z9'.repeat(10)}; theme=dark`
  await run('R13 · a cookie header in the concerns: masked', [T('PROJ-1')],
    respond(J, { 'impl:PROJ-1': { status: 'BLOCKED', summary: 'stuck', concerns: `the request sent Cookie: ${cookie}` } }), { args: ARGS('rr-13') })
  const s = J.last('settle', 'PROJ-1')
  eq(s && s.reason, 'the request sent Cookie: «redacted»', 'its pairs masked')
}
{
  // An event field that holds an object (review finding 6): none does today, so one is injected.
  const J = journal()
  const at = "for (const c of claimedElsewhere) emit('claim', { task: c.id, action: 'skip', by: c.by })"
  const source = ENGINE.replace(at, `emit('probe', { task: 'PROJ-1', detail: { note: 'the deploy used ${FAKE.github}', tries: 2, steps: [{ said: 'retried with ${FAKE.aws}' }] } })\n${at}`)
  ok(source !== ENGINE, 'the probe is injected after run.start')
  await run('R14 · an event field that holds an object: every string in it masked', [T('PROJ-1')], respond(J), { args: ARGS('rr-14'), source })
  const p = J.last('probe')
  eq(p && p.detail, { note: 'the deploy used «redacted»', tries: 2, steps: [{ said: 'retried with «redacted»' }] }, 'its strings masked, its shape and numbers kept')
  eq(J.of('redacted').map((e) => e.where).sort(), ['probe.detail.note', 'probe.detail.steps.said'], 'each counted where it sat')
}

// ── 4 · end to end: the journal writer, the ship scripts and the ledger script, run for real ──
// A sandbox with a bare origin and a fake gh. A credential in each free-text place an agent fills: a
// landed summary, an advisory finding, BLOCKED concerns, a halt reason, a lesson. The scripts write
// the run folder to disk, push the run branch and the ledger branch, open the PR and post the halt
// comment. Then every byte they left is searched for every fake, and the records are read back.
{
  const X = sandbox()
  try {
    const TEL = join(X.T0, 'tel')
    const c1 = X.commit('c1')
    const outs = {}
    const shipReal = (tag) => (p) => { outs[tag] = X.exec('bash', scriptOf(p)).out; return receipt(outs[tag]) }
    const num = (out, re) => Number((re.exec(out) || [])[1] || 0)
    const writer = (out) => ({ writer: /^WRITER missing/m.test(out) ? 'missing' : 'ok', runDir: (/^RUNDIR (.+)$/m.exec(out) || [])[1] || '', lines: num(out, /^LINES (\d+)$/m), bytes: num(out, /^BYTES (\d+)$/m),
      runJson: (/^RUNJSON (ok|kept|bad)\b/m.exec(out) || [])[1], runJsonBytes: num(out, /^RUNJSON_BYTES (\d+)$/m), landed: num(out, /^LANDED ok (\d+)$/m) })
    const summary = `added the upload client; pushed with https://bot:${FAKE.password}@git.example.invalid/acme/api.git`
    const minor = `the retry helper prints ${FAKE.github} when it fails`
    const concerns = `the client call failed: curl -H 'Authorization: Bearer ${FAKE.openai}' https://api.example.invalid/v1 returned 401`
    const reason = `the API contract is undecided: the staging call with ${FAKE.jwt} returned 403`
    const lesson = `the deploy script needs AWS_KEY=${FAKE.aws} exported first`
    const answers = by({ 'impl:PROJ-1': impl(c1.slice(0, 7), '0000000', summary), 'impl:PROJ-2': { status: 'BLOCKED', summary: 'stuck', concerns },
      'replan#1': { decision: 'HALT', reason, learnings: [lesson] }, 'ship:api#1': shipReal(1), 'ship:api#halt': shipReal('halt') })
    const { result, calls } = await run('E2E · the real scripts against a sandbox: nothing they leave on disk, on the remote or on the PR holds a credential', [T('PROJ-1'), T('PROJ-2', { dependsOn: ['PROJ-1'] })],
      (label, p, o, cs) => {
        if (/^journal#/.test(label)) return writer(X.exec('bash', scriptOf(p)).out)
        if (/^break-it:PROJ-1\b/.test(label)) return { verdict: 'PASS', findings: [{ severity: 'minor', file: 'src/retry.ts', line: 3, issue: minor }], summary: 'one nit' }
        return answers(label, p, o, cs)
      },
      { args: { ...QUIET, telemetry: { enabled: true, dir: TEL }, runId: 'rr-e2e', root: X.W, repos: realRepo(X.W), builtinEnvChecks: false, trackerStatus: false } })
    ok(result.halt && /«redacted» returned 403/.test(result.halt.reason), 'the run halted, its reason masked in the return value')
    eq(result.redacted, 5, 'five credentials, each counted once: the summary\'s, the finding\'s, the concerns\', the reason\'s, the lesson\'s')

    // the ledger script, as the scribe runs it: from the workspace root, onto its own branch, pushed
    const lp = (calls.find((c) => c.label === 'ledger') || {}).prompt || ''
    const lo = X.exec('bash', scriptOf(lp), {}, { cwd: X.W }).out
    const [, file, branch] = /^LEDGER (\S+) (\S+)$/m.exec(lo) || []
    ok(!!file && /^harness\/run-\d{4}-\d{2}-\d{2}-/.test(branch || ''), `the ledger script pushed its branch (${lo.trim().split('\n').pop()})`)
    const ledger = file ? JSON.parse(X.sh(`git --git-dir=origin.git show ${branch}:${file}`) || 'null') : null
    ok(!!ledger && ledger.redacted === 5 && /staging call with «redacted» returned 403/.test(ledger.halt && ledger.halt.reason), "the ledger on the remote: the run's total, the halt masked")

    // everything the run left: the run folder on disk, every branch on the remote, the PR
    const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)]))
    const disk = files(TEL).map((f) => readFileSync(f, 'utf8')).join('\n')
    ok(files(TEL).some((f) => f.endsWith('run.json')) && files(TEL).some((f) => f.endsWith('landed.jsonl')) && disk.includes('«redacted»'), 'the run folder is on disk: run.json, landed.jsonl, the events, masked')
    eq(leaked(disk), [], 'no credential in the run folder')
    const remote = X.sh('git --git-dir=origin.git log --all -p --format=%B')
    ok(remote.includes(c1) || X.origin() === c1, 'the run branch was pushed')
    eq(leaked(remote), [], 'no credential on any branch of the remote, its commits or its files')
    const body = X.pr.body(), comments = X.pr.comments()
    ok(body.includes('https://«redacted»@git.example.invalid') && comments.some((c) => c.includes('**Why:** the API contract is undecided: the staging call with «redacted» returned 403')), 'the PR: the body and the halt comment, masked')
    eq(leaked(body + comments.join('\n')), [], 'no credential in the PR body or its comments')
    eq(leaked(JSON.stringify(result)), [], 'nor in the return value, which the skill saves as result.json')
    const learn = calls.find((c) => c.label === 'crystallize')
    ok(!learn || leaked(learn.prompt).length === 0, `the learning step, which writes a PR, is handed no credential${learn ? '' : ' (not dispatched)'}`)

    // read back by the readers: the logs page and the manager
    const [loaded] = loadRuns(TEL)
    const out = loaded && runOutcome(loaded)
    ok(!!out && out.redacted.count === 5 && out.redacted.where.includes('settle reason of PROJ-2'), `the logs page reads the count and where (${out && JSON.stringify(out.redacted)})`)
    const text = spawnSync(process.execPath, [join(REPO, 'scripts/render-logs.mjs'), 'summary', '--dir', TEL], { cwd: X.T0, encoding: 'utf8' }).stdout
    ok(/credentials masked 5 in 1 run/.test(text), 'its summary says it')
    const item = readRuns(TEL, { sourceId: 'runs' }).items.find((i) => i.id === 'rr-e2e')
    ok(!!item && /^5 credentials masked: /.test(item.masked || ''), `the manager's run item carries the line (${item && item.masked})`)
  } finally {
    X.done()
  }
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
if (FAIL) process.exit(1)
