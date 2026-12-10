// reel · the pinned tools (spec D16). A video is only as steady as the tools under it: Chrome
// updates itself, and an FFmpeg, Node or Kitten update can change a video with no error at all.
//
// `reel check` records their versions in <user cache>/grimoire/reel/tools.json. The first check
// renders the reference reel (tools/reel/reference.json: every scene kind, silent, quick) and stores
// it beside tools.json. When a version changes, it renders the reference again and compares each
// scene's frames with the stored ones, through FFmpeg's ssim filter:
//   - at 0.98 or above for every scene, the new versions are recorded, and the new frames become the
//     reference;
//   - below, the check fails, naming the tools and the scenes. Nothing is recorded, and the new
//     frames are kept beside the reference (reference.failed.mp4), to watch. The fix is a grimoire
//     change.
// Grimoire's own engine is pinned too, by a hash of the built engine and of reference.json. When it
// changes and the tools do not, the reference is rendered and stored again: the tools are those last
// checked, so the new frames are the engine's own.
// `reel render` runs the same check first. Reading four versions is cheap; the reference renders only
// when something changed. To accept frames that differ as they are, the owner removes tools.json:
// the next check stores the reference again.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ToolMissing, findChrome, userCacheBase } from './chrome.ts'
import { dropPath, holdChild, holdPath, stopping } from './held.ts'
import type { Reel } from './types.ts'
import { findKitten } from './voice.ts'

/** The lowest SSIM a scene of the reference may have against the stored one (spec D16). */
export const SSIM_FLOOR = 0.98
/** The reference reel, beside the engine. */
export const REFERENCE_REEL = fileURLToPath(new URL('./reference.json', import.meta.url))
/** The built engine every command runs: its hash pins grimoire's own code. */
const ENGINE_FILE = fileURLToPath(import.meta.url)
/** The reference's clips: FFmpeg's test sources, made at each check, one per clip the reel names. */
const REFERENCE_SOURCES = ['testsrc', 'testsrc2', 'smptebars']
const REFERENCE_CLIP_SECONDS = 1
/**
 * The reference's still pictures, made at each check (spec D11): a phone screen, one frame of a test
 * source, before; the same frame after, with one box drawn on it. Of one size and differing in one
 * box, so the page draws its ring and the check pins it.
 */
const REFERENCE_STILL = 'testsrc=size=180x320:rate=10'
const REFERENCE_STILL_CHANGES = [null, 'drawbox=x=36:y=150:w=72:h=40:color=0x2a6fdb:t=fill']
const PIN_THREADS = '4' // FFmpeg's threads: the machine is shared
const STORED_MP4 = 'reference.mp4'
const FAILED_MP4 = 'reference.failed.mp4'

/** The versions a render depends on. Kitten's is null when it is not installed. */
export type ToolVersions = { chrome: string; ffmpeg: string; node: string; kitten: string | null }
export const TOOL_NAMES = ['chrome', 'ffmpeg', 'node', 'kitten'] as const
type ToolName = (typeof TOOL_NAMES)[number]
/** A scene of a reference render: where it starts and how long it lasts, in frames. */
export type ReferenceScene = { scene: string; kind: string; start: number; frames: number }
/** tools.json: the versions last checked, the engine they were checked with, and the stored reference. */
export type PinnedTools = { schema: 1; checked: string; tools: ToolVersions; engine: string; reference: { file: string; fps: number; scenes: ReferenceScene[] } }
/** A tool whose version changed since the last check. */
export type ToolChange = { tool: ToolName; was: string | null; now: string | null }
/** One scene compared: FFmpeg's mean SSIM over its frames (`All`), and why it differs, when it does. */
export type SceneCompare = { scene: string; kind: string; ssim: number | null; differs: string | null }
/** What a check found. `waited`: the wait on the machine ended with an exit code. */
export type ToolsCheck =
  | { state: 'unchanged'; pinned: PinnedTools }
  | { state: 'stored'; why: string; pinned: PinnedTools }
  | { state: 'passed'; changes: ToolChange[]; engineChanged: boolean; scenes: SceneCompare[]; pinned: PinnedTools }
  | { state: 'failed'; changes: ToolChange[]; engineChanged: boolean; scenes: SceneCompare[]; kept: string; stored: string }
  | { state: 'waited'; code: number }

