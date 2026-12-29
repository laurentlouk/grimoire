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
//  A worktree goes when all of this holds, each read here and now, never remembered:
//    • its work landed: its head is in a branch on origin that work lands in, or its pull request was
//      merged at that very head (a squash leaves no other trace);
//    • nothing in it is uncommitted;
//    • no process runs in it;
//    • it holds no file git ignores that exists nowhere else: a report, a recording, a local .env that
//      differs from the main checkout's.
//  Its branch goes with it. `git worktree remove` runs without --force, so git has the last word.
//
//  It never touches a main checkout, a locked worktree, the one it runs from, or a conversation's own
//  worktree under .claude/worktrees: the app takes that one away when the conversation is archived.
//
//  With --builds, a worktree that stays gives up its build folders, when no process runs in it. A build
//  folder is one git ignores, of a kind a command makes again, with nothing else put in it.
//
//  Exit 0 done · 1 something that should have gone did not · 2 a bad call.
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadConfig, mainCheckout } from './project-config.mjs'

const sh = (cmd, args, opts = {}) => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts }); return { ok: r.status === 0, out: (r.stdout || '').trimEnd(), err: (r.stderr || '').trim() } }
const git = (dir, ...args) => sh('git', ['-C', dir, ...args])
const real = (p) => { try { return realpathSync(p) } catch { return path.resolve(p) } }
const within = (p, dir) => p === dir || p.startsWith(`${dir}${path.sep}`)

// ─────────────────────────── build folders ───────────────────────────
// What a command makes again. `target` is a common word: only cargo's own counts, and only when
// nothing but cargo wrote in it. A test report kept under target/ once went with the build.
const CARGO = /^(debug|release|doc|package|tmp|nextest|criterion|llvm-cov-target|CACHEDIR\.TAG|\.rustc_info\.json|\.rustdoc_fingerprint\.json|\.future-incompat-report\.json|\.cargo-lock|[a-z0-9_]+-[a-z0-9_]+-[a-z0-9_-]+)$/
const BUILDS = {
  target: (dir) => existsSync(path.join(dir, 'CACHEDIR.TAG')) && readdirSync(dir).every((f) => CARGO.test(f)),
  node_modules: () => true, '.next': () => true, '.nuxt': () => true, '.turbo': () => true, '.gradle': () => true, '.terragrunt-cache': () => true,
  '.terraform': () => true, __pycache__: () => true, '.pytest_cache': () => true, '.venv': (dir) => existsSync(path.join(dir, 'pyvenv.cfg')), DerivedData: () => true,
}
const isBuild = (dir) => { try { return lstatSync(dir).isDirectory() && Boolean(BUILDS[path.basename(dir)]?.(dir)) } catch { return false } }
const NOISE = /(^|\/)(\.DS_Store|Thumbs\.db|[^/]*\.log|[^/]*\.pyc)$/

/** What git ignores in a worktree: { builds: [dir], only: [file] }, `only` being what exists nowhere else. */
function ignored(tree, main) {
  const r = git(tree, 'status', '--porcelain', '--ignored=matching', '--untracked-files=normal', '-z')
  if (!r.ok) return null
  const builds = [], only = []
  for (const row of r.out.split('\0').filter((x) => x.startsWith('!! '))) {
    const rel = row.slice(3).replace(/\/$/, ''), full = path.join(tree, rel)
    if (isBuild(full)) { builds.push(full); continue }
    if (NOISE.test(rel) || sameAs(full, path.join(main, rel))) continue
    only.push(rel)
  }
  return { builds, only }
}
/** Is this file, link or folder the same as the main checkout's? */
function sameAs(a, b) {
  try {
    const x = lstatSync(a)
    if (x.isSymbolicLink()) return true // a link holds nothing
    const y = lstatSync(b)
    if (x.isFile() && y.isFile()) return x.size === y.size && readFileSync(a).equals(readFileSync(b))
    return x.isDirectory() && y.isDirectory() && sh('diff', ['-rq', a, b]).ok
  } catch { return false }
}

