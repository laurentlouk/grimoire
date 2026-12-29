// grimoire · how the work of many conversations shares one machine: heavy commands start when there is
// room for them, and what only one can use at a time (a simulator, a port, a test account) has a holder.
//
// Two builds that fit run side by side, and a third waits. What fits is read, never guessed from the
// load average: a sleeping simulator counts there as a hundred waiting jobs. Each command says what it
// needs, or what it used the last time says it.
//
// The book is turns.json in this user's own folder: { jobs, leases, first, seen }.
//   jobs    [{ who, held: "<pid> <start>", what, kind, uses, needs: { cores, ram, disk }, since, at, max }]
//           at: when it started, null while it waits
//   leases  [{ name, who, until }]   a thing a conversation holds outside of any command
//   first   [who]                    whose commands go before the others, as the conductor said
//   seen    { "<repo>: <command>": { cores, ram, secs, runs } }   what a command really used
// Plain Node, no dependency.
import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, statfsSync, writeFileSync } from 'node:fs'
import { availableParallelism, cpus, freemem, loadavg, tmpdir, totalmem } from 'node:os'
import path from 'node:path'
import { gone, withLock } from './lock.mjs'

export const GB = 1024 ** 3
/** GB of disk under which nothing heavy starts, GB of memory always left free, and the share of idle processor under which one waits. */
export const FLOOR = { disk: 15, ram: 4, idle: 0.1 }
/** What a kind of command needs, until it has run once here: cores, GB of memory, GB of disk. */
export const KINDS = { build: { cores: 4, ram: 4, disk: 6 }, test: { cores: 3, ram: 3, disk: 1 }, e2e: { cores: 3, ram: 5, disk: 2 }, device: { cores: 2, ram: 4, disk: 1 } }
/** After this long, a command that waits is not passed by a smaller one any more. */
export const PATIENCE = 10 * 60_000
const ROOM = ['cores', 'memory', 'processor', 'turns'] // what a command waits for that nobody holds
const FRESH = 60_000 // a command this young has not taken its memory yet, so it is not in what is read
const LEASE = 30 // minutes

/** What a command is, by its words. */
export const kindOf = (command) => (/e2e|end-to-end|playwright|cypress|maestro|detox/i.test(command) ? 'e2e' : /\btests?\b|jest|vitest|pytest|nextest/i.test(command) ? 'test' : 'build')

/**
 * The folder of the turns, this user's own. The temp folder may be everyone's, so one that is a link,
 * that another user made, or that others can write in is refused: a file in it could be a trap.
 */
export function heavyDir() {
  const uid = process.getuid?.() ?? 'user', dir = process.env.GRIMOIRE_HEAVY_DIR || path.join(tmpdir(), `grimoire-heavy-${uid}`)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const s = lstatSync(dir)
  if (!s.isDirectory() || (uid !== 'user' && (s.uid !== uid || (s.mode & 0o022) !== 0))) throw new Error(`${dir} is not a folder of this user's own: remove it, or set GRIMOIRE_HEAVY_DIR`)
  return dir
}

// ─────────────────────────── the machine ───────────────────────────
/** GB of memory a new process can have. What the system calls free is far less: it counts out what it only keeps in case. */
function ramFree() {
  if (process.platform === 'darwin') {
    const left = Number(spawnSync('sysctl', ['-n', 'kern.memorystatus_level'], { encoding: 'utf8', timeout: 5000 }).stdout)
    if (left > 0) return (totalmem() * left) / 100 / GB
  }
  try { return Number(/^MemAvailable:\s+(\d+)/m.exec(readFileSync('/proc/meminfo', 'utf8'))[1]) / 1024 ** 2 } catch { return freemem() / GB }
}
const ticks = () => cpus().reduce((a, c) => { for (const [k, v] of Object.entries(c.times)) { a.all += v; if (k === 'idle') a.idle += v } return a }, { all: 0, idle: 0 })
/** { cores, idle: 0 to 1, load, ramFree, ramTotal, diskFree }, the processor read over a second. GRIMOIRE_MACHINE gives one instead, for the tests. */
export async function readMachine(root = '.') {
  if (process.env.GRIMOIRE_MACHINE) return JSON.parse(process.env.GRIMOIRE_MACHINE)
  const a = ticks()
  await new Promise((r) => setTimeout(r, 1000))
  const b = ticks(), d = statfsSync(root)
  return { cores: availableParallelism(), idle: b.all > a.all ? (b.idle - a.idle) / (b.all - a.all) : 1, load: loadavg()[0], ramFree: ramFree(), ramTotal: totalmem() / GB, diskFree: (d.bavail * d.bsize) / GB }
}

