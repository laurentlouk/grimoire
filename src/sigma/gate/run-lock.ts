// ════════════════════════════════════════════════════════════════════════════
//  sigma · gate · a run told live, and a folder written by one run at a time
// ════════════════════════════════════════════════════════════════════════════
//
//  Shared by sigma init (the app's design folder, src/sigma/canvas/init.ts) and reel (the changes
//  canvas, src/reel/changes-canvas.ts): one implementation, Node's built-ins only.
//
//  A run is named by its pid and when that process started (`processStartOf`): a pid the system gave
//  to a later process is not the run's. A start that cannot be read is taken as the same, so what may
//  be a live run's is never touched.
//
//  A folder's lock is a folder beside it, `.<name>.lock/`, with an `owner` file (pid, start, a token).
//  It is made aside and renamed into place, so it never stands without its owner, and a rename onto
//  a lock that holds one fails. A lock whose owner stopped is broken under a second lock,
//  `.<name>.lock.break/`, by one breaker at a time: it reads the owner again there, and moves the
//  lock aside only while it is still the stopped one. So a live holder's lock is never moved or
//  removed. Only a breaker that stopped inside that second lock leaves it behind; the next one breaks
//  it once its owner is gone.

import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

/** Whether a process lives: signal 0 checks without sending anything; EPERM is a live process of another user. */
export const processAlive = (pid: number): boolean => {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as { code?: string }).code === 'EPERM'
  }
}

/**
 * A process's start from its `/proc/<pid>/stat` line: field 22, `starttime`, in clock ticks since
 * boot. The fields are counted after the command's last `)`, since the command itself may hold
 * spaces and brackets. Null when the line has no such field.
 */
export function procStatStart(stat: string): string | null {
  const close = stat.lastIndexOf(')')
  if (close < 0) return null
  const start = stat.slice(close + 1).trim().split(/\s+/)[19]
  return start !== undefined && /^\d+$/.test(start) ? start : null
}

const startTag = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 8)

/**
 * When the process `pid` started, as a short tag (8 hex digits): on Linux from `/proc/<pid>/stat`'s
 * `starttime`, which never moves; elsewhere a hash of what `ps -o lstart=` says, read in UTC. Null
 * when it does not run, or when neither can say: a caller then never takes it for a stopped run.
 */
export function processStartOf(pid: number): string | null {
  if (!Number.isInteger(pid) || pid <= 0) return null
  if (process.platform === 'linux') {
    try {
      const start = procStatStart(readFileSync(`/proc/${pid}/stat`, 'utf8'))
      return start === null ? null : startTag(`proc ${start}`)
    } catch {
      return null
    }
  }
  const read = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } })
  const at = read.status === 0 && typeof read.stdout === 'string' ? read.stdout.trim() : ''
  return at === '' ? null : startTag(at)
}

/** How a run is told live: the pid check, and the start of a pid (the real ones by default). */
export type RunCheck = { isAlive?: (pid: number) => boolean; startOf?: (pid: number) => string | null }

/**
 * Whether the run named by its pid and its start still runs: the pid does, and the process with it
 * started then. No start named, or one that cannot be read now: the pid alone says.
 */
export function runsNow(pid: number, start: string | null, { isAlive = processAlive, startOf = processStartOf }: RunCheck = {}): boolean {
  if (!(Number.isInteger(pid) && pid > 0 && isAlive(pid))) return false
  if (start === null) return true
  const now = startOf(pid)
  return now === null || now === start
}

/** A leftover's name after its prefix, `<pid>[-<start>][-<more>…]`: the pid, the start (8 hex digits) and the last all-digit part (a stamp). */
export function leftoverName(rest: string): { pid: number; start: string | null; stamp: number | null } {
  const [pid = '', ...more] = rest.split('-')
  let start: string | null = null
  let stamp: number | null = null
  for (const part of more) {
    if (start === null && stamp === null && /^[0-9a-f]{8}$/.test(part)) start = part
    else if (/^\d+$/.test(part)) stamp = Number(part)
  }
  return { pid: /^\d+$/.test(pid) ? Number(pid) : Number.NaN, start, stamp }
}

