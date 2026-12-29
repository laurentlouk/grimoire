#!/usr/bin/env node
// grimoire · is there room on this machine for more work at once, and what would make some?
//
//   node scripts/room.mjs [--root <project>] [--json]
//
// Seven conversations that all build at once are slower than two: past a point every test runs into its
// time limit, and fails for nothing. This reads the machine before more is started: how much of the
// processor is idle, how much memory and disk are left, who holds what, and who waits (turns.mjs).
//
//   free   start more, heavy work included
//   busy   start light work only: reading, reviews, documents
//   full   start nothing: let what runs finish, or make room first
//
// The load average is shown, and never decides: each sleeping simulator counts there as many waiting jobs.
// Exit 0, unless the folder given is not there. Plain Node, no dependencies.
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { FLOOR, queueOf, readBook, readMachine, whyWait } from './turns.mjs'

export const LIMITS = { idle: 0.15, ram: 8, ramOut: FLOOR.ram, diskLow: 40, diskOut: FLOOR.disk } // GB, and the idle share of the processor
/** GB of memory a conversation and what it runs beside its heavy commands take. */
const PER_CONVERSATION = 3
const pct = (x) => `${Math.round(x * 100)}%`

/** The verdict on what was read, pure: { verdict, why: [reason] }. */
export function judge({ idle, ramFree, diskFree, waiting = 0 }) {
  const why = []
  if (idle < LIMITS.idle) why.push(`the processor is ${pct(1 - idle)} busy`)
  if (ramFree < LIMITS.ram) why.push(`${Math.round(ramFree)} GB of memory left`)
  if (diskFree < LIMITS.diskLow) why.push(`${Math.round(diskFree)} GB of disk left: tidy up first`)
  if (waiting) why.push(`${waiting} heavy command${waiting === 1 ? ' waits' : 's wait'} for room`)
  const full = ramFree < LIMITS.ramOut || diskFree < LIMITS.diskOut || (idle < LIMITS.idle && waiting > 1)
  return { verdict: full ? 'full' : why.length ? 'busy' : 'free', why }
}

/** How many work at once at the start of a run, and again after a machine that was full. */
export const START = 4
/**
 * How many conversations this machine takes at once, from what it is doing now. They mostly read and
 * write, and their heavy commands wait their turn, so there can be more of them than builds. `working`:
 * those at work; `wanted`: the tasks that wait for nothing but a lane. A full machine takes no more, a
 * busy one keeps what it had, and a moment that was full is not held against the rest of the day.
 */
export function lanesFor({ verdict, cores, ramFree }, { lanes, working, wanted }) {
  if (verdict === 'full') return Math.max(1, Math.min(lanes, working)) // those there keep going
  if (!wanted) return lanes
  const most = Math.max(2, Math.min(10, Math.round(cores * 0.8))), fit = Math.max(1, Math.min(most, working + Math.floor((ramFree - LIMITS.ram) / PER_CONVERSATION), working + wanted))
  return verdict === 'free' ? fit : Math.max(lanes, Math.min(START, fit))
}

/** The simulators and emulators that are on: [{ id, name }]. None where the tools are not there. */
export function devicesOn() {
  if (process.env.GRIMOIRE_DEVICES) return JSON.parse(process.env.GRIMOIRE_DEVICES)
  const out = []
  if (process.platform === 'darwin') {
    const r = spawnSync('xcrun', ['simctl', 'list', 'devices', 'booted', '-j'], { encoding: 'utf8', timeout: 8000 })
    try { for (const of of Object.values(JSON.parse(r.stdout).devices)) for (const d of of) if (d.state === 'Booted') out.push({ id: d.udid, name: d.name }) } catch { /* no Xcode */ }
  }
  const a = spawnSync('adb', ['devices'], { encoding: 'utf8', timeout: 5000 })
  for (const m of (a.stdout || '').matchAll(/^(emulator-\d+)\s+device$/gm)) out.push({ id: m[1], name: 'Android emulator' })
  return out
}

export async function room(root) {
  const m = await readMachine(root), now = Date.now()
  let book = { jobs: [], leases: [], first: [], seen: {} }, unread = null
  try { book = readBook() } catch (e) { unread = `the turns cannot be read: ${e.message}` }
  const text = (j) => `${j.who ? `${j.who} · ` : ''}${j.what}`
  const held = book.jobs.filter((j) => j.at).map((j) => ({ text: text(j), who: j.who, uses: j.uses, minutes: Math.round((now - j.at) / 60_000) }))
  const waits = queueOf(book).map((j) => ({ text: text(j), who: j.who, uses: j.uses, minutes: Math.round((now - j.since) / 60_000), why: whyWait(j.held, book, m, now)?.why ?? 'it starts now' }))
  const devices = devicesOn().map((d) => ({ ...d, by: [...book.leases.filter((l) => l.name === `device:${d.id}`).map((l) => l.who), ...held.filter((h) => h.uses.includes(`device:${d.id}`)).map((h) => h.text)] }))
  return { ...judge({ ...m, waiting: waits.length }), ...m, held, waits, waiting: waits.length, leases: book.leases, devices, unread }
}

/** What would make room, the surest first. It says, and does nothing: what is on may be someone's. */
export function advice(r) {
  const out = [], alone = r.devices.filter((d) => !d.by.length)
  if (r.diskFree < LIMITS.diskLow) out.push('disk: `tidy.mjs --go --builds` removes what landed, and the build folders nothing uses')
  if (alone.length && (r.verdict !== 'free' || r.load > r.cores * 4)) out.push(`memory and processor: nobody said they hold ${alone.map((d) => `${d.name} (${d.id})`).join(', ')}. Ask who started it, and have them shut it down`)
  if (r.load > r.cores * 4 && r.idle >= LIMITS.idle) out.push(`the load of ${Math.round(r.load)} is not work: the processor is ${pct(r.idle)} idle. Do not wait for it to fall`)
  return out
}

export const roomText = (r) => [`${r.verdict}${r.why.length ? `: ${r.why.join('; ')}` : ''}`,
  `  processor ${pct(r.idle)} idle of ${r.cores} cores · memory ${Math.round(r.ramFree)} of ${Math.round(r.ramTotal)} GB free · disk ${Math.round(r.diskFree)} GB free`,
  ...r.held.map((h) => `  runs   ${h.text} (${h.minutes} min${h.uses.length ? `, with ${h.uses.join(', ')}` : ''})`),
  ...r.waits.map((w) => `  waits  ${w.text} (${w.minutes} min): ${w.why}`),
  ...r.leases.map((l) => `  holds  ${l.who} · ${l.name}, until ${new Date(l.until).toTimeString().slice(0, 5)}`),
  ...r.devices.filter((d) => !d.by.length).map((d) => `  on     ${d.name} (device:${d.id}): nobody holds it`),
  ...(r.unread ? [`  ${r.unread}`] : []), ...advice(r).map((a) => `  room   ${a}`),
  `  ${{ free: 'start more, heavy work included', busy: 'start light work only: reading, reviews, documents', full: 'start nothing more: let what runs finish' }[r.verdict]}`].join('\n')

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const argv = process.argv.slice(2), at = argv.indexOf('--root')
  const r = await room(at < 0 || !argv[at + 1] ? process.cwd() : argv[at + 1])
  process.stdout.write(`${argv.includes('--json') ? JSON.stringify(r, null, 2) : roomText(r)}\n`)
}
