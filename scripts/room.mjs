#!/usr/bin/env node
// grimoire · is there room on this machine for more work at once?
//
//   node scripts/room.mjs [--root <project>] [--json]
//
// Seven conversations that all build at once are slower than two: past a point every test runs into its
// time limit, and fails for nothing. This reads the machine before more is started: how many jobs wait
// for a core, how much disk is left, and who holds the heavy turns (`conduct.mjs heavy`).
//
//   free   start more, heavy work included
//   busy   start light work only: reading, reviews, documents
//   full   start nothing: let what runs finish, or tidy up first
//
// Exit 0, unless the folder given is not there. Plain Node, no dependencies.
import { lstatSync, mkdirSync, readFileSync, readdirSync, statfsSync } from 'node:fs'
import { availableParallelism, loadavg, tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const GB = 1024 ** 3
export const LIMITS = { busy: 1.5, full: 4, diskLow: 40, diskOut: 15 } // jobs per core · GB left

/** The verdict on what was read, pure: { verdict, why: [reason] }. */
export function judge({ cores, load, diskFree, turns = 0, slots = 2 }) {
  const per = load / cores, why = []
  if (per >= LIMITS.busy) why.push(`${Math.round(load)} jobs for ${cores} cores`)
  if (diskFree < LIMITS.diskLow) why.push(`${Math.round(diskFree)} GB of disk left: tidy up first`)
  if (turns >= slots) why.push(`the ${slots} heavy turns are taken`)
  const verdict = per >= LIMITS.full || diskFree < LIMITS.diskOut ? 'full' : why.length ? 'busy' : 'free'
  return { verdict, why }
}

/**
 * The folder of the heavy turns, this user's own. The temp folder may be everyone's, so one that is a
 * link, that another user made, or that others can write in is refused: a file in it could be a trap.
 */
export function heavyDir() {
  const uid = process.getuid?.() ?? 'user', dir = process.env.GRIMOIRE_HEAVY_DIR || path.join(tmpdir(), `grimoire-heavy-${uid}`)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const s = lstatSync(dir)
  if (!s.isDirectory() || (uid !== 'user' && (s.uid !== uid || (s.mode & 0o022) !== 0))) throw new Error(`${dir} is not a folder of this user's own: remove it, or set GRIMOIRE_HEAVY_DIR`)
  return dir
}

/** Who holds a heavy turn: ["<folder>: <command>"]. */
export function turnsTaken(dir = heavyDir()) {
  let names = []
  try { names = readdirSync(dir) } catch { return [] }
  const lives = (n) => { try { process.kill(Number.parseInt(readFileSync(path.join(dir, n), 'utf8'), 10), 0); return true } catch (e) { return e.code === 'EPERM' } } // a dead holder's turn is taken over
  return names.filter((n) => /^slot-\d+\.lock$/.test(n) && lives(n)).map((n) => { try { return readFileSync(path.join(dir, n.replace('.lock', '.what')), 'utf8') } catch { return 'a command' } })
}

export function room(root) {
  const disk = statfsSync(root)
  let held = []
  try { held = turnsTaken() } catch (e) { held = [`the turns cannot be read: ${e.message}`] }
  const read = { cores: availableParallelism(), load: loadavg()[0], diskFree: (disk.bavail * disk.bsize) / GB, turns: held.filter((h) => !h.startsWith('the turns cannot')).length }
  return { ...judge(read), ...read, held }
}

export const roomText = (r) => [`${r.verdict}${r.why.length ? `: ${r.why.join('; ')}` : ''}`, `  load ${r.load.toFixed(1)} on ${r.cores} cores · ${Math.round(r.diskFree)} GB free`, ...r.held.map((h) => `  heavy  ${h}`),
  `  ${{ free: 'start more, heavy work included', busy: 'start light work only: reading, reviews, documents', full: 'start nothing more: let what runs finish' }[r.verdict]}`].join('\n')

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const argv = process.argv.slice(2), at = argv.indexOf('--root')
  const r = room(at < 0 || !argv[at + 1] ? process.cwd() : argv[at + 1])
  process.stdout.write(`${argv.includes('--json') ? JSON.stringify(r, null, 2) : roomText(r)}\n`)
}
