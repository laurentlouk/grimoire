// grimoire · tests for scripts/tidy.mjs (what finished work left, and what must stay) and scripts/room.mjs
// (is there room for more), on real repositories, worktrees and processes.
//   Run:  node scripts/tidy.test.mjs
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { size } from './tidy.mjs'
import { judge, roomText, turnsTaken } from './room.mjs'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) PASS++; else FAIL++; console.log(`   ${c ? '✓' : '✗ FAIL:'} ${m}`) }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (got ${JSON.stringify(a)})`}`)

const TMP = realpathSync(mkdtempSync(join(tmpdir(), 'grimoire-tidy-')))
const children = []
process.on('exit', () => { for (const c of children) c.kill('SIGKILL'); try { process.kill(Number(readFileSync(join(TMP, 'sudden.pid'), 'utf8')), 'SIGKILL') } catch { /* it never ran */ } rmSync(TMP, { recursive: true, force: true }) })
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GRIMOIRE_GH: join(TMP, 'gh') }
const git = (dir, ...a) => { const r = spawnSync('git', ['-C', dir, ...a], { env, encoding: 'utf8' }); return (r.stdout + r.stderr).trim() }
const put = (dir, files) => { for (const [f, t] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), t) } }

// a hub with one repository, its origin, and a worktree per case
const HUB = join(TMP, 'hub été'), API = join(HUB, 'repositories/api'), W = join(HUB, 'work'), ORIGIN = join(TMP, 'api.git')
mkdirSync(API, { recursive: true }); git(TMP, 'init', '-q', '--bare', '-b', 'main', ORIGIN)
git(API, 'init', '-q', '-b', 'main'); put(API, { 'a.txt': 'a\n', '.gitignore': 'target/\nnode_modules/\n.next/\n.env\nreports/\n*.log\n.venv/\nDerivedData/\ndist/\n', '.env': 'KEY=1\n' })
git(API, 'add', '-A'); git(API, 'commit', '-qm', 'base'); git(API, 'remote', 'add', 'origin', ORIGIN); git(API, 'push', '-q', 'origin', 'main')
git(HUB, 'init', '-q', '-b', 'main'); put(HUB, { 'grimoire.config.json': JSON.stringify({ repos: [{ name: 'api', path: 'repositories/api' }], tidy: { builds: ['dist'] } }), '.gitignore': 'repositories/\nwork/\n.claude/\n', 'src/x': 'x' }); git(HUB, 'add', '-A'); git(HUB, 'commit', '-qm', 'hub')
git(TMP, 'init', '-q', '--bare', '-b', 'main', join(TMP, 'hub.git')); git(HUB, 'remote', 'add', 'origin', join(TMP, 'hub.git')); git(HUB, 'push', '-q', 'origin', 'main')
/** Merges a pushed branch into another one on origin, as a pull request does. */
function merge(name, into) {
  const at = join(TMP, `m-${name.replace(/\W/g, '-')}`)
  git(API, 'fetch', '-q', 'origin')
  git(API, 'worktree', 'add', '-q', '--detach', at, git(API, 'rev-parse', '-q', '--verify', `origin/${into}`) || 'origin/main'); git(at, 'merge', '-q', '--no-ff', '-m', `merge ${name}`, `origin/${name}`); git(at, 'push', '-q', 'origin', `HEAD:refs/heads/${into}`); git(API, 'worktree', 'remove', '--force', at)
}
/** A worktree on a branch of its own. `into`: the branch on origin its commit is merged into; null: pushed only; undefined: on this machine only. */
function tree(name, into, files = {}, branch = name) {
  const p = join(W, name)
  git(API, 'worktree', 'add', '-q', '-b', branch, p, 'origin/main')
  put(p, { [`${name}.txt`]: name }); git(p, 'add', '-A'); git(p, 'commit', '-qm', name)
  if (into !== undefined) git(p, 'push', '-q', 'origin', branch)
  if (into) merge(branch, into)
  put(p, files)
  return p
}
const CLI = new URL('./tidy.mjs', import.meta.url).pathname
const run = (...a) => { const r = spawnSync(process.execPath, [CLI, '--root', HUB, '--json', ...a], { env, encoding: 'utf8', cwd: HUB }); return { code: r.status, err: r.stderr, ...JSON.parse(r.stdout || '{"items":[]}') } }
const why = (r, name) => r.items.find((i) => i.path.endsWith(`/${name}`))
const cargo = { 'target/CACHEDIR.TAG': 'x', 'target/debug/app': 'x'.repeat(50000), 'target/aarch64-apple-ios/release/app': 'x' }
const amend = (p) => { put(p, { 'first.txt': 'first try' }); git(p, 'add', '-A'); git(p, 'commit', '-qm', 'try'); const sha = git(p, 'rev-parse', 'HEAD'); git(p, 'reset', '-q', '--hard', 'HEAD~1'); return sha }

