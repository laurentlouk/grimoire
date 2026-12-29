#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  tidy — take away what finished work left behind, and nothing else
// ════════════════════════════════════════════════════════════════════════════
//
//  node scripts/tidy.mjs [--root <project>] [--json]     what could go, and why the rest stays
//  node scripts/tidy.mjs --go                            take it away
//  node scripts/tidy.mjs [--go] --builds                 the build folders of unfinished work too
//
//  Many conversations at once leave many worktrees, each with its build. A disk fills in a night.
//
//  One rule: what cannot be proved, stays. A worktree goes when each of these is read, and read again
//  right before it goes:
//    • its work landed. Origin is asked now, not remembered: a commit made here, merged into the base or a
//      project's branch; or its pull request, merged at this very head, whose merge origin still holds;
//    • git sees everything in it, and nothing is uncommitted, half merged or half rebased;
//    • no process runs in it, holds one of its files open, or names it on its command line;
//    • git ignores no file in it that exists nowhere else: a report, a log, a local .env of its own.
//  Its branch goes with it. A commit that only its history still held (an amended one, a detached one)
//  is kept for 30 days under refs/grimoire/tidied, as git's own history would have.
//
//  It never touches a main checkout, a locked worktree, the one it runs from, the base or a project's
//  branch, a worktree with submodules, one whose folder is missing (it may only have moved), or a
//  conversation's own under .claude/worktrees: the app removes that one when it is archived.
//  `git worktree remove` runs without --force.
//
//  With --builds, a worktree that stays gives up its build folders, when no process uses it. A project
//  names its own in grimoire.config.json: "tidy": { "builds": ["dist"] }.
//
//  Exit 0 done · 1 something that should have gone did not · 2 a bad call.
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, rmSync, statfsSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadConfig } from './project-config.mjs'


const MINUTE = 60 * 1000
const sh = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, timeout: MINUTE, ...opts, env: { ...process.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', ...opts.env } })
  return { ok: r.status === 0, out: r.stdout || '', err: (r.stderr || r.error?.message || '').trim() }
}
// settings that let git miss an edit: a watcher that lies, a file compared by its size and date alone
const SEE_ALL = ['core.fsmonitor=false', 'core.untrackedCache=false', 'core.trustctime=true', 'core.checkStat=default'].flatMap((x) => ['-c', x])
const git = (dir, ...args) => { const r = sh('git', ['-C', dir, ...SEE_ALL, ...args]); return { ...r, out: r.out.replace(/\n$/, '') } }
const real = (p) => { try { return realpathSync(p) } catch { return path.resolve(p) } }
const within = (p, dir) => p === dir || p.startsWith(`${dir}${path.sep}`)
export class BadCall extends Error {}

