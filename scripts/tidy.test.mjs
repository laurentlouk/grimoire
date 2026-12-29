// grimoire · tests for scripts/tidy.mjs (what finished work left, and what must stay) and scripts/room.mjs
// (is there room for more), on real repositories, worktrees and processes.
//   Run:  node scripts/tidy.test.mjs
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { busyFolders, size } from './tidy.mjs'
import { judge, roomText } from './room.mjs'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) PASS++; else FAIL++; console.log(`   ${c ? '✓' : '✗ FAIL:'} ${m}`) }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (got ${JSON.stringify(a)})`}`)

const TMP = realpathSync(mkdtempSync(join(tmpdir(), 'grimoire-tidy-')))
const children = []
process.on('exit', () => { for (const c of children) c.kill('SIGKILL'); rmSync(TMP, { recursive: true, force: true }) })
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GRIMOIRE_GH: join(TMP, 'gh') }
const git = (dir, ...a) => { const r = spawnSync('git', ['-C', dir, ...a], { env, encoding: 'utf8' }); return (r.stdout + r.stderr).trim() }
const put = (dir, files) => { for (const [f, t] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), t) } }

// a hub with one repository, its origin, and a worktree per case
const HUB = join(TMP, 'hub'), API = join(HUB, 'repositories/api'), W = join(HUB, 'work')
mkdirSync(API, { recursive: true }); git(TMP, 'init', '-q', '--bare', '-b', 'main', join(TMP, 'api.git'))
git(API, 'init', '-q', '-b', 'main'); put(API, { 'a.txt': 'a\n', '.gitignore': 'target/\nnode_modules/\n.env\nreports/\n*.log\n', '.env': 'KEY=1\n' })
git(API, 'add', '-A'); git(API, 'commit', '-qm', 'base'); git(API, 'remote', 'add', 'origin', join(TMP, 'api.git')); git(API, 'push', '-q', 'origin', 'main')
git(HUB, 'init', '-q', '-b', 'main'); put(HUB, { 'grimoire.config.json': JSON.stringify({ repos: [{ name: 'api', path: 'repositories/api' }] }), '.gitignore': 'repositories/\nwork/\n.claude/\n' }); git(HUB, 'add', '-A'); git(HUB, 'commit', '-qm', 'hub')
const old = (p) => utimesSync(join(p, '.git'), new Date(Date.now() - 864e5), new Date(Date.now() - 864e5))
/** A worktree on a branch of its own. `into`: the branch on origin its commit is merged into; null: pushed only; undefined: on this machine only. */
function tree(name, into, files = {}) {
  const p = join(W, name)
  git(API, 'worktree', 'add', '-q', '-b', name, p, 'origin/main')
  put(p, { [`${name}.txt`]: name }); git(p, 'add', '-A'); git(p, 'commit', '-qm', name)
  if (into !== undefined) git(p, 'push', '-q', 'origin', name)
  if (into) { git(p, 'fetch', '-q', 'origin'); const at = join(TMP, `m-${name}`); git(API, 'worktree', 'add', '-q', '--detach', at, git(API, 'rev-parse', '-q', '--verify', `origin/${into}`) || 'origin/main'); git(at, 'merge', '-q', '--no-ff', '-m', `merge ${name}`, name); git(at, 'push', '-q', 'origin', `HEAD:refs/heads/${into}`); git(API, 'worktree', 'remove', '--force', at) }
  put(p, files); old(p)
  return p
}
const run = (...a) => { const r = spawnSync(process.execPath, [new URL('./tidy.mjs', import.meta.url).pathname, '--root', HUB, '--json', ...a], { env, encoding: 'utf8', cwd: HUB }); return { code: r.status, err: r.stderr, ...JSON.parse(r.stdout || '{"items":[]}') } }
const why = (r, name) => r.items.find((i) => i.path.endsWith(`/${name}`))

console.log('what goes, and what stays')
const cargo = { 'target/CACHEDIR.TAG': 'x', 'target/debug/app': 'x'.repeat(50000) }
tree('landed', 'main', { ...cargo, '.env': 'KEY=1\n', 'run.log': 'x' })
tree('in-project', 'project/shop')
tree('squashed', null)
tree('moved-on', null)
tree('open', null, { ...cargo, 'node_modules/x/i.js': 'x' })
tree('local', undefined)
tree('edited', 'main', { 'a.txt': 'changed\n' })
tree('new-file', 'main', { 'notes.md': 'x' })
tree('report', 'main', { 'reports/load.html': 'x' })
tree('hidden-report', 'main', { ...cargo, 'target/results/run.json': 'x' })
tree('own-env', 'main', { '.env': 'KEY=2\n' })
tree('locked', 'main'); git(API, 'worktree', 'lock', join(W, 'locked'))
tree('served', 'main')
tree('named', 'main')
git(API, 'worktree', 'add', '-q', '-b', 'fresh', join(W, 'fresh'), 'origin/main')
const gone = tree('gone', 'main'); rmSync(gone, { recursive: true })
const linked = tree('linked', 'main'); symlinkSync(join(API, 'a.txt'), join(linked, '.env'))
git(HUB, 'worktree', 'add', '-q', '-b', 'talk', join(HUB, '.claude/worktrees/talk')); old(join(HUB, '.claude/worktrees/talk'))
writeFileSync(env.GRIMOIRE_GH, `#!/bin/sh\ncase "$4" in squashed) echo '[{"number":7,"headRefOid":"${git(API, 'rev-parse', 'squashed')}"}]';; moved-on) echo '[{"number":8,"headRefOid":"${'0'.repeat(40)}"}]';; *) echo '[]';; esac\n`); chmodSync(env.GRIMOIRE_GH, 0o755)
children.push(spawn('sleep', ['120'], { cwd: join(W, 'served') }), spawn('sh', ['-c', `sleep 120; : ${join(W, 'named')}/server.js`], { cwd: '/' }))
await new Promise((r) => setTimeout(r, 300))
ok(busyFolders().includes(join(W, 'served')), 'it sees the folder a process runs in')

