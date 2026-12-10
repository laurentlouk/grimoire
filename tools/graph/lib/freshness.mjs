// grimoire graph · keeping the index current across checkouts and concurrent writers.
//
//   baseOf(project)    the checkout this one's index is based on: the first of these branches that
//                      another checkout of the repository has checked out, with an index —
//                        1. baseBranch in grimoire.config.json (origin/dev → dev)
//                        2. the branch's upstream, when it names another branch
//                           (git worktree add -b feat ../feat origin/dev)
//                        3. origin/HEAD, the remote's default branch
//                        4. main, then master
//                      else the main checkout, whatever it holds. So a branch stacked on dev starts
//                      from dev's index, and one on top of main from main's.
//   seed(project)      a checkout with no index starts from a snapshot of its base's index
//                      (VACUUM INTO: consistent even while it is being written). Repo roots are
//                      stored project-relative, so the copy is valid as is; the next incremental
//                      index re-hashes and re-parses only what differs on this branch. A project
//                      that reads a repository from another checkout (loadProject's checkouts)
//                      starts from the hub's own index instead.
//   rebase(project)    run by every index run, under its lock, before indexing: when this checkout's
//                      HEAD moved since its last index (a pull, a rebase, a merge of the base), the
//                      index is re-based onto the base's when that leaves clearly fewer files to
//                      re-parse (files that differ between the base's indexed commit and HEAD, vs
//                      between this index's commit and HEAD). So once work is merged into main and
//                      main's index has it, a worktree that picks it up copies main's instead of
//                      parsing it again. Re-basing never changes what the index answers, only how
//                      much parsing it takes: the incremental index after it makes the result match
//                      the working tree either way. The base is recorded in meta('base').
//   withLock(dir, fn)  one indexer per index. A second caller does not wait: it marks the index
//                      pending and returns { busy: true }; the holder re-runs until nothing is
//                      pending, so no change is lost. The lock is created atomically (temp file +
//                      link); one whose pid is dead, or older than any index run can last, is taken
//                      over by one process at a time (a reap lock, re-checked before removal).
//                      SQLite's busy timeout (store.mjs) is the second line if two ever meet.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, linkSync, statSync, renameSync, realpathSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { openStore, tx, TABLES, SCHEMA_VERSION } from './store.mjs'
import { gitHead } from './project.mjs'
import { mainCheckout } from '../../../scripts/project-config.mjs'

// The main checkout of a linked worktree, or null (project-config.mjs: files only, no git process).
export { mainCheckout }

// Re-base only when it saves at least this many files to re-parse: a copy is not free either.
const REBASE_MIN = Number(process.env.GRIMOIRE_GRAPH_REBASE_MIN ?? 20)

const git = (dir, args) => {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}
const real = (p) => { try { return realpathSync(p) } catch { return path.resolve(p) } }

// Every checkout of the repository root belongs to: [{ path, branch }], branch null when detached.
function checkouts(root) {
  const out = git(root, ['worktree', 'list', '--porcelain'])
  if (!out) return []
  return out.split('\n\n').map((block) => ({
    path: (/^worktree (.+)$/m.exec(block) || [])[1],
    branch: (/^branch refs\/heads\/(.+)$/m.exec(block) || [])[1] || null,
  })).filter((c) => c.path)
}

