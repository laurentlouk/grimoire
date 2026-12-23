// ════════════════════════════════════════════════════════════════════════════
//  The loop queues the merge of a repo that opted in (0.96.0)
//  (orchestrate-loop.js)
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node workflows/tests/auto-merge-0960.test.mjs
//
//  `repos[].autoMerge: "all"` was read by the `review` skill only: the loop stopped at a ready PR and a
//  person merged it, so an unattended factory waited on a click for every repository. Now, at the end of
//  a run, the loop queues `gh pr merge --auto` on the ready PR of each repository that opted in, so
//  GitHub merges it once the base branch's required checks pass, and never before.
//
//  What this locks down, by running the real script in a git sandbox with a fake gh:
//    • an opted-in repo whose terminal slot shipped gets one `automerge:<repo>` step, after its seal,
//      with the repo's merge method (repos[].mergeMethod, squash by default), pinned to the PR's head
//    • no step for a repo that did not opt in, or opted in for explore fixes only
//    • nothing is queued while the repo has open work, or when the cross-repo check failed: held, with why
//    • the script refuses when the base branch requires no CI check, the PR is a draft or another
//      branch's, or its head is not the commit the gate certified; it never runs `gh pr merge` then
//    • a PR GitHub merges at once (its checks already passed) reads as merged, not queued
//    • an unknown autoMerge or mergeMethod value is named at start and treated as off / squash
import { run, sandbox, T, impl, by, QUIET, realRepo, scriptOf, SHELLS, HAS_JQ, PR_URL, RUN_BRANCH, V, BLOCKED } from './support/script-harness.mjs'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const API_OPT = (extra = {}) => [{ name: 'api', path: 'repositories/api', agent: 'backend-engineer', tags: ['backend'], gate: null, ...extra }]
const RULES = JSON.stringify([{ type: 'deletion' }, { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'test' }] } }])