console.log('what goes, and what stays')
tree('landed', 'main', { ...cargo, '.env': 'KEY=1\n', 'npm-debug.log': 'x', '.next/a': 'x' })
tree('in-project', 'project/shop')
const stack = tree('stacks', 'main', { '.venv/pyvenv.cfg': 'x', '.venv/lib/x.py': 'x', 'dist/index.js': 'x', 'DerivedData/Build/x.o': 'x' }); mkdirSync(join(stack, 'DerivedData/SourcePackages/checkouts/pkg'), { recursive: true }); git(join(stack, 'DerivedData/SourcePackages/checkouts/pkg'), 'init', '-q')
put(HUB, { '.grimoire/runs/r1/conduct.json': JSON.stringify({ targets: { api: { branch: 'epic/shop', branched: true } } }) }); tree('in-epic', 'epic/shop')
tree('squashed', null); tree('squashed-lane', null)
tree('it\'s "quoted"', 'main', {}, 'quoted')
const linked = tree('linked', 'main'); symlinkSync(join(API, 'a.txt'), join(linked, '.env'))
const GOES = { stacks: 'landed in origin/main', 'in-epic': 'landed in origin/epic/shop', landed: 'landed in origin/main', 'in-project': 'landed in origin/project/shop', squashed: 'landed in pull request #7', 'squashed-lane': 'landed in pull request #13', 'it\'s "quoted"': 'landed in origin/main', linked: 'landed in origin/main' }