/** This run in a leftover's name: its pid, and its start when it can be read. */
export function runName(pid: number, startOf: (pid: number) => string | null = processStartOf): string {
  const start = startOf(pid)
  return start === null ? `${pid}` : `${pid}-${start}`
}

/** A lock with no owner yet, older than this, was left by a run that stopped in between. */
const OWNERLESS_MS = 30_000
const LOCK_POLL_MS = 100

/** Waits `ms` here, the process held: the writes a folder lock guards are synchronous. */
const holdFor = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, ms))
}

type LockOwner = { pid: number; start: string | null; text: string }

/** Who holds a lock folder: its owner; `none` when it is gone; `ownerless` when it stands without one. A lock file of an older form is read as its owner. */
function lockOwnerOf(lock: string): LockOwner | 'none' | 'ownerless' {
  let text: string
  try {
    text = statSync(lock).isDirectory() ? readFileSync(join(lock, 'owner'), 'utf8') : readFileSync(lock, 'utf8')
  } catch (error) {
    const code = (error as { code?: string }).code
    if (code === 'ENOENT') {
      try {
        statSync(lock)
        return 'ownerless'
      } catch {
        return 'none'
      }
    }
    throw error
  }
  const [pid = '', start = ''] = text.trim().split(/\s+/)
  return /^\d+$/.test(pid) && Number(pid) > 0 ? { pid: Number(pid), start: /^[0-9a-f]{8}$/.test(start) ? start : null, text } : 'ownerless'
}

/** Whether a lock's holder stopped: its run no longer runs, or it never wrote its owner and is old. */
function lockStale(lock: string, owner: LockOwner | 'ownerless', check: RunCheck): boolean {
  if (owner !== 'ownerless') return !runsNow(owner.pid, owner.start, check)
  try {
    return Date.now() - statSync(lock).mtimeMs > OWNERLESS_MS
  } catch {
    return false
  }
}

/** Moves a path aside under a name of its own, then removes it: never removed in place, where another may stand next. */
function removeAside(at: string, aside: string): boolean {
  try {
    renameSync(at, aside)
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return false
    throw error
  }
  rmSync(aside, { recursive: true, force: true })
  return true
}

/** Hooks a test runs at a contender's steps, to interleave others there. */
export type FolderLockHooks = { staleSeen?: () => void; beforeBreak?: () => void }

type LockRun = { pid: number; own: string; named: string; deadline: number; check: RunCheck; hooks: FolderLockHooks; sleep: (ms: number) => void }

/**
 * Breaks the lock `lock` if it still holds the owner `stale` read: under the break lock, by one
 * breaker at a time, which reads the owner again there. Returns whether it is gone or changed (so
 * the caller tries again), false when the break lock stayed held past the deadline.
 */
function breakLock(lock: string, stale: string | null, run: LockRun): boolean {
  const mutex = `${lock}.break`
  for (;;) {
    try {
      mkdirSync(mutex)
      writeFileSync(join(mutex, 'owner'), run.own)
      break
    } catch (error) {
      if ((error as { code?: string }).code !== 'EEXIST') throw error
    }
    const holder = lockOwnerOf(mutex)
    if (holder === 'none') continue
    // a breaker that stopped inside the break lock left it: it is broken in turn
    if (lockStale(mutex, holder, run.check)) {
      removeAside(mutex, `${mutex}-gone-${run.named}-${randomBytes(4).toString('hex')}`)
      continue
    }
    if (Date.now() >= run.deadline) return false
    run.sleep(Math.min(LOCK_POLL_MS, run.deadline - Date.now()))
  }
  try {
    run.hooks.beforeBreak?.()
    const now = lockOwnerOf(lock)
    const same = now === 'none' ? false : now === 'ownerless' ? stale === null : now.text === stale
    if (same) removeAside(lock, `${lock}.broken-${run.named}-${randomBytes(4).toString('hex')}`)
    return true
  } finally {
    const mine = lockOwnerOf(mutex)
    if (mine !== 'none' && mine !== 'ownerless' && mine.text === run.own) removeAside(mutex, `${mutex}-gone-${run.named}-${randomBytes(4).toString('hex')}`)
  }
}

