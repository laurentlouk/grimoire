// ════════════════════════════════════════════════════════════════════════════
//  Regression tests — defects a live run of 0.47.0 found (2026-11-30)
//  (orchestrate-loop.js)
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node workflows/tests/live-run-0470.test.mjs
//
//  A throwaway project on GitHub Issues (ids '#2', '#3', '#4') was built by the loop and by one
//  agent, then scored on a hidden suite (docs/research/2026-11-30-loop-vs-solo.md). The loop:
//    • dropped a valid hydration as HYDRATION_MISSING because the hydrator wrote '2' for '#2',
//      and spent an opus replan on it before any code was written;
//    • kept a false edge the index invented (#3 blocked on #2) although hydration, which read
//      the issue in full, found none: two parallel tasks ran one after the other.
//
//  What this locks down:
//    • a task hydrated (just in time or prefetched) or replanned under another spelling of its
//      tracker id lands under the index's id; a replanned task's blockers are matched the same way
//    • hydration can add a blocker the index missed (the issue is held), never remove one: an edge it
//      omits, spells differently ('1.1') or answers with [] is kept, and the disagreement journaled
//
//  Same harness contract as the other loop tests: scripted agent stubs keyed by dispatch label.
import { childWorkflow } from './support/child-workflow.mjs'
import { body, lockArgs, lockShim, happy, tick, T, impl, sandbox, scriptOf, RUN_BRANCH, payloadOf } from './support/script-harness.mjs'

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }

const INPUTS = { specPath: 'docs/specs/x.md', planPath: 'docs/plans/x.md', project: 'acme/tallyx#1',
  repos: [{ name: 'api', path: 'repositories/api', agent: 'backend-engineer', tags: ['cli'], gate: null }],
  precheck: false, verifyFindings: false, telemetry: { enabled: false }, execute: true }
const issue = (id, dependsOn = []) => ({ id, title: `Title of ${id}`, repo: 'api', state: 'todo', assignee: '', dependsOn })
const indexOf = (issues) => ({ slices: [{ slice: 1, sliceLabel: 'v', issues }], hookProblems: [] })
// the GitHub hydrator observed live: the number without its '#'
const bare = (id) => id.replace(/^#/, '')

async function run(scenario, responder, args = {}) {
  const calls = []
  const agent = lockShim(async (prompt, opts = {}) => {
    const label = opts.label || '?'
    calls.push({ label, prompt, opts })
    const r = await responder(label, prompt, opts, calls)
    if (r !== undefined) return r
    if (label.startsWith('harness-context')) return { harnessMemory: '', agentMemory: {}, priorLearnings: [], priorLedgers: [] }
    if (label.startsWith('ledger')) return { path: 'runs/x.json', branch: 'harness/run-x' }
    if (label === 'crystallize') return { reports: [], skillsCreated: [], skillsPatched: [], memoryEntriesAdded: 0, docsSynced: [], prUrl: '', summary: '' }
    return happy(label, prompt)
  })
  const parallel = (thunks) => Promise.all(thunks.map((t) => Promise.resolve().then(t).catch(() => null)))
  const fn = new AsyncFunction('agent', 'parallel', 'pipeline', 'log', 'phase', 'args', 'budget', 'workflow', body)
  const logs = []
  const result = await fn(agent, parallel, async () => {}, (m) => logs.push(m), () => {}, { ...INPUTS, ...lockArgs, ...args },
    { total: null, spent: () => 0, remaining: () => Infinity }, childWorkflow)
  console.log(`\n── ${scenario}`); if (process.env.DBG && scenario.startsWith(process.env.DBG)) console.log(logs.join("\n"), "\nLABELS", calls.map((c) => c.label).join(" "), "\nDONE", JSON.stringify((result.done||[]).map((d) => d.id)), "\nNEEDS", JSON.stringify(result.needsAttention))
  return { result, calls, logs, labels: calls.map((c) => c.label) }
}
// hydrate the issues a prompt asks for, from a table of tasks keyed by index id
const hydrateFrom = (table, spell = (id) => id) => (prompt) => ({
  tasks: Object.keys(table).filter((id) => prompt.includes(`- ${id} `)).map((id) => ({ ...table[id], id: spell(id), ticket: spell(id) })),
})

// ══════ 1 · just-in-time hydration answers '2' for '#2' → matched, no replan ══════
{
  const tasks = { '#2': T('#2'), '#3': T('#3') }
  const { result, labels, logs } = await run('1 · hydrator drops the "#" → the task still runs under "#2"', (label, p) => {
    if (label === 'parse-index') return indexOf([issue('#2'), issue('#3')])
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks, bare)(p)
    if (label.startsWith('impl:')) return impl('aaaaaaa')
  })
  ok(!logs.some((l) => /hydration returned no task/.test(l)), 'no HYDRATION_MISSING')
  ok(!labels.some((l) => l.startsWith('replan')), 'no replan was spent')
  ok(labels.includes('impl:#2') && labels.includes('impl:#3'), 'both tasks dispatched under the index ids')
  ok(result.done.map((d) => d.id).sort().join(',') === '#2,#3', 'both landed under "#2" and "#3"')
}