const STAYS = {}
const stays = (name, text, ...a) => { STAYS[name] = text; return tree(name, ...a) }
stays('moved-on', 'its work has not landed', null)
stays('elsewhere', 'its work has not landed', null)
stays('unknown', 'GitHub could not be asked', null)
stays('undone', 'its work has not landed', null)
stays('in-feature', 'its work has not landed', 'feature/other')
const sly = stays('sly', '1 change(s) not committed', 'main')
put(TMP, { 'watcher': '#!/bin/sh\nprintf "t\\0"\n' }); chmodSync(join(TMP, 'watcher'), 0o755)
git(sly, 'status'); git(sly, '-c', `core.fsmonitor=${join(TMP, 'watcher')}`, 'update-index', '--fsmonitor'); git(sly, 'config', 'extensions.worktreeConfig', 'true'); git(sly, 'config', '--worktree', 'core.fsmonitor', join(TMP, 'watcher')); git(sly, 'status'); put(sly, { 'a.txt': 'sly\n' })
stays('open', 'its work has not landed', null, { ...cargo, 'node_modules/x/i.js': 'x' })
stays('local', '1 commit(s) on no remote', undefined)
stays('edited', '1 change(s) not committed', 'main', { 'a.txt': 'changed\n' })
stays('new-file', '1 change(s) not committed', 'main', { 'notes.md': 'x' })
stays('report', 'nothing else has: reports', 'main', { 'reports/load.html': 'x' })
stays('log', 'nothing else has: load-test.log', 'main', { 'load-test.log': 'x' })
stays('hidden-report', 'nothing else has: target', 'main', { ...cargo, 'target/load-test-report/index.html': 'x' })
stays('own-env', 'nothing else has: .env', 'main', { '.env': 'KEY=2\n' })
const inner = stays('inner-repo', 'nothing else has: node_modules', 'main', { 'node_modules/mine/i.js': 'x' }); git(join(inner, 'node_modules/mine'), 'init', '-q')
stays('state', 'nothing else has: .next', 'main', { '.next/terraform.tfstate': '{}' })
stays('locked', 'it is locked', 'main'); git(API, 'worktree', 'lock', join(W, 'locked'))
stays('served', 'a process uses it', 'main'); stays('named', 'a process uses it', 'main'); stays('opened', 'a process uses it', 'main'); stays('mounted', 'a process uses it', 'main')
const blind = stays('assumed', 'told to ignore changes', 'main'); git(blind, 'update-index', '--assume-unchanged', 'a.txt'); put(blind, { 'a.txt': 'hidden\n' })
const skip = stays('skipped', 'told to ignore changes', 'main'); git(skip, 'update-index', '--skip-worktree', 'a.txt'); put(skip, { 'a.txt': 'hidden\n' })
const half = stays('half', 'a merge is under way', 'main'); git(API, 'branch', 'side', 'main'); git(half, 'commit', '-q', '--allow-empty', '-m', 'x'); git(half, 'reset', '-q', '--hard', 'HEAD~1'); writeFileSync(join(git(half, 'rev-parse', '--path-format=absolute', '--git-dir'), 'MERGE_HEAD'), git(API, 'rev-parse', 'main'))
stays('final', 'its work has not landed', null, {}, 'project/other')
STAYS.fresh = 'no work of its own'; git(API, 'worktree', 'add', '-q', '-b', 'fresh', join(W, 'fresh'), 'origin/main')
const again = stays('again', 'no work of its own', 'main'); git(again, 'fetch', '-q', 'origin'); git(again, 'switch', '-q', '-c', 'next', 'origin/main')
git(API, 'switch', '-q', '-c', 'desk'); STAYS['on-main'] = 'it is on main'; git(API, 'worktree', 'add', '-q', join(W, 'on-main'), 'main')
tree('one', null); STAYS.two = 'no work of its own'; git(API, 'worktree', 'add', '-q', '-b', 'two', join(W, 'two'), 'one'); merge('one', 'main'); GOES.one = 'landed in origin/main'
STAYS.adrift = 'is on no branch'; git(API, 'worktree', 'add', '-q', '--detach', join(W, 'adrift'), 'main'); git(join(W, 'adrift'), 'commit', '-q', '--allow-empty', '-m', 'adrift'); renameSync(join(W, 'adrift'), join(TMP, 'adrift'))
const away = stays('away', 'its folder is not there', 'main'); renameSync(away, join(TMP, 'moved'))
const talks = { talk: HUB, chat: API }
for (const [name, repo] of Object.entries(talks)) { STAYS[name] = 'archive the conversation'; git(repo, 'worktree', 'add', '-q', '-b', name, join(repo, '.claude/worktrees', name)) }
const base = git(API, 'ls-remote', 'origin', 'refs/heads/main').split('\t')[0]
writeFileSync(env.GRIMOIRE_GH, `#!/bin/sh
case "$4" in
  squashed) echo '[{"number":7,"headRefOid":"${git(API, 'rev-parse', 'squashed')}","baseRefName":"main","mergeCommit":{"oid":"${base}"}}]';;
  moved-on) echo '[{"number":8,"headRefOid":"${'0'.repeat(40)}","baseRefName":"main"}]';;
  elsewhere) echo '[{"number":9,"headRefOid":"${git(API, 'rev-parse', 'elsewhere')}","baseRefName":"feat/stack","mergeCommit":{"oid":"${git(API, 'rev-parse', 'elsewhere')}"}}]';;
  squashed-lane) echo '[{"number":13,"headRefOid":"${git(API, 'rev-parse', 'squashed-lane')}","baseRefName":"project/done","mergeCommit":{"oid":"${base}"}}]';;
  undone) echo '[{"number":10,"headRefOid":"${git(API, 'rev-parse', 'undone')}","baseRefName":"main","mergeCommit":{"oid":"${git(API, 'rev-parse', 'undone')}"}}]';;
  unknown) exit 1;;
  slow) mkdir -p '${W}/raced/reports' && echo x > '${W}/raced/reports/r.html'; echo '[]';;
  late) if [ -f '${TMP}/asked' ]; then mkdir -p '${W}/late/reports' && echo x > '${W}/late/reports/r.html'; fi; touch '${TMP}/asked'; echo '[{"number":11,"headRefOid":"'$(git -C '${API}' rev-parse late)'","baseRefName":"main","mergeCommit":{"oid":"${base}"}}]';;
  sudden) if [ -f '${TMP}/asked-too' ]; then (cd '${W}/sudden' && exec sleep 300 >/dev/null 2>&1 </dev/null) & echo $! > '${TMP}/sudden.pid'; sleep 1; fi; touch '${TMP}/asked-too'; echo '[{"number":12,"headRefOid":"'$(git -C '${API}' rev-parse sudden)'","baseRefName":"main","mergeCommit":{"oid":"${base}"}}]';;
  *) echo '[]';;
esac
`); chmodSync(env.GRIMOIRE_GH, 0o755)
children.push(spawn('sleep', ['300'], { cwd: join(W, 'served') }), spawn('sleep', ['300'], { cwd: '/', argv0: `serve --root ${join(W, 'named')}` }), spawn('sleep', ['300'], { cwd: '/', argv0: `box -v ${join(W, 'mounted')}:/app` }), spawn('tail', ['-f', 'work/opened/opened.txt'], { cwd: HUB, stdio: 'ignore' }))
await new Promise((r) => setTimeout(r, 500))

