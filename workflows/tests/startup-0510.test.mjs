// ════════════════════════════════════════════════════════════════════════════
//  The loop's start-up, shortened (0.51.0): what the first implementer waits for
//  (orchestrate-loop.js)
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node workflows/tests/startup-0510.test.mjs
//
//  Run #11 started its first implementer 99 s after launch: the index 62 s (30 s of it retyping two
//  scripts), the agent preflight 3 s, the first hydration 27 s. Beside the index, the harness-context
//  loader spent 31 s following four steps by hand, and read `memory/` from the session's folder
//  instead of the run's root.
//
//  What this locks down:
//    • the harness context is one command, run from the root, with the run's memory and runs dirs,
//      project, repos and agents; its JSON is what the loader returns; the four steps stay as the
//      fallback, anchored at the root
//    • a memory string the loader returned as a pair of quotes is empty, never pasted into a brief
//    • the session probe names each repo under the root (run #12 probed the session's own folder)
//    • the first cycle is hydrated BESIDE the index, once the harness context is in: it lists its own
//      issues, carries the memory and learnings, and the loop adopts its tasks before the first cycle,
//      checked against the index (a task it does not list is dropped, a blocked one waits as a prefetch,
//      an issue left out is hydrated by the cycle); nothing taken on input problems or no reply; off
//      with claims, a resumeState, a preview or {hydrateEarly: false}
//    • the reconcile script comes from a stage of its own (workflows/stages/reconcile.js, run through
//      workflow()) before anything is dispatched; a stage that does not run, or answers another api,
//      refuses the run with nothing dispatched
//    • a checkout outside the one the session runs in gets a write probe in the preflight: each agent
//      that edits files writes one file there with its Write tool; a refusal stops the run before any
//      implementer (run #13: Claude Code refused an opus fix's Edit in another worktree)
import { childWorkflow, stageRunner } from './support/child-workflow.mjs'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run, T, impl, V, body, INPUTS, QUIET, lockArgs, indexOf, tick } from './support/script-harness.mjs'

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
// Like the shared run(), but the responder answers first, hydrations included, and the dispatch
// times are recorded (the early hydration must go out before the index returns).
async function runAll(responder, args = {}, workflow = childWorkflow) {
  const calls = []
  const agent = async (prompt, opts = {}) => {
    const label = opts.label || '?'
    const call = { label, prompt, opts, at: calls.length }
    calls.push(call)
    const r = await responder(label, prompt, opts, calls)
    call.done = true
    if (r !== undefined) return r
    if (label === 'harness-context') return { harnessMemory: '', agentMemory: {}, priorLearnings: [], priorLedgers: [] }
    if (label === 'ledger') return { path: 'runs/x.json', branch: 'harness/run-x' }
    if (label === 'crystallize') return { reports: [], skillsCreated: [], skillsPatched: [], memoryEntriesAdded: 0, docsSynced: [], prUrl: '', summary: '' }
    if (label.startsWith('impl:')) return impl('aaaaaaa')
    if (label.startsWith('gate:')) return { status: 'DONE', summary: 'green' }
    if (label.startsWith('integrate:')) return { status: 'MERGED', headSha: 'eeeeeee' }
    return V('PASS')
  }
  const parallel = (thunks) => Promise.all(thunks.map((t) => Promise.resolve().then(t).catch(() => null)))
  const fn = new AsyncFunction('agent', 'parallel', 'pipeline', 'log', 'phase', 'args', 'budget', 'workflow', body)
  const logs = []
  const result = await fn(agent, parallel, async () => {}, (m) => logs.push(m), () => {}, { ...INPUTS, execute: true, ...QUIET, ...lockArgs, ...args },
    { total: null, spent: () => 0, remaining: () => Infinity }, workflow)
  const labels = calls.map((c) => c.label)
  return { result, calls, logs, labels, prompt: (l) => (calls.find((c) => c.label === l) || {}).prompt || '' }
}
const listed = (prompt, ids) => ids.filter((id) => prompt.includes(`- ${id} `))

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const PLUGIN = new URL('../..', import.meta.url).pathname.replace(/\/$/, '')
const TMP = mkdtempSync(join(tmpdir(), 'grimoire-startup-'))
const happy = (label) => (label.startsWith('impl:') ? impl('aaaaaaa') : label.startsWith('gate:') ? { status: 'DONE', summary: 'green' } : V('PASS'))