/** Renders a storyboard into an MP4, with no check of its own: the engine's render. Resolves to its exit code. */
export type RenderReel = (reelFile: string, out: string) => Promise<number>
/** Waits on the machine's locks. Resolves to null, or to the exit code when the wait failed. */
export type WaitOnLocks = () => Promise<number | null>

/** Where the check keeps tools.json and the reference: <user cache>/grimoire/reel. */
export const pinsDir = (env: NodeJS.ProcessEnv): string => join(userCacheBase(env), 'grimoire', 'reel')
/** tools.json, the versions last checked. */
export const toolsFile = (env: NodeJS.ProcessEnv): string => join(pinsDir(env), 'tools.json')

/** Chrome's version, as it prints it: `Google Chrome 142.0.7444.176`. Throws when it does not run. */
export function chromeVersion(bin: string, env: NodeJS.ProcessEnv): string {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8', env, timeout: 30000 })
  const line = (r.stdout ?? '').split('\n').map((l) => l.trim()).find(Boolean)
  if (r.error || r.status !== 0 || !line) throw new Error(`Chrome gave no version: ${bin} --version ${r.error ? `did not run (${r.error.message})` : r.status !== 0 ? `exited ${r.status ?? r.signal}` : 'printed nothing'}`)
  return line
}

const NO_FFMPEG = 'FFmpeg is not installed (no ffmpeg on PATH): install it, e.g. brew install ffmpeg'
const enoent = (e: unknown): boolean => (e as NodeJS.ErrnoException | undefined)?.code === 'ENOENT'

/** FFmpeg's version, from its first line: `ffmpeg version 4.4.8 …` gives 4.4.8. Throws ToolMissing when there is no FFmpeg, else when it does not run. */
export function ffmpegRelease(env: NodeJS.ProcessEnv): string {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-version'], { encoding: 'utf8', env, timeout: 30000 })
  if (enoent(r.error)) throw new ToolMissing(NO_FFMPEG)
  if (r.error || r.status !== 0) throw new Error(`FFmpeg did not run (${r.error?.message ?? `exit ${r.status ?? r.signal}`}): install it, e.g. brew install ffmpeg`)
  const version = /ffmpeg version (\S+)/.exec(r.stdout ?? '')?.[1]
  if (!version) throw new Error(`FFmpeg gave no version: ffmpeg -version printed ${JSON.stringify((r.stdout ?? '').split('\n')[0] ?? '')}`)
  return version
}

/**
 * The versions a render depends on: Chrome (as the render finds it), FFmpeg (on PATH), the Node that
 * runs the engine, and Kitten (its installed.json's packages). Both Chrome and FFmpeg are looked for
 * before either fails: a ToolMissing names every one that is missing, so one install round fixes them.
 */
export function toolVersions(env: NodeJS.ProcessEnv, { node = process.version }: { node?: string } = {}): ToolVersions {
  const kitten = findKitten(env)
  const missing: string[] = []
  const found = <T>(read: () => T): T | null => {
    try {
      return read()
    } catch (error) {
      if (!(error instanceof ToolMissing)) throw error
      missing.push(error.message)
      return null
    }
  }
  const chrome = found(() => findChrome(env).path)
  const ffmpeg = found(() => ffmpegRelease(env))
  if (chrome === null || ffmpeg === null) throw new ToolMissing(missing.join('; '))
  return { chrome: chromeVersion(chrome, env), ffmpeg, node, kitten: 'why' in kitten ? null : kitten.version }
}

/** What names the engine: a hash of the built engine and of the reference reel. Another grimoire gives another id. */
export function engineId(files: readonly string[] = [ENGINE_FILE, REFERENCE_REEL]): string {
  const hash = createHash('sha256')
  for (const file of files) hash.update(readFileSync(file)).update('\0')
  return hash.digest('hex').slice(0, 16)
}

/** The tools whose version differs between two records. */
export function toolChanges(was: ToolVersions, now: ToolVersions): ToolChange[] {
  return TOOL_NAMES.filter((tool) => (was[tool] ?? null) !== (now[tool] ?? null)).map((tool) => ({ tool, was: was[tool] ?? null, now: now[tool] ?? null }))
}

/**
 * The mean SSIM from the summary line FFmpeg's ssim filter prints when it ends:
 * `[Parsed_ssim_4 @ 0x…] SSIM Y:0.998645 (28.68) U:0.998902 (29.59) V:0.999027 (30.12) All:0.998752 (29.04)`.
 * The last summary's `All` value; null when there is none, or when it is not a number.
 */