const seen = run()
for (const [name, text] of Object.entries(GOES)) ok(why(seen, name)?.go === true && why(seen, name).why === text, `${name} goes: ${text}${why(seen, name)?.go ? '' : ` (got ${why(seen, name)?.why})`}`)
for (const [name, text] of Object.entries(STAYS)) ok(why(seen, name)?.go === false && why(seen, name).why.includes(text), `${name} stays: ${text}${why(seen, name)?.why.includes(text) ? '' : ` (got ${why(seen, name)?.why})`}`)
ok(existsSync(join(W, 'landed')) && seen.size > 0, 'and nothing has gone yet')
eq(JSON.parse(spawnSync(process.execPath, [CLI, '--root', join(HUB, 'src'), '--json'], { env, encoding: 'utf8' }).stdout).items.map((i) => i.path), seen.items.map((i) => i.path), 'from a folder of the project, it sees the same')

console.log('processes that cannot be trusted')
const shims = { cut: 'printf "p1\\nn/\\n"; exit 1', partial: 'printf "p1\\nn/\\n"', none: 'exit 127', failed: `${spawnSync('sh', ['-c', 'command -v lsof'], { encoding: 'utf8' }).stdout.trim()} "$@"; exit 1` }
for (const [name, body] of Object.entries(shims)) {
  const bin = join(TMP, `bin-${name}`); put(bin, { lsof: `#!/bin/sh\n${body}\n` }); chmodSync(join(bin, 'lsof'), 0o755)
  const r = JSON.parse(spawnSync(process.execPath, [CLI, '--root', HUB, '--json', '--go'], { env: { ...env, PATH: `${bin}:${env.PATH}` }, encoding: 'utf8', cwd: HUB }).stdout)
  ok(why(r, 'landed')?.why.includes('cannot say whether a process uses it') && r.items.every((i) => !i.go) && existsSync(join(W, 'landed')), `a list of processes that is ${name === 'none' ? 'not there' : name} proves nothing`)
}

console.log('origin that cannot be trusted')
git(API, 'remote', 'set-url', 'origin', join(TMP, 'nowhere.git'))
{
  const r = run('--go')
  ok(why(r, 'landed')?.why.includes('origin cannot be read') && !r.items.some((i) => i.repo === API && i.go) && existsSync(join(W, 'landed')), 'when it cannot be read, nothing goes, and it says so')
}
git(API, 'remote', 'set-url', 'origin', ORIGIN)
tree('dropped', 'project/gone'); git(ORIGIN, 'update-ref', '-d', 'refs/heads/project/gone')
ok(git(API, 'rev-parse', '-q', '--verify', 'origin/project/gone') && run().items.find((i) => i.path.endsWith('/dropped')).go === false, 'a branch it no longer has holds nothing, though git here still remembers it')
git(API, 'worktree', 'remove', '--force', join(W, 'dropped'))

