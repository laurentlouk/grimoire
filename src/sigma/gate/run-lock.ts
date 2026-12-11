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
//  A folder's lock is a folder beside it, `.<name>.lock/`, with an `owner` file: the pid, the start
//  and a token of its own. It is made aside and renamed into place, so it never stands without its
//  owner, and a rename onto a lock that holds one fails.
//
//  A lock whose run stopped is broken by renaming it aside to a name its token decides,
//  `.<name>.lock.gone-<token>`. Two breakers of one stopped run aim at that one name: the first
//  rename moves it, and the second finds that folder in its way and fails. So a breaker that read
//  the stopped run's lock, then paused while another broke it and took a new one, can never move
//  the new one. That holds while the aside stands, so it is kept an hour (GONE_KEEP_MS) before the
//  recovery removes it.
//
//  A live run's lock is never broken: a breaker reads the lock again after it finds the run stopped,
//  and a stopped run can no longer release it. So a released lock's aside goes at once.

import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, utimesSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

/** A `/proc/<pid>/stat` line's fields after the command, which may hold spaces and brackets: counted after its last `)`. */
const procStatFields = (stat: string): string[] | null => {
  const close = stat.lastIndexOf(')')
  return close < 0 ? null : stat.slice(close + 1).trim().split(/\s+/)
}

/** A process's state from its `/proc/<pid>/stat` line: field 3 (`R`, `S`, `Z` for a zombie, …). Null when the line has none. */
export function procStatState(stat: string): string | null {
  const state = procStatFields(stat)?.[0]
  return state !== undefined && /^[A-Za-z]$/.test(state) ? state : null
}

/**
 * Whether a process lives: signal 0 checks without sending anything; EPERM is a live process of
 * another user. On Linux a zombie (state `Z`, or `X`) has ended: it only waits to be reaped. Elsewhere
 * a zombie counts as live: telling one there would take a `ps` on every check, and it is reaped soon.
 */
export const processAlive = (pid: number): boolean => {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
  } catch (error) {
    if ((error as { code?: string }).code !== 'EPERM') return false
  }
  if (process.platform === 'linux') {
    try {
      const state = procStatState(readFileSync(`/proc/${pid}/stat`, 'utf8'))
      if (state === 'Z' || state === 'X') return false
    } catch {
      // no /proc to read: the signal said
    }
  }
  return true
}

/**
 * A process's start from its `/proc/<pid>/stat` line: field 22, `starttime`, in clock ticks since
 * boot, counted after the command's last `)`. Null when the line has no such field.
 */
export function procStatStart(stat: string): string | null {
  const start = procStatFields(stat)?.[19]
  return start !== undefined && /^\d+$/.test(start) ? start : null
}

const startTag = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 8)

/**
 * When the process `pid` started, as a short tag (8 hex digits): on Linux from `/proc/<pid>/stat`'s
 * `starttime`, which never moves; elsewhere, and on a Linux with no /proc, a hash of what
 * `ps -o lstart=` says, read in UTC. Null when it does not run, or when neither can say: a caller
 * then never takes it for a stopped run.
 */
export function processStartOf(pid: number): string | null {
  if (!Number.isInteger(pid) || pid <= 0) return null
  if (process.platform === 'linux' && existsSync('/proc/self/stat')) {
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

/** The part of a leftover's name a run with no start readable writes where its start goes. */
const NO_START = 'nostart'

/**
 * A leftover's name after its prefix, `<pid>[-<start>|-nostart][-<more>…]`: the pid, the start (8
 * hex digits, right after the pid) and the last all-digit part after it (a stamp). `nostart` says
 * the run's start could not be read, so what follows is never taken for one.
 */
export function leftoverName(rest: string): { pid: number; start: string | null; stamp: number | null } {
  const [pid = '', first, ...others] = rest.split('-')
  let start: string | null = null
  let after = first === undefined ? [] : [first, ...others]
  if (first === NO_START) after = others
  else if (first !== undefined && /^[0-9a-f]{8}$/.test(first)) {
    start = first
    after = others
  }
  let stamp: number | null = null
  for (const part of after) if (/^\d+$/.test(part)) stamp = Number(part)
  return { pid: /^\d+$/.test(pid) ? Number(pid) : Number.NaN, start, stamp }
}

const runNamed = (pid: number, start: string | null): string => `${pid}-${start ?? NO_START}`

/** This run in a leftover's name: its pid, then its start, or `nostart` when it cannot be read. */
export function runName(pid: number, startOf: (pid: number) => string | null = processStartOf): string {
  return runNamed(pid, startOf(pid))
}

/** A lock with no owner, older than this, was left by a run that stopped in between. */
const OWNERLESS_MS = 30_000
/** How long a broken lock's aside is kept: longer than any pause of a breaker between its read and its rename. */
const GONE_KEEP_MS = 60 * 60 * 1000
const LOCK_POLL_MS = 100
/** What a rename that lost a race fails with: its source gone, or a folder in its way. */
const RACE_LOST = ['ENOENT', 'EEXIST', 'ENOTEMPTY', 'ENOTDIR', 'EISDIR']

const codeOf = (error: unknown): string => (error as { code?: string }).code ?? ''

/** Waits `ms` here, the process held: the writes a folder lock guards are synchronous. */
const holdFor = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, ms))
}