// ─────────────────────────── the book ───────────────────────────
const EMPTY = { jobs: [], leases: [], first: [], seen: {} }
/** The book as it is, without those whose process is gone or whose time is up. */
export function readBook(dir = heavyDir(), now = Date.now()) {
  const file = path.join(dir, 'turns.json')
  let b
  try { b = lstatSync(file).isFile() ? JSON.parse(readFileSync(file, 'utf8')) : EMPTY } catch { b = EMPTY }
  const list = (v) => (Array.isArray(v) ? v : [])
  const jobs = list(b.jobs).filter((j) => !gone(j.held))
  // a hold lasts while a command of its holder runs, or waits for room alone. One that waits for a thing
  // another holds lets it run out: two that wait for each other would hold on for ever
  return { jobs, leases: list(b.leases).filter((l) => l.until > now || jobs.some((j) => !j.hold && j.who === l.who && (j.at || ROOM.includes(j.on)))), first: list(b.first), seen: b.seen && typeof b.seen === 'object' ? b.seen : {} }
}
/** Changes the book, alone: `fn(book)` returns what this returns. */
export function withBook(fn, dir = heavyDir()) {
  return withLock(path.join(dir, 'turns.lock'), () => {
    const book = readBook(dir), out = fn(book), tmp = path.join(dir, `turns.json.${process.pid}`)
    rmSync(tmp, { force: true })
    writeFileSync(tmp, JSON.stringify(book), { flag: 'wx', mode: 0o600 }) // made new, never through a link that is there
    renameSync(tmp, path.join(dir, 'turns.json'))
    return out
  }, (file) => { throw new Error(`${file} is held by another command`) })
}

// ─────────────────────────── who may start ───────────────────────────
const about = (j, now) => `${j.who ? `${j.who}, ` : ''}${j.what}${j.at ? `, for ${Math.max(1, Math.round((now - j.at) / 60_000))} min` : ''}`
/** How many may use a thing at once: one, unless the project's config says more. */
const seats = (name, shares) => (Number.isInteger(shares?.[name]) && shares[name] > 0 ? shares[name] : 1)
/** Who holds a thing: each command that uses it, and each lease on it, but `who`'s own lease, or one whose holder runs such a command. */
const holders = (name, jobs, leases, who, now) => {
  const on = jobs.filter((j) => j.uses.includes(name))
  return [...on.map((j) => about(j, now)), ...leases.filter((l) => l.name === name && l.who !== who && !on.some((j) => j.who === l.who)).map((l) => `${l.who}, until ${new Date(l.until).toTimeString().slice(0, 5)}`)]
}
/** Why a command cannot start beside those that run, or null. */
function blocked(job, running, book, m, now) {
  for (const name of job.uses) {
    const by = holders(name, running, book.leases, job.who, now)
    if (by.length >= seats(name, job.shares)) return { on: name, why: `${name} is held by ${by.join('; ')}` }
  }
  if (job.hold) return null // it takes a thing, and nothing of the machine
  running = running.filter((j) => !j.hold)
  if (job.max && running.length >= job.max) return { on: 'turns', why: `${running.length} at a time: ${running.map((j) => about(j, now)).join('; ')}` }
  if (m.diskFree < job.needs.disk + FLOOR.disk) return { on: 'disk', why: `${Math.round(m.diskFree)} GB of disk left, and it needs ${job.needs.disk}: tidy up first` }
  if (!running.length) return null // one always goes: whatever else fills the machine is not ours to wait for
  const cores = running.reduce((n, j) => n + j.needs.cores, 0)
  if (cores + job.needs.cores > m.cores) return { on: 'cores', why: `${cores} of ${m.cores} cores are taken by ${running.map((j) => about(j, now)).join('; ')}` }
  const promised = running.filter((j) => now - j.at < FRESH).reduce((n, j) => n + j.needs.ram, 0)
  if (m.ramFree - promised < job.needs.ram + FLOOR.ram) return { on: 'memory', why: `${Math.round(m.ramFree - promised)} GB of memory left, and it needs ${job.needs.ram}` }
  if (m.idle < FLOOR.idle) return { on: 'processor', why: `the processor is ${Math.round((1 - m.idle) * 100)}% busy` }
  return null
}
/** Those that wait, in the order they go: whom the conductor put first, then the oldest. */
export function queueOf(book) {
  const rank = (j) => { const i = book.first.indexOf(j.who); return i < 0 ? book.first.length : i }
  return book.jobs.filter((j) => !j.at).sort((a, b) => rank(a) - rank(b) || a.since - b.since)
}
/**
 * May this command start now? Null, or { on, why }. A small one passes a big one that does not fit yet,
 * so the machine stays full, until the big one has waited long, or was put first: then it is next.
 */
export function whyWait(held, book, m, now = Date.now()) {
  let running = book.jobs.filter((j) => j.at)
  const kept = []
  for (const j of queueOf(book)) {
    const stop = blocked(j, running, book, m, now)
    const before = stop ? null : kept.find((k) => !['disk'].includes(k.on) && (k.names ? j.uses.some((u) => k.names.includes(u)) : !j.hold)
      // it waits for what this one holds: held back too, neither would ever move
      && !(k.names && book.leases.some((l) => l.who === j.who && k.names.includes(l.name))))
    if (j.held === held) return stop ?? (before ? { on: 'its turn', why: `after ${about(before.job, now)}, which waits for ${before.on}` } : null)
    if (!stop && !before) { running = [...running, { ...j, at: now }]; continue }
    if (stop && (now - j.since > PATIENCE || book.first.includes(j.who))) kept.push({ job: j, on: stop.on, names: j.uses.includes(stop.on) ? [stop.on] : null })
  }
  return null
}

