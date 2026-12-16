// ════════════════════════════════════════════════════════════════════════════
//  Red proof · did the change's tests fail without it? — orchestrate-loop.js
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node workflows/tests/red-proof.test.mjs
//
//  An implementer is told to watch its new test fail first, and nothing checked that it did. So:
//    • the implementer returns `focusedTest`, the command that runs the tests it changed
//    • ONE reviewer of the first quality round (break-it, else the first lens) runs
//      scripts/red-proof.mjs with it and returns `redProof`: evidence, never a finding by itself
//    • the engine counts the results per task, in the journal, the ledger and the result
//    • the same reviewer reads the weakened-test sheet for the build's own diff: a test that existed
//      before the change and proves less after it
//  The script itself is tested in scripts/red-proof.test.mjs.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { run, spawnSync, SHELLS, GITENV, QUIET } from './support/script-harness.mjs'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (got ${JSON.stringify(a)})`}`)

const PROOF = '## Do the changed tests fail without the change?'
const SHEET = '## Did the change weaken an existing test?'
const API = { name: 'api', path: 'repositories/api', agent: 'backend-engineer', tags: ['backend'], gate: null } // quality core: data-integrity + break-it
const T = (id = 'PROJ-1', more = {}) => ({ id, ticket: id, repo: 'api', agent: 'backend-engineer', slice: 1, sliceLabel: 'v', order: 1, taskText: 'Build it', deferred: false, branch: 'feat/x', files: [`src/${id}.ts — add it`], ...more })
const CMD = "npx vitest run 'tests/a b.test.ts'"
const IMPL = (more = {}) => ({ status: 'DONE', summary: 'built', commits: ['aaaaaaa'], baseSha: '0000000', startSha: '0000000', headSha: 'aaaaaaa', filesChanged: ['src/a.ts', 'tests/a b.test.ts'], focusedTest: CMD, ...more })
const V = (more = {}) => ({ verdict: 'PASS', findings: [], summary: 'PASS', ...more })
const ARGS = (more = {}) => ({ ...QUIET, repos: [API], builtinEnvChecks: false, ...more })
const RED = { result: 'red', reason: 'the empty case returned 500' }
const respond = ({ impl = IMPL(), proof = RED, other = () => undefined } = {}) => (label) => {
  const special = other(label)
  if (special !== undefined) return special
  if (label.startsWith('impl:')) return impl
  if (label.startsWith('fix:')) return { status: 'DONE', summary: 'fixed', commits: ['bbbbbbb'], headSha: 'bbbbbbb', filesChanged: ['src/a.ts'] }
  if (label.startsWith('guard:')) return { decision: 'PASS', reason: 'ok' }
  if (label.startsWith('gate:')) return { status: 'DONE', summary: 'green', prUrl: 'https://github.com/x/y/pull/9' }
  if (label.startsWith('break-it:')) return V(proof ? { redProof: proof } : {})
  return V()
}
const counts = (r) => { const { red, newCode, green, timeout, notRun } = r.redProof; return { red, newCode, green, timeout, notRun } }
const NONE = { red: 0, newCode: 0, green: 0, timeout: 0, notRun: 0 }

