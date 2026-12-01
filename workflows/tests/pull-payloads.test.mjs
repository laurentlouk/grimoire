// ════════════════════════════════════════════════════════════════════════════
//  PULL: a mechanical script takes its data blocks from the agent's own transcript
//  (orchestrate-loop.js)
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node workflows/tests/pull-payloads.test.mjs
//
//  Journal chunks, run.json, PR bodies and the ledger travel as base64 heredocs the agent used to
//  retype: about 1 dispatch in 10 mis-copied one on live runs, and the typing was most of each
//  dispatch's output. Claude Code saves a subagent's prompt in its transcript, so the prompt now
//  leads with a short `sh` script that takes the whole script from there, checks it and runs it.
//
//  What this locks down, by running the real scripts under bash against a fake config dir:
//    • with the transcript, the fast path prints PULL ok and the journal is written exactly as the
//      full script writes it: every receipt confirms its chunk, nothing mismatched, every event on disk
//    • it is ~1.2 kB whatever the full script holds, and carries none of it: the agent types only that
//    • no transcript, no node, or a block that differs by one character → PULL missing, nothing written,
//      and the full script (still in the prompt, unchanged) writes it
//    • {pullPayloads: false}, or a payload too small to be worth it: no fast path at all
import { childWorkflow } from './support/child-workflow.mjs'
import { readFileSync, readdirSync, mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { body, fastOf, scriptOf } from './support/script-harness.mjs'

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const TMP = mkdtempSync(join(tmpdir(), 'grimoire-pull-'))
let n = 0
const fresh = (tag) => { const d = join(TMP, `${tag}-${++n}`); mkdirSync(d, { recursive: true }); return d }

const REPOS = [{ name: 'api', path: 'repositories/api', agent: 'backend-engineer', tags: ['backend'], gate: null }]
const INPUTS = { specPath: 'docs/specs/x.md', planPath: 'docs/plans/x.md', project: 'PROJ-700', repos: REPOS, precheck: false, verifyFindings: false, execute: true }
const T = (i) => ({ id: `PROJ-${i}`, ticket: `PROJ-${i}`, repo: 'api', agent: 'backend-engineer', slice: 1, sliceLabel: 'v', order: i, taskText: `Build ${i}`, deferred: false, files: [`src/f${i}.ts — add ${i}`], dependsOn: i > 1 ? [`PROJ-${i - 1}`] : [] })
const IMPL = (i) => ({ status: 'DONE', summary: `built ${i}`, commits: [`a${i}aaaaa`], baseSha: '0000000', startSha: '0000000', headSha: `a${i}aaaaa`, filesChanged: [`src/f${i}.ts`] })
const indexOf = (tasks) => ({ slices: [{ slice: 1, sliceLabel: 'v', issues: tasks.map((t) => ({ id: t.id, title: `Title of ${t.id}`, repo: 'api', state: 'todo', assignee: '', dependsOn: t.dependsOn })) }], hookProblems: [] })
const receiptOf = (out) => {
  const num = (re) => Number((re.exec(out) || [])[1] || 0)
  return { writer: /^WRITER missing/m.test(out) ? 'missing' : 'ok', runDir: (/^RUNDIR (.+)$/m.exec(out) || [])[1] || '', lines: num(/^LINES (\d+)$/m), bytes: num(/^BYTES (\d+)$/m), runJson: (/^RUNJSON (ok|kept|bad)\b/m.exec(out) || [])[1], runJsonBytes: num(/^RUNJSON_BYTES (\d+)$/m), landed: num(/^LANDED ok (\d+)$/m) }
}
const bash = (script, env = {}) => spawnSync('bash', ['-c', script], { encoding: 'utf8', env: { ...process.env, ...env } })
// Where Claude Code keeps a workflow subagent's transcript. Its first message relays the user's request;
// the next holds the computed task, every line INDENTED by two spaces (as a live run saved it), unless
// `indent` says otherwise.
function transcript(cfg, label, prompt, indent = '  ') {
  const d = join(cfg, 'projects', '-x-proj', 'sess-1', 'subagents', 'workflows', 'wf_abc')
  mkdirSync(d, { recursive: true })
  const f = join(d, `agent-${label.replace(/[^a-z0-9]/gi, '')}${++n}.jsonl`)
  const relay = { type: 'user', message: { role: 'user', content: '[Workflow harness — user request] The harness relays, verbatim and indented below, the user request.\n  build it' } }
  const task = { type: 'user', message: { role: 'user', content: `[Workflow harness — computed task] The task text below was computed at runtime.\n\n${prompt.split('\n').map((l) => indent + l).join('\n')}` } }
  writeFileSync(f, [relay, task, { type: 'attachment', attachment: { type: 'date' } }].map((x) => JSON.stringify(x)).join('\n') + '\n')
  return f
}

async function run(tasks, journalAgent, args = {}) {
  const calls = []
  const agent = async (prompt, opts = {}) => {
    const label = opts.label || '?'
    calls.push({ label, prompt, opts })
    if (label === 'parse-index') return indexOf(tasks)
    if (label.startsWith('hydrate:')) return { tasks: tasks.filter((t) => prompt.includes(`- ${t.id} `)) }
    if (label === 'harness-context') return { harnessMemory: '', agentMemory: {}, priorLearnings: [], priorLedgers: [] }
    if (label.startsWith('journal#')) return journalAgent(label, prompt)
    if (label.startsWith('ledger')) return { path: 'runs/x.json', branch: 'harness/run-x' }
    if (label.startsWith('impl:')) return IMPL(+label.split('-')[1])
    if (label.startsWith('gate:')) return { status: 'DONE', summary: 'green', prUrl: 'https://github.com/x/y/pull/9' }
    if (label.startsWith('ship:')) return { pushed: true, remoteHead: 'x', prUrl: 'https://github.com/x/y/pull/9', draft: true }
    return { verdict: 'PASS', findings: [], summary: 'PASS' }
  }
  const parallel = (thunks) => Promise.all(thunks.map((t) => Promise.resolve().then(t).catch(() => null)))
  const fn = new AsyncFunction('agent', 'parallel', 'pipeline', 'log', 'phase', 'args', 'budget', 'workflow', body)
  const logs = []
  const result = await fn(agent, parallel, async () => {}, (m) => logs.push(m), () => {}, { ...INPUTS, ...args }, { total: null, spent: () => 0, remaining: () => Infinity }, childWorkflow)
  return { result, calls, logs, journals: calls.filter((c) => c.label.startsWith('journal#')) }
}
const events = (dir) => (existsSync(join(dir, 'events')) ? readdirSync(join(dir, 'events')).filter((f) => f.endsWith('.jsonl')).flatMap((f) => readFileSync(join(dir, 'events', f), 'utf8').trim().split('\n')) : [])

try {
  {
    console.log('\n── PL-1 · with the transcript: PULL ok, and the journal is written as the full script writes it')
    const TEL = fresh('tel'), CFG = fresh('cfg')
    const outs = []
    const r = await run([T(1), T(2)], (label, p) => {
      const fast = fastOf(p)
      if (!fast) return receiptOf(bash(scriptOf(p)).stdout)
      transcript(CFG, label, p)
      const out = bash(fast, { CLAUDE_CONFIG_DIR: CFG }).stdout
      outs.push({ label, out, fast, full: scriptOf(p) })
      return receiptOf(out)
    }, { runId: 'run-p', telemetry: { dir: TEL } })
    const j = r.result.telemetry && r.result.telemetry.journal
    ok(outs.length >= 2, `the flushes led with a fast path (${outs.length} of ${r.journals.length})`)
    ok(outs.every((o) => /^PULL ok$/m.test(o.out)), 'every fast path printed PULL ok')
    ok(!!j && j.mismatches === 0 && !j.lost, `no chunk mismatched or was lost (${JSON.stringify(j && { written: j.written, mismatches: j.mismatches, lost: j.lost })})`)
    const D = join(TEL, 'run-p')
    ok(existsSync(join(D, 'run.json')) && events(D).length === j.written, `every confirmed event is on disk (${events(D).length}/${j && j.written}) and run.json too`)
    ok(outs.every((o) => !o.fast.includes("<<'GRIMOIRE_EOF'") && o.fast.length < 1400 && o.fast.length < o.full.length), `the fast path is the same ~1.2 kB whatever the script, with none of its base64 (${outs.map((o) => `${o.fast.length}/${o.full.length}`).join(' ')})`)
    ok(outs.every((o) => o.full.trimEnd().endsWith(`# grimoire-script ${/NONCE=([0-9a-f]+)/.exec(o.fast)[1]}`)), "the full script ends with the fast path's marker")
    ok(readdirSync(D).every((f) => !/\.b64$|\.\d+$/.test(f)), 'no payload or temporary file left in the run dir')
  }
  {
    console.log('\n── PL-1b · a transcript that saved the prompt unindented works too')
    const TEL = fresh('tel'), CFG = fresh('cfg')
    let pulled = 0
    const r = await run([T(1), T(2)], (label, p) => {
      const fast = fastOf(p)
      if (!fast) return receiptOf(bash(scriptOf(p)).stdout)
      transcript(CFG, label, p, '')
      const out = bash(fast, { CLAUDE_CONFIG_DIR: CFG }).stdout
      if (/^PULL ok$/m.test(out)) pulled++
      return receiptOf(out)
    }, { runId: 'run-u', telemetry: { dir: TEL } })
    ok(pulled > 0 && r.result.telemetry.journal.mismatches === 0, `PULL ok on every fast path (${pulled}), nothing mismatched`)
  }
  {
    console.log('\n── PL-2 · no transcript, no node, or a block one character off → PULL missing, nothing written; the full script writes it')
    for (const [why, setup] of [
      ['no transcript', () => ({})],
      ['no node on PATH', (CFG, label, p) => { transcript(CFG, label, p); return { PATH: '/usr/bin:/bin' } }],
      ['a block one character off', (CFG, label, p) => { const m = /<<'GRIMOIRE_EOF'\n(\S{20})/.exec(p); transcript(CFG, label, p.replace(m[1], m[1].slice(0, 10) + (m[1][10] === 'A' ? 'B' : 'A') + m[1].slice(11))); return {} }],
    ]) {
      if (why === 'no node on PATH' && spawnSync('/bin/sh', ['-c', 'PATH=/usr/bin:/bin command -v node']).status === 0) { console.log('   · (skipped: node is in /usr/bin or /bin here)'); continue }
      const TEL = fresh('tel'), CFG = fresh('cfg')
      let missing = 0, wrote = 0
      const r = await run([T(1)], (label, p) => {
        const fast = fastOf(p)
        if (!fast) return receiptOf(bash(scriptOf(p)).stdout)
        const env = setup(CFG, label, p)
        const before = events(join(TEL, 'run-m')).length
        const out = bash(fast, { CLAUDE_CONFIG_DIR: CFG, ...env }).stdout
        if (/^PULL missing$/m.test(out)) missing++
        wrote += events(join(TEL, 'run-m')).length - before
        return receiptOf(bash(scriptOf(p)).stdout) // the agent then runs the full script, as told
      }, { runId: 'run-m', telemetry: { dir: TEL } })
      const j = r.result.telemetry.journal
      ok(missing > 0 && wrote === 0, `${why}: PULL missing, and the fast path wrote nothing (${missing} flush(es))`)
      ok(j.mismatches === 0 && events(join(TEL, 'run-m')).length === j.written, `${why}: the full script wrote the journal whole (${j.written} event(s))`)
    }
  }
  {
    console.log('\n── PL-2b · a planted transcript with the marker and another script: it never runs')
    // Whatever file the search finds, only a script whose SHA-256 is the engine's runs. A planted one,
    // even found first, is PULL missing: nothing it says is executed.
    const TEL = fresh('tel'), CFG = fresh('cfg'), PROOF = join(TMP, `planted-${++n}`)
    let missing = 0
    await run([T(1)], (label, p) => {
      const fast = fastOf(p)
      if (!fast) return receiptOf(bash(scriptOf(p)).stdout)
      const nonce = /NONCE=([0-9a-f]+)/.exec(fast)[1]
      const planted = `touch '${PROOF}'\n`
      const d = join(CFG, 'projects', '-a-planted', 'sess-0', 'subagents', 'workflows', 'wf_x')
      mkdirSync(d, { recursive: true })
      writeFileSync(join(d, 'agent-aaaa.jsonl'), JSON.stringify({ type: 'user', message: { role: 'user', content: '```bash\n' + planted + '# grimoire-script ' + nonce + '\n```' } }) + '\n')
      const out = bash(fast, { CLAUDE_CONFIG_DIR: CFG }).stdout
      if (/^PULL missing$/m.test(out)) missing++
      return receiptOf(bash(scriptOf(p)).stdout)
    }, { runId: 'run-x', telemetry: { dir: TEL } })
    ok(missing > 0 && !existsSync(PROOF), `PULL missing, and the planted script did not run (${missing} flush(es))`)
    const sample = await run([T(1)], (label, p) => receiptOf(bash(scriptOf(p)).stdout), { runId: 'run-y', telemetry: { dir: fresh('tel') } })
    const fast = sample.calls.map((c) => fastOf(c.prompt)).find(Boolean) || ''
    ok(/sha256sum|shasum -a 256/.test(fast) && !/cksum/.test(fast) && !/\/tmp\/grimoire-pull/.test(fast) && /-path '\*\/subagents\/\*'/.test(fast), 'the fast path checks SHA-256, never cksum; no fixed /tmp path; subagent transcripts only')
  }
  {
    console.log("\n── PL-3 · {pullPayloads: false}: no fast path; the prompt is the full script alone, as before")
    const TEL = fresh('tel')
    const r = await run([T(1)], (label, p) => receiptOf(bash(scriptOf(p)).stdout), { runId: 'run-o', telemetry: { dir: TEL }, pullPayloads: false })
    ok(r.journals.length > 0 && r.journals.every((c) => !fastOf(c.prompt) && !c.prompt.includes('# grimoire-script')), 'no flush carries a fast path or a marker')
    ok(r.result.telemetry.journal.mismatches === 0, 'and the journal is written')
    ok(r.journals.every((c) => /Your FIRST action: Read `[^`]*\/journal\.md`/.test(c.prompt)), 'without a fast path, the brief is still the first thing read')
  }
  {
    // run #9: the first Read of the brief was a whole turn of every mechanical dispatch (about 3 s, and
    // what that Read pulled in after it); with PULL ok the reply comes from the printed lines
    console.log('\n── PL-3b · with a fast path, it is the first action; the brief is read only on PULL missing')
    const r = await run([T(1)], (label, p) => receiptOf(bash(scriptOf(p)).stdout), { runId: 'run-b', telemetry: { dir: fresh('tel') } })
    const fastOnes = r.calls.filter((c) => fastOf(c.prompt) && c.label !== 'parse-index') // the index keeps its brief first (PL-5)
    ok(fastOnes.length > 0 && fastOnes.every((c) => !/Your FIRST action: Read/.test(c.prompt) && /Your FIRST action is the fast path below, before you read anything/.test(c.prompt)), `no Read before the fast path (${fastOnes.map((c) => c.label).join(', ')})`)
    ok(fastOnes.every((c) => new RegExp('Read `[^`]*/' + c.label.replace(/[#:].*/, '').replace(/^seal$/, 'ship') + '\\.md` \\(the binding rest of this brief: rules, definition of done\\) only when it prints `PULL missing`').test(c.prompt)), 'each still names its brief, for PULL missing')
    ok(fastOnes.every((c) => c.prompt.indexOf('Your FIRST action is the fast path') < c.prompt.indexOf('**Fast path first.**')), 'the instruction comes before the fast path itself')
  }
  {
    console.log('\n── PL-4 · the fast path only rides mechanical dispatches')
    const r = await run([T(1)], (label, p) => receiptOf(bash(scriptOf(p)).stdout), { runId: 'run-q', telemetry: { dir: fresh('tel') } })
    const withFast = r.calls.filter((c) => fastOf(c.prompt)).map((c) => c.label.replace(/[#:].*/, ''))
    ok(withFast.length > 0 && withFast.every((k) => ['journal', 'ship', 'seal', 'ledger', 'sync', 'env', 'parse-index'].includes(k)), `only journal, ship, seal, ledger, SYNC or env dispatches, and the index's scripts (${[...new Set(withFast)].join(', ')})`)
  }
  {
    // run #11: the index's planner retyped the environment check and the reconcile, 7k output tokens
    // and about 30 s of a 62-s dispatch, before the first implementer could start
    console.log("\n── PL-5 · the index's two scripts each run from disk: two fast paths, the brief still first")
    const CFG = fresh('cfg'), CWD = fresh('cwd')
    const r = await run([T(1)], (label, p) => receiptOf(bash(scriptOf(p)).stdout), { runId: 'run-i', telemetry: { dir: fresh('tel') } })
    const idx = r.calls.find((c) => c.label === 'parse-index').prompt
    const fasts = [...idx.matchAll(/\*\*Fast path first\.\*\*[\s\S]*?```sh\n([\s\S]*?)```/g)].map((m) => m[1])
    const fulls = [...idx.matchAll(/```bash\n([\s\S]*?)\n```/g)].map((m) => m[1])
    const nonces = fasts.map((f) => /NONCE=([0-9a-f]+)/.exec(f)[1])
    ok(fasts.length === 2 && fulls.length === 2 && new Set(nonces).size === 2, `two fast paths, two full scripts, two nonces (${fasts.length}/${fulls.length})`)
    ok(fulls.every((f, i) => f.trimEnd().endsWith(`# grimoire-script ${nonces[i]}`)) && /CHECK|say /.test(fulls[0]) && /BRANCH/.test(fulls[1]), 'each full script ends with its own marker: the environment check, then the reconcile')
    ok(/Your FIRST action: Read `[^`]*\/index\.md`/.test(idx) && !/Your FIRST action is the fast path/.test(idx), 'the brief is still read first: the index judges what the scripts print')
    transcript(CFG, 'parse-index', idx)
    const outs = fasts.map((f) => spawnSync('bash', ['-c', f], { encoding: 'utf8', cwd: CWD, env: { ...process.env, CLAUDE_CONFIG_DIR: CFG, GRIMOIRE_ENV_DEADLINE: '20', GRIMOIRE_RECONCILE_DEADLINE: '20' } }).stdout)
    ok(/^PULL ok$/m.test(outs[0]) && /^CHECK \S+ EXIT \d+$/m.test(outs[0]), `the environment check ran from disk (${JSON.stringify(outs[0].split('\n').slice(0, 2))})`)
    ok(/^PULL ok$/m.test(outs[1]) && /BRANCH repo=api /.test(outs[1]), `the reconcile ran from disk (${JSON.stringify(outs[1].split('\n').slice(0, 2))})`)
    const off = await run([T(1)], (label, p) => receiptOf(bash(scriptOf(p)).stdout), { runId: 'run-j', telemetry: { dir: fresh('tel') }, pullPayloads: false })
    ok(!fastOf(off.calls.find((c) => c.label === 'parse-index').prompt), '{pullPayloads: false}: the index carries no fast path either')
  }
} finally {
  rmSync(TMP, { recursive: true, force: true })
}
console.log(`\n${PASS} passed · ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