console.log('taking it away')
{
  const r = spawnSync(process.execPath, [CLI, '--root', HUB, '--go'], { env, encoding: 'utf8', cwd: join(W, 'in-project') })
  ok(r.stdout.includes('stays api · in-project: this command runs from it') && existsSync(join(W, 'in-project')), 'it never removes the folder it runs from')
}
const raced = tree('raced', 'main'); tree('slow', null); const late = tree('late', null); tree('sudden', null)
const tried = tree('tried', 'main'), first = amend(tried)
const did = run('--go')
eq([did.code, why(did, 'raced').go, existsSync(join(raced, 'reports/r.html'))], [1, false, true], 'what changed since the list was made is kept, and said')
ok(why(did, 'raced').why.includes('nothing else has: reports'), 'with its reason')
ok(why(did, 'late').go === false && existsSync(join(late, 'reports/r.html')), 'even when it came while GitHub was asked for the last time')
ok(why(did, 'sudden').why.includes('a process uses it') && existsSync(join(W, 'sudden')), 'and so is a worktree a process entered just then')
for (const name of Object.keys(GOES)) ok(!existsSync(join(W, name)), `${name} is gone`)
for (const name of Object.keys(STAYS)) if (!(name in talks) && name !== 'away' && name !== 'adrift') ok(existsSync(join(W, name)), `${name} is there`)
for (const [name, repo] of Object.entries(talks)) ok(existsSync(join(repo, '.claude/worktrees', name)), `${name} is there`)
const branches = git(API, 'branch', '--format=%(refname:short)').split('\n')
ok(!branches.includes('landed') && !branches.includes('squashed') && ['open', 'main', 'project/other', 'next', 'again', 'two'].every((b) => branches.includes(b)), 'a branch goes with its worktree, and no other does')
eq([readFileSync(join(API, '.env'), 'utf8'), readFileSync(join(API, 'a.txt'), 'utf8')], ['KEY=1\n', 'a\n'], 'the main checkout is as it was')
ok(!existsSync(tried) && git(API, 'for-each-ref', '--contains', first, 'refs/grimoire/tidied').includes(first), 'a commit only its history held is kept a while')
git(API, 'update-ref', 'refs/grimoire/tidied/2020-01-01/old', first); run('--go')
ok(!git(API, 'for-each-ref', 'refs/grimoire/tidied').includes('2020-01-01'), 'and not for ever')

{
  // a project of one worktree, on no branch: processes are read once for the list, once right before it goes
  const one = join(TMP, 'one'), at = join(TMP, 'one-tree'), bin = join(TMP, 'bin-busy')
  mkdirSync(one); git(TMP, 'init', '-q', '--bare', '-b', 'main', join(TMP, 'one.git')); git(one, 'init', '-q', '-b', 'main'); put(one, { a: 'a' }); git(one, 'add', '-A'); git(one, 'commit', '-qm', 'base'); git(one, 'remote', 'add', 'origin', join(TMP, 'one.git'))
  git(one, 'worktree', 'add', '-q', '--detach', at); put(at, { b: 'b' }); git(at, 'add', '-A'); git(at, 'commit', '-qm', 'work'); git(one, 'merge', '-q', '--no-ff', '-m', 'merge', git(at, 'rev-parse', 'HEAD')); git(one, 'push', '-q', 'origin', 'main')
  put(bin, { lsof: `#!/bin/sh\n[ -f '${TMP}/listed' ] && git -C '${at}' commit -q --allow-empty -m late\ntouch '${TMP}/listed'\n${shims.failed.replace('; exit 1', '')}\n` }); chmodSync(join(bin, 'lsof'), 0o755)
  const r = JSON.parse(spawnSync(process.execPath, [CLI, '--root', one, '--json', '--go'], { env: { ...env, PATH: `${bin}:${env.PATH}` }, encoding: 'utf8', cwd: one }).stdout)
  ok(r.items[0].why.includes('a commit was made in it just now') && git(at, 'log', '-1', '--format=%s') === 'late', `a commit made at the very last moment is not lost${r.items[0].go ? '' : ` (${r.items[0].why})`}`)
}