/**
 * Takes the lock of the folder `target`, for the run `pid` (this process by default): a live holder
 * is waited for, up to `wait` ms, then refused with an error that says `busy`, then `again`, and
 * names the lock and how to remove it safely. A holder that stopped, or whose pid another process
 * has now, loses its lock (breakLock). Returns the release, which removes only this run's lock.
 */
export function takeFolderLock(
  target: string,
  { pid = process.pid, wait, busy, again, check = {}, hooks = {}, sleep = holdFor }: { pid?: number; wait: number; busy: string; again: string; check?: RunCheck; hooks?: FolderLockHooks; sleep?: (ms: number) => void },
): () => void {
  const parent = dirname(target)
  const lock = join(parent, `.${basename(target)}.lock`)
  const named = runName(pid, check.startOf)
  const start = named.includes('-') ? named.slice(named.indexOf('-') + 1) : '-'
  const own = `${pid} ${start} ${randomBytes(8).toString('hex')}\n`
  const run: LockRun = { pid, own, named, deadline: Date.now() + wait, check, hooks, sleep }
  mkdirSync(parent, { recursive: true })
  for (;;) {
    const made = join(parent, `.${basename(target)}.lock.tmp-${named}-${randomBytes(4).toString('hex')}`)
    mkdirSync(made)
    writeFileSync(join(made, 'owner'), own)
    try {
      renameSync(made, lock)
      return () => {
        const holder = lockOwnerOf(lock)
        if (holder !== 'none' && holder !== 'ownerless' && holder.text === own) removeAside(lock, `${lock}.gone-${named}-${randomBytes(4).toString('hex')}`)
      }
    } catch (error) {
      rmSync(made, { recursive: true, force: true })
      if (!['EEXIST', 'ENOTEMPTY', 'ENOTDIR', 'EISDIR'].includes((error as { code?: string }).code ?? '')) throw error
    }
    const holder = lockOwnerOf(lock)
    if (holder === 'none') continue
    if (lockStale(lock, holder, check)) {
      hooks.staleSeen?.()
      if (breakLock(lock, holder === 'ownerless' ? null : holder.text, run)) continue
    }
    if (Date.now() >= run.deadline) {
      const who = holder === 'ownerless' ? 'a run starting up' : `pid ${holder.pid}`
      const safely = holder === 'ownerless' ? 'if it is older than a minute' : `if pid ${holder.pid} is not that run (ps -p ${holder.pid} says what it is)`
      throw new Error(`${busy} (${who}): ${again}. Its lock is ${lock}: ${safely}, remove that folder, then try again`)
    }
    sleep(Math.min(LOCK_POLL_MS, run.deadline - Date.now()))
  }
}

/**
 * What runs that stopped left of the lock of the folder `target`: the lock itself, once its holder
 * stopped (broken as takeFolderLock breaks it), the break lock a breaker left, and the folders made
 * aside (`.<name>.lock.tmp-…`, `.broken-…`, `.gone-…`) named after a run that no longer runs.
 */
export function clearFolderLock(target: string, check: RunCheck = {}): void {
  const parent = dirname(target)
  const name = basename(target)
  const lock = join(parent, `.${name}.lock`)
  let entries: string[]
  try {
    entries = readdirSync(parent)
  } catch {
    return
  }
  const named = runName(process.pid, check.startOf)
  const run: LockRun = { pid: process.pid, own: `${process.pid} - ${randomBytes(8).toString('hex')}\n`, named, deadline: Date.now(), check, hooks: {}, sleep: holdFor }
  const holder = lockOwnerOf(lock)
  if (holder !== 'none' && lockStale(lock, holder, check)) breakLock(lock, holder === 'ownerless' ? null : holder.text, run)
  for (const entry of entries) {
    const made = /^\.(.+)\.lock(?:\.break-gone-|\.tmp-|\.broken-|\.gone-)(.+)$/.exec(entry)
    if (made === null || made[1] !== name) continue
    const { pid, start } = leftoverName(made[2] ?? '')
    if (!runsNow(pid, start, check)) rmSync(join(parent, entry), { recursive: true, force: true })
  }
  const mutex = `${lock}.break`
  const breaker = lockOwnerOf(mutex)
  if (breaker !== 'none' && lockStale(mutex, breaker, check)) removeAside(mutex, `${mutex}-gone-${named}-${randomBytes(4).toString('hex')}`)
}