/**
 * A lock as read: none; its owner (with the key its aside is named by: its token); or no owner. A
 * lock with no owner is an older form's (made, then its owner written): only this change's own
 * earlier builds left one, never released. It is named by its inode, which no other file has while
 * its aside stands. A lock file of the form before is read as its owner.
 */
type LockSeen =
  | { kind: 'none' }
  | { kind: 'owned'; pid: number; start: string | null; key: string; text: string }
  | { kind: 'ownerless'; key: string; empty: boolean; at: number }

function readLock(lock: string): LockSeen {
  let text: string | null = null
  let empty = false
  let info
  try {
    info = lstatSync(lock)
    if (info.isDirectory()) {
      const entries = readdirSync(lock)
      empty = entries.length === 0
      if (entries.includes('owner')) text = readFileSync(join(lock, 'owner'), 'utf8')
    } else text = readFileSync(lock, 'utf8')
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(codeOf(error))) return { kind: 'none' }
    throw error
  }
  const [pid = '', start = '', token = ''] = (text ?? '').trim().split(/\s+/)
  const key = /^[0-9A-Za-z]+$/.test(token) ? token : `i${info.ino}`
  if (/^\d+$/.test(pid) && Number(pid) > 0) return { kind: 'owned', pid: Number(pid), start: /^[0-9a-f]{8}$/.test(start) ? start : null, key, text: text ?? '' }
  return { kind: 'ownerless', key: `i${info.ino}`, empty, at: info.mtimeMs }
}

const sameLock = (a: LockSeen, b: LockSeen): boolean =>
  a.kind === 'owned' && b.kind === 'owned' ? a.text === b.text && a.key === b.key : a.kind === 'ownerless' && b.kind === 'ownerless' && a.key === b.key

/** Whether a lock's holder stopped: its run no longer runs, or it never wrote its owner and is old. */
function lockStale(seen: LockSeen, check: RunCheck, now: number): boolean {
  if (seen.kind === 'owned') return !runsNow(seen.pid, seen.start, check)
  return seen.kind === 'ownerless' && now - seen.at > OWNERLESS_MS
}

/** Renames the lock aside to `<lock>.gone-<key>`, stamped now. False when it lost a race: the lock gone, or that aside in its way. */
function setAside(lock: string, key: string): boolean {
  const aside = `${lock}.gone-${key}`
  try {
    renameSync(lock, aside)
  } catch (error) {
    if (RACE_LOST.includes(codeOf(error))) return false
    throw error
  }
  try {
    const now = new Date()
    utimesSync(aside, now, now)
  } catch {
    // its rename stamped its ctime, which recovery reads too
  }
  return true
}

/** Hooks a test runs at a contender's steps, to interleave others there. */
export type FolderLockHooks = { staleSeen?: () => void; beforeBreak?: () => void }

/**
 * Breaks the lock `seen`, found stopped: read again first (a new lock, or none, is the caller's to
 * read), then set aside by its key. An older form's lock with nothing in it is removed with rmdir,
 * which fails once anything is in it. Returns the aside in its way when it stands in front of this
 * very lock (no rename can break it then), else null: the caller reads the lock again.
 */
function breakStale(lock: string, seen: LockSeen, hooks: FolderLockHooks): string | null {
  if (!sameLock(readLock(lock), seen)) return null
  hooks.beforeBreak?.()
  if (seen.kind === 'ownerless' && seen.empty) {
    try {
      rmdirSync(lock)
    } catch (error) {
      if (!RACE_LOST.includes(codeOf(error))) throw error
    }
    return null
  }
  if (seen.kind === 'none' || setAside(lock, seen.key)) return null
  return sameLock(readLock(lock), seen) ? `${lock}.gone-${seen.key}` : null
}

