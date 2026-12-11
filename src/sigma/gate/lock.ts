// ════════════════════════════════════════════════════════════════════════════
//  sigma · gate · the machine-global lock: one gate at a time on a machine
// ════════════════════════════════════════════════════════════════════════════
//
//  A gate captures on the machine's one browser or devices and its load-sensitive settle loop, so
//  two never run at once, as the hub's other stamp gates hold; a baseline refresh (refresh.ts)
//  captures on them too and takes the same lock. The lock is a folder (`mkdir` is
//  atomic) with an `owner` file: the holder's pid, the hub it gates and since when. A gate waits
//  behind a live holder up to its wait, breaks the lock of a holder that is gone (or of a taker that
//  died before writing its owner), and otherwise reports BLOCKED, naming the holder.

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export type GateLockOwner = { pid: number; hub: string | null; since: string | null }
/** Who holds the lock: its owner, or `pending` while a fresh lock has no owner file yet. */
export type GateLockHolder = GateLockOwner | 'pending'
export type GateLock = { taken: true; release: () => void } | { taken: false; holder: GateLockHolder }

/** An ownerless lock older than this was left by a taker that died before its write. */
const OWNERLESS_GRACE_MS = 30_000
const DEFAULT_POLL_MS = 15_000

/** The lock's folder: one per machine, `/tmp/grimoire-sigma-gate.lock`, unless SIGMA_GATE_LOCK_DIR names another. */
export const gateLockDir = (env: Record<string, string | undefined>): string => env['SIGMA_GATE_LOCK_DIR'] ?? '/tmp/grimoire-sigma-gate.lock'

/** What a run the lock turned away reports. */
export const lockBlockedMessage = (dir: string, holder: GateLockHolder): string =>
  `BLOCKED: another sigma gate or baseline refresh holds ${dir} (${lockHolderText(holder)}). Wait for it, or pass a longer --lock-wait.`

/** The holder, as a BLOCKED line names it. */
export const lockHolderText = (holder: GateLockHolder): string =>
  holder === 'pending' ? 'a gate starting up (its lock has no owner yet)' : `pid ${holder.pid}${holder.hub === null ? '' : `, gating ${holder.hub}`}${holder.since === null ? '' : ` since ${holder.since}`}`

/** Whether a process lives: signal 0 checks without sending anything; EPERM is a live process of another user. */
export const processAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as { code?: string }).code === 'EPERM'
  }
}

/**
 * When the process `pid` started, as a short tag: a hash of what `ps -o lstart=` says, read in UTC.
 * It tells a run from a later process the system gave its pid. Null when it does not run, or when
 * `ps` cannot say (a system without it): a caller then never takes what it named for a stopped run's.
 */
export const processStartOf = (pid: number): string | null => {
  if (!Number.isInteger(pid) || pid <= 0) return null
  const read = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } })
  const at = read.status === 0 && typeof read.stdout === 'string' ? read.stdout.trim() : ''
  return at === '' ? null : createHash('sha256').update(at).digest('hex').slice(0, 8)
}

function readHolder(dir: string): GateLockHolder | null {
  let text: string
  try {
    text = readFileSync(path.join(dir, 'owner'), 'utf8')
  } catch {
    try {
      statSync(dir)
      return 'pending'
    } catch {
      return null
    }
  }
  try {
    const value = JSON.parse(text) as Partial<GateLockOwner>
    if (typeof value.pid === 'number') return { pid: value.pid, hub: typeof value.hub === 'string' ? value.hub : null, since: typeof value.since === 'string' ? value.since : null }
  } catch {
    // A plain pid, as other gates write.
  }
  const pid = Number(text.trim())
  return Number.isInteger(pid) && pid > 0 ? { pid, hub: null, since: null } : 'pending'
}

/**
 * Takes the lock at `dir`, waiting up to `waitSeconds` behind a live holder. `isAlive`, `sleep` and
 * `clock` are the process check, the wait and the time in ms (real ones by default).
 */
export async function takeGateLock(options: {
  dir: string
  waitSeconds: number
  owner: GateLockOwner
  isAlive?: (pid: number) => boolean
  sleep?: (ms: number) => Promise<void>
  clock?: () => number
  pollMs?: number
  log?: (line: string) => void
}): Promise<GateLock> {
  const { dir, owner } = options
  const isAlive = options.isAlive ?? processAlive
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)))
  const clock = options.clock ?? (() => Date.now())
  const pollMs = options.pollMs ?? DEFAULT_POLL_MS
  const log = options.log ?? (() => {})
  const deadline = clock() + options.waitSeconds * 1000
  for (;;) {
    try {
      mkdirSync(path.dirname(dir), { recursive: true })
      mkdirSync(dir)
      writeFileSync(path.join(dir, 'owner'), `${JSON.stringify(owner)}\n`)
      return {
        taken: true,
        release: () => {
          const holder = readHolder(dir)
          if (holder !== null && holder !== 'pending' && holder.pid === owner.pid) rmSync(dir, { recursive: true, force: true })
        },
      }
    } catch (error) {
      if ((error as { code?: string }).code !== 'EEXIST') throw error
    }
    const holder = readHolder(dir)
    if (holder === null) continue
    const stale =
      holder === 'pending'
        ? (() => {
            try {
              return clock() - statSync(dir).mtimeMs > OWNERLESS_GRACE_MS
            } catch {
              return false
            }
          })()
        : !isAlive(holder.pid)
    if (stale) {
      log(`breaking the gate lock ${dir}: its holder, ${holder === 'pending' ? 'a taker that never wrote its owner' : `pid ${holder.pid}`}, is gone`)
      rmSync(dir, { recursive: true, force: true })
      continue
    }
    const left = deadline - clock()
    if (left <= 0) return { taken: false, holder }
    await sleep(Math.min(pollMs, left))
  }
}
