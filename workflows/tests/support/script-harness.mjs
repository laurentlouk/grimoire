// Shared by run-durability-final.test.mjs: drives the engine with stubbed agents (like every
// workflows/tests file) and runs the ship, seal and gate scripts it generates for real against a
// temp git sandbox with a fake gh that tracks isDraft, body, comments and its op log. Its lock helpers
// (SCRIPTS, lockArgs, lockShim, lockPrefix) serve the other loop tests too: they point the scripts at
// this checkout's ship-lock.sh or, under GRIMOIRE_TEST_SHIP_LOCK=inline, at the lock's fallback.
import { childWorkflow } from './child-workflow.mjs'
import { readFileSync, mkdtempSync, rmSync, writeFileSync, mkdirSync, chmodSync, existsSync } from 'node:fs'
import { spawnSync, spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
export { spawn, spawnSync, existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync, rmSync, join }
const DIR = new URL('../..', import.meta.url).pathname.replace(/\/$/, '')
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
export const body = readFileSync(`${DIR}/orchestrate-loop.js`, 'utf8').replace(/^export const meta/m, 'const meta')
export const tick = (ms) => new Promise((r) => setTimeout(r, ms))
export const later = (v, ms = 15) => tick(ms).then(() => v)
export const unb64 = (s) => Buffer.from(String(s).replace(/\s+/g, ''), 'base64').toString('utf8')
export const heredocs = (prompt) => [...prompt.matchAll(/<<'GRIMOIRE_EOF'\n([\s\S]*?)\nGRIMOIRE_EOF/g)].map((m) => unb64(m[1]))
// a journal flush's payload by its target (chunk, runjson, landed), decoded; null when the flush does
// not carry it (run.json rides a flush only when the run's state moved)
export const payloadOf = (prompt, name) => { const m = new RegExp(`\\.${name}\\.\\$\\$\\.b64" <<'GRIMOIRE_EOF'\\n([\\s\\S]*?)\\nGRIMOIRE_EOF`).exec(prompt); return m ? unb64(m[1]) : null }
export const API = { name: 'api', path: 'repositories/api', agent: 'backend-engineer', tags: ['backend'], gate: null }
export const INPUTS = { specPath: 'docs/specs/x.md', planPath: 'docs/plans/x.md', project: 'PROJ-700', repos: [API] }
export const QUIET = { precheck: false, verifyFindings: false, telemetry: { enabled: false } }
export const RUN_BRANCH = 'feat/proj-700-api'
export const PR_URL = 'https://github.com/x/y/pull/7'
export const T = (id, extra = {}) => ({ id, ticket: id, repo: 'api', agent: 'backend-engineer', slice: 1, sliceLabel: 'v', order: 1, taskText: `Build ${id}`, deferred: false, files: [`src/${id.replace(/\W/g, '')}.ts — add it`], ...extra })
export const impl = (head, start = '0000000', summary = `built ${head}`) => ({ status: 'DONE', summary, commits: [head], baseSha: '0000000', startSha: start, headSha: head, filesChanged: [] })
export const BLOCKED = { status: 'BLOCKED', summary: 'stuck', concerns: 'cannot proceed' }
export const V = (verdict) => ({ verdict, findings: [], summary: verdict })
export const headOf = (p) => (/landed head `([0-9a-f]+)`/.exec(p) || [])[1]
export const checksIn = (p) => [...p.matchAll(/\bsay (?:'([^']+)'|(power)) /g)].map((m) => m[1] || m[2])
export const envReport = (p, fail = {}) => ({ results: checksIn(p).map((name) => ({ name, exit: fail[name] ?? 0, output: '' })) })
export const happy = (label, p) => {
  if (label.startsWith('impl:')) return impl('aaaaaaa')
  if (label.startsWith('gate:')) return { status: 'DONE', summary: 'green', prUrl: PR_URL }
  if (label.startsWith('ship:')) return { pushed: true, remoteHead: headOf(p), prUrl: PR_URL, draft: true }
  if (label.startsWith('seal:')) return { sealed: true, already: true, prUrl: PR_URL }
  if (label.startsWith('sync:')) return { line: 'SYNC none' } // the SYNC before the gate: nothing to bring
  if (label.startsWith('env:')) return envReport(p)
  if (label.startsWith('integrate:')) return { status: 'MERGED', headSha: 'eeeeeee' }
  return V('PASS')
}
export const by = (map) => (label, p, o, calls) => (label in map ? (typeof map[label] === 'function' ? map[label](p, o, calls) : map[label]) : happy(label, p))
// The ship, seal and gate scripts source the lock's functions from <scriptsDir>/ship-lock.sh (a cksum
// guard), and run from a sandbox: they are pointed at this checkout's file by its absolute path.
export const SCRIPTS = `${DIR}/scripts`
// GRIMOIRE_TEST_SHIP_LOCK=inline runs a test file against the lock's FALLBACK: every lock script
// carries the functions inline, as it does once a script found the file missing. The first lock
// dispatch is answered "missing" here (never recorded, never handed to the responder), and its
// `.inline` re-dispatch reaches the responder under its own label, so the scenarios read the same.
export const LOCK_INLINE = process.env.GRIMOIRE_TEST_SHIP_LOCK === 'inline'
// (the scripts directory then holds the journal writer's file only, so the journal still uses its own)
const withoutLock = () => {
  const d = mkdtempSync(join(tmpdir(), 'grim-nolock-'))
  writeFileSync(join(d, 'journal-writer.sh'), readFileSync(join(SCRIPTS, 'journal-writer.sh')))
  process.on('exit', () => rmSync(d, { recursive: true, force: true }))
  return d
}
export const lockArgs = { scriptsDir: LOCK_INLINE ? withoutLock() : SCRIPTS }
export function lockShim(agent) {
  if (!LOCK_INLINE) return agent
  return async (prompt, opts = {}) => { // the engine chains on what agent() returns: always a promise
    const label = opts.label || '?'
    if (/^(ship|seal|gate):/.test(label) && prompt.includes('LOCK missing: $LKF')) return /^gate:/.test(label) ? { status: 'BLOCKED', summary: 'LOCK missing', failedStep: 'lock' } : { pushed: false, sealed: false, lockMissing: true }
    return agent(prompt, { ...opts, label: label.replace(/\.inline$/, '') })
  }
}
// The ship script up to its take, and what a test appends after its own lines: a script that sources
// the lock's file runs everything after the guard inside it (`if <cksum ok>; then . "$LKF"` … `fi`)
export const lockPrefix = (land) => {
  const prefix = land.slice(0, land.indexOf('if shiplock ship; then LK=1'))
  return { prefix, close: prefix.includes('then . "$LKF"') ? '\nfi\n' : '\n' }
}
export const indexOf = (tasks, extra) => ({
  slices: [{ slice: 1, sliceLabel: 'v', issues: tasks.map((t) => ({ id: t.id, title: t.title || `Title of ${t.id}`, repo: t.repo, state: 'todo', assignee: '', dependsOn: t.dependsOn || [] })) }],
  hookProblems: [], ...extra,
})
// `source`: the engine's text to run in place of the file's, for a test that probes one statement in it
export async function run(scenario, tasks, responder, { args = {}, index = {}, context = {}, source = body } = {}) {
  const calls = []
  const shim = 'scriptsDir' in args ? (a) => a : lockShim // a scenario that names its own scriptsDir tests the file itself
  const agent = shim(async (prompt, opts = {}) => {
    const label = opts.label || '?'
    calls.push({ label, prompt, opts })
    if (label === 'parse-index') return typeof index === 'function' ? index(prompt) : indexOf(tasks, index)
    if (label.startsWith('hydrate:')) return { tasks: tasks.filter((t) => prompt.includes(`- ${t.id} `)).map((t) => ({ ...t })) }
    if (label === 'harness-context') return { harnessMemory: '', agentMemory: {}, priorLearnings: [], priorLedgers: [], ...context }
    if (label === 'ledger') return { path: 'runs/x.json', branch: 'harness/run-x' }
    if (label === 'crystallize') return { reports: [], skillsCreated: [], skillsPatched: [], memoryEntriesAdded: 0, docsSynced: [], prUrl: '', summary: '' }
    return responder(label, prompt, opts, calls)
  })
  const parallel = (thunks) => Promise.all(thunks.map((t) => Promise.resolve().then(t).catch(() => null)))
  const fn = new AsyncFunction('agent', 'parallel', 'pipeline', 'log', 'phase', 'args', 'budget', 'workflow', source)
  const logs = []
  const result = await fn(agent, parallel, async () => {}, (m) => logs.push(m), () => {}, { ...INPUTS, execute: true, ...lockArgs, ...args },
    { total: null, spent: () => 0, remaining: () => Infinity }, childWorkflow)
  console.log(`\n── ${scenario}`)
  const labels = calls.map((c) => c.label)
  return { result, calls, logs, labels, prompt: (l) => (calls.find((c) => c.label === l) || {}).prompt || '' }
}
export const SHELLS = ['bash', 'zsh', 'dash'].filter((s) => spawnSync('sh', ['-c', `command -v ${s}`]).status === 0)
export const HAS_JQ = spawnSync('sh', ['-c', 'command -v jq']).status === 0
export const GITENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' }
export const fakeGh = (S) => `#!${process.execPath}
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process')
const S = ${JSON.stringify(S)}
const rd = (f, d = '') => { try { return fs.readFileSync(path.join(S, f), 'utf8') } catch (e) { return d } }
const wr = (f, v) => fs.writeFileSync(path.join(S, f), v)
const log = (x) => fs.appendFileSync(path.join(S, 'log'), x + '\\n')
const a = process.argv.slice(2), op = a[0] + ' ' + a[1]
const opt = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined }
if (rd('failview') && op === 'pr view') { log('view-failed'); process.stderr.write('HTTP 502\\n'); process.exit(1) }
// \`failviewafter\`: the PR cannot be read once a merge was asked for
if (rd('failviewafter') && op === 'pr view' && rd('log').includes('merge ')) { log('view-failed'); process.stderr.write('HTTP 502\\n'); process.exit(1) }
if (rd('faillist') && op === 'pr list') { log('list-failed'); process.stderr.write('HTTP 502\\n'); process.exit(1) }
const url = rd('url').trim()
const delay = Number(rd('delay', '0'))
if (delay && (op === 'pr edit' || op === 'pr ready')) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delay) }
// the PRs open into a base (\`baseprs\`, JSON of {number}, default none): a project branch's final merge checks them
if (op === 'pr list' && opt('--base') && !opt('--head')) { log('list-base ' + opt('--base')); const r = spawnSync('jq', ['-r', opt('--jq') || '.'], { input: rd('baseprs', '[]'), encoding: 'utf8' }); process.stdout.write(r.stdout); process.exit(r.status || 0) }
if (op === 'pr list') { const h = opt('--head'), head = rd('head').trim(); if (url && rd('state', 'OPEN').trim() === 'OPEN' && !(h && head && h !== head)) process.stdout.write(url + '\\n'); process.exit(0) }
if (op === 'pr create') { wr('url', 'https://github.com/x/y/pull/9'); wr('head', opt('--head') || ''); wr('draft', a.includes('--draft') ? 'true' : 'false'); wr('body', fs.readFileSync(opt('--body-file'), 'utf8')); log('create'); process.stdout.write('https://github.com/x/y/pull/9\\n'); process.exit(0) }
if (op === 'pr edit') { wr('body', fs.readFileSync(opt('--body-file'), 'utf8')); log('edit'); process.exit(0) }
if (op === 'pr comment') { fs.appendFileSync(path.join(S, 'comments'), fs.readFileSync(opt('--body-file'), 'utf8') + '\\n<<<END>>>\\n'); log('comment'); process.exit(0) }
if (op === 'pr ready') { wr('draft', 'false'); log('ready'); process.exit(0) }
if (op === 'pr view') {
  const all = { headRefName: rd('head').trim() || null, isDraft: rd('draft', 'true').trim() === 'true', body: rd('body'), state: rd('state', 'OPEN').trim(), headRefOid: rd('headoid').trim() || null, baseRefName: rd('base', 'main').trim(), autoMergeRequest: rd('automerge') ? { mergeMethod: rd('automerge').trim() } : null, mergeStateStatus: rd('mergestate', 'BLOCKED').trim() }
  const json = {}; for (const f of (opt('--json') || '').split(',')) json[f] = all[f]
  const jq = opt('--jq')
  const r = spawnSync('jq', ['-r', jq], { input: JSON.stringify(json), encoding: 'utf8' }); process.stdout.write(r.stdout); process.exit(r.status || 0)
}
// auto-merge: \`merge <args>\` in the log; a clean PR (\`clean\`) merges at once, any other queues
// \`--disable-auto\` cancels a queued merge (\`faildisable\`: it cannot); \`closeonmerge\`: the PR reads CLOSED once merged
if (op === 'pr merge' && a.includes('--disable-auto')) { log('merge ' + a.slice(2).join(' ')); if (rd('faildisable')) { process.stderr.write('HTTP 502\\n'); process.exit(1) } wr('automerge', ''); process.exit(0) }
if (op === 'pr merge') {
  if (rd('failmerge')) { log('merge-failed'); process.stderr.write(rd('failmerge')); if (rd('queueonfail')) wr('automerge', 'MERGE'); process.exit(1) }
  if (rd('closeonmerge')) { log('merge ' + a.slice(2).join(' ')); wr('state', 'CLOSED'); process.exit(0) }
  log('merge ' + a.slice(2).join(' '))
  if (rd('clean')) wr('state', 'MERGED'); else wr('automerge', (a.find((x) => /^--(merge|squash|rebase)$/.test(x)) || '').slice(2).toUpperCase())
  process.exit(0)
}
// the PR's required checks (\`checks\`, JSON of {bucket}, default none; \`failchecks\`: gh found none to report)
if (op === 'pr checks') {
  log('checks ' + a.slice(2).join(' '))
  if (rd('failchecks')) { process.stderr.write(rd('failchecks')); process.exit(1) }
  const r = spawnSync('jq', ['-r', opt('--jq') || '.'], { input: rd('checks', '[]'), encoding: 'utf8' }); process.stdout.write(r.stdout); process.exit(r.status || 0)
}
// the base branch's rules (\`rules\`, JSON, default none) and classic protection (\`protection\`, JSON, or a 404)
// GraphQL: whether the PR sits in a merge queue (\`inqueue\`: true | false, default false; \`failgraphql\`: it cannot be read)
if (a[0] === 'api' && a[1] === 'graphql') { log('graphql'); if (rd('failgraphql')) { process.stderr.write('HTTP 502\\n'); process.exit(1) } process.stdout.write(rd('inqueue', 'false').trim() + '\\n'); process.exit(0) }
if (a[0] === 'api') {
  const p = a[1] || '', jq = opt('--jq')
  const json = p.includes('/rules/branches/') ? rd('rules', '[]') : p.endsWith('/protection/required_status_checks') ? rd('protection') : ''
  log('api ' + p)
  if (!json) { process.stderr.write('gh: Not Found (HTTP 404)\\n'); process.exit(1) }
  const r = spawnSync('jq', ['-r', jq || '.'], { input: json, encoding: 'utf8' }); process.stdout.write(r.stdout); process.exit(r.status || 0)
}
process.exit(0)
`
export function sandbox() {
  const T0 = mkdtempSync(join(tmpdir(), 'grim-rv10-'))
  const sh = (cmd, cwd = T0) => spawnSync('bash', ['-c', cmd], { cwd, encoding: 'utf8', env: GITENV }).stdout.trim()
  const GH = join(T0, 'gh-state'), BIN = join(T0, 'bin')
  mkdirSync(GH); mkdirSync(BIN)
  writeFileSync(join(BIN, 'gh'), fakeGh(GH)); chmodSync(join(BIN, 'gh'), 0o755)
  sh('git init -q --bare -b main origin.git && git clone -q origin.git work 2>/dev/null')
  const W = join(T0, 'work')
  sh(`git commit -q --allow-empty -m base && git push -q origin main && git checkout -q -b ${RUN_BRANCH}`, W)
  const file = (f, d = '') => { try { return readFileSync(join(GH, f), 'utf8') } catch (e) { return d } }
  return {
    T0, W, sh, GH, BIN,
    commit: (m) => sh(`git commit -q --allow-empty -m ${m} && git rev-parse HEAD`, W),
    origin: () => sh(`git --git-dir=origin.git rev-parse -q --verify refs/heads/${RUN_BRANCH}`),
    pr: { draft: () => file('draft', 'true').trim(), body: () => file('body'), comments: () => file('comments').split('\n<<<END>>>\n').filter((c) => c.trim()), ops: () => file('log').trim().split('\n').filter(Boolean), set: (f, v) => writeFileSync(join(GH, f), v) },
    exec: (shell, script, env = {}, opts = {}) => {
      const t = Date.now()
      const r = spawnSync(shell, ['-c', script], { cwd: T0, encoding: 'utf8', env: { ...GITENV, PATH: `${BIN}:${process.env.PATH}`, ...env }, maxBuffer: 1 << 28, ...opts })
      return { out: r.stdout || '', err: r.stderr || '', ms: Date.now() - t, status: r.status, signal: r.signal }
    },
    done: () => rmSync(T0, { recursive: true, force: true }),
  }
}
// The script an agent runs as given: the prompt's `bash` block. A mechanical step's prompt can lead
// with the PULL fast path, in a `sh` block (it takes the data blocks from the agent's own transcript);
// the full script then ends with a `# grimoire-script <nonce>` comment. `fastOf` is the fast path.
export const scriptOf = (p) => (/```bash\n([\s\S]*?)\n```/.exec(p) || [])[1] || ''
export const fastOf = (p) => (/\*\*Fast path first\.\*\*[\s\S]*?```sh\n([\s\S]*?)```/.exec(p) || [])[1] || ''
export const realRepo = (W, extra = {}) => [{ name: 'api', path: W, agent: 'backend-engineer', tags: ['backend'], gate: null, ...extra }]
export const receipt = (out) => {
  const push = /^PUSH ok=(\d)(?: hook=(\d))?/m.exec(out) || []
  const pr = /^PR ok=(\d)(?: url=(\S*))?/m.exec(out) || []
  const draft = /^DRAFT (\w+)/m.exec(out)
  const failedStep = push[1] === '0' ? 'push' : pr[1] === '0' ? 'pr' : /^COMMENT ok=0/m.test(out) ? 'comment' : undefined
  return { pushed: push[1] === '1', remoteHead: (/^PUSH ok=1 remote=(\S+)/m.exec(out) || [])[1] || '', prUrl: pr[2] || (/^READY url=(\S+)/m.exec(out) || [])[1] || '', draft: draft ? draft[1] === 'true' : undefined, hookBlocked: push[2] === '1', ready: /^READY /m.test(out), lockBusy: /^LOCK busy/m.test(out), lockMissing: /^LOCK missing/m.test(out), unknown: /^UNKNOWN /m.test(out), failedStep, detail: out.slice(-300) }
}
// the ship script of a landing, pointed at a sandbox. `inline: true`: the scripts as the fallback writes
// them (the first ship found the lock's file missing, and every lock script after it carries the lock
// inline); `inline: false`: through the file whatever GRIMOIRE_TEST_SHIP_LOCK says; unset: as it says
export async function getScripts(X, c1, extra = {}, { inline } = {}) {
  const got = {}
  const land = (p) => { got.land = p; return { pushed: false, failedStep: 'push' } }
  await run('(capture scripts)', [T('PROJ-1')], by({ 'impl:PROJ-1': impl(c1.slice(0, 7)), 'ship:api#1': inline === true ? { pushed: false, lockMissing: true } : land, 'ship:api#1.inline': land, 'gate:api': (p) => { got.gate = p; return { status: 'DONE', summary: 'g', prUrl: PR_URL } }, 'seal:api': (p) => { got.seal = p; return { sealed: true } } }), { args: { ...QUIET, repos: realRepo(X.W), builtinEnvChecks: false, ...(inline === true ? { scriptsDir: join(X.T0, 'no-scripts') } : inline === false ? { scriptsDir: SCRIPTS } : {}), ...extra } })
  return got
}