try {
  {
    const R = join(TMP, 'root')
    mkdirSync(join(R, 'mem', 'agents'), { recursive: true })
    writeFileSync(join(R, 'mem', 'harness.md'), '<!-- HARNESS MEMORY -->\nThe sandbox gate is npm test (2026-12-01).\n')
    writeFileSync(join(R, 'mem', 'agents', 'backend-engineer.md'), '<!-- AGENT MEMORY -->\n(no entries yet)\n')
    const r = await run('HC-1 · the harness context is one command from the root; its JSON is the reply', [T('PROJ-1')], happy,
      { args: { pluginRoot: PLUGIN, root: R, memoryDir: 'mem', runsDir: 'ledgers' } })
    const p = r.prompt('harness-context')
    const cmd = (/Run this ONE command, in one Bash call: `([^`]+)`/.exec(p) || [])[1] || ''
    ok(cmd.startsWith(`node '${PLUGIN}/scripts/harness-context.mjs' --root '${R}' --memory-dir 'mem' --runs-dir 'ledgers' --project 'PROJ-700' --repos 'api' --agents 'backend-engineer,reviewer'`), `the command names the root, the run's dirs, project, repos and agents (${cmd.slice(0, 120)}…)`)
    const out = spawnSync('sh', ['-c', cmd], { cwd: TMP, encoding: 'utf8' })
    let j = null
    try { j = JSON.parse(out.stdout) } catch {}
    ok(out.status === 0 && j && j.harnessMemory === 'The sandbox gate is npm test (2026-12-01).' && j.agentMemory['backend-engineer'] === '', `run from another folder, it reads the root's memory (${out.stdout.slice(0, 90)})`)
    ok(p.includes(`\`${R}/mem/harness.md\``) && p.includes(`\`${R}/ledgers/*.json\``), 'the by-hand fallback names the memory and the ledgers under the root, never relative to wherever the agent starts')
    ok(/Return it as that object: every value exactly as printed/.test(p), 'the reply is the printed object, copied')
    const off = await run('HC-1b · facts off: the command says so', [T('PROJ-1')], happy, { args: { pluginRoot: PLUGIN, root: R, economy: { facts: 'off' } } })
    ok(/--no-facts`/.test(off.prompt('harness-context')) && !/facts\/cli\.mjs/.test(off.prompt('harness-context')), 'economy.facts "off": --no-facts, and no facts step in the fallback')
  }
  {
    const r = await run('HC-2 · a memory returned as a pair of quotes is empty', [T('PROJ-1')], happy,
      { context: { harnessMemory: '""', agentMemory: { 'backend-engineer': "''", reviewer: 'Reviewers cite path:line (2026-11-01).' } } })
    ok(!r.prompt('hydrate:w1').includes('## Harness memory'), 'no harness-memory block in the hydration')
    ok(/## Your memory [^\n]*\n\(no entries yet\)\n/.test(r.prompt('impl:PROJ-1')) && !r.prompt('impl:PROJ-1').includes("\n''\n"), "the implementer's memory reads as empty, not as a pair of quotes")
    ok(r.calls.filter((c) => /^(spec-hawk|break-it|precheck)/.test(c.label)).some((c) => c.prompt.includes('Reviewers cite path:line (2026-11-01).')), 'a real entry still reaches its agent')
  }
  {
    // run #12: the probe's `git -C .` ran in the session's folder (another checkout), so the run's
    // checkout roots, and every path it scrubs, were that folder's
    const r = await run('PR-1 · the session probe names each repo under the root', [T('PROJ-1')], happy,
      { args: { root: '/ws', repos: [{ name: 'api', path: '.', agent: 'backend-engineer', gate: null }, { name: 'web', path: 'web', agent: 'web-engineer', gate: null }] } })
    const probe = (/1\. `([^`]+)`/.exec(r.prompt('parse-index').split('## Also PROBE this session')[1] || '') || [])[1] || ''
    ok(probe.startsWith('git -C /ws rev-parse --show-toplevel; git -C /ws branch --show-current; git -C /ws/web rev-parse --show-toplevel; git -C /ws/web branch --show-current;'), `absolute under the root, never relative to wherever the agent starts (${probe.slice(0, 90)}…)`)
  }
  {
    console.log('\n── EH-1 · the first cycle is hydrated beside the index, and the loop takes its tasks')
    // PROJ-1 and PROJ-2 are ready, PROJ-3 waits on both (it rides along), PROJ-4 waits on PROJ-3
    const tasks = [T('PROJ-1'), T('PROJ-2'), T('PROJ-3', { dependsOn: ['PROJ-1', 'PROJ-2'] }), T('PROJ-4', { dependsOn: ['PROJ-3'] })]
    let earlyBeforeIndex = false
    const r = await runAll(async (label, p, o, calls) => {
      if (label === 'parse-index') {
        for (let i = 0; i < 40 && !calls.some((c) => c.label === 'hydrate:early'); i++) await tick(5)
        earlyBeforeIndex = calls.some((c) => c.label === 'hydrate:early')
        return indexOf(tasks)
      }
      if (label === 'harness-context') return { harnessMemory: 'Ledgers live in runs/ (2026-12-01).', agentMemory: {}, priorLearnings: [{ text: 'api: pin the serializer', repos: ['api'] }], priorLedgers: ['runs/a.json'] }
      if (label === 'hydrate:early') return { tasks: [{ ...T('PROJ-1') }, { ...T('2'), ticket: 'PROJ-2' }, { ...T('PROJ-3'), dependsOn: ['PROJ-1', 'PROJ-2'] }, { ...T('PROJ-9') }] }
      if (label.startsWith('hydrate:')) return { tasks: tasks.filter((t) => p.includes(`- ${t.id} `)).map((t) => ({ ...t })) }
    }, { toolHints: { tracker: 'GitHub Issues through the gh CLI' } })
    const early = r.calls.find((c) => c.label === 'hydrate:early')
    ok(earlyBeforeIndex, 'it goes out while the index is still running')
    ok(r.labels.indexOf('hydrate:early') > r.labels.indexOf('harness-context') && early.prompt.includes('Ledgers live in runs/ (2026-12-01).') && early.prompt.includes('api: pin the serializer'), 'after the harness context: it carries the memory and the learnings')
    ok(/list them yourself/.test(early.prompt) && listed(early.prompt, tasks.map((t) => t.id)).length === 0 && /at most 3 per repo/.test(early.prompt) && /at most 2 in all/.test(early.prompt), 'it lists its own issues: the unblocked ones (at most maxPerRepo a repo) and their ride-alongs (at most hydrateAhead)')
    ok(early.opts.agentType === 'grimoire:planner' && early.opts.schema && early.opts.model === 'sonnet', 'on the planner, the tracker being a CLI')
    const cycle = r.calls.filter((c) => /^hydrate:[wp]/.test(c.label))
    ok(cycle.length === 1 && listed(cycle[0].prompt, ['PROJ-1', 'PROJ-2', 'PROJ-3', 'PROJ-4']).join() === 'PROJ-4', `the cycles hydrate only what it left out (${cycle.map((c) => `${c.label}: ${listed(c.prompt, ['PROJ-1', 'PROJ-2', 'PROJ-3', 'PROJ-4']).join(' ')}`).join('; ')})`)
    ok(r.labels.indexOf('impl:PROJ-1') >= 0 && r.labels.indexOf('impl:PROJ-2') >= 0 && r.labels.indexOf('impl:PROJ-1') < r.labels.findIndex((l) => /^hydrate:[wp]/.test(l)), 'the first implementers start on its tasks, before any cycle hydration')
    ok(r.prompt('impl:PROJ-3').includes('This task was hydrated before PROJ-1, PROJ-2 landed') && !r.prompt('impl:PROJ-1').includes('was hydrated before'), 'a ride-along waits as a prefetch does, and its brief says what it was hydrated before')
    ok(r.result.done.map((d) => d.id).sort().join() === 'PROJ-1,PROJ-2,PROJ-3,PROJ-4', 'all four land, under the index ids (PROJ-2 matched by its ticket)')
    ok(r.logs.some((l) => /^◌ early hydration: 2 task\(s\) ready \(PROJ-1, PROJ-2\), 1 ahead \(PROJ-3\) · 1 not taken/.test(l)), 'logged: ready, ahead, and the task the index does not list (PROJ-9) not taken')
  }
  {
    console.log('\n── EH-2 · input problems, no reply, or a silent planner: nothing taken, the first cycle hydrates as before')
    const tasks = [T('PROJ-1')]
    for (const [why, reply] of [['input problems', { tasks: [{ ...T('PROJ-1'), taskText: 'from the early one' }], inputProblems: ['the plan and the issue disagree'] }], ['no reply', null]]) {
      const r = await runAll((label, p) => {
        if (label === 'parse-index') return indexOf(tasks)
        if (label === 'hydrate:early') return reply
        if (label.startsWith('hydrate:')) return { tasks: [{ ...T('PROJ-1'), taskText: 'from the cycle' }] }
      })
      ok(r.labels.includes('hydrate:w1') && r.prompt('impl:PROJ-1').includes('from the cycle') && r.result.done.length === 1, `${why}: hydrate:w1 builds the task`)
      ok(r.logs.some((l) => new RegExp(`early hydration ${reply ? 'reported input problems' : 'returned nothing'} — the first cycle hydrates as usual`).test(l)), `${why}: logged`)
    }
    const GH = { toolHints: { tracker: 'GitHub Issues through the gh CLI' } }
    const silent = await runAll((label, p, o) => {
      if (o && o.agentType === 'grimoire:planner') return null
      if (label.startsWith('parse-index')) return indexOf(tasks)
      if (label.startsWith('hydrate:')) return { tasks: tasks.filter((t) => p.includes(`- ${t.id} `)).map((t) => ({ ...t })) }
    }, GH)
    const e = silent.calls.find((c) => c.label === 'hydrate:early')
    ok(e && !e.opts.agentType && silent.labels.includes('harness-context~d'), 'a planner that left a start-up read unanswered: the early hydration goes to the default subagent')
  }
  {
    console.log('\n── EH-3 · no delta found: an early task builds none of one')
    const ch = { id: 'D1', op: 'add', target: 'api:db/books.subtitle', why: 'shown on the page' }
    const r = await runAll((label) => {
      if (label === 'parse-index') return indexOf([T('PROJ-1')], { deltaFound: false })
      if (label === 'hydrate:early') return { tasks: [{ ...T('PROJ-1'), deltaChanges: [ch] }] }
    })
    ok(/The design's delta: `docs\/specs\/x\.delta\.json` \(brief: "The design's delta"\) — only if that file exists/.test(r.prompt('hydrate:early')), 'the early prompt names the delta conditionally (the index has not said yet whether it exists)')
    ok(!r.labels.some((l) => /^hydrate:[wp]/.test(l)) && !r.prompt('impl:PROJ-1').includes('api:db/books.subtitle'), 'its task is taken, and the change it copied is not built')
  }
  {
    console.log('\n── EH-4 · off: claims, a resumed run, a preview, or {hydrateEarly: false}')
    const plain = (label, p) => {
      if (label.startsWith('parse-index')) return indexOf([T('PROJ-1')])
      if (label.startsWith('hydrate:')) return { tasks: [{ ...T('PROJ-1') }] }
      if (label.startsWith('claim') || label.startsWith('release') || label.startsWith('status')) return { ok: true, results: [] }
    }
    for (const [why, args] of [['claims on', { claim: { identity: 'grimoire-bot' } }], ['a resumeState', { resumeState: { landedTasks: [] }, runId: 'r-1' }], ['hydrateEarly: false', { hydrateEarly: false }]]) {
      const r = await runAll(plain, args)
      ok(!r.labels.includes('hydrate:early') && r.labels.includes('hydrate:w1'), `${why}: no early hydration, the cycle hydrates`)
    }
    const preview = await runAll(plain, { execute: false })
    ok(!preview.labels.some((l) => l.startsWith('hydrate:')), 'a preview hydrates nothing')
  }
  {
    console.log('\n── ST-1 · the reconcile script comes from its stage, before anything is dispatched')
    const seen = []
    const order = []
    const runner = stageRunner({ calls: seen })
    const wf = async (ref, a) => { order.push('stage'); return runner(ref, a) }
    const landed = [{ id: 'PROJ-1', repo: 'api', headSha: 'a'.repeat(40), firstSha: 'b'.repeat(40), status: 'DONE' }]
    const r = await runAll((label) => { order.push(label); if (label === 'parse-index') return indexOf([T('PROJ-2')]) },
      { root: '/ws', briefsDir: '.grimoire/engine-x/briefs', resumeState: { landedTasks: landed }, runId: 'r-st' }, wf)
    ok(order[0] === 'stage' && seen.length === 1, `the stage ran once, first (${order.slice(0, 3).join(' → ')})`)
    ok(seen[0].scriptPath === '/ws/.grimoire/engine-x/dist/reconcile.js', `beside the engine's copy, under the root (${seen[0].scriptPath})`)
    const a = seen[0].args
    ok(a.api === 1 && a.repos[0].name === 'api' && a.repos[0].runBranch === 'feat/proj-700-api' && a.known[0].id === 'PROJ-1' && a.known[0].firstSha === 'b'.repeat(40) && a.readOnly === false && a.afterProbe === true && a.c.MARKER_MAX_CHARS === 8000 && /R='\/ws'; builtin cd/.test(a.rootCd), 'its args: the repos with their run branches, the checkpoint\'s tasks, the engine\'s constants, the root')
    const block = (await childWorkflow({ scriptPath: 'x/reconcile.js' }, a)).block
    const [prose, script] = block.split('```bash\n') // the index wraps the script in its fast path: the prose, then the script, each verbatim
    ok(r.prompt('parse-index').includes(prose) && r.prompt('parse-index').includes(script.replace(/\n```$/, '')) && /## Also RECONCILE the run branches/.test(prose) && /c 'PROJ-1' aaaaaaaaaaaa bbbbbbbbbbbb/.test(script), 'the index prompt carries its block verbatim, the checkpoint task in it')
    const other = await runAll((label) => (label === 'parse-index' ? indexOf([T('PROJ-2')]) : undefined), { stagesDir: '/opt/stages' }, async (ref) => ({ api: 1, block: `\n\n## Also RECONCILE (from ${ref.scriptPath})` }))
    ok(other.prompt('parse-index').includes('## Also RECONCILE (from /opt/stages/reconcile.js)'), '{stagesDir} names another directory')
  }
  {
    console.log('\n── ST-2 · a stage that does not run, or answers another api: refused, nothing dispatched')
    for (const [why, wf, re] of [
      ['missing', async () => { throw new Error('cannot read workflows/dist/reconcile.js') }, /did not run: cannot read/],
      ['a stale copy', async () => ({ api: 2, block: '## Also RECONCILE' }), /speaks api 2, this engine 1 \(a stale copy\)/],
      ['it refused the arguments', async () => ({ api: 1, error: 'this stage speaks api 1; the engine asked for api 0' }), /refused: this stage speaks api 1/],
      ['no runtime support', null, /did not run: workflow is not a function/],
    ]) {
      const r = await runAll(() => undefined, {}, wf)
      ok(r.result.error === 'engine_incomplete' && r.calls.length === 0 && re.test(r.result.problems[0]) && /Copy the plugin's whole workflows\/ directory/.test(r.result.note), `${why}: engine_incomplete, no dispatch (${r.result.problems && r.result.problems[0]})`)
    }
  }
  {
    console.log('\n── WP-1 · a checkout outside the session\'s: the agents that edit files probe their Write tool there')
    const probeIndex = (sessionTop) => (label, p) => (label === 'parse-index' ? indexOf([T('PROJ-1')], { repoRoots: [{ name: 'api', root: '/wt/other/sandbox', branch: 'main' }], sessionTop, toolLatencySec: 1, home: '/home/me' }) : label.startsWith('hydrate:') ? { tasks: p.includes('- PROJ-1 ') ? [T('PROJ-1')] : [] } : undefined)
    const refuse = 'This session is running in an isolated git worktree at /wt/me, but /wt/other/sandbox/.grimoire/x belongs to a different worktree.'
    const r = await runAll((label, p, o) => {
      if (label.startsWith('preflight:') && /Write tool/.test(p)) return { ok: true, wrote: false, writeError: refuse }
      return probeIndex('/wt/me')(label, p)
    }, { root: '/wt/other/sandbox' })
    const pre = r.calls.filter((c) => c.label.startsWith('preflight:'))
    const writeProbes = pre.filter((c) => /With your Write tool \(not Bash\), create `\/wt\/other\/sandbox\/\.grimoire\/preflight-write-[0-9a-f]+\.txt`/.test(c.prompt))
    ok(writeProbes.map((c) => c.opts.agentType).join() === 'backend-engineer' && pre.filter((c) => !writeProbes.includes(c)).every((c) => /first and only action is the structured reply/.test(c.prompt)), `only the owner that edits files writes; the reviewer and the scribe answer as before (${pre.map((c) => c.label).join(', ')})`)
    ok(/rm -f '\/wt\/other\/sandbox\/\.grimoire\/preflight-write-/.test(writeProbes[0].prompt), 'and deletes the file it wrote')
    ok(r.result.error === 'write_refused' && /backend-engineer: This session is running in an isolated git worktree/.test(r.result.problems[0]) && /outside the checkout this session runs in \(\/wt\/me\)/.test(r.result.note), `refused, naming the agent, its refusal and the fix (${r.result.error})`)
    ok(!r.labels.some((l) => /^(impl|fix|hydrate:w|journal)/.test(l)), 'no implementer, no cycle hydration')
    const built = await runAll((label, p) => {
      if (label.startsWith('preflight:') && /Write tool/.test(p)) return { ok: true, wrote: true }
      return probeIndex('/wt/me')(label, p)
    }, { root: '/wt/other/sandbox', repos: [{ name: 'api', path: '.', agent: 'general-purpose', gate: null }] })
    ok(built.calls.some((c) => c.label === 'preflight:general-purpose' && /Write tool/.test(c.prompt)), 'a built-in owner is probed too: it always resolves, but it edits under the same guard')
    ok(built.logs.some((l) => /^✓ write probe: general-purpose can write under \/wt\/other\/sandbox$/.test(l)) && built.result.done.length === 1, 'a file written: the run goes on, and says so')
  }
  {
    console.log('\n── WP-2 · every checkout inside the session\'s, or no SESSION line: no write probe')
    for (const [why, top] of [['inside', '/wt/other'], ['no SESSION line', '']]) {
      const r = await runAll((label, p) => (label === 'parse-index' ? indexOf([T('PROJ-1')], { repoRoots: [{ name: 'api', root: '/wt/other/sandbox', branch: 'main' }], sessionTop: top, toolLatencySec: 1 }) : label.startsWith('hydrate:') ? { tasks: p.includes('- PROJ-1 ') ? [T('PROJ-1')] : [] } : undefined), { root: '/wt/other/sandbox' })
      ok(r.calls.filter((c) => c.label.startsWith('preflight:')).every((c) => !/Write tool/.test(c.prompt)) && r.result.done.length === 1, `${why}: every preflight is the one-line reply`)
    }
    const odd = await runAll((label, p) => (label === 'parse-index' ? indexOf([T('PROJ-1')], { repoRoots: [{ name: 'api', root: '/wt/other/a`x`/../b', branch: 'main' }], sessionTop: '/wt/me', toolLatencySec: 1 }) : label.startsWith('hydrate:') ? { tasks: p.includes('- PROJ-1 ') ? [T('PROJ-1')] : [] } : undefined))
    ok(odd.calls.filter((c) => c.label.startsWith('preflight:')).every((c) => !/Write tool/.test(c.prompt)) && odd.logs.some((l) => /^⚠ write probe skipped: .* is not a plain absolute path/.test(l)), 'a reported root that is not a plain path (a backtick, a `..` segment) is never put in a prompt: the probe is skipped, and says so')
    const r = await runAll(() => undefined)
    ok(/echo "SESSION \$\(git rev-parse --show-toplevel 2>\/dev\/null\)"/.test(r.prompt('parse-index')) && /no `cd` before it/.test(r.prompt('parse-index')), "the probe's first call prints the session's own checkout, run from where the shell starts")
  }
} finally {
  rmSync(TMP, { recursive: true, force: true })
}
console.log(`\n${PASS} passed · ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