// ─────────────────────────── the project ───────────────────────────
/** The main checkout a folder belongs to, by git's own word, or null. */
function mainOf(dir) {
  const r = git(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir')
  return r.ok && path.basename(r.out) === '.git' ? real(path.dirname(r.out)) : null
}
/** The project's repositories, each once: its own main checkout, and those its config names. */
export function repositories(root) {
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new BadCall(`${root} is not a folder`)
  const home = mainOf(root) ?? real(root)
  const { config, error } = loadConfig(home)
  if (error) throw new BadCall(error)
  const named = (Array.isArray(config.repos) ? config.repos : []).map((r) => path.resolve(home, r?.path || '.')).filter((d) => existsSync(d)).map(mainOf)
  const extra = config.tidy?.builds ?? []
  if (!Array.isArray(extra) || !extra.every((b) => typeof b === 'string' && /^[\w.-]+$/.test(b) && !/^\.+$/.test(b))) throw new BadCall('tidy.builds in grimoire.config.json: expected a list of folder names')
  return { config, builds: new Set(extra), shared: projectBranches(home, config), repos: [...new Set([mainOf(home), ...named].filter(Boolean))] }
}
/** The branches runs named for themselves, by the config or in a run's own file: exact names, never a prefix, which ordinary branches share. */
function projectBranches(home, config) {
  const out = new Set((Array.isArray(config.repos) ? config.repos : []).map((r) => r?.runBranch).filter((b) => typeof b === 'string' && b))
  const runs = path.resolve(home, config.telemetry?.dir || '.grimoire/runs')
  let names = []
  try { names = readdirSync(runs) } catch { /* no run yet */ }
  for (const n of names) try { for (const t of Object.values(JSON.parse(readFileSync(path.join(runs, n, 'conduct.json'), 'utf8')).targets)) if (t.branched) out.add(t.branch) } catch { /* another kind of run */ }
  return out
}

/** The linked worktrees of a repository: [{ path, head, branch, locked, missing }]. */
export function worktrees(repo) {
  const r = git(repo, 'worktree', 'list', '--porcelain', '-z') // -z: a path may hold a newline
  if (!r.ok) throw new BadCall(`${repo}: git cannot list its worktrees (${r.err.split('\n')[0]})`)
  return r.out.split('\0\0').slice(1).map((block) => {
    const rows = block.split('\0'), get = (k) => rows.find((l) => l === k || l.startsWith(`${k} `))
    return { path: get('worktree')?.slice(9), head: get('HEAD')?.slice(5) ?? '', branch: get('branch')?.slice(18) ?? null, locked: Boolean(get('locked')), missing: Boolean(get('prunable')) }
  }).filter((w) => w.path)
}

// ─────────────────────────── did its work land ───────────────────────────
/** A project's own branch: work lands in it, and it is nobody's to remove. */
const isShared = (branch, named) => /^(project|conduct)\//.test(branch) || named.has(branch)
/** What origin holds now: { base, tips: [[branch, sha]] }, or null when it cannot be asked. Its refs here may be old. */
function origin(repo, config, named) {
  const base = String(config.baseBranch || 'origin/main').replace(/^origin\//, '')
  if (!git(repo, 'fetch', '-q', 'origin').ok) return null
  const r = git(repo, 'ls-remote', '--heads', 'origin')
  if (!r.ok) return null
  const tips = r.out.split('\n').filter(Boolean).map((l) => { const [sha, ref] = l.split('\t'); return [ref.replace('refs/heads/', ''), sha] }).filter(([b]) => b === base || isShared(b, named)).sort(([a], [b]) => Number(b === base) - Number(a === base)) // the base first
  return { base, tips }
}
/** Was this head merged into that tip as work of its own? A head on the tip's own line is where a branch starts, not work that landed. */
function mergedInto(repo, head, tip) {
  if (!git(repo, 'merge-base', '--is-ancestor', head, tip).ok) return false
  const own = git(repo, 'rev-list', '--first-parent', tip)
  return own.ok && !own.out.split('\n').includes(head)
}
/** Was a commit made here? A branch started on another one's work lands with it, before its own first commit. */
const workedOn = (w) => git(w.path, 'reflog', 'show', '--format=%gs', w.branch ? `refs/heads/${w.branch}` : 'HEAD').out.split('\n').some((l) => /^(commit|cherry-pick|revert|am)\b/.test(l))

/** { at: where it landed } or { why: not }. */
function landing(repo, w, there, named) {
  if (!there) return { why: 'origin cannot be read, so nobody can say whether its work landed' }
  if (w.branch === there.base) return { why: `it is on ${there.base}` }
  // a project's branch is done only once the base has it
  const into = w.branch && isShared(w.branch, named) ? there.tips.filter(([b]) => b === there.base) : there.tips
  const at = into.find(([, tip]) => mergedInto(repo, w.head, tip))
  if (at && workedOn(w)) return { at: `origin/${at[0]}` }
  if (w.branch) {
    const r = sh(process.env.GRIMOIRE_GH || 'gh', ['pr', 'list', '--head', w.branch, '--state', 'merged', '--limit', '20', '--json', 'number,headRefOid,baseRefName,mergeCommit'], { cwd: repo, timeout: MINUTE / 2 })
    let prs
    try { prs = r.ok ? JSON.parse(r.out) : null } catch { prs = null }
    if (!prs) return { why: 'its branch is not on the base, and GitHub could not be asked about its pull request' }
    // merged once is not enough: origin must still hold what the merge made, in the branch it went into or, once that one is gone, past it
    const pr = prs.find((p) => p.headRefOid === w.head && p.mergeCommit?.oid && into.some(([, tip]) => git(repo, 'merge-base', '--is-ancestor', p.mergeCommit.oid, tip).ok))
    if (pr) return { at: `pull request #${pr.number}` }
  }
  const alone = git(repo, 'log', '--oneline', w.head, '--not', '--remotes=origin').out.split('\n').filter(Boolean).length
  if (alone) return { why: `${alone} commit(s) on no remote` }
  return { why: into.some(([, tip]) => git(repo, 'merge-base', '--is-ancestor', w.head, tip).ok) ? 'no work of its own in it yet' : 'its work has not landed' }
}

// ─────────────────────────── what is in it ───────────────────────────
const TRIPLE = /^[a-z0-9_]+(-[a-z0-9_.]+){1,4}$/
const CARGO = new Set(['debug', 'release', 'doc', 'package', 'tmp', 'nextest', 'llvm-cov-target', 'CACHEDIR.TAG', '.rustc_info.json', '.rustdoc_fingerprint.json', '.future-incompat-report.json', '.cargo-lock'])
/** `target` is a common word: only cargo's own counts, with nothing but cargo's in it. A report kept there once nearly went with the build. */
const isCargo = (dir) => existsSync(path.join(dir, 'CACHEDIR.TAG')) && readdirSync(dir).every((f) => CARGO.has(f) || (TRIPLE.test(f) && ['debug', 'release'].some((p) => existsSync(path.join(dir, f, p)))))
const always = () => true
const BUILDS = { target: isCargo, node_modules: always, '.next': always, '.nuxt': always, '.turbo': always, '.gradle': always, __pycache__: always, '.pytest_cache': always, DerivedData: always, '.venv': (dir) => existsSync(path.join(dir, 'pyvenv.cfg')) }
/** A folder one command makes again, with no repository and no state file put in it. */
const isBuild = (dir, extra) => {
  const name = path.basename(dir)
  try { if (!lstatSync(dir).isDirectory() || !(extra.has(name) || (Object.hasOwn(BUILDS, name) && BUILDS[name](dir)))) return false } catch { return false }
  // Xcode checks out its packages under DerivedData, each a repository it makes again
  const r = sh('find', [dir, ...(name === 'DerivedData' ? ['-name', 'SourcePackages', '-prune', '-o'] : []), '(', '-name', '.git', '-o', '-name', '*.tfstate*', ')', '-print', '-quit'])
  return r.ok && r.out === ''
}
const NOISE = /(^|\/)(\.DS_Store|Thumbs\.db|\.eslintcache|(npm|yarn|pnpm|lerna)-(debug|error)\.log|[^/]*\.pyc|[^/]*\.tsbuildinfo)$/
/** Is this file, link or folder the same as the main checkout's? A link holds nothing of its own. */
function sameAs(a, b) {
  try {
    const x = lstatSync(a)
    if (x.isSymbolicLink()) return true
    const y = lstatSync(b)
    if (x.isFile() && y.isFile()) return x.size === y.size && readFileSync(a).equals(readFileSync(b))
    return x.isDirectory() && y.isDirectory() && sh('diff', ['-rq', a, b]).ok
  } catch { return false }
}
const UNDERWAY = { 'rebase-merge': 'a rebase', 'rebase-apply': 'a rebase', MERGE_HEAD: 'a merge', CHERRY_PICK_HEAD: 'a cherry-pick', REVERT_HEAD: 'a revert', BISECT_LOG: 'a bisect' }

/** { why } when something in it is not safe elsewhere, else { builds }. Every setting that could hide a file from git is overridden, or read. */
function contents(tree, main, extra) {
  const dir = git(tree, 'rev-parse', '--path-format=absolute', '--git-dir')
  const status = git(tree, 'status', '--porcelain', '-z', '--untracked-files=all', '--ignored=matching', '--ignore-submodules=none')
  const files = git(tree, 'ls-files', '-v', '-s', '-z')
  if (!dir.ok || !status.ok || !files.ok) return { why: 'git cannot read it' }
  const half = Object.keys(UNDERWAY).find((f) => existsSync(path.join(dir.out, f)))
  if (half) return { why: `${UNDERWAY[half]} is under way in it` }
  const tracked = files.out.split('\0').filter(Boolean)
  if (tracked.some((l) => / 160000 /.test(l.slice(0, 12)))) return { why: 'it has submodules: look at them, then remove it by hand' }
  if (tracked.some((l) => /^[a-zS] /.test(l))) return { why: 'git was told to ignore changes to some of its files, so it cannot say what changed' }
  const rows = status.out.split('\0').filter(Boolean), changed = rows.filter((r) => !r.startsWith('!! '))
  if (changed.length) return { why: `${changed.length} change(s) not committed` }
  const builds = [], only = []
  for (const row of rows) {
    const rel = row.slice(3).replace(/\/$/, ''), full = path.join(tree, rel)
    if (isBuild(full, extra)) builds.push(full)
    else if (!NOISE.test(rel) && !sameAs(full, path.join(main, rel))) only.push(rel)
  }
  return only.length ? { why: `it holds what git ignores and nothing else has: ${only.slice(0, 3).join(', ')}${only.length > 3 ? ` and ${only.length - 3} more` : ''}`, builds } : { builds }
}

// ─────────────────────────── who is using it ───────────────────────────
// in the C locale, both write an accent as an escape, and no path would match
const UTF8 = { env: { LC_ALL: process.platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8' } }
const same = (p) => p.normalize('NFC') // a disk may keep an accent as two characters
let seen = { at: 0, files: null, lines: null }
/**
 * The files and folders processes hold, and their command lines, read less than 5 seconds ago. Each is
 * null when this machine cannot say: the command failed, was cut, or does not even show this process.
 */
export function processes() {
  if (Date.now() - seen.at < 5000) return seen
  const ps = sh('ps', ['-axww', '-o', 'pid=,command='], UTF8), held = sh('lsof', ['-w', '-n', '-P', '-F', 'pn'], UTF8)
  const lines = ps.ok ? ps.out.split('\n').map((l) => /^\s*(\d+) (.*)$/.exec(l)).filter(Boolean).map((m) => [Number(m[1]), same(m[2])]) : []
  // this process and the shell it runs in; git's own watcher, which uses every folder it was asked about
  const aside = new Set([process.pid, process.ppid, ...lines.filter(([, c]) => /\bgit(-| )?fsmonitor--daemon\b|\bfsmonitor--daemon run\b/.test(c)).map(([pid]) => pid)])
  let pid = 0, me = false
  const files = []
  for (const l of held.ok ? held.out.split('\n') : []) {
    if (l[0] === 'p') pid = Number(l.slice(1))
    else if (l.startsWith('n/')) { if (pid === process.pid) me = true; if (!aside.has(pid)) files.push(same(l.slice(1))) }
  }
  seen = { at: Date.now(), files: me ? files : null, lines: lines.some(([p]) => p === process.pid) ? lines.filter(([p]) => !aside.has(p)).map(([, c]) => c) : null }
  return seen
}
const names = (command, dir) => { for (let i = command.indexOf(dir); i >= 0; i = command.indexOf(dir, i + 1)) if (!/[\p{L}\p{N}_.-]/u.test(command[i + dir.length] ?? '')) return true; return false }
function usedBy(at, given, { now = false } = {}) {
  if (now) seen.at = 0
  const { files, lines } = processes()
  if (!files || !lines) return 'this machine cannot say whether a process uses it'
  const [a, b] = [same(at), same(given)]
  return files.some((f) => within(f, a)) || lines.some((l) => names(l, a) || names(l, b)) ? 'a process uses it' : null
}

// ─────────────────────────── the verdict ───────────────────────────
/**
 * What to do with one worktree, read now: { go, why, builds }. `last`: it is about to go, so what can
 * change in a second is read after what takes many, the processes at the very end.
 */
function verdict(repo, w, { there, shared, extra, here }, { last = false } = {}) {
  const at = real(w.path), stays = (why, builds = []) => ({ go: false, why, builds })
  if (w.missing || !existsSync(w.path)) {
    const loose = !w.branch && git(repo, 'for-each-ref', '--count=1', '--contains', w.head).out === ''
    return stays(`its folder is not there. If it moved, run \`git worktree repair\` with the path where it is now${loose ? `. Its commit ${w.head.slice(0, 7)} is on no branch: give it one before any prune` : '. If you deleted it, `git worktree prune` forgets it, with every other missing one'}`)
  }
  if (w.locked) return stays('it is locked')
  if (within(real(here), at)) return stays('this command runs from it')
  if (path.dirname(at) === path.join(repo, '.claude', 'worktrees')) return stays('a conversation\'s own: archive the conversation, and the app removes it')
  const early = last ? null : usedBy(at, w.path)
  if (early) return stays(early)
  const first = last ? landing(repo, w, there, shared) : null
  if (first?.why) return stays(first.why)
  const held = contents(w.path, repo, extra)
  if (held.why) return stays(held.why, held.builds)
  const land = first ?? landing(repo, w, there, shared)
  if (!land.at) return stays(land.why, held.builds)
  const late = last ? usedBy(at, w.path, { now: true }) : null
  return late ? stays(late) : { go: true, why: `landed in ${land.at}`, builds: held.builds }
}

/** Every linked worktree of the project's repositories: [{ repo, path, branch, head, go, why, builds }]. */
export function survey(root, { here = process.cwd() } = {}) {
  const { config, repos, builds: extra, shared } = repositories(root)
  return repos.flatMap((repo) => {
    const trees = worktrees(repo), known = { there: trees.length ? origin(repo, config, shared) : null, shared, extra, here }
    return trees.map((w) => ({ repo, ...w, known, ...verdict(repo, w, known) }))
  })
}

// ─────────────────────────── the taking away ───────────────────────────
const kb = (dir) => { const r = sh('du', ['-sk', dir]); return Number(/^\d+/.exec(r.out)?.[0] ?? 0) }
export const size = (k) => (k >= 1048576 ? `${(k / 1048576).toFixed(1)} GB` : k >= 1024 ? `${Math.round(k / 1024)} MB` : `${k} KB`)
const KEPT = 'refs/grimoire/tidied', KEEP_DAYS = 30

/** Commits only this worktree's history or its branch's still held get a ref of their own, so git keeps them a while. */
function keepHistory(item) {
  const past = [...new Set([...git(item.path, 'reflog', 'show', '--format=%H', 'HEAD').out.split('\n'), ...(item.branch ? git(item.repo, 'reflog', 'show', '--format=%H', `refs/heads/${item.branch}`).out.split('\n') : [])])].filter((x) => /^[0-9a-f]{40,}$/.test(x))
  if (!past.length) return true
  const day = new Date().toISOString().slice(0, 10)
  const loose = git(item.repo, 'rev-list', ...past, '--not', ...(item.branch ? [`--exclude=refs/heads/${item.branch}`] : []), '--all')
  const alone = new Set(loose.out.split('\n'))
  return loose.ok && past.filter((sha) => alone.has(sha)).every((sha) => git(item.repo, 'update-ref', `${KEPT}/${day}/${sha.slice(0, 16)}`, sha).ok)
}
function dropOldHistory(repo) {
  const limit = new Date(Date.now() - KEEP_DAYS * 24 * 60 * MINUTE).toISOString().slice(0, 10)
  for (const ref of git(repo, 'for-each-ref', '--format=%(refname)', KEPT).out.split('\n').filter(Boolean)) if (ref.split('/')[3] < limit) git(repo, 'update-ref', '-d', ref)
}

/** Takes one worktree away. → null, or why it stayed. */
function remove(item) {
  if (!existsSync(item.path)) return null // another run took it
  const again = () => worktrees(item.repo).find((w) => w.path === item.path && w.head === item.head && w.branch === item.branch)
  const now = again() // it may have changed since the list was made
  if (!now) return 'it changed meanwhile'
  if (!keepHistory(item)) return 'its history could not be kept'
  const v = verdict(item.repo, now, item.known, { last: true })
  if (!v.go) return v.why
  if (!again()) return 'a commit was made in it just now' // on no branch, nothing else would hold it
  const r = git(item.repo, 'worktree', 'remove', item.path) // never --force
  if (!r.ok && existsSync(item.path)) return r.err.split('\n')[0] || 'git refused'
  if (item.branch && !isShared(item.branch, item.known.shared)) git(item.repo, 'update-ref', '-d', `refs/heads/${item.branch}`, item.head)
  return null
}

export function tidy(root, { go = false, builds = false, here = process.cwd() } = {}) {
  const items = survey(root, { here })
  const free = () => { const s = statfsSync(root); return Math.round((s.bavail * s.bsize) / 1024) }
  const before = free()
  let size_ = 0, failed = 0
  for (const i of items) {
    if (i.go) {
      i.kb = kb(i.path)
      const why = go ? remove(i) : null
      if (why) { i.go = false; i.why = `it could have gone, and stays: ${why}`; i.failed = true; failed++ } else size_ += i.kb
    } else if (builds && i.builds.length) {
      i.kb = 0
      const gone = []
      for (const d of i.builds) {
        const k = kb(d)
        if (go && usedBy(real(i.path), i.path, { now: true })) { i.why += ', and a process uses it now'; break }
        try { if (go) rmSync(d, { recursive: true }); i.kb += k; gone.push(path.relative(i.path, d)) } catch (e) { i.why += `. ${path.relative(i.path, d)} did not go: ${e.code}`; failed++ }
      }
      if (gone.length) { i.emptied = gone; size_ += i.kb }
    }
  }
  if (go) for (const repo of new Set(items.map((i) => i.repo))) dropOldHistory(repo)
  for (const i of items) delete i.known
  return { items, size: size_, failed, free: { before, after: free() } }
}

export function report({ items, size: total, failed, free }, { go = false } = {}) {
  const name = (i) => `${path.basename(i.repo)} · ${i.branch ?? i.head.slice(0, 7)}`
  const out = []
  for (const i of items.filter((x) => x.go)) out.push(`${go ? 'gone ' : 'goes '} ${name(i)} (${size(i.kb)}): ${i.why}\n       ${i.path}`)
  for (const i of items.filter((x) => x.emptied)) out.push(`${go ? 'freed' : 'frees'} ${name(i)} (${size(i.kb)}): its build folders, ${i.emptied.join(', ')}`)
  for (const i of items.filter((x) => !x.go)) out.push(`stays ${name(i)}: ${i.why}\n       ${i.path}`)
  if (!items.length) return 'no worktree beside the main checkouts'
  out.push(`${size(total)} of files ${go ? 'gone' : 'would go'}${failed ? `, and ${failed} did not` : ''}. ${size(free.after)} free on the disk${go ? `, ${size(free.before)} before` : '. Add --go to do it'}`)
  return out.join('\n')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const argv = process.argv.slice(2), at = argv.indexOf('--root'), root = at < 0 ? process.cwd() : argv.splice(at, 2)[1]
    if (!root || root.startsWith('--')) throw new BadCall('--root needs a folder')
    const odd = argv.find((a) => !['--go', '--builds', '--json'].includes(a))
    if (odd) throw new BadCall(`${odd}: no such flag`)
    const o = { go: argv.includes('--go'), builds: argv.includes('--builds') }, done = tidy(root, o)
    process.stdout.write(`${argv.includes('--json') ? JSON.stringify(done, null, 2) : report(done, o)}\n`)
    process.exitCode = done.failed ? 1 : 0
  } catch (e) {
    if (!(e instanceof BadCall)) throw e
    process.stderr.write(`tidy: ${e.message}\n`)
    process.exitCode = 2
  }
}
