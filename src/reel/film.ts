// reel · film: a native iOS app's user flow, filmed on the simulator while its UI test replays it
// (spec D13). Filming again replays the test and costs no tokens.
//
//   reel film ios --project <path> --scheme <name> --test <flow test> --device <name> --out <clip.mp4>
//      1. the simulator: --device names it (its name, its UDID, or `booted`); one that is shut down is
//         booted first (xcrun simctl bootstatus -b), as xcodebuild would boot it;
//      2. `xcrun simctl io <udid> recordVideo` starts, and the film waits for its "Recording started"
//         (simctl prints it once the first frame is processed), REEL_FILM_START_TIMEOUT seconds at most
//         (60 by default): a recorder that never starts is named, and the test never runs;
//      3. `xcodebuild test -only-testing:<flow test>` replays the flow on that simulator, with parallel
//         testing off so no clone of it runs the test, REEL_FILM_TIMEOUT minutes at most (30). It runs
//         with NSUnbufferedIO=YES: into a pipe, its output would come in blocks, late, and each test
//         case's lines are timed as they come;
//      4. the recording stops with SIGINT, and the film waits until simctl exits: the movie is finalized;
//      5. the movie is trimmed to the test case's span, from its "started" line to its "passed" line,
//         re-encoded in H.264 by FFmpeg at -threads 4, written under a temporary name and renamed.
//      A failed test stops the recording too, keeps no clip, and names its failure. Exit 0 when the
//      clip is stored, 1 when the film failed, 2 on a bad call.
//
// The machine is shared: the film first waits on REEL_WAIT_LOCKS, as a render does (the CLI's wait).
// Every child (simctl, xcodebuild, FFmpeg) runs in its own process group and is held (held.ts): SIGINT
// or SIGTERM kills them all, and removes the work folder and the partial clip.
import { spawn, spawnSync } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { dropPath, holdChild, holdPath, killNow, stopping } from './held.ts'

export const FILM_USAGE = 'reel film ios --project <path> --scheme <name> --test <flow test> --device <name> --out <clip.mp4>'
const FILM_THREADS = '4' // FFmpeg's threads: the machine is shared
const FILM_FPS = 30
const FILM_LEAD = 0.5 // seconds kept before the test case starts
const FILM_TAIL = 1 // seconds kept after it ends
const FILM_STOP_MS = 60000 // how long simctl may take to finalize the movie after SIGINT
const FILM_BOOT_MS = 5 * 60000

/** What `reel film ios` films. */
export type FilmIos = { project: string; scheme: string; test: string; device: string; out: string }
type FilmLog = (line: string) => void
type FilmDeps = { env: NodeJS.ProcessEnv; log: FilmLog; wait?: () => Promise<number | null> }

/** The options of `reel film ios` (argv after `film ios`), or the problem with them. */
export function filmArgs(argv: readonly string[]): { film: FilmIos | null; problem: string | null } {
  const names: Record<string, keyof FilmIos> = { '--project': 'project', '--scheme': 'scheme', '--test': 'test', '--device': 'device', '--out': 'out' }
  const got: Partial<FilmIos> = {}
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i]!
    const value = argv[i + 1]
    const key = Object.hasOwn(names, flag) ? names[flag] : undefined
    if (!key) return { film: null, problem: `${flag} is not an option of film ios` }
    if (value === undefined || value.startsWith('--') || value.trim() === '') return { film: null, problem: `${flag} needs a value` }
    if (got[key] !== undefined) return { film: null, problem: `${flag} is given twice` }
    got[key] = value
  }
  const absent = Object.keys(names).filter((flag) => got[names[flag]!] === undefined)
  if (absent.length > 0) return { film: null, problem: `film ios needs ${absent.join(', ')}` }
  const film = got as FilmIos
  if (!/\.(xcodeproj|xcworkspace)\/?$/.test(film.project)) return { film: null, problem: `--project ${film.project}: an .xcodeproj or an .xcworkspace` }
  if (!/^[^/\s]+\/[^/\s]+(\/[^/\s]+)?$/.test(film.test)) return { film: null, problem: `--test ${film.test}: the flow's UI test as -only-testing names it, <target>/<class>[/<method>]` }
  if (!film.out.endsWith('.mp4')) return { film: null, problem: `--out ${film.out}: the clip is an .mp4 file` }
  return { film, problem: null }
}