console.log('build folders of work that stays')
mkdirSync(join(W, 'open/.next/shut'), { recursive: true }); put(join(W, 'open'), { '.next/shut/f': 'x' }); chmodSync(join(W, 'open/.next/shut'), 0o555)
const built = run('--go', '--builds')
ok(!existsSync(join(W, 'open/target')) && !existsSync(join(W, 'open/node_modules')) && existsSync(join(W, 'open/open.txt')), 'they go, and the work stays')
ok(built.code === 1 && why(built, 'open').why.includes('.next did not go'), 'one that cannot go is said, and the rest is done')
chmodSync(join(W, 'open/.next/shut'), 0o755)
for (const f of ['hidden-report/target/load-test-report/index.html', 'inner-repo/node_modules/mine/i.js', 'state/.next/terraform.tfstate']) ok(existsSync(join(W, f)), `a build folder that holds something else is no build folder: ${f}`)

console.log('bad calls')
const bad = (...a) => { const r = spawnSync(process.execPath, [CLI, ...a], { env, encoding: 'utf8', cwd: HUB }); return r.status === 2 && r.stderr.startsWith('tidy: ') && !r.stderr.includes(' at ') }
put(TMP, { 'broken/grimoire.config.json': '{', 'odd/grimoire.config.json': JSON.stringify({ tidy: { builds: ['../src'] } }), 'dots/grimoire.config.json': JSON.stringify({ tidy: { builds: ['..'] } }) })
for (const a of [['--force'], ['--root', '/nonexistent'], ['--root', '--go'], ['--root', join(TMP, 'broken')], ['--root', join(TMP, 'odd')], ['--root', join(TMP, 'dots')]]) ok(bad(...a), `refused, in a line: ${a.join(' ').replace(TMP, '…')}`)

console.log('room on the machine')
const idle = { cores: 10, load: 3, diskFree: 200 }
for (const [over, verdict, text] of [[{}, 'free', ''], [{ load: 20 }, 'busy', '20 jobs for 10 cores'], [{ load: 280 }, 'full', '280 jobs'], [{ diskFree: 30 }, 'busy', '30 GB of disk left'], [{ diskFree: 10 }, 'full', '10 GB'], [{ turns: 2 }, 'busy', 'heavy turns are taken'], [{ turns: 1 }, 'free', '']]) {
  const r = judge({ ...idle, ...over })
  ok(r.verdict === verdict && r.why.join().includes(text), `${JSON.stringify(over)}: ${verdict}${text && `, ${text}`} (${r.verdict}: ${r.why})`)
}
ok(roomText({ ...judge({ ...idle, turns: 2 }), ...idle, held: ['api: npm test'] }).includes('heavy  api: npm test'), 'it says who holds a turn')
{
  const d = join(TMP, 'turns'); mkdirSync(d, { mode: 0o700 })
  put(d, { 'slot-0.lock': '99999999 x', 'slot-0.what': 'dead', 'slot-1.lock': `${process.pid} x`, 'slot-1.what': 'api: npm test' })
  eq(turnsTaken(d), ['api: npm test'], 'a turn whose holder died is free')
  const shut = join(TMP, 'shut'); mkdirSync(shut); chmodSync(shut, 0o777)
  const r = spawnSync(process.execPath, [new URL('./room.mjs', import.meta.url).pathname], { env: { ...env, GRIMOIRE_HEAVY_DIR: shut }, encoding: 'utf8' })
  ok(r.status === 0 && r.stdout.includes('cannot be read'), 'turns that cannot be read are said, and stop nothing')
}
eq([size(512), size(20480), size(3 * 1048576)], ['512 KB', '20 MB', '3.0 GB'], 'sizes a person reads')

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