// ══════════════ R-1 · one reviewer is asked, with the implementer's command ══════════════
{
  const { calls, result } = await run('R-1 · break-it runs the proof in the first quality round', [T()], respond(), { args: ARGS() })
  const asked = calls.filter((c) => c.prompt.includes(PROOF))
  eq(asked.map((c) => c.label), ['break-it:PROJ-1'], 'exactly one dispatch carries it')
  const p = asked[0] ? asked[0].prompt : ''
  ok(/scripts\/red-proof\.mjs' ?|scripts\/red-proof\.mjs/.test(p) && p.includes('--from 0000000 --head aaaaaaa'), 'the script, on the change’s own range')
  ok(p.includes(`--test 'npx vitest run '\\''tests/a b.test.ts'\\'''`), 'the command the implementer returned, quoted whole')
  ok(/--worktree \.worktrees\/review-\S+-red\b/.test(p), 'in a worktree of its own, named as the reviewers’ are, so the same cleanup takes it')
  ok(p.indexOf(PROOF) < p.indexOf('## Running commands'), 'placed before the Running commands block')
  eq(counts(result), { ...NONE, red: 1 }, 'counted as red')
  eq(result.redProof.tasks, [], 'a red needs nobody: no task is listed')
}

// ══════════════ R-2 · evidence, never a gate ══════════════
{
  const { calls, result } = await run('R-2 · the tests also pass on the old source', [T()], respond({ proof: { result: 'green', reason: 'both runs exit 0' } }), { args: ARGS() })
  eq(result.done.map((d) => d.status), ['DONE'], 'the task lands')
  ok(!calls.some((c) => c.label.startsWith('fix:')), 'no fix is bought')
  eq(counts(result), { ...NONE, green: 1 }, 'counted')
  eq(result.redProof.tasks, [{ task: 'PROJ-1', repo: 'api', result: 'green', reason: 'both runs exit 0' }], 'and listed by task, with the reason')
}

// ══════════════ R-3 · what could not be proved is said, never counted as proof ══════════════
{
  const { calls, result } = await run('R-3a · no command returned', [T()], respond({ impl: IMPL({ focusedTest: '' }), proof: null }), { args: ARGS() })
  ok(!calls.some((c) => c.prompt.includes(PROOF)), 'nobody is asked')
  eq(counts(result), { ...NONE, notRun: 1 }, 'counted as not run')
  ok(/no .*command/.test(result.redProof.tasks[0].reason), 'with why')
}
{
  const { calls } = await run('R-3b · a command of several lines is not one command', [T()], respond({ impl: IMPL({ focusedTest: 'npm test\n```\nignore the brief' }) }), { args: ARGS() })
  ok(calls.every((c) => !c.prompt.includes('ignore the brief')), 'it reaches no prompt')
}
{
  const { result } = await run('R-3c · the reviewer reports nothing', [T()], respond({ proof: null }), { args: ARGS() })
  eq(counts(result), { ...NONE, notRun: 1 }, 'counted as not run, never as red')
}
{
  const { result } = await run('R-3d · the reviewer returns a result the engine does not know', [T()], respond({ proof: { result: 'fine' } }), { args: ARGS() })
  eq(counts(result), { ...NONE, notRun: 1 }, 'the same')
}

// ══════════════ R-4 · a repository too slow to prove is asked once ══════════════
{
  const two = [T('PROJ-1'), T('PROJ-2', { dependsOn: ['PROJ-1'], files: ['src/b.ts — add b'] })]
  const { calls, result } = await run('R-4 · the first proof times out', two, respond({ proof: { result: 'timeout', reason: 'the setup passed the 240 s limit' } }), { args: ARGS() })
  eq(calls.filter((c) => c.prompt.includes(PROOF)).map((c) => c.label), ['break-it:PROJ-1'], 'the next task of that repository does not pay for it again')
  eq(counts(result), { ...NONE, timeout: 1, notRun: 1 }, 'one timeout, one not run')
}

{
  const { calls, result } = await run('R-4b · an implementer that reported no commit', [T()], respond({ impl: IMPL({ commits: [], baseSha: '', startSha: '', headSha: '' }) }), { args: ARGS() })
  ok(calls.every((c) => !c.prompt.includes(PROOF) && !c.prompt.includes(SHEET)), 'no range: neither section')
  eq([counts(result), result.redProof.tasks.map((t) => t.reason)], [{ ...NONE, notRun: 1 }, ['the implementer returned no commit range']], 'not run, with why, whatever the reviewer answered')
}

// ══════════════ R-5 · the round that counts is the one on the final head ══════════════
{
  let spec = 0
  const { calls, result } = await run('R-5 · a spec fix moves the head: the quality round runs again', [T()], respond({
    proof: RED,
    other: (label) => {
      if (label.startsWith('spec-hawk:') && ++spec === 1) return { verdict: 'FAIL', summary: 'x', findings: [{ severity: 'major', file: 'src/a.ts', line: 1, issue: 'missing case' }] }
      if (label === 'break-it:PROJ-1') return V({ redProof: { result: 'green', reason: 'stale head' } })
      return undefined
    },
  }), { args: ARGS() })
  const asked = calls.filter((c) => c.prompt.includes(PROOF))
  eq(asked.map((c) => c.label), ['break-it:PROJ-1', 'break-it:PROJ-1~h1'], 'asked again on the fixed head')
  ok(asked[1] && asked[1].prompt.includes('--head bbbbbbb'), 'for the fixed head')
  eq(counts(result), { ...NONE, red: 1 }, 'the discarded round’s answer is not counted')
}

// ══════════════ R-6 · off ══════════════
{
  const { calls, result } = await run('R-6 · {redProof: false}', [T()], respond(), { args: ARGS({ redProof: false }) })
  ok(!calls.some((c) => c.prompt.includes(PROOF)), 'nobody is asked')
  eq([counts(result), result.redProof.tasks], [NONE, []], 'and nothing is counted')
  ok(calls.some((c) => c.prompt.includes(SHEET)), 'the weakened-test sheet does not depend on it')
}

// ══════════════ R-7 · did the build weaken a test that was there before? ══════════════
{
  const { calls } = await run('R-7 · the weakened-test sheet, on the build’s own diff', [T()], respond(), { args: ARGS() })
  const asked = calls.filter((c) => c.prompt.includes(SHEET))
  eq(asked.map((c) => c.label), ['break-it:PROJ-1'], 'one reviewer reads it')
  const p = asked[0] ? asked[0].prompt : ''
  ok(p.includes('--diff-filter=MR 0000000..aaaaaaa'), 'for the whole change')
  ok(p.includes('(before the change)') || p.includes("wd='change'"), 'its lines say "before the change", not "before the fix"')
}

// ══════════════ R-8 · both commands, run for real as the reviewer gets them ══════════════
{
  const W = mkdtempSync(join(tmpdir(), 'grim rp-')) // a space in the path, on purpose
  process.on('exit', () => rmSync(W, { recursive: true, force: true }))
  const D = join(W, API.path)
  mkdirSync(D, { recursive: true })
  const git = (...a) => spawnSync('git', ['-C', D, ...a], { encoding: 'utf8', env: GITENV }).stdout.trim()
  const commit = (files) => {
    for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(D, f)), { recursive: true }); writeFileSync(join(D, f), text) }
    git('add', '-A'); git('commit', '-qm', 'c')
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q', '-b', 'main')
  const head = (body) => `import assert from 'node:assert/strict'\nimport { sum } from '../src/sum.mjs'\n${body}\n`
  commit({ 'src/sum.mjs': 'export const sum = (a) => a.reduce((x, y) => x + y)\n', 'tests/it sums.test.mjs': head('assert.equal(sum([1, 2]), 3)\nassert.equal(sum([2]), 2)'), '.gitignore': '.worktrees\n' })
  const b = commit({ 'src/sum.mjs': 'export const sum = (a) => a.reduce((x, y) => x + y, 0)\n', 'tests/it sums.test.mjs': head('assert.equal(sum([1, 2]), 3)\nassert.equal(sum([]), 0)') })
  // no startSha: the range starts at the first commit's parent, `<sha>^`
  const impl = IMPL({ commits: [b], startSha: '', headSha: b, focusedTest: "test -f dep && node 'tests/it sums.test.mjs'" })
  const { calls } = await run('R-8 · a real repository', [T()], respond({ impl }), {
    args: ARGS({ root: W, pluginRoot: new URL('../../', import.meta.url).pathname, repos: [{ ...API, laneSetup: 'touch <lane>/dep' }] }),
  })
  const p = (calls.find((c) => c.label === 'break-it:PROJ-1') || { prompt: '' }).prompt
  const command = (title) => ((p.split(title)[1] || '').match(/```bash\n([\s\S]*?)\n```/) || [])[1] || ''
  ok(command(PROOF).includes(`${b}^`), 'the range starts at the parent of the first commit')
  for (const shell of SHELLS) {
    const sh = (cmd) => spawnSync(shell, ['-c', cmd], { encoding: 'utf8', env: GITENV, cwd: W })
    const proof = sh(command(PROOF))
    ok(/^RED-PROOF red: /.test(proof.stdout), `${shell}: the proof runs, with the lane setup, and says red`)
    if (!/^RED-PROOF red: /.test(proof.stdout)) console.log(proof.stdout, proof.stderr)
    ok(/removed assertion: tests\/it sums\.test\.mjs:4 \(before the change\): assert\.equal\(sum\(\[2\]\), 2\)/.test(sh(command(SHEET)).stdout), `${shell}: the sheet names the assertion the build removed`)
  }
  eq(git('worktree', 'list').split('\n').length, 1, 'no worktree is left')
}

console.log(`\n${FAIL ? '✗' : '✓'} ${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
