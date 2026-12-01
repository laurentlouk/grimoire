// ════════════════════════════════════════════════════════════════════════════
//  What a ship or seal is handed is checked before it acts (0.51.0)
//  (orchestrate-loop.js)
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node workflows/tests/heads-prs-0510.test.mjs
//
//  Heads and PR URLs were format-checked (asSha, asPrUrl) and the ship compared the SHA it pushed,
//  but nothing checked that a landed head was on the run branch before it was pushed, or that a PR
//  the engine knew was the run branch's before a ship or seal rewrote its description. A head from
//  another branch that descends from the run branch is a fast-forward and was pushed; a URL one digit
//  off, retyped on PULL missing, had its description replaced by the run's.
//
//  What this locks down, by running the real scripts in a git sandbox with a fake gh:
//    • a landed head that is not on the local run branch is never pushed (PUSH ok=0 step=head); the
//      engine logs it, asks for no environment check, and counts it as a failed push
//    • a known URL whose head is another branch is left as it is (FOREIGN): its description is never
//      edited, the run branch's own PR is looked up, and the engine forgets the foreign URL
//    • the seal does the same before it puts the state marker back
import { run, sandbox, T, impl, by, QUIET, realRepo, scriptOf, SHELLS, HAS_JQ, PR_URL, RUN_BRANCH, getScripts, join, writeFileSync, readFileSync } from './support/script-harness.mjs'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const FOREIGN_URL = 'https://github.com/x/y/pull/8'

{
  const X = sandbox()
  const c1 = X.commit('c1')
  // c2 descends from the run branch but is not on it: pushing it would be a fast-forward
  const c2 = X.sh(`git checkout -q -b side && git commit -q --allow-empty -m c2 && git rev-parse HEAD && git checkout -q ${RUN_BRANCH}`, X.W)
  const onBranch = scriptOf((await getScripts(X, c1)).land)
  const offBranch = scriptOf((await getScripts(X, c2)).land)
  console.log('\n── H-1 · a landed head that is not on the local run branch is never pushed')
  for (const SHELL of SHELLS) {
    const off = X.exec(SHELL, offBranch)
    ok(/^PUSH ok=0 hook=0 step=head$/m.test(off.out) && !X.origin(), `${SHELL}: PUSH ok=0 step=head, and origin has no run branch`)
    const on = X.exec(SHELL, onBranch)
    ok(new RegExp(`^PUSH ok=1 remote=${c1}`, 'm').test(on.out) && X.origin() === c1, `${SHELL}: a head on the branch is pushed as before`)
    X.sh(`git --git-dir=origin.git update-ref -d refs/heads/${RUN_BRANCH}`)
  }
  X.done()
}
{
  const out = 'LOCK ok\nPUSH ok=0 hook=0 step=head\nPR ok=1 url= action=kept'
  const r = await run('H-2 · the engine: logged, counted, and no environment check for it', [T('PROJ-1'), T('PROJ-2', { dependsOn: ['PROJ-1'] })],
    by({ 'impl:PROJ-1': impl('bbbbbbb'), 'ship:api#1': { output: out }, 'impl:PROJ-2': impl('ccccccc', 'bbbbbbb') }), { args: QUIET })
  ok(r.logs.some((l) => /ship:api#1: bbbbbbb is not on api's local run branch feat\/proj-700-api — never pushed/.test(l)), 'logged with the head and the branch')
  ok(!r.labels.some((l) => l.startsWith('env:')), 'no environment check: the machine is not what failed')
  ok(r.result.done.length === 2, 'the run goes on: the next landing ships what the branch holds')
}
if (HAS_JQ) {
  const X = sandbox()
  const c1 = X.commit('c1')
  const c2 = X.commit('c2')
  // the engine knows a URL that is another branch's PR (a copy one digit off): the only PR there is
  X.pr.set('url', FOREIGN_URL)
  X.pr.set('head', 'feat/someone-else')
  X.pr.set('body', 'their description')
  const runIt = (p) => ({ output: X.exec('bash', scriptOf(p)).out })
  const seen = {}
  const r = await run('H-3 · a ship handed another branch\'s PR leaves it alone; the engine forgets it', [T('PROJ-1'), T('PROJ-2', { dependsOn: ['PROJ-1'] })], by({
    'impl:PROJ-1': impl(c1.slice(0, 7)),
    'ship:api#1': { output: `LOCK ok\nPUSH ok=1 remote=${c1}\nPR ok=1 url=${FOREIGN_URL} action=edited\nDRAFT true` },
    'impl:PROJ-2': impl(c2.slice(0, 7), c1.slice(0, 7)),
    'ship:api#2': (p) => { seen.ship = runIt(p).output; return { output: seen.ship } },
    'gate:api': { status: 'DONE', summary: 'green', prUrl: FOREIGN_URL },
    'seal:api': (p) => { seen.seal = runIt(p).output; return { output: seen.seal } },
  }), { args: { ...QUIET, repos: realRepo(X.W), builtinEnvChecks: false } })
  const ship2 = r.prompt('ship:api#2')
  ok(ship2.includes(`U='${FOREIGN_URL}'`), 'the second ship was handed the URL the first one reported')
  ok(new RegExp(`^FOREIGN url=${FOREIGN_URL} head=feat/someone-else$`, 'm').test(seen.ship || ''), `the ship printed FOREIGN (${JSON.stringify((seen.ship || '').split('\n').filter((l) => /^(FOREIGN|PUSH|PR) /.test(l)))})`)
  ok(X.pr.body() === 'their description' && !X.pr.ops().includes('edit'), "the foreign PR's description was never edited")
  ok(/^PUSH ok=1 remote=/m.test(seen.ship || '') && X.origin() === c2, 'the push itself went on: the run branch is not the PR')
  ok(r.logs.some((l) => new RegExp(`ship:api#2: ${FOREIGN_URL} is not api's run branch's pull request .* forgotten`).test(l)), 'the engine forgot the URL, and says so')
  ok(new RegExp(`^FOREIGN url=${FOREIGN_URL} head=feat/someone-else`, 'm').test(seen.seal || '') && /^SEAL ok=0 step=find$/m.test(seen.seal || '') && X.pr.body() === 'their description', `the seal, handed the same URL by the gate, left it alone too (${JSON.stringify((seen.seal || '').split('\n').filter((l) => /^(FOREIGN|SEAL) /.test(l)))})`)
  X.done()
}
{
  const X = sandbox()
  const c1 = X.commit('c1')
  X.pr.set('url', PR_URL)
  X.pr.set('head', RUN_BRANCH)
  X.pr.set('body', 'ours')
  let out = ''
  await run('H-4 · the run branch\'s own PR is read and edited as before', [T('PROJ-1')], by({
    'impl:PROJ-1': impl(c1.slice(0, 7)),
    'ship:api#1': (p) => { out = X.exec('bash', scriptOf(p)).out; return { output: out } },
  }), { args: { ...QUIET, repos: realRepo(X.W), builtinEnvChecks: false } })
  ok(!/^FOREIGN/m.test(out) && new RegExp(`^PR ok=1 url=${PR_URL} action=edited$`, 'm').test(out) && X.pr.body() !== 'ours', `no FOREIGN; the description is the run's (${JSON.stringify(out.split('\n').filter((l) => /^(FOREIGN|PR) /.test(l)))})`)
  X.done()
}
console.log(`\n${PASS} passed · ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