// ─────────────────────────── who is using it ───────────────────────────
/** The folders processes run in, or null when this machine cannot say: then nothing is called unused. */
export function busyFolders() {
  if (existsSync('/proc/self/cwd')) {
    return readdirSync('/proc').filter((p) => /^\d+$/.test(p)).map((p) => { try { return readlinkSync(`/proc/${p}/cwd`) } catch { return null } }).filter(Boolean)
  }
  const r = sh('lsof', ['-w', '-a', '-d', 'cwd', '-F', 'n'])
  const dirs = r.out.split('\n').filter((l) => l.startsWith('n/')).map((l) => l.slice(1))
  return dirs.length ? dirs : null
}
/** Command lines that name a folder: a server started from elsewhere on a file in it. This one's own are left out. */
const commandLines = () => sh('ps', ['-axo', 'pid=,command=']).out.split('\n').map((l) => /^\s*(\d+) (.*)$/.exec(l)).filter((m) => m && Number(m[1]) !== process.pid && Number(m[1]) !== process.ppid).map((m) => m[2])

// ─────────────────────────── the verdict ───────────────────────────
/** The linked worktrees of a repository: [{ path, head, branch, locked, gone }]. */
export function worktrees(repo) {
  return git(repo, 'worktree', 'list', '--porcelain').out.split('\n\n').slice(1).map((block) => {
    const get = (k) => new RegExp(`^${k}(?: (.*))?$`, 'm').exec(block)
    return { path: get('worktree')?.[1] ?? '', head: get('HEAD')?.[1] ?? '', branch: get('branch')?.[1]?.replace('refs/heads/', '') ?? null, locked: get('locked') !== null, gone: get('prunable') !== null }
  }).filter((w) => w.path)
}