export function parseSsim(stderr: string): number | null {
  let all: number | null = null
  for (const m of stderr.matchAll(/\bSSIM\b[^\n]*?\bAll:\s*([0-9.]+|nan|inf)/gi)) {
    const value = Number(m[1])
    all = Number.isFinite(value) ? value : null
  }
  return all
}

/** Runs FFmpeg for the check, held so that a signal kills it. Resolves to its error output, where the ssim filter writes; rejects when it fails. */
function checkFfmpeg(args: string[], env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-hide_banner', '-nostats', ...args], { env, stdio: ['ignore', 'ignore', 'pipe'] })
    holdChild(child)
    let err = ''
    child.stderr.on('data', (d) => {
      if (err.length < 1 << 20) err += d
    })
    child.on('error', (e) => reject(enoent(e) ? new ToolMissing(NO_FFMPEG) : new Error(`FFmpeg did not run (${e.message}): install it, e.g. brew install ffmpeg`)))
    child.on('close', (code, signal) => {
      if (code === 0) resolve(err)
      else reject(new Error(`ffmpeg failed${signal ? ` (${signal})` : ''}: ${err.trim().split('\n').slice(-3).join(' ')}\n  ffmpeg ${args.join(' ')}`))
    })
  })
}

/** One scene's SSIM: its frames in `fresh` against the same scene's in `stored`, each from its own start, over the frames both have. */
export async function sceneSsim(fresh: string, stored: string, a: { start: number; frames: number }, b: { start: number; frames: number }, env: NodeJS.ProcessEnv): Promise<number | null> {
  const n = Math.min(a.frames, b.frames)
  if (n <= 0) return null
  const trim = (input: number, start: number, label: string) => `[${input}:v]trim=start_frame=${start}:end_frame=${start + n},setpts=PTS-STARTPTS[${label}]`
  const graph = `${trim(0, a.start, 'x')};${trim(1, b.start, 'y')};[x][y]ssim`
  return parseSsim(await checkFfmpeg(['-threads', PIN_THREADS, '-i', fresh, '-threads', PIN_THREADS, '-i', stored, '-filter_complex_threads', PIN_THREADS, '-filter_complex', graph, '-f', 'null', '-'], env))
}

const fourPlaces = (ssim: number | null): string => (ssim === null ? 'none' : ssim.toFixed(4))

/** Compares a fresh reference render with the stored one, scene by scene, in order. Logs each scene's SSIM. */
export async function compareReference(fresh: { file: string; scenes: readonly ReferenceScene[] }, stored: { file: string; scenes: readonly ReferenceScene[] }, env: NodeJS.ProcessEnv, log: (line: string) => void = () => {}): Promise<SceneCompare[]> {
  const out: SceneCompare[] = []
  const count = Math.max(fresh.scenes.length, stored.scenes.length)
  for (let i = 0; i < count; i++) {
    const a = fresh.scenes[i]
    const b = stored.scenes[i]
    if (!a || !b) {
      const only = (a ?? b) as ReferenceScene
      out.push({ scene: only.scene, kind: only.kind, ssim: null, differs: a ? 'the stored reference has no such scene' : 'the new render has no such scene' })
      continue
    }
    const ssim = await sceneSsim(fresh.file, stored.file, a, b, env)
    const differs =
      a.kind !== b.kind ? `its kind changed: ${b.kind} before, ${a.kind} now`
      : a.frames !== b.frames ? `its length changed: ${b.frames} frames before, ${a.frames} now`
      : ssim === null ? 'no frame could be compared'
      : ssim < SSIM_FLOOR ? `SSIM ${fourPlaces(ssim)}, under ${SSIM_FLOOR}`
      : null
    out.push({ scene: a.scene, kind: a.kind, ssim, differs })
    log(`reel check:   ${a.scene} (${a.kind}): SSIM ${fourPlaces(ssim)}${differs ? `: differs (${differs})` : ''}`)
  }
  return out
}

/** The clips a storyboard names: the compare scenes' two, and each clip scene's. */
function clipsOf(reel: Reel): string[] {
  const clips = new Set<string>()
  for (const chapter of reel.chapters)
    for (const scene of chapter.scenes) {
      if (scene.kind === 'compare') clips.add(scene.a.clip).add(scene.b.clip)
      if (scene.kind === 'clip') clips.add(scene.clip)
    }
  return [...clips]
}

