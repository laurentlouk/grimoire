// grimoire · tests for scripts/outcomes.mjs: what happened to merged PRs afterwards.
//   Run:  node scripts/outcomes.test.mjs
//
// A scripted history on a real git repository, every commit dated:
//   #1  merged (--no-ff), then a fix two days later that rewrites a line #1 wrote   → fixed forward
//   #2  squashed "(#2)", then `git revert` of it                                    → reverted
//   #3  merged; a fix that only touches README, and one 20 days later               → neither
//   #4  merged; a "fix" that only ADDS lines to its file                             → neither
//   #5  merged; then GitHub's revert button (branch revert-5-…) merged as #6         → reverted
//   CHANGELOG.md is touched by every commit: a hub, never a shared file
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { outcomes, outcomesText, prOf, isTest, hubFiles } from './outcomes.mjs'

let PASS = 0, FAIL = 0
const eq = (a, b, m) => { const s = JSON.stringify(a) === JSON.stringify(b); if (s) PASS++; else FAIL++; console.log(`   ${s ? '✓' : '✗ FAIL:'} ${m}${s ? '' : ` (got ${JSON.stringify(a)})`}`) }

const R = mkdtempSync(join(tmpdir(), 'grimoire-outcomes-'))
const DAY = 86400, T0 = 1764000000 // 2025-11-24
let clock = T0
const env = (at) => ({ ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com', GIT_AUTHOR_DATE: `${at} +0000`, GIT_COMMITTER_DATE: `${at} +0000` })
const git = (...a) => { const r = spawnSync('git', ['-C', R, ...a], { encoding: 'utf8', env: env(clock) }); if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`); return r.stdout.trim() }
const write = (f, s) => { mkdirSync(join(R, f, '..'), { recursive: true }); writeFileSync(join(R, f), s) }
const log = (s) => write('CHANGELOG.md', `${readFileSafe('CHANGELOG.md')}${s}\n`)
const readFileSafe = (f) => { try { return readFileSync(join(R, f), 'utf8') } catch { return '' } }
const commit = (msg, days = 0) => { clock += days * DAY; log(msg.split('\n')[0]); git('add', '-A'); git('commit', '-q', '-m', msg); return git('rev-parse', 'HEAD') }
// a PR merged with a merge commit, as GitHub writes it
const mergePr = (n, branch, title, change, days = 1) => {
  clock += days * DAY
  git('switch', '-q', '-c', branch)
  change(); commit(`${title} (work)`)
  git('switch', '-q', 'main')
  git('merge', '--no-ff', '-q', branch, '-m', `Merge pull request #${n} from o/${branch}\n\n${title}`)
  return git('rev-parse', 'HEAD')
}

try {
  git('init', '-q', '-b', 'main')
  write('src/total.js', 'export function total(xs) {\n  let s = 0\n  for (const x of xs) s += x\n  return s\n}\n')
  write('README.md', '# app\n')
  write('src/total.test.js', 'test\n')
  commit('init')

  // #1, then a fix 2 days later that rewrites a line #1 wrote
  mergePr(1, 'feat-avg', 'Add the average', () => write('src/avg.js', 'export function avg(xs) {\n  return xs.reduce((a, b) => a + b) / xs.length\n}\n'))
  write('src/avg.js', 'export function avg(xs) {\n  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0\n}\n')
  write('src/total.test.js', 'test 2\n')
  const fix1 = commit('fix: the average of an empty list', 2)

  // #2, squashed, then reverted
  write('src/export.js', 'export const csv = (rows) => rows.join("\\n")\n')
  const sq2 = commit('Add the CSV export (#2)', 1)
  clock += DAY
  git('revert', '--no-edit', sq2)
  const rev2 = git('rev-parse', 'HEAD')

  // #3: a fix touching only README, and one 20 days later on its lines
  mergePr(3, 'feat-max', 'Add the maximum', () => write('src/max.js', 'export const max = (xs) => Math.max(...xs)\n'))
  write('README.md', '# app\nfixed a typo\n'); commit('fix: typo in the README', 1)
  write('src/max.js', 'export const max = (xs) => (xs.length ? Math.max(...xs) : null)\n'); commit('fix: max of an empty list', 20)

  // #4: a "fix" that only adds lines
  mergePr(4, 'feat-min', 'Add the minimum', () => write('src/min.js', 'export const min = (xs) => Math.min(...xs)\n'))
  write('src/min.js', 'export const min = (xs) => Math.min(...xs)\nexport const minOr = (xs, d) => (xs.length ? min(xs) : d)\n'); commit('fix: add minOr', 1)

  // #5, then GitHub's revert button merged as #6
  const m5 = mergePr(5, 'feat-sum', 'Add the sum', () => write('src/sum.js', 'export const sum = (xs) => xs.length\n'))
  mergePr(6, 'revert-5-feat-sum', 'Revert "Add the sum"', () => rmSync(join(R, 'src/sum.js')))

  const o = outcomes({ repo: R, base: 'main', days: 14 })
  eq(o.prs.map((p) => [p.pr, p.title, !!p.reverted, p.fixForwards.map((f) => f.sha)]), [
    [1, 'Add the average', false, [fix1]],
    [2, 'Add the CSV export', true, []],
    [3, 'Add the maximum', false, []],
    [4, 'Add the minimum', false, []],
    [5, 'Add the sum', true, []],
    [6, 'Revert "Add the sum"', false, []],
  ], 'each PR judged: #1 fixed forward by the commit that rewrote its line; #2 and #5 reverted; #3 and #4 neither')
  eq([o.prs[1].reverted.sha, o.prs[0].fixForwards[0].lines, o.prs[0].fixForwards[0].shared], [rev2, 1, ['src/avg.js']], 'the revert commit; the fix rewrote 1 line #1 wrote, in its code file (the test file it touched does not count)')
  eq(o.totals, { merged: 6, reverted: 2, revertRate: 33.3, fixedForward: 1, fixForwardRate: 16.7 }, 'the totals')
  eq(hubFiles([{ files: ['CHANGELOG.md', 'a'] }, { files: ['CHANGELOG.md'] }, { files: ['CHANGELOG.md'] }, { files: ['CHANGELOG.md'] }, { files: ['CHANGELOG.md', 'a'] }]).has('CHANGELOG.md'), true, 'a file most commits touch is a hub')
  eq([isTest('src/total.test.js'), isTest('tests/a.py'), isTest('src/total.js')], [true, true, false], 'test files are recognised by path')

  // the run ledgers: only the loop's PRs, grouped by run
  const L = join(R, '..', `ledgers-${process.pid}`)
  mkdirSync(L, { recursive: true })
  writeFileSync(join(L, 'run-a.json'), JSON.stringify({ runId: 'run-a', meta: { grimoireVersion: '0.52.0' }, prs: [{ id: 'app:gate', repo: 'app', pr: 'https://github.com/o/app/pull/1' }, { id: 'other:gate', repo: 'other', pr: 'https://github.com/o/other/pull/2' }] }))
  writeFileSync(join(L, 'run-b.json'), JSON.stringify({ runId: 'run-b', meta: { grimoireVersion: '0.51.0' }, prs: [{ repo: 'app', pr: 'https://github.com/o/app/pull/5' }] }))
  const r = outcomes({ repo: R, base: 'main', days: 14, ledgers: L, name: 'app' })
  eq(r.prs.map((p) => [p.pr, p.runId, p.version]), [[1, 'run-a', '0.52.0'], [5, 'run-b', '0.51.0']], 'with ledgers: only this repo\'s loop PRs (#2 belongs to another repo)')
  eq(r.byRun, { 'run-a (0.52.0)': { merged: 1, reverted: 0, revertRate: 0, fixedForward: 1, fixForwardRate: 100 }, 'run-b (0.51.0)': { merged: 1, reverted: 1, revertRate: 100, fixedForward: 0, fixForwardRate: 0 } }, 'grouped by run and version')
  rmSync(L, { recursive: true, force: true })

  const text = outcomesText(o).split('\n')
  eq(text[0], 'outcomes: ' + o.repo + ' · main · 6 PR(s) merged · reverted 2 (33.3%) · fixed forward within 14 days 1 (16.7%)', 'the text summary\'s first line')
  eq(text.filter((l) => l.startsWith('  reverted: ')).length + text.filter((l) => l.startsWith('  fix-forward: ')).length, 3, 'one line per revert and per fix-forward')

  eq([prOf({ subject: 'Merge pull request #12 from o/x', parents: ['a', 'b'], body: 'Merge pull request #12 from o/x\n\nThe title\n' }), prOf({ subject: 'Squashed (#7)', parents: ['a'], body: '' }), prOf({ subject: 'plain', parents: ['a'], body: '' })],
    [{ number: 12, title: 'The title', branch: 'x', squash: false }, { number: 7, title: 'Squashed', branch: null, squash: true }, null], 'a merge commit, a squash and a plain commit')
  eq(outcomes({ repo: R, base: 'main', days: 14, ledgers: join(R, 'nowhere') }).prs.length, 0, 'ledgers that do not exist: no PR is a loop PR')
} finally {
  rmSync(R, { recursive: true, force: true })
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