// ── the engine: who gets the step, when, and what it is handed ──
{
  const r = await run('AM-1 · an opted-in repo: one automerge step after the seal, with its method', [T('PROJ-1')], by({
    'impl:PROJ-1': impl('bbbbbbb'),
    'gate:api': { status: 'DONE', summary: 'green', prUrl: PR_URL, headSha: 'bbbbbbb' },
    'automerge:api': { output: `AUTOMERGE ok=1 url=${PR_URL} head=${'b'.repeat(40)} queued=1` },
  }), { args: { ...QUIET, repos: API_OPT({ autoMerge: 'all', mergeMethod: 'merge' }) } })
  const p = r.prompt('automerge:api')
  ok(r.labels.filter((l) => l.startsWith('automerge:')).length === 1, `one automerge step (${JSON.stringify(r.labels.filter((l) => /^(gate|seal|automerge):/.test(l)))})`)
  ok(r.labels.indexOf('automerge:api') > r.labels.indexOf('seal:api') && r.labels.indexOf('seal:api') >= 0, 'it runs after the seal')
  ok(p.includes(`U='${PR_URL}'`) && p.includes("H='bbbbbbb'") && p.includes("M='merge'"), 'handed the PR, the certified head and the merge method')
  ok(/gh pr merge "\$U" --auto "--\$M" --match-head-commit "\$HO"/.test(scriptOf(p)), 'the script queues with --auto, the method, and the head it checked')
  ok(eq(r.result.autoMerge, { api: { status: 'queued', url: PR_URL, method: 'merge', head: 'b'.repeat(40) } }), `result.autoMerge says queued (${JSON.stringify(r.result.autoMerge)})`)
  ok(r.logs.some((l) => l.includes(`automerge:api: queued — GitHub merges ${PR_URL} once its required checks pass`)), 'logged')
}
{
  const r = await run('AM-2 · squash is the default method', [T('PROJ-1')], by({
    'impl:PROJ-1': impl('bbbbbbb'),
    'automerge:api': { output: `AUTOMERGE ok=1 url=${PR_URL} head=${'b'.repeat(40)} queued=1` },
  }), { args: { ...QUIET, repos: API_OPT({ autoMerge: 'all' }) } })
  ok(r.prompt('automerge:api').includes("M='squash'"), 'M=squash')
  ok(eq(r.result.autoMerge.api, { status: 'queued', url: PR_URL, method: 'squash', head: 'b'.repeat(40) }), 'queued, squash')
}
for (const [name, extra] of [['no autoMerge', {}], ['autoMerge: false', { autoMerge: false }], ['autoMerge: "explore"', { autoMerge: 'explore' }]]) {
  const r = await run(`AM-3 · ${name}: no step, nothing in the result`, [T('PROJ-1')], by({ 'impl:PROJ-1': impl('bbbbbbb') }), { args: { ...QUIET, repos: API_OPT(extra) } })
  ok(!r.labels.some((l) => l.startsWith('automerge:')) && r.labels.includes('seal:api'), 'shipped, and no automerge step')
  ok(eq(r.result.autoMerge, {}), 'result.autoMerge is {}')
}
{
  const r = await run('AM-4 · the cross-repo check failed: held', [T('PROJ-1')], by({
    'impl:PROJ-1': impl('bbbbbbb'),
    'contract-check': V('FAIL'),
  }), { args: { ...QUIET, repos: API_OPT({ autoMerge: 'all' }), finalCheck: { repos: ['api'], prompt: 'check the contract' } } })
  ok(!r.labels.some((l) => l.startsWith('automerge:')), 'no automerge step')
  ok(eq(r.result.autoMerge, { api: { status: 'held', reason: 'the cross-repo check did not pass' } }), `held, with why (${JSON.stringify(r.result.autoMerge)})`)
}
{
  const r = await run('AM-5 · open work in the repo: held', [T('PROJ-1'), T('PROJ-2')], (label, p) => {
    if (label === 'impl:PROJ-2' || label.startsWith('impl:PROJ-2')) return BLOCKED
    if (label.startsWith('replan')) return { decision: 'HALT', reason: 'stop', learnings: [] }
    return by({ 'impl:PROJ-1': impl('bbbbbbb') })(label, p)
  }, { args: { ...QUIET, repos: API_OPT({ autoMerge: 'all' }) } })
  ok(!r.labels.some((l) => l.startsWith('automerge:')), 'no automerge step')
  ok(eq(r.result.autoMerge, { api: { status: 'held', reason: 'its terminal slot did not gate it this run' } }), `held: a halt left it ungated (${JSON.stringify(r.result.autoMerge)})`)
}
{
  // api gates while web's failure waits for its replan; the replan gives api one more task, which fails
  const WEB = { name: 'web', path: 'repositories/web', agent: 'web-engineer', tags: ['web'], gate: null }
  let replans = 0
  const r = await run('AM-5b · the repo gated, then a replan gave it work that did not land: held', [T('PROJ-1'), T('PROJ-2', { repo: 'web', agent: 'web-engineer' })], (label, p) => {
    if (label.startsWith('impl:PROJ-2') || label.startsWith('impl:FIX-1')) return BLOCKED
    if (label.startsWith('replan')) return ++replans === 1 ? { decision: 'REVISE', reason: 'repair', learnings: [], tasks: [T('FIX-1', { ticket: 'NO_TICKET', taskText: 'repair api for web' })] } : { decision: 'HALT', reason: 'stop', learnings: [] }
    return by({ 'impl:PROJ-1': impl('bbbbbbb') })(label, p)
  }, { args: { ...QUIET, repos: [...API_OPT({ autoMerge: 'all' }), WEB] } })
  ok(r.labels.includes('gate:api') && r.labels.indexOf('gate:api') < r.labels.findIndex((l) => l.startsWith('replan')), `api gated before the replan (${JSON.stringify(r.labels.filter((l) => /^(gate|replan|impl)/.test(l)))})`)
  ok(!r.labels.some((l) => l.startsWith('automerge:')), 'no automerge step')
  ok(eq(r.result.autoMerge, { api: { status: 'held', reason: 'work for this repository is still open' } }), `held: open work (${JSON.stringify(r.result.autoMerge)})`)
}
{
  const r = await run('AM-6 · the step returned nothing: failed, never queued', [T('PROJ-1')], by({
    'impl:PROJ-1': impl('bbbbbbb'),
    'automerge:api': null,
  }), { args: { ...QUIET, repos: API_OPT({ autoMerge: 'all' }) } })
  ok(eq(r.result.autoMerge, { api: { status: 'failed', url: PR_URL, method: 'squash', step: 'none', reason: 'the auto-merge step returned nothing: queue it by hand' } }), `failed (${JSON.stringify(r.result.autoMerge)})`)
}
{
  const r = await run('AM-7 · unknown values are named and fall back', [T('PROJ-1')], by({
    'impl:PROJ-1': impl('bbbbbbb'),
    'automerge:api': { output: `AUTOMERGE ok=1 url=${PR_URL} head=${'b'.repeat(40)} queued=1` },
  }), { args: { ...QUIET, repos: [...API_OPT({ autoMerge: 'all', mergeMethod: 'fast-forward' }), { name: 'web', path: 'repositories/web', agent: 'web-engineer', autoMerge: 'yes' }] } })
  ok(r.logs.some((l) => l.includes('repos[api].mergeMethod "fast-forward" is not one of merge | squash | rebase — using \'squash\'')), 'the method is named')
  ok(r.logs.some((l) => l.includes('repos[web].autoMerge "yes" is not one of false | explore | all — auto-merge stays off')), 'the autoMerge value is named')
  ok(r.prompt('automerge:api').includes("M='squash'"), 'squash used')
}