/** The branches on origin that work lands in: the base, and each project's own. */
function landings(repo, config) {
  const base = String(config.baseBranch || 'origin/main').replace(/^origin\//, '')
  const prefixes = ['project/', 'conduct/', ...(Array.isArray(config.repos) ? config.repos : []).map((r) => r?.runBranchPrefix).filter((x) => typeof x === 'string' && x)]
  return git(repo, 'for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin').out.split('\n').filter((r) => r === `origin/${base}` || prefixes.some((p) => r.startsWith(`origin/${p}`)))
}

/** Where this head landed, or null. A head the base already held is a worktree with no work yet: it says so. */
function landed(repo, w, into) {
  const at = into.find((ref) => git(repo, 'merge-base', '--is-ancestor', w.head, ref).ok)
  if (at) return at
  if (!w.branch) return null
  const r = sh(process.env.GRIMOIRE_GH || 'gh', ['pr', 'list', '--head', w.branch, '--state', 'merged', '--limit', '20', '--json', 'number,headRefOid'], { cwd: repo, timeout: 30000 })
  try { const pr = JSON.parse(r.out).find((p) => p.headRefOid === w.head); return pr ? `pull request #${pr.number}` : null } catch { return null }
}
const FRESH = 60 * 60 * 1000 // a worktree made this lately, with no commit of its own, is about to be used
function untouched(repo, w) {
  const made = (() => { try { return lstatSync(path.join(w.path, '.git')).mtimeMs } catch { return 0 } })()
  const log = git(w.path, 'reflog', 'show', '--format=%H', 'HEAD').out.split('\n').filter(Boolean)
  return Date.now() - made < FRESH && new Set(log).size <= 1
}

/** Every linked worktree of the project's repositories, each with what to do and why: [{ repo, path, branch, head, go, why, builds }]. */
export function survey(root, { here = process.cwd(), busy = busyFolders(), lines = commandLines() } = {}) {
  const { config, error } = loadConfig(root)
  if (error) throw new Error(error)
  const home = real(mainCheckout(path.resolve(root)) ?? path.resolve(root))
  const repos = [...new Set([home, ...(Array.isArray(config.repos) ? config.repos : []).map((r) => real(path.resolve(home, r?.path || '.')))])].filter((d) => git(d, 'rev-parse', '--git-dir').ok && !lstatSync(path.join(d, '.git'), { throwIfNoEntry: false })?.isFile())
  const out = []
  for (const repo of repos) {
    git(repo, 'fetch', '-q', 'origin')
    const into = landings(repo, config)
    for (const w of worktrees(repo)) {
      const at = real(w.path), item = { repo, path: w.path, branch: w.branch, head: w.head, go: false, why: '', builds: [] }
      out.push(item)
      const keep = (why) => { item.why = why }
      if (w.gone) { item.go = true; item.why = 'its folder is gone already'; item.prune = true; continue }
      if (w.locked) { keep('it is locked'); continue }
      if (within(real(here), at)) { keep('this command runs from it'); continue }
      if (repo === home && path.dirname(at) === path.join(home, '.claude', 'worktrees')) { keep('a conversation\'s own: archive the conversation, and the app removes it'); continue }
      const inUse = busy === null ? 'this machine cannot say whether a process uses it' : busy.some((d) => within(real(d), at)) || lines.some((l) => l.includes(`${w.path}/`) || l.includes(`${at}/`)) ? 'a process runs in it' : null
      const changes = git(w.path, 'status', '--porcelain')
      const held = ignored(w.path, repo)
      if (!changes.ok || !held) { keep('git cannot read it'); continue }
      if (inUse) { keep(inUse); continue }
      item.builds = held.builds
      if (changes.out) { keep(`${changes.out.split('\n').length} change(s) not committed`); continue }
      const where = landed(repo, w, into)
      if (!where) {
        const own = git(w.path, 'log', '--oneline', 'HEAD', '--not', '--remotes=origin').out.split('\n').filter(Boolean).length
        keep(own ? `${own} commit(s) on no remote` : 'its work has not landed'); continue
      }
      if (untouched(repo, w)) { keep('just made, with no work in it yet'); continue }
      if (held.only.length) { keep(`it holds what git ignores and nothing else has: ${held.only.slice(0, 3).join(', ')}${held.only.length > 3 ? ` and ${held.only.length - 3} more` : ''}`); continue }
      item.go = true
      item.why = `landed in ${where}`
    }
  }
  return out
}

// ─────────────────────────── the taking away ───────────────────────────
const kb = (dir) => { const r = sh('du', ['-sk', dir]); return Number(/^\d+/.exec(r.out)?.[0] ?? 0) }
export const size = (k) => (k >= 1048576 ? `${(k / 1048576).toFixed(1)} GB` : k >= 1024 ? `${Math.round(k / 1024)} MB` : `${k} KB`)

/** Takes one worktree away, and its branch when it still is where it was read. → null, or why it stayed. */
function remove(item) {
  const r = item.prune ? git(item.repo, 'worktree', 'prune') : git(item.repo, 'worktree', 'remove', item.path) // never --force
  if (!r.ok) return r.err.split('\n')[0] || 'git refused'
  if (item.branch && !item.prune) git(item.repo, 'update-ref', '-d', `refs/heads/${item.branch}`, item.head)
  return null
}

export function tidy(root, { go = false, builds = false, ...opts } = {}) {
  const items = survey(root, opts)
  let freed = 0, failed = 0
  for (const i of items) {
    if (i.go) {
      i.kb = i.prune ? 0 : kb(i.path)
      const why = go ? remove(i) : null
      if (why) { i.go = false; i.why = `it should have gone, and git says: ${why}`; failed++; i.failed = true } else freed += i.kb
    } else if (builds && i.builds.length) {
      i.kb = i.builds.reduce((n, d) => n + kb(d), 0)
      if (go) for (const d of i.builds) rmSync(d, { recursive: true, force: true })
      freed += i.kb
      i.emptied = true
    }
  }
  return { items, freed, failed }
}

export function report({ items, freed, failed }, { go = false } = {}) {
  const name = (i) => `${path.basename(i.repo)} · ${i.branch ?? i.head.slice(0, 7)}`
  const out = []
  for (const i of items.filter((x) => x.go)) out.push(`${go ? 'gone ' : 'goes '} ${name(i)} (${size(i.kb)}): ${i.why}\n       ${i.path}`)
  for (const i of items.filter((x) => x.emptied)) out.push(`${go ? 'freed' : 'frees'} ${name(i)} (${size(i.kb)}): its build folders, ${i.builds.map((d) => path.relative(i.path, d)).join(', ')}`)
  for (const i of items.filter((x) => !x.go)) out.push(`stays ${name(i)}: ${i.why}\n       ${i.path}`)
  out.push(items.length ? `${go ? 'freed' : 'would free'} ${size(freed)}${failed ? `, and ${failed} did not go` : ''}${go ? '' : '. Add --go to do it'}` : 'no worktree beside the main checkouts')
  return out.join('\n')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const argv = process.argv.slice(2), at = argv.indexOf('--root')
  const root = at < 0 ? process.cwd() : argv.splice(at, 2)[1]
  const known = ['--go', '--builds', '--json'], odd = argv.find((a) => !known.includes(a))
  if (odd || !root) { process.stderr.write(`tidy: ${odd ? `${odd}: no such flag` : '--root needs a folder'}\n`); process.exit(2) }
  const o = { go: argv.includes('--go'), builds: argv.includes('--builds') }
  const done = tidy(root, o)
  process.stdout.write(`${argv.includes('--json') ? JSON.stringify(done, null, 2) : report(done, o)}\n`)
  process.exitCode = done.failed ? 1 : 0
}