// ══════ 2 · ride-along and prefetch, both answered without the '#' → used, never hydrated twice ══════
{
  const tasks = { '#2': T('#2'), '#3': T('#3', { dependsOn: ['#2'] }), '#4': T('#4', { dependsOn: ['#3'] }) }
  const { result, labels, calls } = await run('2 · #3 rides along with #2, #4 is prefetched while #3 runs — all spelled bare', async (label, p) => {
    if (label === 'parse-index') return indexOf([issue('#2'), issue('#3', ['#2']), issue('#4', ['#3'])])
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks, bare)(p)
    if (label === 'impl:#2') { await tick(20); return impl('aaaaaaa') }
    if (label === 'impl:#3') { await tick(40); return impl('bbbbbbb', 'aaaaaaa') }
    if (label.startsWith('impl:')) return impl('ccccccc', 'bbbbbbb')
  }, { hydrateEarly: false }) // the cycle's ride-along and prefetch (startup-0510 covers the early hydration)
  const hydrations = labels.filter((l) => l.startsWith('hydrate:'))
  const w1 = (calls.find((c) => c.label === 'hydrate:w1') || {}).prompt || ''
  ok(w1.includes('- #2 ') && w1.includes('- #3 ') && !w1.includes('- #4 '), 'cycle 1 hydrates #2 with #3 riding along (it waits on #2 only), not #4')
  ok(hydrations.join(',') === 'hydrate:w1,hydrate:p1', `then one prefetch for #4, and nothing hydrated twice (${hydrations.join(', ')})`)
  ok(result.done.map((d) => d.id).sort().join(',') === '#2,#3,#4', 'all three landed under their index ids')
}

// ══════ 3 · a replanned task spelled '2', blocked on '1' → requeued as '#2' behind '#1' ══════
{
  let first = true
  const tasks = { '#1': T('#1'), '#2': T('#2', { dependsOn: ['#1'] }) }
  const { result, calls } = await run('3 · replan drops the "#" in its id and its blockers', (label, p) => {
    if (label === 'parse-index') return indexOf([issue('#1'), issue('#2', ['#1'])])
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
    if (label === 'impl:#1') { if (first) { first = false; return { status: 'BLOCKED', summary: 'stuck', concerns: 'x' } } return impl('aaaaaaa') }
    if (label === 'impl:#2') return impl('bbbbbbb')
    if (label.startsWith('replan')) return { decision: 'REVISE', cause: 'code', reason: 'retry #1 first, then #2 on top', learnings: [],
      tasks: [{ ...T('1'), id: '1', ticket: '1' }, { ...T('2'), id: '2', ticket: '2', dependsOn: ['1'] }] }
  })
  const order = calls.map((c) => c.label)
  ok(result.done.map((d) => d.id).sort().join(',') === '#1,#2', 'the requeued tasks landed under "#1" and "#2"')
  ok(!result.done.some((d) => d.id === '1' || d.id === '2'), 'no task landed under the bare spelling')
  ok(order.lastIndexOf('impl:#2') > order.lastIndexOf('impl:#1'), '"#2" waited for "#1": its blocker "1" was matched, not read as outside the project')
}