// ── the script, run for real in a sandbox ──
if (HAS_JQ) {
  const X = sandbox()
  const c1 = X.commit('c1')
  let script = ''
  await run('(capture the automerge script)', [T('PROJ-1')], by({
    'impl:PROJ-1': impl(c1.slice(0, 7)),
    'gate:api': { status: 'DONE', summary: 'green', prUrl: PR_URL, headSha: c1 },
    'automerge:api': (p) => { script = scriptOf(p); return { output: 'AUTOMERGE ok=0 step=gh' } },
  }), { args: { ...QUIET, repos: realRepo(X.W, { autoMerge: 'all', mergeMethod: 'merge' }), builtinEnvChecks: false } })
  ok(script.length > 0, 'captured')
  // the same step when the gate reported its head short: the script resolves it in the checkout
  let scriptShort = ''
  await run('(capture the automerge script, short certified head)', [T('PROJ-1')], by({
    'impl:PROJ-1': impl(c1.slice(0, 7)),
    'gate:api': { status: 'DONE', summary: 'green', prUrl: PR_URL, headSha: c1.slice(0, 12) },
    'automerge:api': (p) => { scriptShort = scriptOf(p); return { output: 'AUTOMERGE ok=0 step=gh' } },
  }), { args: { ...QUIET, repos: realRepo(X.W, { autoMerge: 'all', mergeMethod: 'merge' }), builtinEnvChecks: false } })
  ok(scriptShort.includes(`H='${c1.slice(0, 12)}'`), 'captured, with the short head')
  const RULES2 = JSON.stringify([{ type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'test' }, { context: 'lint' }] } }, { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'test' }] } }])
  const lookalike = c1.slice(0, 12) + (c1[12] === 'f' ? 'e' : 'f').repeat(28)
  const fresh = (set = {}) => {
    for (const f of ['log', 'state', 'automerge', 'clean', 'failmerge', 'rules', 'protection', 'headoid', 'draft', 'head', 'url', 'mergestate', 'checks', 'failchecks', 'baseprs', 'faillist', 'faildisable', 'failviewafter', 'closeonmerge', 'queueonfail', 'inqueue', 'failgraphql']) X.sh(`rm -f gh-state/${f}`)
    const base = { url: PR_URL, head: RUN_BRANCH, draft: 'false', headoid: c1, rules: RULES, ...set }
    for (const [k, v] of Object.entries(base)) if (v !== null) X.pr.set(k, v)
  }
  for (const SHELL of SHELLS) {
    console.log(`\n── AM-S · ${SHELL}`)
    fresh()
    let o = X.exec(SHELL, script).out
    ok(new RegExp(`^AUTOMERGE ok=1 url=${PR_URL} head=${c1} queued=1$`, 'm').test(o), `${SHELL}: queued (${JSON.stringify(o.split('\n').filter((l) => /^AUTOMERGE/.test(l)))})`)
    ok(X.pr.ops().includes(`merge ${PR_URL} --auto --merge --match-head-commit ${c1}`), `${SHELL}: gh pr merge --auto --merge --match-head-commit <head>`)

    fresh({ rules: null, protection: JSON.stringify({ contexts: ['ci/test'], checks: [{ context: 'ci/test' }] }) })
    o = X.exec(SHELL, script).out
    ok(/^AUTOMERGE ok=1 .* queued=1$/m.test(o), `${SHELL}: classic protection with a required check is enough`)

    fresh({ clean: '1' })
    o = X.exec(SHELL, script).out
    ok(new RegExp(`^AUTOMERGE ok=1 url=${PR_URL} head=${c1} merged=1$`, 'm').test(o), `${SHELL}: a PR whose checks already passed reads as merged`)

    for (const [why, set, step] of [
      ['no required check', { rules: JSON.stringify([{ type: 'deletion' }]) }, 'checks'],
      ['a ruleset that requires an empty list', { rules: JSON.stringify([{ type: 'required_status_checks', parameters: { required_status_checks: [] } }]) }, 'checks'],
      ['a draft', { draft: 'true' }, 'draft'],
      ['another branch\'s PR', { head: 'feat/someone-else' }, 'foreign'],
      ['a head the gate did not certify', { headoid: 'f'.repeat(40) }, 'head'],
      ['a closed PR', { state: 'CLOSED' }, 'state'],
    ]) {
      fresh(set)
      o = X.exec(SHELL, script).out
      ok(new RegExp(`^AUTOMERGE ok=0 url=${PR_URL} step=${step}$`, 'm').test(o) && !X.pr.ops().some((l) => l.startsWith('merge')), `${SHELL}: ${why} → step=${step}, no gh pr merge (${JSON.stringify(o.split('\n').filter((l) => /^AUTOMERGE/.test(l)))})`)
    }
    // a head the gate certified short: resolved in the checkout, then compared whole
    fresh()
    o = X.exec(SHELL, scriptShort).out
    ok(new RegExp(`^AUTOMERGE ok=1 url=${PR_URL} head=${c1} queued=1$`, 'm').test(o) && X.pr.ops().includes(`merge ${PR_URL} --auto --merge --match-head-commit ${c1}`), `${SHELL}: a short certified head is resolved, the merge pinned to the whole sha`)
    fresh({ headoid: lookalike })
    o = X.exec(SHELL, scriptShort).out
    ok(new RegExp(`^AUTOMERGE ok=0 url=${PR_URL} step=head$`, 'm').test(o) && !X.pr.ops().some((l) => l.startsWith('merge')), `${SHELL}: a head that only shares the certified prefix → step=head, no gh pr merge (${JSON.stringify(o.split('\n').filter((l) => /^AUTOMERGE/.test(l)))})`)
    // GitHub would merge it at once (CLEAN, HAS_HOOKS, UNSTABLE: gh merges directly) while required checks have not passed:
    // only an account that bypasses the rules sees that, so the script refuses
    for (const [why, set] of [
      ['CLEAN, one of two required checks passed', { rules: RULES2, mergestate: 'CLEAN', checks: JSON.stringify([{ name: 'test', bucket: 'pass' }, { name: 'lint', bucket: 'pending' }]) }],
      ['HAS_HOOKS, a required check failed', { rules: RULES2, mergestate: 'HAS_HOOKS', checks: JSON.stringify([{ name: 'test', bucket: 'pass' }, { name: 'lint', bucket: 'fail' }]) }],
      ['CLEAN, no required check reported yet', { rules: RULES2, mergestate: 'CLEAN', failchecks: "no required checks reported on the 'run' branch\n" }],
      ['UNSTABLE, the same check passed twice', { rules: RULES2, mergestate: 'UNSTABLE', checks: JSON.stringify([{ name: 'test', bucket: 'pass' }, { name: 'test', bucket: 'pass' }]) }],
    ]) {
      fresh(set)
      o = X.exec(SHELL, script).out
      ok(new RegExp(`^AUTOMERGE ok=0 url=${PR_URL} step=bypass$`, 'm').test(o) && !X.pr.ops().some((l) => l.startsWith('merge')), `${SHELL}: ${why} → step=bypass, no gh pr merge (${JSON.stringify(o.split('\n').filter((l) => /^AUTOMERGE/.test(l)))})`)
    }
    for (const [why, set] of [
      ['CLEAN, every required check passed', { rules: RULES2, mergestate: 'CLEAN', clean: '1', checks: JSON.stringify([{ name: 'test', bucket: 'pass' }, { name: 'lint', bucket: 'pass' }]) }],
      ['UNSTABLE, the required checks passed or were skipped', { rules: RULES2, mergestate: 'UNSTABLE', clean: '1', checks: JSON.stringify([{ name: 'test', bucket: 'pass' }, { name: 'lint', bucket: 'skipping' }]) }],
    ]) {
      fresh(set)
      o = X.exec(SHELL, script).out
      ok(new RegExp(`^AUTOMERGE ok=1 url=${PR_URL} head=${c1} merged=1$`, 'm').test(o) && X.pr.ops().includes(`merge ${PR_URL} --auto --merge --match-head-commit ${c1}`), `${SHELL}: ${why} → merged now (${JSON.stringify(o.split('\n').filter((l) => /^AUTOMERGE/.test(l)))})`)
    }
    fresh({ rules: RULES2 })
    o = X.exec(SHELL, script).out
    ok(/^AUTOMERGE ok=1 .* queued=1$/m.test(o), `${SHELL}: BLOCKED with checks pending → queued, GitHub waits for them`)
    fresh({ failmerge: 'GraphQL: Auto merge is not allowed for this repository\n' })
    o = X.exec(SHELL, script).out
    ok(/^AUTOMERGE ok=0 url=\S+ step=merge$/m.test(o) && o.includes('Auto merge is not allowed for this repository'), `${SHELL}: a refused merge is step=merge, with gh's words under it`)
  }
  // ── a project branch's final PR (workflows/project-branches.md): no PR into the branch open, checked again
  //    right before; merged at once or not at all, never left queued ──
  let scriptPj = ''
  await run('(capture the automerge script, a project-branch repo)', [T('PROJ-1')], by({
    'impl:PROJ-1': impl(c1.slice(0, 7)),
    'issue-pr:PROJ-1': { status: 'MERGED', headSha: c1, prUrl: 'https://github.com/x/y/pull/11' },
    'base-merge:api': { status: 'MERGED', headSha: c1 },
    'gate:api': { status: 'DONE', summary: 'green', prUrl: PR_URL, headSha: c1 },
    'automerge:api': (p) => { scriptPj = scriptOf(p); return { output: 'AUTOMERGE ok=0 step=gh' } },
  }), { args: { ...QUIET, repos: realRepo(X.W, { autoMerge: 'all', branchModel: 'project' }), builtinEnvChecks: false } })
  ok(scriptPj.includes("B='project/proj-700'") && scriptPj.includes("M='merge'") && !script.includes('step=open-prs') && !script.includes('--disable-auto'), "captured: the project branch, a merge commit; the other script has none of it")
  const PASSED = JSON.stringify([{ name: 'test', bucket: 'pass' }])
  for (const SHELL of SHELLS) {
    console.log(`\n── AM-P · ${SHELL}`)
    fresh({ head: 'project/proj-700', baseprs: JSON.stringify([{ number: 45 }, { number: 46 }]), checks: PASSED, mergestate: 'CLEAN', clean: '1' })
    let o = X.exec(SHELL, scriptPj).out
    ok(new RegExp(`^AUTOMERGE ok=0 url=${PR_URL} step=open-prs$`, 'm').test(o) && o.includes('still open into project/proj-700: #45 #46') && !X.pr.ops().some((l) => l.startsWith('merge')), `${SHELL}: PRs still open into the project branch → step=open-prs, named, no gh pr merge`)
    fresh({ head: 'project/proj-700', faillist: '1', checks: PASSED, mergestate: 'CLEAN', clean: '1' })
    o = X.exec(SHELL, scriptPj).out
    ok(/^AUTOMERGE ok=0 url=\S+ step=open-prs$/m.test(o) && o.includes('could not be listed') && !X.pr.ops().some((l) => l.startsWith('merge')), `${SHELL}: the list cannot be read → refused, no gh pr merge`)
    fresh({ head: 'project/proj-700' })
    o = X.exec(SHELL, scriptPj).out
    ok(new RegExp(`^AUTOMERGE ok=0 url=${PR_URL} step=pending$`, 'm').test(o) && X.pr.ops().some((l) => /^checks .*--watch/.test(l)) && !X.pr.ops().some((l) => l.startsWith('merge')), `${SHELL}: its required checks still pending after the wait → step=pending, no gh pr merge`)
    fresh({ head: 'project/proj-700', checks: PASSED, mergestate: 'CLEAN', clean: '1' })
    o = X.exec(SHELL, scriptPj).out
    ok(new RegExp(`^AUTOMERGE ok=1 url=${PR_URL} head=${c1} merged=1$`, 'm').test(o) && X.pr.ops().filter((l) => l.startsWith('list-base')).length === 2, `${SHELL}: checks passed, nothing open, checked twice → merged at once`)
    fresh({ head: 'project/proj-700', checks: PASSED, mergestate: 'BLOCKED' })
    o = X.exec(SHELL, scriptPj).out
    ok(new RegExp(`^AUTOMERGE ok=0 url=${PR_URL} step=pending$`, 'm').test(o) && X.pr.ops().includes(`merge ${PR_URL} --disable-auto`), `${SHELL}: GitHub would only queue it → the queue is cancelled, step=pending`)
    fresh({ head: 'project/proj-700', checks: PASSED, mergestate: 'BLOCKED', faildisable: '1' })
    o = X.exec(SHELL, scriptPj).out
    ok(new RegExp(`^AUTOMERGE ok=0 url=${PR_URL} step=queued$`, 'm').test(o) && o.includes('could not be cancelled'), `${SHELL}: a cancel that fails is said, step=queued (${JSON.stringify(o.split('\n').filter((l) => /^AUTOMERGE/.test(l)))})`)
    fresh({ head: 'project/proj-700', checks: PASSED, mergestate: 'BLOCKED', failviewafter: '1' })
    o = X.exec(SHELL, scriptPj).out
    ok(new RegExp(`^AUTOMERGE ok=0 url=${PR_URL} step=queued$`, 'm').test(o) && X.pr.ops().includes(`merge ${PR_URL} --disable-auto`), `${SHELL}: the PR unreadable after the merge → cancelled, and since nothing confirms it, step=queued`)
    fresh({ head: 'project/proj-700', checks: PASSED, mergestate: 'BLOCKED', closeonmerge: '1' })
    o = X.exec(SHELL, scriptPj).out
    ok(new RegExp(`^AUTOMERGE ok=0 url=${PR_URL} step=pending$`, 'm').test(o) && o.includes('no merge is queued'), `${SHELL}: neither merged nor queued after the merge → step=pending, none queued`)
    fresh({ head: 'project/proj-700', checks: PASSED, mergestate: 'CLEAN', failmerge: 'HTTP 502\n', queueonfail: '1' })
    o = X.exec(SHELL, scriptPj).out
    ok(new RegExp(`^AUTOMERGE ok=0 url=${PR_URL} step=merge$`, 'm').test(o) && X.pr.ops().includes(`merge ${PR_URL} --disable-auto`), `${SHELL}: gh pr merge failed though GitHub queued it → cancelled, step=merge`)
    fresh({ head: 'project/proj-700', checks: PASSED, mergestate: 'BLOCKED', inqueue: 'true' })
    o = X.exec(SHELL, scriptPj).out
    ok(new RegExp(`^AUTOMERGE ok=0 url=${PR_URL} step=queued$`, 'm').test(o), `${SHELL}: no auto-merge left, but the PR sits in a merge queue → step=queued, never "none"`)
    fresh({ head: 'project/proj-700', checks: PASSED, mergestate: 'BLOCKED', failgraphql: '1' })
    o = X.exec(SHELL, scriptPj).out
    ok(new RegExp(`^AUTOMERGE ok=0 url=${PR_URL} step=queued$`, 'm').test(o), `${SHELL}: merge-queue membership unreadable → step=queued`)
    fresh({ head: 'project/proj-700', checks: PASSED, mergestate: 'CLEAN', clean: '1', rules: JSON.stringify([{ type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'test' }] } }, { type: 'merge_queue', parameters: {} }]) })
    o = X.exec(SHELL, scriptPj).out
    ok(new RegExp(`^AUTOMERGE ok=0 url=${PR_URL} step=merge-queue$`, 'm').test(o) && !X.pr.ops().some((l) => l.startsWith('merge')), `${SHELL}: a base that merges through a merge queue → step=merge-queue, no gh pr merge`)
    fresh({ head: 'project/proj-700', rules: JSON.stringify([{ type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'test' }] } }, { type: 'merge_queue', parameters: {} }]) })
    o = X.exec(SHELL, scriptPj).out
    ok(new RegExp(`^AUTOMERGE ok=0 url=${PR_URL} step=merge-queue$`, 'm').test(o) && !X.pr.ops().some((l) => /--watch/.test(l)), `${SHELL}: …refused before any wait for the checks`)
    fresh({ head: 'project/proj-700' })
    o = X.exec(SHELL, scriptPj, { GRIMOIRE_SHIP_DEADLINE: '60' }).out
    ok(new RegExp(`^AUTOMERGE ok=0 url=${PR_URL} step=pending$`, 'm').test(o) && !X.pr.ops().some((l) => /--watch/.test(l)) && !X.pr.ops().some((l) => l.startsWith('merge')), `${SHELL}: no time left to wait → no wait, step=pending, no gh pr merge`)
    fresh({ head: 'project/proj-700', mergestate: 'CLEAN' })
    o = X.exec(SHELL, scriptPj, { GRIMOIRE_SHIP_DEADLINE: '60' }).out
    ok(new RegExp(`^AUTOMERGE ok=0 url=${PR_URL} step=bypass$`, 'm').test(o) && !X.pr.ops().some((l) => l.startsWith('merge')), `${SHELL}: GitHub would merge it before its checks passed → step=bypass, no gh pr merge`)
  }
  for (const [out, want] of [
    [`AUTOMERGE ok=0 url=${PR_URL} step=open-prs\nstill open into project/proj-700: #45`, { status: 'refused', url: PR_URL, method: 'merge', step: 'open-prs', reason: 'PRs into the project branch are still open (or could not be listed): merging this one deletes the branch and moves them onto the base. Merge or close each first, then merge it by hand, checking again right before (still open into project/proj-700: #45)' }],
    [`AUTOMERGE ok=0 url=${PR_URL} step=pending`, { status: 'refused', url: PR_URL, method: 'merge', step: 'pending', reason: 'its required checks had not passed within the step, or GitHub would only have queued it, and a merge left queued would run with no one to check the project branch again: none is queued. Merge it by hand once it can merge at once, after checking that no PR into the project branch is open' }],
    [`AUTOMERGE ok=0 url=${PR_URL} step=merge-queue`, { status: 'refused', url: PR_URL, method: 'merge', step: 'merge-queue', reason: "the base merges through a ruleset's merge queue, so a project branch's final PR cannot merge at once, with the open PRs checked right before: merge it by hand, after checking that no PR into the project branch is open" }],
    [`AUTOMERGE ok=0 url=${PR_URL} step=queued`, { status: 'refused', url: PR_URL, method: 'merge', step: 'queued', reason: 'a merge GitHub queued could not be cancelled, or the PR may sit in a merge queue: cancel it by hand (`gh pr merge <url> --disable-auto`, or remove it from the merge queue on its page), or make sure no PR into the project branch is open before it runs' }],
  ]) {
    const r = await run(`AM-PR · ${out.split('\n')[0]}`, [T('PROJ-1')], by({
      'impl:PROJ-1': impl(c1.slice(0, 7)),
      'issue-pr:PROJ-1': { status: 'MERGED', headSha: c1, prUrl: 'https://github.com/x/y/pull/11' },
      'base-merge:api': { status: 'MERGED', headSha: c1 },
      'gate:api': { status: 'DONE', summary: 'green', prUrl: PR_URL, headSha: c1 },
      'automerge:api': { output: out },
    }), { args: { ...QUIET, repos: realRepo(X.W, { autoMerge: 'all', branchModel: 'project' }), builtinEnvChecks: false } })
    ok(eq(r.result.autoMerge.api, want), `read as ${JSON.stringify(r.result.autoMerge.api)}`)
  }
  // the engine reads each receipt
  for (const [out, want] of [
    [`AUTOMERGE ok=1 url=${PR_URL} head=${c1} merged=1`, { status: 'merged', url: PR_URL, method: 'merge', head: c1 }],
    [`AUTOMERGE ok=0 url=${PR_URL} step=checks`, { status: 'refused', url: PR_URL, method: 'merge', step: 'checks', reason: 'the base branch requires no CI check, so GitHub would merge it before CI ran: require the checks, or merge it by hand' }],
    [`AUTOMERGE ok=0 url=${PR_URL} step=bypass`, { status: 'refused', url: PR_URL, method: 'merge', step: 'bypass', reason: 'GitHub would merge it now, before its required checks passed, because the account that merges can bypass the rules: merge it by hand once CI is green' }],
    [`AUTOMERGE ok=0 url=${PR_URL} step=head`, { status: 'refused', url: PR_URL, method: 'merge', step: 'head', reason: "the PR's head is not the commit the gate certified" }],
    [`AUTOMERGE ok=0 url=${PR_URL} step=merge\nGraphQL: Auto merge is not allowed for this repository`, { status: 'failed', url: PR_URL, method: 'merge', step: 'merge', reason: 'GraphQL: Auto merge is not allowed for this repository' }],
  ]) {
    const r = await run(`AM-R · ${out.split('\n')[0]}`, [T('PROJ-1')], by({
      'impl:PROJ-1': impl(c1.slice(0, 7)),
      'gate:api': { status: 'DONE', summary: 'green', prUrl: PR_URL, headSha: c1 },
      'automerge:api': { output: out },
    }), { args: { ...QUIET, repos: realRepo(X.W, { autoMerge: 'all', mergeMethod: 'merge' }), builtinEnvChecks: false } })
    ok(eq(r.result.autoMerge, { api: want }), `${JSON.stringify(r.result.autoMerge)}`)
  }
  X.done()
}
console.log(`\n${PASS} passed · ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