/** The still pictures a storyboard names: each stills scene's two. */
function stillsOf(reel: Reel): string[] {
  const stills = new Set<string>()
  for (const chapter of reel.chapters)
    for (const scene of chapter.scenes)
      if (scene.kind === 'stills') for (const side of [scene.a, scene.b]) if (side.image !== undefined) stills.add(side.image)
  return [...stills]
}

/** Renders the reference reel in `work`, its clips and still pictures made first by FFmpeg's test sources. Resolves to the MP4 and its scenes, from the render's report. */
async function renderReference(work: string, render: RenderReel, env: NodeJS.ProcessEnv, reelFile: string): Promise<{ file: string; fps: number; scenes: ReferenceScene[] }> {
  const reel = JSON.parse(readFileSync(reelFile, 'utf8')) as Reel
  const copy = join(work, 'reference.json')
  writeFileSync(copy, JSON.stringify(reel))
  for (const [i, clip] of clipsOf(reel).entries()) {
    const file = join(work, clip)
    mkdirSync(dirname(file), { recursive: true })
    const source = REFERENCE_SOURCES[i % REFERENCE_SOURCES.length]
    await checkFfmpeg(['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `${source}=size=320x180:rate=10`, '-t', String(REFERENCE_CLIP_SECONDS), '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-threads', PIN_THREADS, file], env)
  }
  for (const [i, still] of stillsOf(reel).entries()) {
    const file = join(work, still)
    mkdirSync(dirname(file), { recursive: true })
    const change = REFERENCE_STILL_CHANGES[i % REFERENCE_STILL_CHANGES.length]
    await checkFfmpeg(['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', REFERENCE_STILL, ...(change ? ['-vf', change] : []), '-frames:v', '1', '-threads', PIN_THREADS, file], env)
  }
  const file = join(work, STORED_MP4)
  const code = await render(copy, file)
  if (code !== 0) throw new Error(`the reference render failed (exit ${code})`)
  const report = JSON.parse(readFileSync(`${file}.report.json`, 'utf8')) as { fps: number; scenes: { scene: string; kind: string; start: number; sec: number }[] }
  const scenes = report.scenes.map((s) => ({ scene: s.scene, kind: s.kind, start: Math.round(s.start * report.fps), frames: Math.round(s.sec * report.fps) }))
  return { file, fps: report.fps, scenes }
}

/**
 * Puts a file into place under a temporary name, then renames it: a reader never sees half of it. The
 * part is removed whatever happens, the write or the rename failing, or a stop.
 */
function placeAtomic(to: string, part: string, write: (part: string) => void): void {
  holdPath(part)
  try {
    write(part)
    renameSync(part, to)
  } finally {
    rmSync(part, { force: true })
    dropPath(part)
  }
}

/** Copies a file into place, through placeAtomic. */
const placeFile = (from: string, to: string): void => placeAtomic(to, join(dirname(to), `.${process.pid}.${Date.now()}.part`), (part) => copyFileSync(from, part))

/** tools.json, when it holds a record; null when there is none, or it cannot be read. */
export function readPinned(env: NodeJS.ProcessEnv): PinnedTools | null {
  try {
    const pinned = JSON.parse(readFileSync(toolsFile(env), 'utf8')) as PinnedTools
    const tools = pinned?.tools as Record<string, unknown> | undefined
    const ok = pinned?.schema === 1 && typeof pinned.engine === 'string' && Array.isArray(pinned.reference?.scenes) && tools !== undefined && TOOL_NAMES.every((t) => typeof tools[t] === 'string' || (t === 'kitten' && tools[t] === null))
    return ok ? pinned : null
  } catch {
    return null
  }
}

/** Stores a fresh reference: the MP4, then tools.json, each renamed into place. A passing check also removes the last failure's frames. */
function storeReference(env: NodeJS.ProcessEnv, fresh: { file: string; fps: number; scenes: ReferenceScene[] }, tools: ToolVersions, engine: string, now: Date): PinnedTools {
  const dir = pinsDir(env)
  mkdirSync(dir, { recursive: true })
  placeFile(fresh.file, join(dir, STORED_MP4))
  const pinned: PinnedTools = { schema: 1, checked: now.toISOString(), tools, engine, reference: { file: STORED_MP4, fps: fresh.fps, scenes: fresh.scenes } }
  placeAtomic(toolsFile(env), `${toolsFile(env)}.${process.pid}.part`, (part) => writeFileSync(part, `${JSON.stringify(pinned, null, 1)}\n`))
  rmSync(join(dir, FAILED_MP4), { force: true })
  return pinned
}

const versionOf = (v: string | null): string => v ?? 'not installed'
/** `ffmpeg changed (4.4.8 → 7.1)`, for each tool that changed. */
export const changesLine = (changes: readonly ToolChange[]): string => changes.map((c) => `${c.tool} changed (${versionOf(c.was)} → ${versionOf(c.now)})`).join(', ')
const versionsLine = (tools: ToolVersions): string => TOOL_NAMES.map((t) => `${t} ${versionOf(tools[t])}`).join(', ')

/**
 * Why tools.json holds no record: there is none, it cannot be read, or an older grimoire wrote it
 * with other tools (Kokoro's, before Kitten). The reference is then stored again, compared with nothing.
 */
function noRecord(env: NodeJS.ProcessEnv): string {
  const file = toolsFile(env)
  if (!existsSync(file)) return 'no tools are recorded yet'
  try {
    const tools = (JSON.parse(readFileSync(file, 'utf8')) as { tools?: unknown } | null)?.tools
    if (tools !== null && typeof tools === 'object' && !Array.isArray(tools)) {
      const names = Object.keys(tools).sort()
      if (names.join() !== [...TOOL_NAMES].sort().join()) return `${file} was recorded by an older grimoire, with other tools (${names.join(', ')})`
    }
  } catch {
    // not JSON: unreadable
  }
  return `${file} cannot be read`
}

/**
 * The check. Reads the tools' versions (cheap) and compares them with tools.json. Only when a
 * version, the engine or the stored reference changed, it waits on the machine and renders the
 * reference: to store it (the first check, a new engine, a missing reference), or to compare it
 * with the stored one (a tool changed). `versions`, `engine` and `reference` stand in for the
 * machine's in tests.
 */
export async function checkTools({ env, log, render, wait, versions, engine, reference = REFERENCE_REEL, now = new Date() }: { env: NodeJS.ProcessEnv; log: (line: string) => void; render: RenderReel; wait: WaitOnLocks; versions?: ToolVersions; engine?: string; reference?: string; now?: Date }): Promise<ToolsCheck> {
  const tools = versions ?? toolVersions(env)
  const id = engine ?? engineId()
  const pinned = readPinned(env)
  const stored = join(pinsDir(env), STORED_MP4)
  const hasReference = existsSync(stored)
  const changes = pinned ? toolChanges(pinned.tools, tools) : []
  const engineChanged = pinned !== null && pinned.engine !== id
  if (pinned && hasReference && changes.length === 0 && !engineChanged) return { state: 'unchanged', pinned }

  const compare = pinned !== null && hasReference && changes.length > 0
  const why =
    !pinned ? noRecord(env)
    : !hasReference ? `the stored reference is missing (${stored})`
    : changes.length > 0 ? changesLine(changes)
    : 'grimoire\'s engine changed, and the tools did not'
  log(`reel check: ${why}: rendering the reference (${reference}) ${compare ? 'to compare its frames with the stored ones' : 'to store it'}`)
  const waited = await wait()
  if (waited !== null) return { state: 'waited', code: waited }
  const work = mkdtempSync(join(tmpdir(), 'reel-check-'))
  holdPath(work)
  try {
    const fresh = await renderReference(work, render, env, reference)
    if (!compare || !pinned) return { state: 'stored', why, pinned: storeReference(env, fresh, tools, id, now) }
    const scenes = await compareReference(fresh, { file: stored, scenes: pinned.reference.scenes }, env, log)
    if (scenes.every((s) => s.differs === null)) return { state: 'passed', changes, engineChanged, scenes, pinned: storeReference(env, fresh, tools, id, now) }
    const kept = join(pinsDir(env), FAILED_MP4)
    placeFile(fresh.file, kept)
    return { state: 'failed', changes, engineChanged, scenes, kept, stored }
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    dropPath(work)
  }
}

/** A check's verdict, in one line (a waited check has none). */
export function verdictLine(result: ToolsCheck, env: NodeJS.ProcessEnv): string {
  if (result.state === 'waited') return ''
  if (result.state === 'unchanged') return `reel check: the tools are unchanged since ${result.pinned.checked} (${versionsLine(result.pinned.tools)}): no render needed`
  if (result.state === 'stored') return `reel check: the reference is stored (${result.why}), with ${versionsLine(result.pinned.tools)}: recorded in ${toolsFile(env)}`
  if (result.state === 'passed') {
    const lowest = result.scenes.reduce<SceneCompare | null>((low, s) => (low === null || (s.ssim ?? 0) < (low.ssim ?? 0) ? s : low), null)
    return `reel check: passed: ${changesLine(result.changes)}, and every scene of the reference is at ${SSIM_FLOOR} or above${lowest ? ` (the lowest: ${lowest.scene}, ${lowest.kind}, ${fourPlaces(lowest.ssim)})` : ''}. The new versions are recorded in ${toolsFile(env)}, and the new frames are the reference.`
  }
  const differ = result.scenes.filter((s) => s.differs !== null)
  return [
    `reel check: failed: ${changesLine(result.changes)}, and ${differ.length} of ${result.scenes.length} scenes of the reference differ from the stored ones: ${differ.map((s) => `${s.scene} (${s.kind}): ${s.differs}`).join('; ')}.`,
    result.engineChanged ? ' Grimoire\'s engine changed too since the reference was stored, so a difference may be its own.' : '',
    ` Nothing is recorded. The new frames are in ${result.kept}, the stored ones in ${result.stored}. The fix is a grimoire change.`,
    ` To accept the new frames as they are, remove ${toolsFile(env)}: the next check stores them as the reference.`,
  ].join('')
}

/**
 * `reel check`: the check, its progress on stderr (`log`) and its verdict on stdout (`print`).
 * Resolves to the exit code: 0 when the tools are unchanged, stored or passed; 1 when the check
 * failed or could not run.
 */
export async function checkCommand({ env, log, print, render, wait }: { env: NodeJS.ProcessEnv; log: (line: string) => void; print: (line: string) => void; render: RenderReel; wait: WaitOnLocks }): Promise<number> {
  let result: ToolsCheck
  try {
    result = await checkTools({ env, log, render, wait })
  } catch (error) {
    if (!stopping()) log(`reel check: ${error instanceof ToolMissing ? 'a tool is missing' : 'the check could not run'}: ${(error as Error).message}`)
    return 1
  }
  if (result.state === 'waited') return result.code
  print(verdictLine(result, env))
  return result.state === 'failed' ? 1 : 0
}

/**
 * The check `reel render` runs first. Resolves to null when the render may go on, else to its exit
 * code. A failed check stops the render: it says why, and writes the render's report (`report`) with
 * the tools that changed and the scenes that differ, and no MP4.
 */
export async function checkBeforeRender({ env, log, render, wait, storyboard, title, out, report }: { env: NodeJS.ProcessEnv; log: (line: string) => void; render: RenderReel; wait: WaitOnLocks; storyboard: string; title: string; out: string; report: string }): Promise<number | null> {
  let result: ToolsCheck
  try {
    result = await checkTools({ env, log, render, wait })
  } catch (error) {
    if (!stopping()) log(`reel: the render failed: ${(error as Error).message}`)
    return 1
  }
  if (result.state === 'waited') return result.code
  if (result.state === 'unchanged') return null
  log(verdictLine(result, env))
  if (result.state !== 'failed') return null
  const stopped = {
    schema: 1,
    reel: title,
    storyboard,
    out,
    written: false,
    stopped: 'the tools check failed',
    check: {
      changed: result.changes,
      engineChanged: result.engineChanged,
      floor: SSIM_FLOOR,
      differ: result.scenes.filter((s) => s.differs !== null),
      scenes: result.scenes,
      kept: result.kept,
      stored: result.stored,
      tools: toolsFile(env),
    },
  }
  mkdirSync(dirname(report), { recursive: true })
  placeAtomic(report, `${report}.${process.pid}.part`, (part) => writeFileSync(part, `${JSON.stringify(stopped, null, 1)}\n`))
  log(`reel: the render is stopped: the tools check failed (${changesLine(result.changes)}). The report: ${report}`)
  return 1
}