/** How long the recorder may take to start (REEL_FILM_START_TIMEOUT, seconds) and the test to run (REEL_FILM_TIMEOUT, minutes). Throws on a value that is no number above 0. */
export function filmTimeouts(env: NodeJS.ProcessEnv): { startMs: number; testMs: number } {
  const read = (name: string, fallback: number, unit: number, what: string): number => {
    const raw = env[name]
    if (raw === undefined || raw.trim() === '') return fallback * unit
    const n = Number(raw)
    if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} is a number of ${what} above 0, not "${raw}"`)
    return n * unit
  }
  return { startMs: read('REEL_FILM_START_TIMEOUT', 60, 1000, 'seconds'), testMs: read('REEL_FILM_TIMEOUT', 30, 60000, 'minutes') }
}

type FilmDevice = { udid: string; name: string; state: string }

/**
 * The simulator `want` names in `xcrun simctl list devices available -j`'s output: its UDID, its name
 * (a booted one first), or `booted` (the first booted one). A string says why none is found.
 */
export function filmDevice(listJson: string, want: string): FilmDevice | string {
  let all: FilmDevice[] = []
  try {
    const parsed = JSON.parse(listJson) as { devices?: Record<string, { udid?: unknown; name?: unknown; state?: unknown; isAvailable?: unknown }[]> }
    all = Object.values(parsed.devices ?? {})
      .flat()
      .filter((d) => d.isAvailable !== false && typeof d.udid === 'string' && typeof d.name === 'string')
      .map((d) => ({ udid: d.udid as string, name: d.name as string, state: typeof d.state === 'string' ? d.state : '' }))
  } catch {
    return 'xcrun simctl list printed no device list'
  }
  const names = all.length ? all.map((d) => `${d.name} (${d.state.toLowerCase() || 'state unknown'})`).join(', ') : 'none'
  const booted = (d: FilmDevice) => d.state === 'Booted'
  if (want === 'booted') return all.find(booted) ?? `no simulator is booted: name one with --device (available: ${names})`
  const byUdid = all.find((d) => d.udid.toLowerCase() === want.toLowerCase())
  if (byUdid) return byUdid
  const byName = all.filter((d) => d.name === want)
  return byName.find(booted) ?? byName[0] ?? `no available simulator is called "${want}" (available: ${names})`
}

/** A child in its own process group, held, its output read line by line (the last 400 lines kept). */
type FilmChild = { child: ChildProcess; lines: string[]; ended: Promise<{ code: number | null; signal: string | null; error: string | null }> }
function filmSpawn(cmd: string, args: string[], env: NodeJS.ProcessEnv, onLine: (line: string, at: number) => void = () => {}): FilmChild {
  const child = spawn(cmd, args, { env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  holdChild(child, true)
  const lines: string[] = []
  const keep = (line: string) => {
    lines.push(line)
    if (lines.length > 400) lines.shift()
    onLine(line, performance.now())
  }
  for (const stream of [child.stdout, child.stderr]) {
    let buf = ''
    stream?.on('data', (d) => {
      buf += String(d)
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        keep(buf.slice(0, i).replace(/\r$/, ''))
        buf = buf.slice(i + 1)
      }
    })
    stream?.on('end', () => {
      if (buf) keep(buf)
      buf = ''
    })
  }
  const ended = new Promise<{ code: number | null; signal: string | null; error: string | null }>((done) => {
    child.once('error', (e) => done({ code: null, signal: null, error: e.message }))
    child.once('close', (code, signal) => done({ code, signal, error: null }))
  })
  return { child, lines, ended }
}

/** Resolves after `ms` to the string 'timeout'; its timer never holds the process open. */
const filmAfter = (ms: number): Promise<'timeout'> => new Promise((done) => setTimeout(() => done('timeout'), ms).unref())

/** Sends `signal` to a child's whole process group (simctl may run under xcrun). */
function filmSignal(c: FilmChild, signal: NodeJS.Signals): void {
  try {
    if (c.child.pid) process.kill(-c.child.pid, signal)
  } catch {
    c.child.kill(signal)
  }
}

const filmTail = (lines: readonly string[], n = 3): string => lines.filter((l) => l.trim()).slice(-n).map((l) => l.trim().slice(0, 200)).join(' | ') || 'it printed nothing'
const TEST_STARTED = /^\s*Test [Cc]ase '.+' started/
const TEST_ENDED = /^\s*Test [Cc]ase '.+' (passed|failed|skipped)/
const TEST_FAILURE = /: error: |^\s*Test [Cc]ase '.+' failed|\*\* TEST FAILED \*\*|^\s*Testing failed:|^\s*xcodebuild: error:/

/** What a failed xcodebuild test said: its errors and failed cases, five lines at most. */
function filmFailure(lines: readonly string[]): string {
  const said = [...new Set(lines.filter((l) => TEST_FAILURE.test(l)).map((l) => l.trim().slice(0, 240)))].slice(0, 5)
  return said.length ? said.join(' | ') : filmTail(lines)
}

/** FFmpeg, held: rejects with its error output. */
function filmFfmpeg(args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], { env, stdio: ['ignore', 'ignore', 'pipe'] })
    holdChild(child)
    let err = ''
    child.stderr.on('data', (d) => {
      if (err.length < 1 << 16) err += d
    })
    child.once('error', (e) => fail(new Error(`FFmpeg did not run (${e.message}): install it, e.g. brew install ffmpeg`)))
    child.once('close', (code, signal) => (code === 0 ? done() : fail(new Error(`ffmpeg failed${signal ? ` (${signal})` : ''}: ${err.trim()}`))))
  })
}

const filmSeconds = (file: string, env: NodeJS.ProcessEnv): number => Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { env, encoding: 'utf8' }).stdout?.trim() ?? NaN)

/** Films one flow. Resolves to the exit code: 0 stored, 1 failed, 2 a bad call. */
export async function filmIos(f: FilmIos, { env, log, wait }: FilmDeps): Promise<number> {
  const project = resolve(f.project)
  const out = resolve(f.out)
  if (!existsSync(project)) {
    log(`reel: --project ${f.project}: no such project`)
    return 2
  }
  let limits: { startMs: number; testMs: number }
  try {
    limits = filmTimeouts(env)
  } catch (error) {
    log(`reel: ${(error as Error).message}`)
    return 2
  }
  if (wait) {
    const waited = await wait()
    if (waited !== null) return waited
  }
  const work = mkdtempSync(join(tmpdir(), 'reel-film-'))
  holdPath(work)
  mkdirSync(dirname(out), { recursive: true })
  const temp = join(dirname(out), `.${basename(out, '.mp4')}.${process.pid}.part.mp4`)
  holdPath(temp)
  const children: FilmChild[] = []
  try {
    // 1. the simulator
    const list = spawnSync('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], { env, encoding: 'utf8', timeout: 60000 })
    if (list.error || list.status !== 0) throw new Error(`xcrun simctl list did not run (${list.error?.message ?? filmTail((list.stderr ?? '').split('\n'))}): install Xcode, and select it with xcode-select`)
    const device = filmDevice(list.stdout, f.device)
    if (typeof device === 'string') throw new Error(device)
    if (device.state !== 'Booted') {
      log(`reel: booting ${device.name} (${device.udid})`)
      const boot = filmSpawn('xcrun', ['simctl', 'bootstatus', device.udid, '-b'], env)
      children.push(boot)
      const booted = await Promise.race([boot.ended, filmAfter(FILM_BOOT_MS)])
      if (booted === 'timeout') throw new Error(`${device.name} did not boot within ${FILM_BOOT_MS / 60000} min`)
      if (booted.code !== 0) throw new Error(`${device.name} did not boot: ${booted.error ?? filmTail(boot.lines)}`)
    }

    // 2. the recording, and its "Recording started"
    const raw = join(work, 'flow.mov')
    log(`reel: recording ${device.name} (${device.udid})`)
    let startedAt = 0
    let started: () => void = () => {}
    const startedOnce = new Promise<'started'>((done) => (started = () => done('started')))
    const recorder = filmSpawn('xcrun', ['simctl', 'io', device.udid, 'recordVideo', '--codec=h264', '--force', raw], env, (line, at) => {
      if (!startedAt && /Recording started/.test(line)) {
        startedAt = at
        started()
      }
    })
    children.push(recorder)
    const start = await Promise.race([startedOnce, recorder.ended.then(() => 'ended' as const), filmAfter(limits.startMs)])
    if (start === 'timeout') throw new Error(`the recorder did not start within ${limits.startMs / 1000} s: xcrun simctl io recordVideo printed no "Recording started" (REEL_FILM_START_TIMEOUT sets the wait): ${filmTail(recorder.lines)}`)
    if (start === 'ended') throw new Error(`the recorder stopped before it started: ${filmTail(recorder.lines)}`)

    // 3. the test replays the flow
    log(`reel: the recording started; replaying ${f.test}`)
    // when the test case started and ended, as xcodebuild printed it
    const marks: { start: number | null; end: number | null } = { start: null, end: null }
    const projectFlag = project.replace(/\/$/, '').endsWith('.xcworkspace') ? '-workspace' : '-project'
    const xcodebuild = filmSpawn('xcodebuild', ['test', projectFlag, project, '-scheme', f.scheme, '-destination', `platform=iOS Simulator,id=${device.udid}`, `-only-testing:${f.test}`, '-parallel-testing-enabled', 'NO'], { ...env, NSUnbufferedIO: 'YES' }, (line, at) => {
      if (marks.start === null && TEST_STARTED.test(line)) marks.start = at
      if (TEST_ENDED.test(line)) marks.end = at
    })
    children.push(xcodebuild)
    const ran = await Promise.race([xcodebuild.ended, recorder.ended.then(() => 'recorder' as const), filmAfter(limits.testMs)])
    if (ran === 'recorder') throw new Error(`the recording stopped before the test ended: ${filmTail(recorder.lines)}`)
    if (ran === 'timeout') throw new Error(`the test did not end within ${limits.testMs / 60000} min (REEL_FILM_TIMEOUT sets the limit)`)

    // 4. the recording stops, and simctl finalizes the movie
    filmSignal(recorder, 'SIGINT')
    const stopped = await Promise.race([recorder.ended, filmAfter(FILM_STOP_MS)])
    if (stopped === 'timeout') throw new Error(`the recording was not finalized within ${FILM_STOP_MS / 1000} s of SIGINT`)
    if (ran.code !== 0) throw new Error(`the flow's test failed: xcodebuild test exited ${ran.code ?? ran.error ?? ran.signal}, so no clip is kept: ${ran.error ?? filmFailure(xcodebuild.lines)}`)
    if (!existsSync(raw) || statSync(raw).size === 0) throw new Error(`the recorder wrote no movie (it exited ${stopped.code ?? stopped.signal}): ${filmTail(recorder.lines)}`)

    // 5. the clip: the test case's span, in H.264
    const from = marks.start !== null ? Math.max(0, (marks.start - startedAt) / 1000 - FILM_LEAD) : 0
    const to = marks.end !== null ? (marks.end - startedAt) / 1000 + FILM_TAIL : null
    if (marks.start === null) log(`reel: no test case's start was seen in xcodebuild's output: the clip is not trimmed`)
    const span = to !== null && to > from ? ['-t', (to - from).toFixed(3)] : []
    await filmFfmpeg(['-ss', from.toFixed(3), '-i', raw, ...span, '-vf', `fps=${FILM_FPS},scale=w=-2:h='trunc(min(ih,1280)/2)*2'`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-an', '-movflags', '+faststart', '-threads', FILM_THREADS, '-f', 'mp4', temp], env)
    renameSync(temp, out)
    console.log(`reel: filmed ${out} (${filmSeconds(out, env).toFixed(1)} s of ${f.test})`)
    return 0
  } catch (error) {
    // stopped by a signal: the stop says so, and removes what is held
    if (!stopping()) log(`reel: the film failed: ${(error as Error).message}`)
    return 1
  } finally {
    if (!stopping()) for (const c of children) killNow(c.child)
    rmSync(temp, { force: true })
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    dropPath(temp)
    dropPath(work)
  }
}

/** `reel film …` (argv after `film`). Resolves to the exit code. */
export async function filmMain(argv: readonly string[], deps: FilmDeps): Promise<number> {
  if (argv[0] !== 'ios') {
    deps.log(`reel: film ${argv[0] ?? ''}: only ios is filmed (a web flow is a walk: reel walk <walk.json> <out.mp4>)\nusage: ${FILM_USAGE}`)
    return 2
  }
  const { film, problem } = filmArgs(argv.slice(1))
  if (!film) {
    deps.log(`reel: ${problem}\nusage: ${FILM_USAGE}`)
    return 2
  }
  return filmIos(film, deps)
}