// A branch name without its remote: origin/dev → dev. A name that is a local branch stays whole
// (release/1.2), so does one without a slash.
function localName(root, ref) {
  if (!ref) return null
  const name = ref.replace(/^refs\/(heads|remotes)\//, '')
  if (!name.includes('/') || git(root, ['rev-parse', '--verify', '-q', `refs/heads/${name}`])) return name
  return name.slice(name.indexOf('/') + 1)
}

// The branches this checkout's index may be based on, in order, never its own branch.
export function baseCandidates(project, branch) {
  const root = project.root
  const out = []
  const add = (b) => { if (b && b !== branch && !out.includes(b)) out.push(b) }
  add(localName(root, project.baseBranch))
  add(localName(root, git(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'])))
  add(localName(root, git(root, ['symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD'])))
  add('main'); add('master')
  return out
}

// The checkout this one's index is based on: { root, branch, dbPath }, or null (no other checkout
// has an index at the same place, or graph.dir lies outside the project and is shared already).
export function baseOf(project) {
  // a project reading a repository from another checkout (project.checkouts) keeps its index apart;
  // its base is still another checkout's index at the configured place
  const rel = path.relative(project.root, project.hubDbPath || project.dbPath)
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null
  const self = real(project.root)
  const branch = git(project.root, ['symbolic-ref', '-q', '--short', 'HEAD'])
  const others = checkouts(project.root).filter((c) => real(c.path) !== self && existsSync(path.join(c.path, rel)))
  for (const b of baseCandidates(project, branch)) {
    const c = others.find((x) => x.branch === b)
    if (c) return { root: c.path, branch: b, dbPath: path.join(c.path, rel) }
  }
  const main = mainCheckout(project.root)
  const m = main && others.find((x) => real(x.path) === real(main))
  return m ? { root: m.path, branch: m.branch, dbPath: path.join(m.path, rel) } : null
}

// The base checkout's index, to read the code as the base has it (the architecture change view:
// the check's findings on the branch's index and not on the base's). { root, branch, dbPath, pending }
// of the checkout baseOf names, when its index exists and was built by this grimoire version
// (pending: an index run of that checkout has a re-parse queued, withLock's marker); else { why,
// page, short }: why names the checkout's path (graph_changes, run locally), page does not (a
// rendered page may be shared), short is the reason in a few words. Read-only, as it is: it is that
// checkout's to refresh (its own runs and hook), never this one's; the caller checks that the head
// it recorded is the commit it compares against (arch-change.mjs archImpact).
export async function baseIndex(project) {
  const base = baseOf(project)
  const no = (short, why, page = why) => ({ why, page, short })
  if (!base) return no('no base index', 'no other checkout of the repository has an index to read the base from (a worktree of a branch reads its base checkout\'s)')
  if (!existsSync(base.dbPath)) return no('no base index', `the base checkout (${base.root}) has no index`, 'the base checkout has no index')
  let schema = null
  try { const db = await openStore(base.dbPath, { readOnly: true }); try { schema = metaOf(db, 'schema') } finally { db.close() } } catch (e) { return no('base index unreadable', `the base checkout's index cannot be read (${e.message})`, 'the base checkout\'s index cannot be read') }
  if (schema !== SCHEMA_VERSION) return no('base index from another grimoire version', `the base checkout's index (${base.root}) was built by another grimoire version: index it there first`, 'the base checkout\'s index was built by another grimoire version: index it there first')
  return { ...base, pending: existsSync(path.join(path.dirname(base.dbPath), 'index.pending')) }
}

export async function seed(project) {
  if (existsSync(project.dbPath)) return false
  // A repository read from another checkout (project.checkouts) starts from the hub's own index: the
  // other repositories' files are the same files, and the moved one's are re-hashed by the next index.
  // When the hub has no index, it falls back to baseOf(), as any checkout does.
  const own = project.checkouts && project.checkouts.length && project.hubDbPath && project.hubDbPath !== project.dbPath && existsSync(project.hubDbPath) ? project.hubDbPath : null
  const base = own ? null : baseOf(project)
  if (!own && !base) return false
  const src = own || base.dbPath
  mkdirSync(path.dirname(project.dbPath), { recursive: true })
  // Snapshot into a private file, then link it into place: a reader never opens a half-written
  // copy, and when two processes seed at once the second one simply finds it done.
  const tmp = `${project.dbPath}.seed.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  const db = await openStore(src, { readOnly: true })
  try { db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`) } finally { db.close() }
  try {
    try { linkSync(tmp, project.dbPath) } catch (e) {
      if (!NO_LINK.has(e.code)) throw e
      // No hard links: a rename is still atomic (never a half-copied file); losing a race to
      // another seeder at worst replaces one complete snapshot with another.
      if (existsSync(project.dbPath)) return false
      renameSync(tmp, project.dbPath)
    }
    return true
  } catch (e) { if (e.code === 'EEXIST') return false; throw e } finally { rmSync(tmp, { force: true }) }
}

// The indexes of moved checkouts (loadProject's checkouts: <graph dir>/checkouts/<key>/) are one per
// set of checkouts, so they pile up. call() marks the one it reads as used (its `used` file), and
// writing a new one removes those neither used nor indexed for CHECKOUT_MAX_AGE: every folder named
// as a key, other than the project's own, no indexer holds, and whose latest sign of life is older.
// That is the newest of the folder itself, its `used`, its graph.db and any .tmp a seed or an index is
// writing, so a set being seeded (a fresh folder, a .tmp, no graph.db yet) is never taken. Anything
// else in checkouts/ is left alone. → the names removed.
export const CHECKOUT_MAX_AGE = 14 * 86_400_000
// Marks the set's index as used, creating its folder, before the seed writes it: a prune that runs
// meanwhile sees it alive. call() marks it before seeding and again before reading.
export function markUsed(project) {
  if (!(project.checkouts && project.checkouts.length)) return
  const dir = path.dirname(project.dbPath)
  try { mkdirSync(dir, { recursive: true }); writeFileSync(path.join(dir, 'used'), '') } catch {}
}
// The set's folder, removed when it holds nothing but the `used` markUsed wrote: a set nothing seeded.
// Checked again just before removing, so a seeder that has started since (a .tmp, a lock) keeps it.
export function dropUnbuilt(project) {
  if (!(project.checkouts && project.checkouts.length)) return
  const dir = path.dirname(project.dbPath)
  const onlyUsed = () => { try { const f = readdirSync(dir); return f.length === 1 && f[0] === 'used' } catch { return false } }
  if (!onlyUsed()) return
  if (onlyUsed()) try { rmSync(dir, { recursive: true, force: true }) } catch {}
}
const mtime = (p) => { try { return statSync(p).mtimeMs } catch { return 0 } }
function lastAlive(d) {
  let files = []
  try { files = readdirSync(d).filter((f) => f.endsWith('.tmp')) } catch {}
  return Math.max(mtime(d), ...['used', 'graph.db', ...files].map((f) => mtime(path.join(d, f))))
}
export function pruneCheckouts(project, { now = Date.now(), maxAgeMs = CHECKOUT_MAX_AGE } = {}) {
  if (!(project.checkouts && project.checkouts.length)) return []
  const own = path.dirname(project.dbPath)
  const dir = path.dirname(own)
  const removed = []
  let names = []
  try { names = readdirSync(dir) } catch { return removed }
  for (const n of names) {
    const d = path.join(dir, n)
    if (d === own || !/^[0-9a-f]{12}$/.test(n)) continue
    if (now - lastAlive(d) < maxAgeMs || existsSync(path.join(d, 'index.lock'))) continue
    // checked again just before removing: an indexer or a reader may have started meanwhile
    if (existsSync(path.join(d, 'index.lock')) || now - lastAlive(d) < maxAgeMs) continue
    try { rmSync(d, { recursive: true, force: true }); removed.push(n) } catch {}
  }
  return removed
}

// Files that differ between two commits of a repo; Infinity when it cannot tell (no commit, one
// git no longer has).
function differing(repo, from, to) {
  if (!from || !to) return Infinity
  if (from === to) return 0
  const out = git(repo.abs, ['diff', '--name-only', '--no-renames', from, to])
  return out === null ? Infinity : out ? out.split('\n').length : 0
}

const rowsOf = (db) => new Map(db.prepare('SELECT name, head FROM repos').all().map((r) => [r.name, r.head]))
const metaOf = (db, key) => { try { return db.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value ?? null } catch { return null } }

// Re-base the index onto its base's when that saves parsing. Call it holding the index's lock.
// Returns { rebased, base } or null when there is nothing to compare against.
export async function rebase(project, { log = () => {}, min = REBASE_MIN } = {}) {
  if (!existsSync(project.dbPath)) return null
  const heads = new Map(project.repos.map((r) => [r.name, gitHead(r)]))
  const db = await openStore(project.dbPath)
  try {
    const mine = rowsOf(db)
    let keep = 0
    for (const repo of project.repos) keep += differing(repo, mine.get(repo.name), heads.get(repo.name))
    const recorded = metaOf(db, 'base')
    // HEAD has not moved since the last index and the base is known: nothing to weigh.
    if (keep === 0 && recorded) return null
    const base = baseOf(project)
    if (!base) return null
    let theirs
    const src = await openStore(base.dbPath, { readOnly: true })
    try { theirs = metaOf(src, 'schema') === SCHEMA_VERSION ? rowsOf(src) : null } finally { src.close() }
    if (!theirs) return null
    let move = 0
    for (const repo of project.repos) move += theirs.has(repo.name) ? differing(repo, theirs.get(repo.name), heads.get(repo.name)) : Infinity
    const rebased = move + min < keep
    if (rebased) {
      // Copied in one transaction over the same file: WAL-safe, and a reader sees the old index or
      // the new one, never a mix.
      db.exec(`ATTACH DATABASE '${base.dbPath.replace(/'/g, "''")}' AS base`)
      try {
        tx(db, () => { for (const t of TABLES) { db.exec(`DELETE FROM main.${t}`); db.exec(`INSERT INTO main.${t} SELECT * FROM base.${t}`) } })
      } finally { db.exec('DETACH DATABASE base') }
      log(`re-based on ${base.branch || 'the main checkout'} (${base.root}): ${move} file(s) to re-parse instead of ${keep === Infinity ? 'all' : keep}`)
    }
    const prev = (() => { try { return JSON.parse(recorded) } catch { return null } })()
    const info = { branch: base.branch, checkout: base.root, rebasedAt: rebased ? new Date().toISOString() : prev?.rebasedAt ?? null }
    db.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES('base', ?)").run(JSON.stringify(info))
    return { rebased, base: info }
  } finally { db.close() }
}

const alive = (pid) => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }
// No index run outlives run.mjs's 20 min timeout: an older lock is stale even when its pid was
// reused by an unrelated live process.
const STALE_MS = 25 * 60_000

// Create `lock` holding our pid in ONE step: write a private temp file, then hard-link it into
// place (link fails with EEXIST if the lock exists), so the lock is never visible empty. On a
// filesystem without hard links, an exclusive create is the fallback (a lock seen empty there is
// treated as live until it is old, see stale()).
const NO_LINK = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'ENOSYS', 'EMLINK'])
function tryCreate(lock) {
  const tmp = `${lock}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  writeFileSync(tmp, String(process.pid))
  try { linkSync(tmp, lock); return true } catch (e) {
    if (e.code === 'EEXIST') return false
    if (!NO_LINK.has(e.code)) throw e
    try { writeFileSync(lock, String(process.pid), { flag: 'wx' }); return true } catch (e2) { if (e2.code === 'EEXIST') return false; throw e2 }
  } finally { rmSync(tmp, { force: true }) }
}

// Is the existing lock stale? null when it vanished meanwhile (the holder just finished).
function stale(lock) {
  let pid, age
  try { pid = Number(readFileSync(lock, 'utf8')); age = Date.now() - statSync(lock).mtimeMs } catch (e) { if (e.code === 'ENOENT') return null; throw e }
  if (age > STALE_MS) return true
  if (!(pid > 0)) return age > 10_000 // unreadable pid: being written right now, unless it stays that way
  return !alive(pid)
}

// Is the index in dir locked by a live indexer? A lock whose holder died, or one too old, is not.
export function lockHeld(dir) {
  try { return stale(path.join(dir, 'index.lock')) === false } catch { return false }
}

// Temp files a crashed process left behind (they are uniquely named, so only litter).
function sweep(dir) {
  try { for (const f of readdirSync(dir)) if (/\.tmp$/.test(f) && Date.now() - statSync(path.join(dir, f)).mtimeMs > 3_600_000) rmSync(path.join(dir, f), { force: true }) } catch {}
}

export async function withLock(dir, fn) {
  mkdirSync(dir, { recursive: true })
  const lock = path.join(dir, 'index.lock')
  const pending = path.join(dir, 'index.pending')
  const reap = path.join(dir, 'index.reap')
  sweep(dir)
  let got = false
  for (let attempt = 0; attempt < 5 && !got; attempt++) {
    if (tryCreate(lock)) { got = true; break }
    const s = stale(lock)
    if (s === null) continue // released between our create and our read: try again
    if (!s) break // held by a live indexer
    // A dead holder. Taking over is itself exclusive: only the holder of the short-lived reap
    // lock may remove it, after checking again that it is still the stale one, so a contender
    // can never delete a lock someone else has just created.
    if (!tryCreate(reap)) {
      if (stale(reap) !== false) rmSync(reap, { force: true }) // a reaper that died mid-reap
      continue
    }
    try { if (stale(lock) === true) rmSync(lock, { force: true }) } finally { rmSync(reap, { force: true }) }
  }
  if (!got) { writeFileSync(pending, String(Date.now())); return { busy: true } }
  try {
    let result
    do {
      rmSync(pending, { force: true })
      result = await fn()
    } while (existsSync(pending))
    return result
  } finally {
    rmSync(lock, { force: true })
  }
}
