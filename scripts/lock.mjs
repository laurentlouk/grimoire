// grimoire · a lock file held by a process, taken over once that process is gone. Used by the run's file
// (conduct.mjs) and by the machine's turns (turns.mjs). Plain Node, no dependency.
import { closeSync, lstatSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

export const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/** When a process started, in one language and one time zone for all who ask, or null when there is none: a pid alone is given again to another process. */
export const born = (pid) => { const r = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } }); return (r.stdout || '').trim() || null }
const exists = (pid) => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }
let me = null
/** This process, as a lock names it: `<pid> <when it started>`, `?` where `ps` cannot tell. */
export const myself = () => (me ??= `${process.pid} ${born(process.pid) ?? '?'}`)
/** Is the process a lock names gone? Where `ps` cannot tell when it started, one whose pid exists is alive. */
export function gone(held) {
  const m = /^(\d+) (.*)$/.exec(held)
  if (!m) return true
  const now = m[2] === '?' ? null : born(Number(m[1]))
  return now === null ? !exists(Number(m[1])) : now !== m[2]
}
/** Is a lock's holder gone? An empty lock is one being written, unless it is old. */
export function dead(file) {
  let held
  try { held = readFileSync(file, 'utf8') } catch { return false }
  if (/^\d+ /.test(held)) return gone(held)
  try { return Date.now() - lstatSync(file).mtimeMs > 5000 } catch { return false }
}
const create = (file) => {
  const text = myself()
  try {
    const fd = openSync(file, 'wx')
    writeSync(fd, text)
    closeSync(fd)
    return true
  } catch (e) { if (e.code === 'EEXIST') return false; throw e }
}
/**
 * Takes a lock file, or returns false. A dead holder's lock is removed under a second one, and read
 * again there: of two that see the same dead holder, the later one finds the earlier one's new lock.
 */
export function take(file) {
  if (create(file)) return true
  if (!dead(file)) return false
  const breaker = `${file}.break`
  if (!create(breaker)) { if (dead(breaker)) rmSync(breaker, { force: true }); return false }
  try { if (dead(file)) rmSync(file, { force: true }) } finally { rmSync(breaker, { force: true }) }
  return create(file)
}
/** Runs `fn` with the lock held, or returns `late(file)` when it stays someone else's for ten seconds. */
export function withLock(file, fn, late) {
  for (let i = 0; !take(file); i++) { if (i > 200) return late(file); nap(50) }
  try { return fn() } finally { rmSync(file, { force: true }) }
}