// ══════ 4 · the index says #3 → #2; hydration lists none → the edge is KEPT (never dropped on its word) ══════
{
  let reviewed2 = false, sawReviewed2 = null
  const tasks = { '#2': T('#2'), '#3': T('#3', { dependsOn: [] }) }
  const { logs, result } = await run('4 · hydration omits an index edge: kept, the disagreement logged', async (label, p) => {
    if (label === 'parse-index') return indexOf([issue('#2'), issue('#3', ['#2'])])
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
    if (label === 'impl:#2') { await tick(30); return impl('aaaaaaa') }
    if (/^(spec-hawk|break-it):#2/.test(label)) { await tick(30); reviewed2 = true; return { verdict: 'PASS', findings: [], summary: 'ok' } }
    if (label === 'impl:#3') { sawReviewed2 = reviewed2; return impl('bbbbbbb', 'aaaaaaa') }
  })
  ok(logs.some((l) => /#3: hydration does not list #2 as a blocker, the index does — kept/.test(l)), 'the disagreement is logged')
  ok(sawReviewed2 === true, '#3 waited for #2 to pass review: an edge is never dropped on hydration\'s word')
  ok(result.done.map((d) => d.id).sort().join(',') === '#2,#3', 'both landed')
}

// ══════ 5 · the index misses #3 → #2; hydration finds it → #3 held until #2 lands ══════
{
  let landed2 = false, sawLanded2 = null
  const tasks = { '#2': T('#2'), '#3': T('#3', { dependsOn: ['#2'] }) }
  const { logs, result } = await run('5 · a missing index edge holds the issue once hydration reads it', async (label, p) => {
    if (label === 'parse-index') return indexOf([issue('#2'), issue('#3')])
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
    if (label === 'impl:#2') { await tick(20); return impl('aaaaaaa') }
    if (/^(spec-hawk|break-it):#2/.test(label)) { await tick(20); landed2 = true; return { verdict: 'PASS', findings: [], summary: 'ok' } }
    if (label === 'impl:#3') { sawLanded2 = landed2; return impl('bbbbbbb', 'aaaaaaa') }
  })
  ok(logs.some((l) => /#3: held — hydration found it blocked on #2/.test(l)), 'the hold is logged')
  ok(sawLanded2 === true, '#3 was dispatched only after #2 passed review')
  ok(result.done.map((d) => d.id).sort().join(',') === '#2,#3', 'both landed')
}

// ══════ 6 · with a root, the precheck's command lines name the repo by its absolute path ══════
{
  const tasks = { '#2': T('#2') }
  const { calls } = await run('6 · precheck fact sheet: absolute repo path under a root', (label, p) => {
    if (label === 'parse-index') return indexOf([issue('#2')])
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
    if (label.startsWith('impl:')) return { ...impl('aaaaaaa', '0000000'), firstSha: 'aaaaaaa' }
    if (label.startsWith('precheck:')) return { verdict: 'PASS', problems: [], summary: 'ok' }
  }, { precheck: true, root: '/work/space' })
  const pc = (calls.find((c) => c.label === 'precheck:#2') || {}).prompt || ''
  const gits = [...pc.matchAll(/git -C (\S+)/g)].map((m) => m[1])
  ok(gits.length > 0, `the precheck prompt carries git command lines (${gits.length})`)
  ok(gits.every((g) => g === '/work/space/repositories/api'), `every one names the repo absolutely (${[...new Set(gits)].join(' ')})`)
}

// ══════ 7 · a precheck that could not run is a logged skip, never a pass; the panel still runs ══════
{
  const tasks = { '#2': T('#2') }
  const { result, logs, labels } = await run('7 · precheck UNRUNNABLE → skipped, not passed, panel runs', (label, p) => {
    if (label === 'parse-index') return indexOf([issue('#2')])
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
    if (label.startsWith('impl:')) return impl('aaaaaaa')
    if (label.startsWith('precheck:')) return { verdict: 'UNRUNNABLE', problems: [], summary: 'fatal: Invalid revision range' }
  }, { precheck: true })
  ok(result.precheckStats.unrunnable === 1, 'counted as unrunnable')
  ok(result.precheckStats.failed === 0 && result.precheckStats.fixDispatches === 0, 'no fix bought for it')
  ok(logs.some((l) => /#2: precheck could not run — skipped, not passed \(fatal: Invalid revision range\)/.test(l)), 'the skip is logged with its reason')
  ok(labels.filter((l) => l.startsWith('precheck:')).length === 1, 'not retried into the same failure')
  ok(labels.includes('spec-hawk:#2'), 'the panel still reviews the change')
  ok(result.done.map((d) => d.id).join(',') === '#2', 'the task landed')
}

// ══════ 8 · the ledger: one verbatim script with its own worktree, run for real; crystallize likewise ══════
{
  const S = sandbox()
  try {
    const tasks = { '#2': T('#2') }
    let ledgerPrompt = '', ledgerOut = ''
    const { calls } = await run('8 · ledger script writes, commits and pushes from its own worktree', (label, p) => {
      if (label === 'parse-index') return indexOf([issue('#2')])
      if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
      if (label.startsWith('impl:')) return impl('aaaaaaa')
    }, { root: S.W, crystallize: 'always', crystallizeIsolation: false })
    ledgerPrompt = (calls.find((c) => c.label === 'ledger') || {}).prompt || ''
    const ledgerOpts = (calls.find((c) => c.label === 'ledger') || {}).opts || {}
    const cryOpts = (calls.find((c) => c.label === 'crystallize') || {}).opts || {}
    ok(ledgerOpts.isolation === undefined && cryOpts.isolation === undefined, 'the ledger never asks the runtime for isolation; crystallize does not when crystallizeIsolation is false')
    const r = S.exec('bash', scriptOf(ledgerPrompt))
    const rms = [...scriptOf(ledgerPrompt).matchAll(/rm -f ([^;\n|&]+)/g)].map((m) => m[1].trim())
    ok(rms.length > 0 && rms.every((t) => !/\$(F|O|N)\b|\$\(/.test(t)), `every rm targets a path Claude Code's safety check can resolve: literals, $L and $$ only (${rms.join(' · ')})`)
    ledgerOut = r.out
    const m = /^LEDGER (\S+) (\S+)$/m.exec(ledgerOut)
    ok(!!m, `the script prints LEDGER <path> <branch> (${ledgerOut.trim().split('\n').pop()})`)
    if (m) {
      const [, path, branch] = m
      ok(/^runs\/\d{4}-\d\d-\d\d-.+\.json$/.test(path) && /^harness\/run-\d{4}-\d\d-\d\d-/.test(branch), 'path and branch carry the date and the project slug')
      const pushed = S.sh(`git --git-dir=origin.git show ${branch}:${path}`)
      ok(pushed.includes('acme/tallyx#1'), 'the ledger file reached origin on its branch')
      ok(S.sh(`git --git-dir=origin.git rev-parse ${branch}~1`) === S.sh('git --git-dir=origin.git rev-parse main'), 'the branch is one commit on top of the default branch')
    }
    ok(S.sh('git branch --show-current', S.W) === RUN_BRANCH && S.sh('git status --porcelain', S.W) === '', 'the live checkout kept its branch and stayed clean')
    ok(S.sh('git worktree list', S.W).split('\n').length === 1, 'the script removed its worktree')
    const again = S.exec('bash', scriptOf(ledgerPrompt)).out
    ok(/^LEDGER runs\/\S+-2\.json /m.test(again), 'a second ledger the same day gets the -2 suffix, on top of the first')
    const cry = (calls.find((c) => c.label === 'crystallize') || {}).prompt || ''
    ok(cry.includes(`worktree add ${S.W}/.worktrees/crystallize-`) && /worktree add \S+ harness\/run-x/.test(cry), 'crystallize is told to create its own worktree of the ledger branch, by absolute path')
  } finally { S.done() }
}

// ══════ 9 · upstreamIssues: false — crystallize reports grimoire defects and files nothing ══════
{
  const tasks = { '#2': T('#2') }
  const cry = async (args) => {
    const { calls } = await run(`9 · crystallize, upstreamIssues ${JSON.stringify(args.upstreamIssues)}`, (label, p) => {
      if (label === 'parse-index') return indexOf([issue('#2')])
      if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
      if (label.startsWith('impl:')) return impl('aaaaaaa')
    }, args)
    return (calls.find((c) => c.label === 'crystallize') || {}).prompt || ''
  }
  const off = await cry({ upstreamIssues: false, crystallize: 'always' })
  const on = await cry({ crystallize: 'always' })
  ok(/Upstream issues are OFF for this run/.test(off) && /file or comment on NO issue/.test(off), 'off: the header says to report upstream defects and file nothing')
  ok(on.length > 0 && !/Upstream issues are OFF/.test(on), 'by default: no such line (the brief files upstream issues as before)')
}

// ══════ 10 · the mechanical steps run on the scribe once the preflight saw it, else as before ══════
{
  const tasks = { '#2': T('#2') }
  const MECH = /^(ship:|seal:|ledger$|journal#|env:|sync:)/
  const go = async (name, args, silentScribe) => run(name, (label, p, o) => {
    if (label === 'parse-index') return indexOf([issue('#2')])
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
    if (label.startsWith('impl:')) return impl('aaaaaaa')
    if (label.startsWith('preflight:')) return silentScribe && o.agentType === 'grimoire:scribe' ? null : { ok: true }
  }, args)
  const a = await go('10a · the scribe answers the preflight → every mechanical step runs on it', {}, false)
  const mechA = a.calls.filter((c) => MECH.test(c.label))
  ok(a.labels.includes('preflight:grimoire:scribe'), 'the scribe is probed with the others')
  ok(mechA.length >= 3 && mechA.every((c) => c.opts.agentType === 'grimoire:scribe'), `ship, seal and ledger dispatch as grimoire:scribe (${mechA.map((c) => c.label).join(', ')})`)
  ok(a.calls.filter((c) => /^(impl:|spec-hawk:|break-it:|hydrate:)/.test(c.label)).every((c) => c.opts.agentType !== 'grimoire:scribe'), 'nothing that needs judgment does')
  const b = await go('10b · the scribe is silent twice → the run goes on, on the default subagent', {}, true)
  ok(!b.result.error && b.result.done.length === 1, 'not refused: built')
  ok(b.labels.includes('preflight:grimoire:scribe~r1'), 'probed once more first')
  ok(b.calls.filter((c) => MECH.test(c.label)).every((c) => c.opts.agentType === undefined), 'every mechanical step on the default subagent')
  ok(b.logs.some((l) => /grimoire:scribe did not answer — the mechanical steps run on the default subagent/.test(l)), 'the fallback is logged')
  const c = await go('10c · preflight off → the default subagent, never an unproven type', { preflight: false }, false)
  ok(c.calls.filter((x) => MECH.test(x.label)).every((x) => x.opts.agentType === undefined) && c.result.done.length === 1, 'no scribe without a preflight')
}

// ══════ 11 · a state kind the tracker cannot show is asked for once, then never again ══════
{
  const tasks = { '#2': T('#2'), '#3': T('#3', { dependsOn: ['#2'] }) }
  const { result, calls } = await run('11 · GitHub Issues has no "in progress": dropped after the first answer', async (label, p) => {
    if (label === 'parse-index') return indexOf([issue('#2'), issue('#3', ['#2'])])
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
    if (label === 'impl:#2') { await tick(20); return impl('aaaaaaa') }
    if (label.startsWith('impl:')) return impl('bbbbbbb', 'aaaaaaa')
    if (label === 'status#1') return { moved: [], failed: ['#2: no in-progress state'], unsupported: ['in progress'] }
    if (label.startsWith('status#')) return { moved: [...p.matchAll(/^- (#\d+) →/gm)].map((m) => m[1]) }
  }, { trackerStatus: true })
  const statuses = calls.filter((c) => c.label.startsWith('status#'))
  ok(/#2 → in progress/.test(statuses[0] ? statuses[0].prompt : ''), 'the first batch asked for "in progress"')
  ok(statuses.slice(1).every((c) => !/→ in progress/.test(c.prompt)), `no later batch asks for it (${statuses.length} batch(es))`)
  ok(statuses.slice(1).some((c) => /→ in review/.test(c.prompt)), '"in review" moves go on')
  ok(JSON.stringify(result.trackerStatus.unsupported) === '["in progress"]', 'the summary names the unsupported kind')
}

// ══════ 12 · a script still reaches the root when an agent glues its own failing `cd … &&` onto it ══════
{
  const S = sandbox()
  try {
    const tasks = { '#2': T('#2') }
    const { calls } = await run('12 · `cd` aliased away + a glued-on `cd X &&`: the script still runs at the root', (label, p) => {
      if (label === 'parse-index') return indexOf([issue('#2')])
      if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
      if (label.startsWith('impl:')) return impl('aaaaaaa')
    }, { root: S.W })
    const ship = (calls.find((c) => /^ship:/.test(c.label)) || {}).prompt || ''
    const head = scriptOf(ship).split('\n').slice(0, 2).join('\n') // the bare `:` and the cd to the root
    ok(head.startsWith(':\nR='), 'the script opens with a bare `:` line, then the root')
    // the shell of the live run: `cd` is a function calling a missing `z`; the agent prefixed its own cd
    const glued = `cd() { z "$@"; }\ncd '${S.W}' && ${head}\npwd`
    const r = S.exec('bash', glued)
    ok(r.out.trim().split('\n').pop() === S.W || r.out.trim().split('\n').pop() === S.sh('pwd -P', S.W), `it ends at the root (${r.out.trim().split('\n').pop()})`)
  } finally { S.done() }
}

// ══════ 13 · shell:cd — a `cd` aliased away refuses the run at start, with the fix ══════
{
  const S = sandbox()
  try {
    const tasks = { '#2': T('#2') }
    let envPrompt = ''
    const { result, labels } = await run('13 · the built-in shell:cd check', (label, p) => {
      if (label === 'parse-index') {
        envPrompt = p
        // the index transcribes the start checks: shell:cd failed (127: `z` not found), the others passed
        return { ...indexOf([issue('#2')]), envResults: [...p.matchAll(/\bsay (?:'([^']+)'|(power)) /g)].map((m) => m[1] || m[2]).map((name) => ({ name, exit: name === 'shell:cd' ? 127 : 0, output: name === 'shell:cd' ? '(eval):1: command not found: z' : '' })) }
      }
      if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
      if (label.startsWith('impl:')) return impl('aaaaaaa')
    }, { root: S.W })
    ok(/# shell:cd: a plain cd works in this shell/.test(envPrompt), 'the start checks carry shell:cd')
    ok(result.error === 'environment_unavailable' && !labels.some((l) => l.startsWith('impl:')), `a failing shell:cd refuses the run before anything is built (${result.error})`)
    ok(/Guard the alias the same way/.test(JSON.stringify(result)), 'the refusal carries the fix: guard the alias like the tool\'s own init')
    // the script itself, in a shell whose cd calls a missing `z` (the live machine), and in a sane one
    const line = (envPrompt.match(/^\( \( cd \/ && \[ "\$\(pwd\)" = \/ \] \).*$/m) || [''])[0]
    ok(!!line, 'its probe is a plain `cd /` in a subshell')
    const j = (/& J(\d+)=\$!/.exec(line) || [])[1]
    const probe = (prelude) => S.exec('bash', `${prelude}\nE=$(mktemp -d)\n${line}\nwait "$J${j}"; cat "$E/${j}.rc"`).out.trim().split('\n').pop()
    ok(probe('cd() { z "$@"; }') !== '0', 'it fails when cd calls a command that does not exist')
    ok(probe(':') === '0', 'it passes in a shell whose cd works')
  } finally { S.done() }
}

// ══════ 14 · crystallize runs when the run gave it something to learn from ══════
{
  const tasks = { '#2': T('#2') }
  const clean = await run('14a · a clean run: ledger written, crystallize left for the review threads', (label, p) => {
    if (label === 'parse-index') return indexOf([issue('#2')])
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
    if (label.startsWith('impl:')) return impl('aaaaaaa')
  })
  ok(clean.labels.includes('ledger') && !clean.labels.includes('crystallize'), 'the ledger is written, crystallize is not dispatched')
  ok(clean.logs.some((l) => /a clean run .* crystallize skipped; run \/grimoire:crystallize once the PR's review threads settle/.test(l)), 'the skip says why and what to run later')
  ok(clean.result.harness && clean.result.harness.skipped === 'clean run', 'result.harness says it was skipped')
  const withFix = () => {
    let n = 0
    return (label, p) => {
      if (label === 'parse-index') return indexOf([issue('#2')])
      if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
      if (label.startsWith('impl:')) return impl('aaaaaaa')
      if (label.startsWith('fix:')) return impl('bbbbbbb', 'aaaaaaa')
      if (label === 'spec-hawk:#2' && n++ === 0) return { verdict: 'FAIL', findings: [{ severity: 'major', file: 'src/a.js', line: 3, issue: 'the spec asks for X' }], summary: 'fail' }
    }
  }
  const fixed = await run("14b · a run with a fix round, crystallize 'after' (the default): handed back, never run inside", withFix())
  ok(fixed.labels.some((l) => l.startsWith('fix:')) && !fixed.labels.includes('crystallize'), `a fix round was bought, and no crystallize ran inside the run (${fixed.labels.filter((l) => /^(fix:|crystallize)/.test(l)).join(', ')})`)
  const nx = fixed.result.harness && fixed.result.harness.next
  ok(!!nx && nx.skill === 'crystallize' && nx.model === 'sonnet' && nx.isolation === 'worktree', `result.harness.next: the learning step to launch, on sonnet, in a worktree (${JSON.stringify(nx && { model: nx.model, isolation: nx.isolation })})`)
  ok(!!nx && nx.signals.some((x) => /1 fix round/.test(x)) && nx.prompt.includes('## Work from this run') && nx.prompt.includes('the spec asks for X') && nx.prompt.includes('harness/run-x'), 'its brief is built from the run: the signals, the finding the fix answered, the ledger branch')
  ok(/launch harness\.next now/.test(fixed.result.note) && fixed.logs.some((l) => /the learning step runs after this run, from its logs/.test(l)), 'the note and the log say to launch it')
  const inside = await run("14b' · crystallize: 'signal' runs it inside the run, on sonnet", withFix(), { crystallize: 'signal' })
  const cry = inside.calls.find((c) => c.label === 'crystallize')
  ok(!!cry && cry.opts.model === 'sonnet' && cry.prompt.includes('the spec asks for X'), 'dispatched once, on sonnet, with the digest')
  const always = await run('14c · crystallize: always', (label, p) => {
    if (label === 'parse-index') return indexOf([issue('#2')])
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
    if (label.startsWith('impl:')) return impl('aaaaaaa')
  }, { crystallize: 'always' })
  ok(always.labels.includes('crystallize'), "{crystallize:'always'} runs it after a clean run too")
}

// ══════ 15 · the ledger: compact, and sent once more when the writer returns nothing ══════
{
  const tasks = { '#2': T('#2') }
  const calls = []
  const AsyncFunction2 = Object.getPrototypeOf(async function () {}).constructor
  let n = 0
  const agent = lockShim(async (prompt, opts = {}) => {
    const label = opts.label || '?'
    calls.push({ label, prompt, opts })
    if (label === 'parse-index') return indexOf([issue('#2')])
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(prompt)
    if (label === 'harness-context') return { harnessMemory: '', agentMemory: {}, priorLearnings: [], priorLedgers: [] }
    if (label.startsWith('impl:')) return impl('aaaaaaa')
    if (label.startsWith('ledger')) return n++ === 0 ? { path: '', branch: '' } : { path: 'runs/x.json', branch: 'harness/run-x' }
    if (label === 'crystallize') return { reports: [], skillsCreated: [], skillsPatched: [], memoryEntriesAdded: 0, docsSynced: [], prUrl: '', summary: '' }
    return happy(label, prompt)
  })
  const fn = new AsyncFunction2('agent', 'parallel', 'pipeline', 'log', 'phase', 'args', 'budget', 'workflow', body)
  const logs = []
  const result = await fn(agent, (th) => Promise.all(th.map((t) => Promise.resolve().then(t).catch(() => null))), async () => {}, (m) => logs.push(m), () => {},
    { ...INPUTS, ...lockArgs }, { total: null, spent: () => 0, remaining: () => Infinity }, childWorkflow)
  console.log('\n── 15b · the retry')
  const ledgers = calls.filter((c) => c.label.startsWith('ledger')).map((c) => c.label)
  ok(ledgers.join(',') === 'ledger,ledger~r1', `one retry after an empty answer (${ledgers.join(', ')})`)
  ok(result.harness && result.harness.ledger && result.harness.ledger.path === 'runs/x.json', 'the retried ledger is the run\'s')
  ok(logs.some((l) => /the ledger writer returned no ledger — sending it once more/.test(l)), 'the retry is logged')
  const payload = (/<<'GRIMOIRE_EOF'\n([\s\S]*?)\nGRIMOIRE_EOF/.exec(calls.find((c) => c.label === 'ledger').prompt) || [])[1] || ''
  const text = Buffer.from(payload.replace(/\s+/g, ''), 'base64').toString('utf8')
  ok(text.trim().split('\n').length === 1 && JSON.parse(text).project === 'acme/tallyx#1', 'the payload is one line of compact JSON')
}

// ══════ 16 · a first run's missing run branch is no fetch warning ══════
{
  const tasks = { '#2': T('#2') }
  const go = (b) => run(`16 · BRANCH ${b.sync} fetch=${b.fetch}`, (label, p) => {
    if (label === 'parse-index') return { ...indexOf([issue('#2')]), runBranches: [{ repo: 'api', local: '', remote: '', ahead: '', ...b }] }
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
    if (label.startsWith('impl:')) return impl('aaaaaaa')
  })
  const first = await go({ sync: 'missing', fetch: 'failed' })
  ok(!first.logs.some((l) => /could not fetch origin\//.test(l)) && first.logs.some((l) => /no run branch \S+ yet, here or on origin — a first run/.test(l)), 'a first run says so, without the offline warning')
  const behind = await go({ sync: 'behind', fetch: 'failed', local: 'aaaaaaa', remote: 'bbbbbbb' })
  ok(behind.logs.some((l) => /could not fetch origin\//.test(l)), 'a branch that exists and could not be fetched still warns')
}

// ══════ 17 · fail closed: blockers hydration misspells, ride-alongs that fail, ledger answers that are not plain ══════
{
  let reviewed1 = false, saw = null
  const tasks = { '#1': T('#1'), '#2': T('#2', { dependsOn: ['1.1'] }) }
  const a = await run('17a · a blocker hydration spells in no project form ("1.1") never reads as met', async (label, p) => {
    if (label === 'parse-index') return indexOf([issue('#1'), issue('#2', ['#1'])])
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
    if (label === 'impl:#1') { await tick(20); return impl('aaaaaaa') }
    if (/^(spec-hawk|break-it):#1/.test(label)) { await tick(20); reviewed1 = true; return { verdict: 'PASS', findings: [], summary: 'ok' } }
    if (label === 'impl:#2') { saw = reviewed1; return impl('bbbbbbb', 'aaaaaaa') }
  })
  ok(saw === true && a.result.done.length === 2, '#2 still waited for #1')
}
{
  const tasks = { '#2': T('#2'), '#3': T('#3', { dependsOn: ['#2'] }) }
  const b = await run('17b · a hydration that fails with a ride-along aboard is sent again without it, and the run goes on', (label, p) => {
    if (label === 'parse-index') return indexOf([issue('#2'), issue('#3', ['#2'])])
    if (label === 'hydrate:w1') return { tasks: [], inputProblems: ['#3: its body cannot be read'] }
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
    if (label.startsWith('impl:')) return impl('aaaaaaa')
  })
  const own = (b.calls.find((c) => c.label === 'hydrate:w1~own') || {}).prompt || ''
  ok(own.includes('- #2 ') && !own.includes('- #3 '), "the retry carries the cycle's own issue only")
  ok(!b.result.halt && b.result.done.map((d) => d.id).sort().join(',') === '#2,#3', 'no halt: both landed (#3 hydrated when picked)')
}
{
  const tasks = { '#2': T('#2') }
  const bad = { path: 'runs/x.json', branch: "harness/run-x'; touch /tmp/pwned; '" }
  const c = await run('17c · a ledger answer that is not a plain ref is not used', (label, p) => {
    if (label === 'parse-index') return indexOf([issue('#2')])
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
    if (label.startsWith('impl:')) return impl('aaaaaaa')
    if (label.startsWith('ledger')) return bad
  }, { crystallize: 'always' })
  ok(!c.labels.includes('crystallize') && c.logs.some((l) => /named a branch or file the script does not write .* not used/.test(l)), 'rejected: no crystallize is briefed with it')
  const d = await run('17d · crystallize keeps the runtime isolation by default', (label, p) => {
    if (label === 'parse-index') return indexOf([issue('#2')])
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
    if (label.startsWith('impl:')) return impl('aaaaaaa')
  }, { crystallize: 'always' })
  const cry = d.calls.find((x) => x.label === 'crystallize') || { opts: {}, prompt: '' }
  ok(cry.opts.isolation === 'worktree' && /the runtime already put you in one of the orchestrating repo/.test(cry.prompt) && !/worktree add/.test(cry.prompt), 'isolated, and told to check the ledger branch out where it is')
}

// ══════ 18 · narrow agents for planning, known tracker kinds, no probe of a built-in type (run 6) ══════
{
  const tasks = { '#2': T('#2'), '#3': T('#3') }
  const responder = (label, p) => {
    if (label === 'parse-index') return indexOf([issue('#2'), issue('#3', ['#2'])])
    if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
    if (label.startsWith('impl:')) return impl(label.includes('#3') ? 'bbbbbbb' : 'aaaaaaa')
  }
  const GH = { toolHints: { tracker: 'GitHub Issues of acme/tallyx through the gh CLI, already authenticated' }, trackerStatus: true }
  const a = await run('18a · a tracker reached through gh: the start-up reads run on the planner, which then hydrates', responder, GH)
  const probes = a.labels.filter((l) => l.startsWith('preflight:'))
  const startUp = a.calls.filter((c) => c.label === 'parse-index' || c.label === 'harness-context')
  ok(startUp.length === 2 && startUp.every((c) => c.opts.agentType === 'grimoire:planner'), `the index and the harness context run on the planner, at once (${startUp.map((c) => `${c.label}=${c.opts.agentType}`).join(', ')})`)
  ok(!probes.includes('preflight:grimoire:planner') && probes.includes('preflight:grimoire:scribe'), `its replies proved it: the planner is not probed again, the scribe is (${probes.join(', ')})`)
  ok(!a.labels.some((l) => /~d$/.test(l)), 'nothing sent again on the default subagent')
  const hyd = a.calls.filter((c) => c.label.startsWith('hydrate:'))
  ok(hyd.length > 0 && hyd.every((c) => c.opts.agentType === 'grimoire:planner'), 'every hydration runs on the planner')
  ok(!a.labels.some((l) => l.startsWith('status#')), `in progress and in review are known to be missing on GitHub Issues: no status dispatch (${a.labels.filter((l) => l.startsWith('status')).join(', ') || 'none'})`)
  const MCP = { toolHints: { tracker: 'mcp__linear__* (Linear)' } }
  const b = await run('18b · a tracker reached through MCP: no planner, hydrations on the default subagent', responder, MCP)
  ok(!b.labels.includes('preflight:grimoire:planner') && b.calls.filter((c) => c.label.startsWith('hydrate:')).every((c) => !c.opts.agentType), 'not probed, not used')
  const idxB = b.calls.find((c) => c.label === 'parse-index') || { opts: {} }
  const ctxB = b.calls.find((c) => c.label === 'harness-context') || { opts: {} }
  ok(!idxB.opts.agentType && ctxB.opts.agentType === 'grimoire:planner', 'the index reads the tracker: default subagent; the harness context reads files only: the planner')
  // the planner silent wherever it is sent: each start-up read again on the default subagent, then the probe, then said once
  const silent = (label, p, o) => (o && o.agentType === 'grimoire:planner' ? null : responder(label.replace(/~d$/, ''), p))
  const c = await run('18c · a planner that does not answer: the default subagent, said once', silent, GH)
  ok(['parse-index', 'harness-context'].every((l) => c.labels.includes(l) && c.labels.includes(`${l}~d`) && !(c.calls.find((x) => x.label === `${l}~d`) || { opts: { agentType: 1 } }).opts.agentType), `the index and the harness context are sent again on the default subagent (${c.labels.filter((l) => /^(parse-index|harness-context)/.test(l)).join(', ')})`)
  ok(c.logs.filter((l) => /^◎ (parse-index|harness-context): grimoire:planner returned nothing — sent again on the default subagent$/.test(l)).length === 2, 'each said once')
  ok(c.labels.includes('preflight:grimoire:planner'), 'not proved by a reply: the planner is probed')
  ok(c.calls.filter((x) => x.label.startsWith('hydrate:')).every((x) => !x.opts.agentType) && c.labels.includes('hydrate:early') && c.logs.some((l) => /planner did not answer — hydrations and replans run on the default subagent/.test(l)) && !c.result.error && c.result.done.length === 2, 'the run goes on without it, and says so')
  const e = await run('18e · {preflight: false}: every start-up read on the default subagent, as before', responder, { ...GH, preflight: false })
  ok(e.calls.filter((x) => x.label === 'parse-index' || x.label === 'harness-context').every((x) => !x.opts.agentType) && !e.labels.some((l) => l.startsWith('preflight:')), 'no planner, no probe')
  const d = await run('18d · a built-in repo agent is never probed', responder, { repos: [{ ...INPUTS.repos[0], agent: 'general-purpose' }] })
  ok(!d.labels.includes('preflight:general-purpose') && d.labels.includes('preflight:grimoire:reviewer'), `general-purpose always resolves: not probed (${d.labels.filter((l) => l.startsWith('preflight:')).join(', ')})`)
  ok(a.calls.filter((x) => /^(journal#|ship:|ledger)/.test(x.label)).every((x) => x.opts.pull === undefined), 'the pull flag never reaches the runtime (agentT takes it off)')
}

// ══════ 19 · a terminal-sweep fix runs on the tier its tasks needed (run 7: it defaulted to opus) ══════
{
  const sweepFail = (tasks) => {
    let n = 0
    return (label, p) => {
      if (label === 'parse-index') return indexOf([issue('#2')])
      if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
      if (label.startsWith('impl:') || label.startsWith('fix:')) return impl(label.startsWith('fix:') ? 'bbbbbbb' : 'aaaaaaa')
      if (label.startsWith('reliability-sre:') && label.includes(':final') && n++ === 0) return { verdict: 'FAIL', findings: [{ severity: 'major', file: 'bin/x.js', line: 3, issue: 'unescaped output' }], summary: 'fail' }
    }
  }
  const a = await run('19a · sonnet tasks: the sweep fix runs on sonnet', sweepFail({ '#2': T('#2', { model: 'sonnet' }) }))
  const fa = a.calls.find((c) => /^fix:api:final/.test(c.label))
  ok(!!fa && fa.opts.model === 'sonnet', `on sonnet (${fa && fa.opts.model})`)
  const b = await run('19b · a task that needed opus: the sweep fix runs on opus', sweepFail({ '#2': T('#2', { model: 'opus' }) }))
  const fb = b.calls.find((c) => /^fix:api:final/.test(c.label))
  ok(!!fb && fb.opts.model === 'opus', `on opus (${fb && fb.opts.model})`)
}

// ══════ 20 · a writer that retypes its run dir wrong never moves the journal (run 8) ══════
{
  const tasks = { '#2': T('#2'), '#3': T('#3') }
  // a writer confirming what it was sent, and reporting the run dir it is given (run 8: a haiku dropped a segment)
  const writer = (dirFor) => {
    let n = 0
    return (label, p) => {
      if (label === 'parse-index') return indexOf([issue('#2'), issue('#3')])
      if (label.startsWith('hydrate:')) return hydrateFrom(tasks)(p)
      if (label.startsWith('impl:')) return impl(label.includes('#3') ? 'bbbbbbb' : 'aaaaaaa')
      if (label.startsWith('journal#')) {
        const chunk = payloadOf(p, 'chunk') || ''
        const rj = payloadOf(p, 'runjson')
        return { writer: 'ok', runDir: dirFor(n++), lines: chunk ? chunk.trim().split('\n').length : 0, bytes: Buffer.byteLength(chunk), runJson: rj ? 'ok' : 'kept', runJsonBytes: rj ? Buffer.byteLength(rj) : 0, landed: 0 }
      }
    }
  }
  const dirOf = (c) => (/^DIR='([^']*)'/m.exec(c.prompt) || [])[1]
  const TEL = { telemetry: { enabled: true }, runId: 'r20' }
  const a = await run('20a · with a root: every flush keeps the relative dir, whatever a writer reports', writer((i) => (i === 0 ? '/wrong/.grimoire/runs/r20' : '/root/x/.grimoire/runs/r20')), { ...TEL, root: '/root/x' })
  const dirs = a.calls.filter((c) => /^journal#\d+$/.test(c.label)).map(dirOf)
  ok(dirs.length > 1 && dirs.every((d) => d === '.grimoire/runs/r20'), `every flush writes to .grimoire/runs/r20 (${[...new Set(dirs)].join(', ')})`)
  const b = await run('20b · no root: one report is not enough; two that agree are', writer((i) => (i === 0 ? '/wrong/.grimoire/runs/r20' : '/main/.grimoire/runs/r20')), TEL)
  const bd = b.calls.filter((c) => /^journal#\d+$/.test(c.label)).map(dirOf)
  ok(bd[1] === '.grimoire/runs/r20' && bd[2] === '.grimoire/runs/r20' && !bd.includes('/wrong/.grimoire/runs/r20'), `the first report moves nothing (${bd.slice(0, 3).join(' · ')})`)
  ok(bd.slice(3).every((d) => d === '/main/.grimoire/runs/r20') && bd.length > 3, `after two writers agree, their dir is used (${bd.slice(3).join(' · ')})`)
}

console.log(`\n${'═'.repeat(60)}\n${PASS} passed · ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