// ─────────────────────────── what a command needs ───────────────────────────
/** What a command needs: what was asked, else what it used here before, else its kind's. */
export function needsOf(key, kind, asked, seen, cores) {
  const k = KINDS[kind], was = seen[key]
  // never under half its kind: what it hands to a daemon or a container is not seen
  const known = was ? { cores: Math.min(cores, Math.max(Math.ceil(k.cores / 2), Math.ceil(was.cores))), ram: Math.max(Math.ceil(k.ram / 2), Math.ceil(was.ram * 1.2)), disk: k.disk } : k
  return { cores: Math.min(cores, asked.cores ?? known.cores), ram: asked.ram ?? known.ram, disk: asked.disk ?? known.disk }
}
/** What a process and all it started use now: { cores, ram }. Null when `ps` cannot say. */
export function usageOf(pid) {
  const r = spawnSync('ps', ['-axo', 'pid=,ppid=,rss=,pcpu='], { encoding: 'utf8', timeout: 5000, maxBuffer: 16 * 1024 * 1024 })
  if (r.status !== 0) return null
  const rows = r.stdout.trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number)), kids = new Map()
  for (const row of rows) kids.set(row[1], [...(kids.get(row[1]) ?? []), row])
  const out = { cores: 0, ram: 0 }, todo = rows.filter((x) => x[0] === pid), met = new Set()
  while (todo.length) { const x = todo.pop(); if (met.has(x[0])) continue; met.add(x[0]); out.ram += x[2] / 1024 ** 2; out.cores += x[3] / 100; todo.push(...(kids.get(x[0]) ?? [])) }
  return out
}
/** Keeps what a command used. The most it ever used counts, but an old peak fades. */
export function remember(seen, key, used) {
  const was = seen[key], mix = (a, b) => Math.round(Math.max(b, a === undefined ? 0 : (a + b) / 2) * 10) / 10
  delete seen[key]
  seen[key] = { cores: mix(was?.cores, used.cores), ram: mix(was?.ram, used.ram), secs: Math.round(used.secs), runs: (was?.runs ?? 0) + 1 }
  for (const old of Object.keys(seen).slice(0, -200)) delete seen[old]
}

// ─────────────────────────── a thing held outside of a command ───────────────────────────
/** An entry that waits for `name`, in the same queue as the commands. */
export const holdJob = (name, who, held, shares = {}, now = Date.now()) => ({ who, held, what: `takes ${name}`, kind: 'device', uses: [name], max: null, shares, needs: { cores: 0, ram: 0, disk: 0 }, since: now, at: null, hold: true })
/**
 * Holds `name` for the entry's holder when its turn has come: { until } or { why }. Its holder may keep it
 * longer, but not when another one waits for it: { until, last: true } then says until when it has it.
 */
export function lease(job, { minutes = LEASE } = {}, dir = heavyDir()) {
  const [name] = job.uses
  return withBook((book) => {
    const now = Date.now(), until = now + minutes * 60_000, mine = book.leases.find((l) => l.name === name && l.who === job.who)
    const others = queueOf(book).filter((j) => j.held !== job.held && j.who !== job.who && j.uses.includes(name))
    if (mine) {
      if (others.length) return { until: mine.until, last: true, why: `${others.map((j) => j.who ?? j.what).join(', ')} waits for it` }
      mine.until = until
      return { until }
    }
    if (!book.jobs.some((j) => j.held === job.held && j.hold)) book.jobs.push(job)
    const stop = whyWait(job.held, book, { cores: Infinity, idle: 1, ramFree: Infinity, diskFree: Infinity }, now)
    if (stop) return { why: stop.why }
    book.jobs = book.jobs.filter((j) => j.held !== job.held)
    book.leases.push({ name, who: job.who, until })
    return { until }
  }, dir)
}
/** Leaves the queue. */
export const stopWaiting = (held, dir = heavyDir()) => withBook((book) => { book.jobs = book.jobs.filter((j) => j.held !== held) }, dir)
/** Gives back `name`, or all that `who` holds. `over`: its piece is, so its place before the others goes too. Returns the names. */
export function giveBack(who, name = null, { over = false } = {}, dir = heavyDir()) {
  if (!existsSync(path.join(dir, 'turns.json'))) return []
  return withBook((book) => {
    const mine = book.leases.filter((l) => l.who === who && (name === null || l.name === name))
    book.leases = book.leases.filter((l) => !mine.includes(l))
    if (over) book.first = book.first.filter((f) => f !== who)
    return mine.map((l) => l.name)
  }, dir)
}
