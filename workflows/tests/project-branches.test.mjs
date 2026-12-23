// ═════════════════════════════════════════════════════════════════════════════
//  Project branches — orchestrate-loop.js (workflows/project-branches.md)
// ═════════════════════════════════════════════════════════════════════════════
//
//  Run:  node workflows/tests/project-branches.test.mjs
//
//  A repo with `branchModel: 'project'` lands each task as its own issue PR into the project branch,
//  `project/<key>`: every task in a lane, the targeted gate before its PR, the PR merged by GitHub
//  once its checks pass in the integrate step's place. Once every task has landed, the base is merged
//  into the project branch, then the sweep with the merged-tree guard, the full gate and the final PR,
//  which closes every issue. A repo without the key runs exactly as before.
import { readFileSync } from 'node:fs'
import { run, by, T, impl, happy, heredocs, QUIET, API, RUN_BRANCH } from './support/script-harness.mjs'

const DIR = new URL('..', import.meta.url).pathname.replace(/\/$/, '')
let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (got ${JSON.stringify(a)})`}`)

const PR = (n) => `https://github.com/x/y/pull/${n}`
const GATE = { run: 'make e2e', stamp: 'tests/e2e/.green', targeted: { run: 'make test-affected', stamp: 'tests/e2e/.affected-green' } }
const PROJ = { ...API, branchModel: 'project', gate: GATE }
const ARGS = { ...QUIET, builtinEnvChecks: false, trackerStatus: true, repos: [PROJ] }
const heads = { 'PROJ-1': 'a111111', 'PROJ-2': 'a222222' }
const merges = { 'PROJ-1': 'b111111', 'PROJ-2': 'b222222' }
const prNo = { 'PROJ-1': 11, 'PROJ-2': 12 }
// the happy project run: each implementer commits its head, each issue PR merges, the base merges in
const respond = (map = {}) => by({
  'impl:PROJ-1': impl(heads['PROJ-1']),
  'impl:PROJ-2': impl(heads['PROJ-2']),
  'issue-pr:PROJ-1': { status: 'MERGED', headSha: merges['PROJ-1'], prUrl: PR(prNo['PROJ-1']) },
  'issue-pr:PROJ-2': { status: 'MERGED', headSha: merges['PROJ-2'], prUrl: PR(prNo['PROJ-2']) },
  'base-merge:api': { status: 'MERGED', headSha: 'c333333', detail: '' },
  ...map,
})
const moves = (calls) => calls.filter((c) => /^status#\d+$/.test(c.label)).flatMap((c) => [...c.prompt.matchAll(/^- (\S+) → (in progress|in review|blocked)\b/gm)].map((m) => [m[1], m[2]]))
const withStatus = (inner) => (label, p, o, calls) => (/^status#\d+$/.test(label) ? { moved: [...p.matchAll(/^- (\S+) → /gm)].map((m) => m[1]), failed: [] } : inner(label, p, o, calls))

{
  const { labels, prompt, calls } = await run('P1 · off by default: no branchModel, the run lands as before', [T('PROJ-1')], happy, { args: { ...QUIET, builtinEnvChecks: false } })
  ok(prompt('impl:PROJ-1').includes(`**RUN BRANCH \`${RUN_BRANCH}\`**`), `a lone task runs direct, on ${RUN_BRANCH}`)
  ok(!labels.some((l) => /^(issue-pr|base-merge):/.test(l)), 'no issue PR step, no base merge')
  ok(!calls.some((c) => /Merged-Tree Guard/.test(c.prompt)), 'the merged-tree guard is drawn by no repo')
  ok(!prompt('gate:api').includes('FINAL PR into'), 'the gate is briefed as before')
  const d1 = heredocs((calls.filter((c) => /^ship:/.test(c.label)).pop() || {}).prompt || '').find((h) => /### Landed/.test(h)) || ''
  ok(/^- PROJ-1 — /m.test(d1), 'its draft PR names the issue key bare, as before')
}

{
  const tasks = [T('PROJ-1'), T('PROJ-2', { dependsOn: ['PROJ-1'] })]
  const { result, labels, prompt, calls } = await run('P2 · branchModel project: issue PRs into project/<key>, then the base, the guard, the full gate, the final PR', tasks, withStatus(respond()), { args: ARGS })
  eq(result.done.map((d) => d.id), ['PROJ-1', 'PROJ-2'], 'both tasks landed')

  const ip = prompt('impl:PROJ-1')
  ok(ip.includes('**PARALLEL LANE') && ip.includes('on branch `proj-700/proj-1`; run branch `project/proj-700`'), 'a lone task still runs in a lane, on proj-700/proj-1, off project/proj-700')
  ok(ip.includes('git -C repositories/api rev-parse --verify --quiet project/proj-700 || git -C repositories/api branch project/proj-700 origin/project/proj-700 2>/dev/null || git -C repositories/api branch --no-track project/proj-700 origin/main'), "the lane's run branch comes from origin's, else from the base")
  ok(ip.includes('git -C repositories/api worktree add .worktrees/api--proj-1 -b proj-700/proj-1 project/proj-700'), 'the lane is cut from the run branch')
  ok(/opens its issue PR into the run branch/.test(ip) && ip.includes('nor its targeted gate (`make test-affected`)'), 'the implementer is told the loop opens its issue PR and runs both gates')

  ok(!labels.some((l) => /^integrate:/.test(l)), 'no integrate step: the issue PR replaces it')
  ok(labels.indexOf('issue-pr:PROJ-1') < labels.indexOf('impl:PROJ-2'), "PROJ-2 starts once PROJ-1's issue PR merged")
  const pr = prompt('issue-pr:PROJ-1')
  ok(pr.includes('briefs/issue-pr.md'), 'the step reads its brief')
  ok(pr.includes('lane `proj-700/proj-1`') && pr.includes(`tip \`${heads['PROJ-1']}\``) && pr.includes('into the run branch `project/proj-700`'), 'the header names the lane, its reviewed tip and the run branch')
  ok(pr.includes('ls-remote --exit-code --heads origin project/proj-700') && pr.includes('push origin refs/heads/project/proj-700:refs/heads/project/proj-700'), 'it cuts the project branch on origin when missing')
  ok(pr.includes(`merge-base --is-ancestor ${heads['PROJ-1']} origin/project/proj-700`), 'an issue already merged is found, never opened twice')
  ok(pr.includes('**APPLIES**') && pr.includes('make test-affected') && pr.includes('tests/e2e/.affected-green') && !pr.includes('make e2e`'), 'the targeted gate applies, never the full gate')
  ok(pr.includes('gh pr create --base project/proj-700 --head proj-700/proj-1') && pr.includes('Part of PROJ-1'), 'its PR goes into the run branch and says Part of PROJ-1')
  ok(pr.includes(`gh pr merge <url> --auto --merge --match-head-commit ${heads['PROJ-1']}`) && pr.includes('30 minutes at most'), 'its merge is queued with a merge commit, on the reviewed head, within mergeWaitMin')
  ok(pr.includes('merge --ff-only origin/project/proj-700'), "the checkout's run branch is fast-forwarded to origin's")
  eq(calls.find((c) => c.label === 'issue-pr:PROJ-1').opts.model, 'sonnet', 'the step runs on sonnet')

  const bi = labels.indexOf('base-merge:api')
  const sweep = labels.findIndex((l) => /:api:final/.test(l))
  ok(bi > labels.indexOf('issue-pr:PROJ-2') && bi < sweep && bi < labels.indexOf('gate:api'), 'the base is merged in after the last issue PR, before the sweep and the gate')
  const bm = prompt('base-merge:api')
  ok(bm.includes('briefs/base-merge.md') && bm.includes("merge --no-ff origin/main -m 'Merge origin/main into project/proj-700 before the final gate'") && bm.includes('push origin project/proj-700'), 'the base merge commits and pushes')
  const guard = calls.find((c) => /^merged-tree:api:final/.test(c.label))
  ok(!!guard && guard.prompt.includes('personas/merged-tree.md'), 'the sweep draws the merged-tree guard')
  ok(guard && guard.prompt.includes(`issue PR ${PR(11)}, merge \`${merges['PROJ-1']}\``), 'the guard is given each issue PR and its merge commit')

  const gp = prompt('gate:api')
  ok(gp.includes("FINAL PR into `origin/main`") && gp.includes('`Closes <KEY>`'), "the gate writes the project's final PR, closing every issue with the keyword")
  ok(gp.includes(`PROJ-1 (issue PR ${PR(11)})`) && gp.includes(`PROJ-2 (issue PR ${PR(12)})`), 'it lists each issue PR')
  ok(gp.includes('make e2e'), 'the full gate runs once, on the final tree')

  const ship = calls.filter((c) => /^ship:/.test(c.label)).pop()
  const draft = ship ? heredocs(ship.prompt).find((h) => /### Landed/.test(h)) || '' : ''
  ok(draft.includes(`- Closes PROJ-1 — Title of PROJ-1 · \`${merges['PROJ-1']}\` · passed spec and quality review · ${PR(11)}`) && draft.includes(`- Closes PROJ-2 — Title of PROJ-2 · \`${merges['PROJ-2']}\``), 'the draft final PR closes each issue with the keyword, at its merge commit, naming its issue PR')
  eq(moves(calls).filter(([id]) => id === 'PROJ-1'), [['PROJ-1', 'in progress'], ['PROJ-1', 'in review']], 'an issue merged into the project branch is in review, never done')
}

{
  let n = 0
  const tasks = [T('PROJ-1')]
  const { result, prompt, labels } = await run('P3 · a check fails on the issue PR: ISSUE_PR_FAILED, a code failure the replanner sees', tasks,
    respond({
      'issue-pr:PROJ-1': () => (n++ ? { status: 'MERGED', headSha: merges['PROJ-1'], prUrl: PR(11) } : { status: 'CHECKS_FAILED', headSha: '', prUrl: PR(11), detail: 'test (ubuntu) failed: expected 3, got 4' }),
      'replan#1': { decision: 'REVISE', reason: 'fix the failing check', cause: 'code', learnings: [], tasks: [T('PROJ-1')] },
    }), { args: { ...ARGS, trackerStatus: false } })
  const rp = prompt('replan#1')
  ok(/ISSUE_PR_FAILED/.test(rp) && rp.includes('its issue PR into the run branch did not merge') && rp.includes('CHECKS_FAILED: test (ubuntu) failed: expected 3, got 4') && rp.includes(PR(11)), 'the replanner gets the status, the failing check and the PR')
  ok(labels.filter((l) => l === 'issue-pr:PROJ-1').length === 2, 'the retry goes through the issue PR step again')
  eq(result.done.map((d) => d.id), ['PROJ-1'], 'then it lands')
}

{
  const { prompt } = await run('P4 · not merged within the limit: a merge the loop could not make, as before', [T('PROJ-1')],
    respond({ 'issue-pr:PROJ-1': { status: 'NOT_MERGED', headSha: '', prUrl: PR(11), detail: 'BLOCKED: a review is required' }, 'replan#1': { decision: 'HALT', reason: 'a person must review it', cause: 'harness', learnings: [] } }),
    { args: { ...ARGS, trackerStatus: false } })
  const rp = prompt('replan#1')
  ok(/MERGE_CONFLICT/.test(rp) && rp.includes('NOT_MERGED: BLOCKED: a review is required'), 'MERGE_CONFLICT, with what it waits for')
}

{
  const { result, labels } = await run('P5 · the base does not merge cleanly: SHIP_FAILED for a person, no sweep, no gate', [T('PROJ-1')],
    respond({ 'base-merge:api': { status: 'CONFLICT', headSha: '', detail: 'src/a.ts' } }), { args: { ...ARGS, trackerStatus: false } })
  ok(!labels.some((l) => /:api:final/.test(l)) && !labels.includes('gate:api'), 'neither the sweep nor the gate runs')
  ok(/origin\/main was not merged into project\/proj-700 before its final gate \(CONFLICT: src\/a\.ts\): merge it by hand/.test((result.ungatedReasons || {}).api || ''), 'the reason names the conflict and the fix')
}

{
  const gate = { ...GATE, targeted: { ...GATE.targeted, when: { pathsMatching: ['native/'] } } }
  const { prompt } = await run("P6 · a targeted gate whose `when` the task does not match is not run", [T('PROJ-1')], respond(), { args: { ...ARGS, trackerStatus: false, repos: [{ ...PROJ, gate }] } })
  ok(prompt('issue-pr:PROJ-1').includes('does NOT apply (the task touches no path matching `native/`)'), 'it does not apply')
  const { prompt: p2 } = await run('P6b · it applies when the task touched a match', [T('PROJ-1', { files: ['native/bridge.ts — wire it'] })], respond(), { args: { ...ARGS, trackerStatus: false, repos: [{ ...PROJ, gate }] } })
  ok(p2('issue-pr:PROJ-1').includes('**APPLIES**'), 'it applies')
}

{
  const { prompt, logs } = await run('P7 · the prefix, an explicit run branch, a mergeMethod, an unknown model', [T('PROJ-1')], respond(), {
    args: { ...ARGS, trackerStatus: false, repos: [{ ...PROJ, runBranchPrefix: 'proj/', mergeMethod: 'squash', mergeWaitMin: 45 }] },
  })
  ok(prompt('impl:PROJ-1').includes('run branch `proj/proj-700`'), 'runBranchPrefix replaces project/')
  ok(prompt('issue-pr:PROJ-1').includes('45 minutes at most'), 'mergeWaitMin reaches the step')
  ok(logs.some((l) => /mergeMethod "squash": a project branch's final PR merges with a merge commit — using 'merge'/.test(l)), 'a squash is refused, with a warning')
  const { prompt: p2 } = await run('P7b · an explicit run branch is used verbatim', [T('PROJ-1')], respond(), { args: { ...ARGS, trackerStatus: false, repos: [{ ...PROJ, runBranch: 'project/proj-700-m1' }] } })
  ok(p2('issue-pr:PROJ-1').includes('into the run branch `project/proj-700-m1`'), "a milestone's branch, named outright")
  const { prompt: p3, logs: l3 } = await run('P7c · an unknown branchModel: as before', [T('PROJ-1')], happy, { args: { ...QUIET, builtinEnvChecks: false, repos: [{ ...API, branchModel: 'stacked' }] } })
  ok(l3.some((l) => /branchModel "stacked" is not "project"/.test(l)) && p3('impl:PROJ-1').includes(`**RUN BRANCH \`${RUN_BRANCH}\`**`), 'warned, and the run lands as before')
}

{
  const ib = readFileSync(`${DIR}/briefs/issue-pr.md`, 'utf8')
  ok(/Never a closing keyword/.test(ib) && /Never resolve a conflict/.test(ib) && /never `--force`/.test(ib), 'issue-pr.md: no closing keyword, no conflict resolved, no force push')
  ok(['MERGED', 'GATE_FAILED', 'CHECKS_FAILED', 'NOT_MERGED', 'CONFLICT', 'ERROR'].every((s) => ib.includes(`\`${s}\``)), 'issue-pr.md: every status the schema has')
  const bb = readFileSync(`${DIR}/briefs/base-merge.md`, 'utf8')
  ok(/never resolve one yourself/.test(bb) && /never `--force`/.test(bb), 'base-merge.md: no conflict resolved, no force push')
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