const seen = run()
const GOES = { landed: 'landed in origin/main', 'in-project': 'landed in origin/project/shop', squashed: 'landed in pull request #7', gone: 'its folder is gone already', linked: 'landed in origin/main' }
const STAYS = { 'moved-on': 'its work has not landed', open: 'its work has not landed', local: '1 commit(s) on no remote', edited: '1 change(s) not committed', 'new-file': '1 change(s) not committed', report: 'nothing else has: reports', 'hidden-report': 'nothing else has: target', 'own-env': 'nothing else has: .env', locked: 'it is locked', served: 'a process runs in it', named: 'a process runs in it', fresh: 'just made', talk: 'archive the conversation' }
for (const [name, text] of Object.entries(GOES)) ok(why(seen, name)?.go === true && why(seen, name).why === text, `${name} goes: ${text}${why(seen, name)?.go ? '' : ` (got ${why(seen, name)?.why})`}`)
for (const [name, text] of Object.entries(STAYS)) ok(why(seen, name)?.go === false && why(seen, name).why.includes(text), `${name} stays: ${text}${why(seen, name)?.why.includes(text) ? '' : ` (got ${why(seen, name)?.why})`}`)
ok(existsSync(join(W, 'landed')) && seen.freed > 0, 'and nothing has gone yet')

{
  const r = spawnSync(process.execPath, [new URL('./tidy.mjs', import.meta.url).pathname, '--root', HUB, '--go'], { env, encoding: 'utf8', cwd: join(W, 'in-project') })
  ok(r.stdout.includes('stays api · in-project: this command runs from it') && existsSync(join(W, 'in-project')), 'it never removes the folder it runs from')
}

console.log('taking it away')
const did = run('--go')
eq([did.code, did.failed, did.items.filter((i) => i.go).length], [0, 0, 1], 'it does what it said, and only what is left to do')
for (const name of Object.keys(GOES)) ok(!existsSync(join(W, name)), `${name} is gone`)
for (const name of Object.keys(STAYS)) if (name !== 'talk') ok(existsSync(join(W, name)), `${name} is there`)
const branches = git(API, 'branch', '--format=%(refname:short)').split('\n')
ok(!branches.includes('landed') && !branches.includes('squashed') && branches.includes('open') && branches.includes('main'), 'a branch goes with its worktree, and no other does')
eq(readFileSync(join(API, '.env'), 'utf8'), 'KEY=1\n', 'the main checkout is as it was')
eq(git(API, 'worktree', 'list').split('\n').length, 1 + Object.keys(STAYS).length - 1, 'git knows no other')

console.log('build folders of work that stays')
const built = run('--go', '--builds')
ok(!existsSync(join(W, 'open/target')) && !existsSync(join(W, 'open/node_modules')) && existsSync(join(W, 'open/open.txt')), 'they go, and the work stays')
ok(existsSync(join(W, 'hidden-report/target/results/run.json')), 'a build folder that holds something else is no build folder')
ok(built.freed > 0, 'what was freed is counted')
eq(run('--force').code, 2, 'there is no --force')

console.log('room on the machine')
const idle = { cores: 10, load: 3, diskFree: 200 }
for (const [over, verdict, text] of [[{}, 'free', ''], [{ load: 20 }, 'busy', '20 jobs for 10 cores'], [{ load: 280 }, 'full', '280 jobs'], [{ diskFree: 30 }, 'busy', '30 GB of disk left'], [{ diskFree: 10 }, 'full', '10 GB'], [{ turns: 2 }, 'busy', 'heavy turns are taken'], [{ turns: 1 }, 'free', '']]) {
  const r = judge({ ...idle, ...over })
  ok(r.verdict === verdict && r.why.join().includes(text), `${JSON.stringify(over)}: ${verdict}${text && `, ${text}`} (${r.verdict}: ${r.why})`)
}
ok(roomText({ ...judge({ ...idle, turns: 2 }), ...idle, held: ['api: npm test'] }).includes('heavy  api: npm test'), 'it says who holds a turn')
eq([size(512), size(20480), size(3 * 1048576)], ['512 KB', '20 MB', '3.0 GB'], 'sizes a person reads')

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