/**
 * Takes the lock of the folder `target`, for the run `pid` (this process by default): a live holder
 * is waited for, up to `wait` ms, then refused with an error that says `busy`, then `again`, and
 * names the lock and how to remove it safely. A holder that stopped, or whose pid another process
 * has now, loses its lock (breakStale). Returns the release, which removes only this run's lock.
 */
export function takeFolderLock(
  target: string,
  { pid = process.pid, wait, busy, again, check = {}, hooks = {}, sleep = holdFor }: { pid?: number; wait: number; busy: string; again: string; check?: RunCheck; hooks?: FolderLockHooks; sleep?: (ms: number) => void },
): () => void {
  const parent = dirname(target)
  const lock = join(parent, `.${basename(target)}.lock`)
  const start = (check.startOf ?? processStartOf)(pid)
  const named = runNamed(pid, start)
  const token = randomBytes(8).toString('hex')
  const own = `${pid} ${start ?? '-'} ${token}\n`
  const deadline = Date.now() + wait
  mkdirSync(parent, { recursive: true })
  for (;;) {
    const seen = readLock(lock)
    // renamed into place only where nothing stands: a rename onto an empty folder (an older form's
    // lock) would replace it, so one is broken first, as any stopped run's
    if (seen.kind === 'none') {
      const made = join(parent, `.${basename(target)}.lock.tmp-${named}-${randomBytes(4).toString('hex')}`)
      mkdirSync(made)
      writeFileSync(join(made, 'owner'), own)
      try {
        renameSync(made, lock)
        return () => {
          const holder = readLock(lock)
          // no breaker breaks a live run's lock, so its aside needs no keeping
          if (holder.kind === 'owned' && holder.text === own && setAside(lock, token)) rmSync(`${lock}.gone-${token}`, { recursive: true, force: true })
        }
      } catch (error) {
        rmSync(made, { recursive: true, force: true })
        if (!RACE_LOST.includes(codeOf(error))) throw error
      }
      continue
    }
    if (lockStale(seen, check, Date.now())) {
      hooks.staleSeen?.()
      const inTheWay = breakStale(lock, seen, hooks)
      if (inTheWay === null) continue
      throw new Error(`${busy}: its lock ${lock} was left by a run that stopped, and ${inTheWay} stands where it is set aside: remove ${inTheWay}, then try again`)
    }
    if (Date.now() >= deadline) {
      if (seen.kind === 'ownerless') throw new Error(`${busy} (a run starting up): ${again}. Its lock is ${lock}: if it is older than a minute, remove that folder, then try again`)
      throw new Error(`${busy} (pid ${seen.pid}): ${again}. Its lock is ${lock}: if pid ${seen.pid} is not that run (ps -p ${seen.pid} says what it is), remove that folder, then try again`)
    }
    sleep(Math.min(LOCK_POLL_MS, deadline - Date.now()))
  }
}

/**
 * What runs that stopped left of the lock of the folder `target`: the lock itself, once its holder
 * stopped (broken as takeFolderLock breaks it), a folder made aside to be renamed into place
 * (`.<name>.lock.tmp-<run>-…`) once its run no longer runs, and a broken lock's aside
 * (`.<name>.lock.gone-<key>`) once it is older than GONE_KEEP_MS (`now`: a test's clock).
 */
export function clearFolderLock(target: string, check: RunCheck = {}, { now = Date.now() }: { now?: number } = {}): void {
  const parent = dirname(target)
  const name = basename(target)
  const lock = join(parent, `.${name}.lock`)
  let entries: string[]
  try {
    entries = readdirSync(parent)
  } catch {
    return
  }
  const seen = readLock(lock)
  if (lockStale(seen, check, now)) breakStale(lock, seen, {})
  for (const entry of entries) {
    const made = /^\.(.+)\.lock\.(tmp|gone)-(.+)$/.exec(entry)
    if (made === null || made[1] !== name) continue
    const at = join(parent, entry)
    if (made[2] === 'tmp') {
      const { pid, start } = leftoverName(made[3] ?? '')
      if (!runsNow(pid, start, check)) rmSync(at, { recursive: true, force: true })
      continue
    }
    let info
    try {
      info = lstatSync(at)
    } catch {
      continue
    }
    if (now - Math.max(info.mtimeMs, info.ctimeMs) > GONE_KEEP_MS) rmSync(at, { recursive: true, force: true })
  }
}
