#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  reel — grimoire's video engine: a storyboard (reel.json) rendered into an MP4
// ════════════════════════════════════════════════════════════════════════════
//
//  node tools/reel/reel.mjs render <reel.json> <out.mp4>
//      → the storyboard checked (a field that breaks the schema is refused with its path), then:
//        the voices (Kitten through grimoire-voice's kitten-say.py --batch, cached per line in
//        <user cache>/grimoire/reel/voices), each scene's length, then each chapter as one page (a
//        stage the camera moves across, its scenes as beats: stage.ts, scenes.ts), the capture of the
//        frames that move only (Chrome, the engine holding the clock), one segment per chapter
//        (FFmpeg holds the frames, places each recorded clip in its beat's time, its corners rounded
//        as its screen's; the page shows its first and last frames around it), then the segments
//        joined with a cut, the voices laid and the chapters written, each from its title beat. The
//        MP4 is written under a temporary name and renamed at the end; <out.mp4>.report.json names
//        the silent lines, every fallback and the tools' versions, when each scene settles and each
//        sentence is said, and each screen's ring: the box around what changed, in the after's own
//        pixels, or why there is none. <out.mp4>.thumbs.jpg, from the finished MP4, holds a picture of
//        every 2 s for the review page's timeline, its layout in the report. A render that cannot
//        write it delivers the MP4 all the same, and names the fallback.
//        A line with no voice renders silent, with its caption. The network is blocked in the browser,
//        for every target (pages, iframes, workers): a scene that tries it fails the render, naming the
//        URL. Exit 0 when written, 1 when the render failed, 2 on a bad call or a refused storyboard.
//
//  node tools/reel/reel.mjs render <reel.json> <out.mp4> --look <look.json>
//      → the same, in a look `reel look` wrote: its tokens, its faces embedded in each page, and the
//        set its tokens give (look.ts, setOf), light or dark. The report adds the look's fallbacks and
//        the set's, each face and whether Chrome loaded it, the contrasts, and the set and its source.
//
//  node tools/reel/reel.mjs walk <walk.json> <out.mp4>
//      → a page scrolled to given places at given times, every frame captured, as a clip.
//
//  node tools/reel/reel.mjs film ios --project <path> --scheme <name> --test <flow test> --device <name> --out <clip.mp4>
//      → a native iOS app's user flow, filmed on the simulator while its UI test replays it (film.ts).
//
//  node tools/reel/reel.mjs facts out --run <run dir> [--recap <recap.json>] [--root <dir>] [--sigma <hub> --design <folder> [--drawn]] [--unfinished]
//      → video out's facts.json, skeleton.json and cards.json, from a finished run (facts-out.ts). With
//        --sigma, its screens come from Sigma's recapture on the run branch (sigma-screens.ts), after
//        the wait on the machine and on Sigma's gate lock: the changes canvas, written into the design
//        folder under changes/ (changes-canvas.ts). A stills side that names an artboard (`canvas`) is
//        drawn into a picture as the render starts, and deleted with its work folder.
//
//  node tools/reel/reel.mjs facts in --prototype <dir> [--sigma <hub>] [--review <before.json>] [--root <dir>]
//      → video in's facts.json, skeleton.json and cards.json, from a prototype folder (facts-in.ts). With
//        --sigma, each variant's screens come from its own worktree: `sigma states` and the board its
//        capture left there, never a capture of its own.
//
//  node tools/reel/reel.mjs narrated <skeleton.json> <reel.json>
//      → the narrator's storyboard checked against its skeleton: only the words may change, each within
//        the brief's length (narrated.ts).
//
//  node tools/reel/reel.mjs look --catalog <catalog.json> [--root <repo>] [--name <name>] [--out <look.json>]
//      → an app's look from its Sigma catalog (spec D14, look.ts): the scene tokens, the contrast floor
//        of 4.5:1, the faces from the repository's font files (--root, the app's repository: the
//        working folder by default), and every fallback named. Printed, or written to --out.
//
//  node tools/reel/reel.mjs serve [--root <dir>] [--port <n>]
//      → the review page on 127.0.0.1 (serve.ts, its page in tools/reel/site/): the reels in
//        <root>/.grimoire/reels, each video played by chapter with its cards under each chapter, and
//        the owner's notes and keep-or-remove choices saved to notes.json beside the reel.
//
//  node tools/reel/reel.mjs check
//      → the pinned tools (check.ts): Chrome's, FFmpeg's, Node's and Kitten's versions, against
//        <user cache>/grimoire/reel/tools.json. When one changed, the reference reel renders and each
//        scene's frames are compared with the stored ones (SSIM, 0.98 or above). The first check stores
//        the reference. A render runs the same check first. Exit 0 when the tools pass, 1 when not.
//
//  No model runs here, and no npm package: Node, a Chrome already on the machine, FFmpeg, Kitten.
//  Chrome: REEL_CHROME, else the system's, else Sigma's Chromium; it never downloads one.
//  The machine is shared: a render or a walk first waits while any lock file named in
//  REEL_WAIT_LOCKS (a colon-separated list) exists, for REEL_WAIT_TIMEOUT minutes at most (60 by
//  default), then fails. FFmpeg runs with -threads 4, Kitten with 4.
//  Nothing waits forever: each call to Chrome has a deadline, and so does the voice batch (its lines
//  then render silent). SIGINT or SIGTERM kills Chrome, FFmpeg and Python, removes the work folder,
//  Chrome's profile and the partial MP4, and exits 130 or 143.
//  REEL_KEEP_WORK=1 keeps the render's work folder (its pages and frames) and prints where.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { checkBeforeRender, checkCommand, checkTools, engineId, parseSsim, readPinned, toolVersions, toolsFile, verdictLine } from './check.ts'
import { Browser, findChrome, sigmaBrowsersDir } from './chrome.ts'
import type { Page } from './chrome.ts'
import { dropPath, holdChild, holdPath, killNow, stopAll, stopOnSignals, stopping } from './held.ts'
import { FACES_SCRIPT, LOOK_USAGE, contrastOf, faceFallbacks, lchOf, lookMain, lookOfCatalog, lookReport, noteFaces, readLook, setOf } from './look.ts'
import type { WornLook } from './look.ts'
import { ARTBOARD_NOT_DRAWN, ARTBOARD_SCRIPT, GRIMOIRE_LOOK, NO_RING, RING_CELL, RING_NOISE, RING_THRESHOLD, RING_WHOLE, SCREEN_RADIUS, chapterHtml, lookCss } from './scenes.ts'
import type { Ring } from './scenes.ts'
import { stage } from './stage.ts'
import { AFTER_ITEMS, BEFORE_HOLD, CLIP_AFTER, CURSOR_AFTER, CURSOR_MOVE, FPS, HEADING_AT, IN_PLACE_AT, LEAD_HOLD, PUSH_IN, RING_IN, WIPE, ITEM_IN, ITEM_STEP, LIFT, LIFT_AFTER, MOVE, PAGE_HEIGHT, PAGE_WIDTH, PULL, STRIKE, TITLE_BEAT, TITLE_IN_LIFT, TYPE_AT, TYPE_CAP, TYPE_STEP, VOICE_AT, WORD_RISE, chapterSpans, clipAt, clipTimes, ffmetadata, inPlace, isScreen, framePlan, frameName, holdList, layout, revealsOf, sceneSeconds, sentences, silentParts, typedTimes, wordTimes } from './timing.ts'
import { DEFAULT_PERSONAS, SCENE_KINDS, checkReel, checkWalk, personasOf } from './types.ts'
import { CV_NOTHING, CV_OUTLINE_CSS, CV_PAIR_CAP, CV_TO_DRAW, changesCanvas, cvFrame, cvFromGit, cvOutline, cvRecover, cvWaits, cvWriteFolder } from './changes-canvas.ts'
import { clearFolderLock, folderLockOf, leftoverName, lockHomeOf, procStatStart, procStatState, processAlive, processStartOf, runName, takeFolderLock } from '../sigma/gate/run-lock.ts'
import { factsInMain } from './facts-in.ts'
import { DRAWING_CSS, OUT_DRAWINGS, factsOutMain, lightForm, rowLine } from './facts-out.ts'
import { sigmaDesignedStates } from './sigma-screens.ts'
import { flowOutside } from './flows.ts'
import { FILM_USAGE, filmMain } from './film.ts'
import { narratedMain, wordCount } from './narrated.ts'
import { readRunCost } from './run-folder.ts'
import { SERVE_USAGE, serveMain } from './serve.ts'
import type { Reel, Timed } from './types.ts'
import { KITTEN_SCRIPT, VOICE_ENV, batchTimeoutMs, findKitten, lineKey, readCached, runBatch, voiceCacheDir, voiceScenes, wavSeconds } from './voice.ts'

export {
  Browser,
  AFTER_ITEMS,
  BEFORE_HOLD,
  CLIP_AFTER,
  CURSOR_AFTER,
  CURSOR_MOVE,
  DEFAULT_PERSONAS,
  DRAWING_CSS,
  OUT_DRAWINGS,
  sigmaDesignedStates,
  FPS,
  GRIMOIRE_LOOK,
  HEADING_AT,
  IN_PLACE_AT,
  ITEM_IN,
  ITEM_STEP,
  KITTEN_SCRIPT,
  LEAD_HOLD,
  LIFT,
  LIFT_AFTER,
  LOOK_USAGE,
  MOVE,
  NO_RING,
  PULL,
  PUSH_IN,
  RING_CELL,
  RING_IN,
  RING_NOISE,
  RING_THRESHOLD,
  RING_WHOLE,
  SCENE_KINDS,
  STRIKE,
  TITLE_BEAT,
  TITLE_IN_LIFT,
  TYPE_AT,
  TYPE_CAP,
  TYPE_STEP,
  VOICE_AT,
  VOICE_ENV,
  WIPE,
  WORD_RISE,
  batchTimeoutMs,
  chapterHtml,
  chapterSpans,
  clipAt,
  clipTimes,
  checkReel,
  checkWalk,
  contrastOf,
  ffmetadata,
  findChrome,
  findKitten,
  framePlan,
  holdChild,
  holdList,
  inPlace,
  killNow,
  layout,
  lightForm,
  lchOf,
  lineKey,
  lookCss,
  lookOfCatalog,
  lookReport,
  readLook,
  personasOf,
  readCached,
  readRunCost,
  revealsOf,
  rowLine,
  runBatch,
  sceneSeconds,
  sentences,
  setOf,
  sigmaBrowsersDir,
  silentParts,
  stage,
  stopAll,
  typedTimes,
  voiceCacheDir,
  voiceScenes,
  wavSeconds,
  wordCount,
  wordTimes,
}
export { checkTools, engineId, parseSsim, readPinned, toolVersions, toolsFile, verdictLine }
// the changes canvas's parts, for their tests
export { ARTBOARD_SCRIPT, CV_NOTHING, CV_OUTLINE_CSS, CV_PAIR_CAP, CV_TO_DRAW, changesCanvas, cvFrame, cvFromGit, cvOutline, cvRecover, cvWaits, cvWriteFolder, clearFolderLock, folderLockOf, leftoverName, lockHomeOf, procStatStart, procStatState, processAlive, processStartOf, runName, takeFolderLock }

const USAGE = `usage: reel render <reel.json> <out.mp4> [--look <look.json>]\n       reel walk <walk.json> <out.mp4>\n       ${FILM_USAGE}\n       reel check\n       reel facts out --run <run dir> [--recap <recap.json>] [--root <dir>] [--sigma <hub> --design <folder> [--drawn]]\n       reel facts in --prototype <dir> [--sigma <hub>] [--review <before.json>] [--root <dir>]\n       reel narrated <skeleton.json> <reel.json>\n       ${SERVE_USAGE}\n       ${LOOK_USAGE}`
const THREADS = '4' // FFmpeg's threads: the machine is shared

type Log = (line: string) => void
const stderrLog: Log = (line) => process.stderr.write(`${line}\n`)
/** What a render says it wrote, on stdout: a check's render of its reference says it with its progress, on stderr. */
const stdoutLine: Log = (line) => console.log(line)

/** Where a render writes its report: beside the MP4, as `<out>.report.json`. */
export const reportPath = (out: string): string => `${out}.report.json`

/** Where a render writes its thumbnail sheet: beside the MP4, as `<out>.thumbs.jpg`. */
export const sheetPath = (out: string): string => `${out}.thumbs.jpg`

/**
 * The thumbnail sheet: a picture of every SHEET_EVERY seconds, SHEET_WIDTH px wide, SHEET_COLUMNS to
 * a row, at JPEG quality SHEET_QUALITY (FFmpeg's -q:v, 2 the best, 31 the worst).
 */
const SHEET_EVERY = 2
const SHEET_WIDTH = 240
const SHEET_COLUMNS = 10
const SHEET_QUALITY = 5

/** The sheet's layout, as the report gives it: the file's name, the interval, a picture's size, the grid, and how many pictures it holds. */
type Sheet = { file: string; every: number; width: number; height: number; columns: number; rows: number; count: number }

/** The lock files REEL_WAIT_LOCKS names: a colon-separated list. */
export const lockPaths = (env: NodeJS.ProcessEnv): string[] =>
  (env.REEL_WAIT_LOCKS ?? '')
    .split(':')
    .map((p) => p.trim())
    .filter(Boolean)

/** How long to wait on the locks: REEL_WAIT_TIMEOUT minutes, 60 by default. Throws on a value that is not a number of minutes. */
export function waitTimeoutMs(env: NodeJS.ProcessEnv): number {
  const raw = env.REEL_WAIT_TIMEOUT
  if (raw === undefined || raw.trim() === '') return 60 * 60000
  const minutes = Number(raw)
  if (!Number.isFinite(minutes) || minutes <= 0) throw new Error(`REEL_WAIT_TIMEOUT is a number of minutes above 0, not "${raw}"`)
  return minutes * 60000
}

const howLong = (ms: number): string => (ms >= 60000 ? `${Math.round(ms / 60000)} min` : `${(ms / 1000).toFixed(1)} s`)

/**
 * Resolves once none of `paths` exists, checking every `pollMs`: another session's heavy run holds the
 * machine meanwhile. Past `timeoutMs` it throws, naming the locks still held and how long it waited.
 */
export async function waitForLocks(paths: readonly string[], { pollMs = 2000, timeoutMs = 60 * 60000, log = stderrLog }: { pollMs?: number; timeoutMs?: number; log?: Log } = {}): Promise<void> {
  const t0 = performance.now()
  let said = ''
  for (;;) {
    const held = paths.filter((p) => existsSync(p))
    if (held.length === 0) return
    const now = held.join(', ')
    const waited = performance.now() - t0
    if (waited >= timeoutMs) throw new Error(`gave up waiting: ${now} ${held.length === 1 ? 'is' : 'are'} still held after ${howLong(waited)}`)
    if (now !== said) log(`reel: waiting: ${now} ${held.length === 1 ? 'is' : 'are'} held by another heavy run (REEL_WAIT_LOCKS); checking every ${pollMs >= 1000 ? `${pollMs / 1000} s` : `${pollMs} ms`}`)
    said = now
    await new Promise((r) => setTimeout(r, Math.min(pollMs, Math.max(1, timeoutMs - waited))))
  }
}

/** Waits on REEL_WAIT_LOCKS for REEL_WAIT_TIMEOUT minutes. Resolves to null, or to the exit code: 2 on a bad timeout, 1 when the wait ran out. */
async function waitOnMachine(env: NodeJS.ProcessEnv, log: Log): Promise<number | null> {
  let timeoutMs: number
  try {
    timeoutMs = waitTimeoutMs(env)
  } catch (error) {
    log(`reel: ${(error as Error).message}`)
    return 2
  }
  try {
    await waitForLocks(lockPaths(env), { log, timeoutMs })
    return null
  } catch (error) {
    log(`reel: ${(error as Error).message} (REEL_WAIT_TIMEOUT: ${env.REEL_WAIT_TIMEOUT?.trim() || 60} min)`)
    return 1
  }
}

/** Runs FFmpeg, held so that a signal kills it. Rejects with its error output when it fails. */
function ffmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], { stdio: ['ignore', 'ignore', 'pipe'] })
    holdChild(child)
    let err = ''
    child.stderr.on('data', (d) => {
      if (err.length < 1 << 20) err += d
    })
    child.on('error', (e) => reject(new Error(`FFmpeg did not run (${e.message}): install it, e.g. brew install ffmpeg`)))
    child.on('close', (code, signal) => {
      if (code === 0) resolve()
      else reject(new Error(`ffmpeg failed${signal ? ` (${signal})` : ''}: ${err.trim()}\n  ffmpeg ${args.join(' ')}`))
    })
  })
}

const probeSeconds = (file: string): number => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim())

/** A clip's length, and its picture's size as it plays: a clip turned a quarter has its sides swapped. */
function probeClip(file: string): { sec: number; w: number; h: number } {
  const said = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_streams', '-show_entries', 'format=duration', '-of', 'json', file], { encoding: 'utf8' })
  let p: { format?: { duration?: string }; streams?: { width?: number; height?: number; tags?: { rotate?: string }; side_data_list?: { rotation?: number }[] }[] }
  try {
    p = JSON.parse(said) as typeof p
  } catch {
    throw new Error(`ffprobe printed no JSON for the clip ${file}: ${said.trim().slice(0, 200) || 'nothing'}`)
  }
  const v = p.streams?.[0]
  const turn = Math.abs(Number(v?.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? v?.tags?.rotate ?? 0)) % 180 === 90
  const [w, h] = [Number(v?.width) || 0, Number(v?.height) || 0]
  return { sec: Number(p.format?.duration), w: turn ? h : w, h: turn ? w : h }
}

/**
 * A clip's first and last frames, as JPEG files beside `base`: its screen shows them before it plays
 * and after (scenes.ts). The last is the last frame of its last second, as FFmpeg decodes it.
 */
async function postersOf(clip: string, base: string): Promise<{ first: string; last: string }> {
  const [first, last] = [`${base}-first.jpg`, `${base}-last.jpg`]
  await ffmpeg(['-threads', THREADS, '-i', clip, '-an', '-frames:v', '1', '-q:v', '3', '-update', '1', '-threads', THREADS, first])
  await ffmpeg(['-threads', THREADS, '-sseof', '-1', '-i', clip, '-an', '-q:v', '3', '-update', '1', '-threads', THREADS, last])
  return { first, last }
}

/**
 * A screen's rounded corners for a clip laid in it, `r` pixels of the video: FFmpeg's geq gives each
 * pixel its alpha, 255 inside and 0 past a corner's arc, with a pixel of soft edge.
 */
function roundedAlpha(r: number): string {
  const R = r.toFixed(3)
  return `255*clip(${R}+0.5-hypot(max(0\\,max(${R}-X-0.5\\,X+0.5-W+${R}))\\,max(0\\,max(${R}-Y-0.5\\,Y+0.5-H+${R})))\\,0\\,1)`
}

/** One line of FFmpeg's concat list: the path quoted, its own quotes escaped. */
const concatLine = (file: string): string => `file '${file.replace(/'/g, "'\\''")}'`

/** How many frames a video holds, as its container counts them; `fallback` when it does not say. */
function videoFrames(file: string, fallback: number): number {
  const said = Number(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=nb_frames', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim())
  return Number.isSafeInteger(said) && said > 0 ? said : fallback
}

/**
 * Writes the thumbnail sheet of `video` (`frames` frames at `fps`, `width` × `height`) to `file`, with
 * one FFmpeg call: every (SHEET_EVERY × fps)th frame from the first, scaled to SHEET_WIDTH px wide,
 * laid row by row in a grid of SHEET_COLUMNS. Resolves to its layout, named `name`.
 */
async function writeSheet(video: string, file: string, name: string, { frames, fps, width, height }: { frames: number; fps: number; width: number; height: number }): Promise<Sheet> {
  const step = SHEET_EVERY * fps
  const count = Math.max(1, Math.ceil(videoFrames(video, frames) / step))
  const rows = Math.ceil(count / SHEET_COLUMNS)
  const tall = Math.max(1, Math.round((SHEET_WIDTH * height) / width))
  // -update 1: the name is a file's, never a pattern, whatever it holds
  await ffmpeg(['-threads', THREADS, '-i', video, '-an', '-vf', `select=not(mod(n\\,${step})),scale=${SHEET_WIDTH}:${tall},tile=${SHEET_COLUMNS}x${rows}`, '-frames:v', '1', '-update', '1', '-q:v', String(SHEET_QUALITY), '-threads', THREADS, file])
  return { file: name, every: SHEET_EVERY, width: SHEET_WIDTH, height: tall, columns: SHEET_COLUMNS, rows, count }
}

/** FFmpeg's version, from its first line: ffmpeg version 4.4.8 …. */
function ffmpegVersion(): string {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-version'], { encoding: 'utf8' })
  return /ffmpeg version (\S+)/.exec(r.stdout ?? '')?.[1] ?? 'unknown'
}

const pad2 = (n: number): string => String(n).padStart(2, '0')
const sinceMs = (t0: number): number => Math.round(performance.now() - t0)
const even = (v: number): number => Math.max(2, Math.round(v / 2) * 2)
const ffColor = (css: string): string => (/^#[0-9a-f]{6}$/i.test(css) ? `0x${css.slice(1)}` : 'black')

/** The scenes in reel order, each with its persona and its clips' files (from the storyboard's folder), before any timing. */
export function planScenes(reel: Reel, base: string): Timed[] {
  const personas = personasOf(reel)
  const out: Timed[] = []
  reel.chapters.forEach((chapter, c) =>
    chapter.scenes.forEach((scene, s) => {
      const clips: Timed['clips'] = []
      if (scene.kind === 'compare') clips.push({ slot: 'a', file: resolve(base, scene.a.clip), sec: 0 }, { slot: 'b', file: resolve(base, scene.b.clip), sec: 0 })
      if (scene.kind === 'clip') clips.push({ slot: 'clip', file: resolve(base, scene.clip), sec: 0 })
      // an artboard's picture is drawn into the render's work folder as the render starts (drawArtboards)
      const stills = scene.kind === 'stills' ? [{ slot: 'a', side: scene.a }, { slot: 'b', side: scene.b }].flatMap(({ slot, side }) => (side.image !== undefined ? [{ slot, file: resolve(base, side.image) }] : side.canvas !== undefined ? [{ slot, file: '', canvas: resolve(base, side.canvas) }] : [])) : []
      const persona = personas.find((p) => p.id === scene.persona)
      out.push({ n: out.length, chapter: c, path: `chapters[${c}].scenes[${s}]`, scene, ...(persona ? { persona } : {}), voiceSec: 0, parts: [], clips, ...(stills.length ? { stills } : {}), frames: 0, start: 0, lead: 0, moves: false, settled: 0 })
    }),
  )
  return out
}

/** A scene's clip fields, for a missing file's message. */
const clipPath = (t: Timed, slot: string): string => `${t.path}.${t.scene.kind === 'compare' ? `${slot}.clip` : 'clip'}`
/** A clip's and a picture's path as the storyboard writes it. */
const clipOf = (t: Timed, slot: string): string => (t.scene.kind === 'compare' ? t.scene[slot === 'a' ? 'a' : 'b'].clip : t.scene.kind === 'clip' ? t.scene.clip : '')
const imageOf = (t: Timed, slot: string): string => (t.scene.kind === 'stills' ? (t.scene[slot === 'a' ? 'a' : 'b'].image ?? '') : '')
const canvasOf = (t: Timed, slot: string): string => (t.scene.kind === 'stills' ? (t.scene[slot === 'a' ? 'a' : 'b'].canvas ?? '') : '')

/**
 * The project a storyboard belongs to: the folder that holds its `.grimoire/reels/<id>/`, else the
 * storyboard's own folder. An artboard is read from inside it: the changes canvas lives in the
 * feature's design folder, beside the reel's.
 */
export function projectOf(base: string): string {
  const reels = dirname(base)
  return basename(reels) === 'reels' && basename(dirname(reels)) === '.grimoire' ? dirname(dirname(reels)) : base
}

/** The tallest picture an artboard is drawn into, in pixels: under Chrome's texture limit (about 16,384). */
export const ARTBOARD_MAX_PX = 16000
/** The scale an artboard `h` px tall is drawn at: twice its size, less when that would pass ARTBOARD_MAX_PX. */
export const artboardScale = (h: number): number => Math.min(2, ARTBOARD_MAX_PX / h)

/** An artboard's picture: drawn in `page` from its file, as the canvas draws it (ARTBOARD_SCRIPT), at artboardScale. */
async function drawArtboard(page: Page, file: string): Promise<Buffer> {
  await page.send('Emulation.setDeviceMetricsOverride', { width: PAGE_WIDTH, height: PAGE_HEIGHT, deviceScaleFactor: 2, mobile: false })
  await page.goto(pathToFileURL(file).href)
  const size = await page.eval<{ w: number; h: number }>(ARTBOARD_SCRIPT)
  if (!(size.w > 0 && size.h > 0)) throw new Error('its artboard has no size')
  await page.send('Emulation.setDeviceMetricsOverride', { width: size.w, height: size.h, deviceScaleFactor: artboardScale(size.h), mobile: false })
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: size.w, height: size.h, scale: 1 } })
  return Buffer.from(String(data), 'base64')
}

/**
 * Draws each stills side's artboard into a picture under `<work>/canvas/` (spec D5 of the sigma-canvas
 * design): the frames come from the canvas while the video renders, and go with the work folder.
 * One that cannot be drawn is an empty frame that says why, logged and reported as a fallback. An
 * artboard that reaches the network fails the render, as a scene would.
 */
async function drawArtboards(browser: Browser, scenes: readonly Timed[], work: string, log: Log, fallbacks: Fallback[]): Promise<void> {
  const sides = scenes.flatMap((t) => (t.stills ?? []).filter((k) => k.canvas !== undefined).map((k) => ({ t, k })))
  if (sides.length === 0) return
  mkdirSync(join(work, 'canvas'), { recursive: true })
  const page = await browser.newPage(PAGE_WIDTH, PAGE_HEIGHT)
  for (const { t, k } of sides) {
    const file = join(work, 'canvas', `${pad2(t.n)}-${k.slot}.png`)
    try {
      writeFileSync(file, await drawArtboard(page, k.canvas ?? ''))
      k.file = file
    } catch (error) {
      const why = (error as Error).message.split('\n')[0] ?? ''
      k.why = `${ARTBOARD_NOT_DRAWN}: ${why}`
      log(`reel: ${t.path}.${k.slot}.canvas (${k.canvas}) could not be drawn, an empty frame instead: ${why}`)
      fallbacks.push({ what: `${t.path}.${k.slot}.canvas`, used: 'an empty frame', why })
    }
    if (browser.network.length > 0) throw new Error(`${t.path}.${k.slot}.canvas (${k.canvas}) tried to reach the network, and was blocked: ${browser.network.join(', ')}. An artboard loads nothing from the network.`)
  }
  await page.send('Page.close').catch(() => {})
}

type Slot = { name: string; x: number; y: number; w: number; h: number }

/** A chapter's length in frames: its scenes', its title beat included. */
const framesOf = (own: readonly Timed[]): number => own.reduce((sum, t) => sum + t.frames, 0)
/** When a scene's beat starts, in seconds of its chapter: after its chapter's title beat, if it opens the chapter. */
const beatAt = (t: Timed, own: readonly Timed[], fps: number): number => (t.start + t.lead - (own[0]?.start ?? 0)) / fps

/** Where each of a scene's clips plays, in seconds of its chapter: its beat's times (`clipTimes`), after the beats before it. */
function clipWindows(t: Timed, own: readonly Timed[], fps: number): { slot: string; file: string; from: number; to: number }[] {
  const at = beatAt(t, own, fps)
  return clipTimes(t, fps).map((w) => ({ ...w, from: at + w.from, to: at + w.to }))
}

type Fallback = { what: string; used: string; why: string }

/** Renders a storyboard into an MP4 and its report, the tools checked first (`check`). Resolves to the exit code. */
export async function render(reelFile: string, outArg: string, { env = process.env, log = stderrLog, look: lookFile, check = true, print = stdoutLine }: { env?: NodeJS.ProcessEnv; log?: Log; look?: string; check?: boolean; print?: Log } = {}): Promise<number> {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(reelFile, 'utf8'))
  } catch (error) {
    log(`reel: ${reelFile} cannot be read: ${(error as Error).message}`)
    return 2
  }
  const { reel, problems } = checkReel(raw)
  if (!reel) {
    log(`reel: ${reelFile} is refused:\n  ${problems.join('\n  ')}`)
    return 2
  }
  const out = resolve(outArg)
  if (!out.endsWith('.mp4')) {
    log(`reel: ${outArg}: the output is an .mp4 file\n${USAGE}`)
    return 2
  }
  const base = dirname(resolve(reelFile))
  const scenes = planScenes(reel, base)
  // a clip or a picture is read from the storyboard's folder, never from outside it, as written or through a link
  const fileProblem = (field: string, raw: string, file: string): string[] => (flowOutside(file, base) ? [`${field}: ${raw} lies outside the storyboard's folder`] : existsSync(file) ? [] : [`${field}: no such file ${file}`])
  // an artboard is read from the storyboard's project (projectOf), never outside it
  const project = projectOf(base)
  const canvasProblem = (field: string, raw: string, file: string): string[] => (flowOutside(file, project) ? [`${field}: ${raw} lies outside the storyboard's project (${project})`] : existsSync(file) ? [] : [`${field}: no such file ${file}`])
  const refused = scenes.flatMap((t) => [
    ...t.clips.flatMap((k) => fileProblem(clipPath(t, k.slot), clipOf(t, k.slot), k.file)),
    ...(t.stills ?? []).flatMap((k) => (k.canvas !== undefined ? canvasProblem(`${t.path}.${k.slot}.canvas`, canvasOf(t, k.slot), k.canvas) : fileProblem(`${t.path}.${k.slot}.image`, imageOf(t, k.slot), k.file))),
  ])
  if (refused.length > 0) {
    log(`reel: ${reelFile} is refused:\n  ${refused.join('\n  ')}`)
    return 2
  }
  let worn: WornLook | null = null
  try {
    if (lookFile !== undefined) worn = readLook(lookFile)
  } catch (error) {
    log(`reel: ${lookFile} is refused: ${(error as Error).message}`)
    return 2
  }
  const waited = await waitOnMachine(env, log)
  if (waited !== null) return waited
  if (check) {
    // the pinned tools (spec D16): cheap, unless a version changed
    const stopped = await checkBeforeRender({ env, log, storyboard: resolve(reelFile), title: reel.title, out, report: reportPath(out), render: (file, to) => render(file, to, { env, log, check: false, print: log }), wait: () => waitOnMachine(env, log) })
    if (stopped !== null) return stopped
  }

  const fps = reel.fps ?? FPS
  const width = reel.width ?? PAGE_WIDTH
  const height = reel.height ?? PAGE_HEIGHT
  const scale = width / PAGE_WIDTH
  const look = worn?.look ?? GRIMOIRE_LOOK
  const t0 = performance.now()
  const work = mkdtempSync(join(tmpdir(), 'reel-render-'))
  if (env.REEL_KEEP_WORK !== '1') holdPath(work)
  mkdirSync(dirname(out), { recursive: true })
  const temp = join(dirname(out), `.${basename(out, '.mp4')}.${process.pid}.part.mp4`)
  holdPath(temp)
  const sheetTemp = join(dirname(out), `.${basename(out, '.mp4')}.${process.pid}.part.thumbs.jpg`)
  holdPath(sheetTemp)
  const fallbacks: Fallback[] = [...(worn?.fallbacks ?? [])]
  try {
    for (const t of scenes) for (const k of t.clips) Object.assign(k, probeClip(k.file))
    mkdirSync(join(work, 'posters'), { recursive: true })
    for (const t of scenes) for (const k of t.clips) Object.assign(k, await postersOf(k.file, join(work, 'posters', `${pad2(t.n)}-${k.slot}`)))

    // The voices, then each scene's length.
    const tv = performance.now()
    const voices = await voiceScenes(scenes, { env, work, log })
    if (voices.why) fallbacks.push({ what: 'voices', used: 'silent lines, with their captions', why: voices.why })
    const voiceMs = sinceMs(tv)
    const total = layout(scenes, fps)

    // The capture: one page per chapter, and only the frames where something moves.
    const tc = performance.now()
    const chrome = findChrome(env)
    if (chrome.source === 'sigma') fallbacks.push({ what: 'chrome', used: chrome.path, why: 'no system Chrome: Sigma\'s Chromium instead' })
    const chapters = reel.chapters.map((_, c) => scenes.filter((t) => t.chapter === c))
    const browser = await Browser.launch(chrome.path, { offline: true })
    const slots = new Map<number, Slot[]>()
    const rings = new Map<number, Ring>()
    let captured = 0
    let chromeVersion = ''
    try {
      chromeVersion = await browser.version()
      await drawArtboards(browser, scenes, work, log, fallbacks)
      const page = await browser.newPage(PAGE_WIDTH, PAGE_HEIGHT)
      for (const [c, own] of chapters.entries()) {
        const id = pad2(c)
        const frames = framesOf(own)
        const file = join(work, 'chapters', `${id}.html`)
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, chapterHtml(reel, own, look))
        await page.goto(pathToFileURL(file).href)
        const info = await page.eval<{ end: number; spans: [number, number][]; rings: { n: number; ring: Ring }[] }>('window.__reel.ready()')
        for (const r of info.rings) rings.set(r.n, r.ring)
        if (worn) noteFaces(worn, await page.eval<[string, string, string][]>(FACES_SCRIPT))
        // a beat's clip slots are read once the camera has pushed into its screen, when its clips start
        for (const t of own) {
          if (t.clips.length === 0) continue
          await page.eval(`window.__reel.seek(${(beatAt(t, own, fps) + clipAt(t)) * 1000})`)
          slots.set(t.n, await page.eval<Slot[]>(`window.__reel.slots(${t.n})`))
        }
        const plan = framePlan({ frames, fps, spans: info.spans, end: info.end })
        const dir = join(work, 'frames', id)
        mkdirSync(dir, { recursive: true })
        for (const f of plan) {
          await page.eval(`window.__reel.seek(${(f * 1000) / fps})`)
          writeFileSync(join(dir, frameName(f)), await page.shot({ width: PAGE_WIDTH, height: PAGE_HEIGHT, scale }))
        }
        writeFileSync(join(dir, 'frames.txt'), holdList(plan, frames, fps))
        captured += plan.length
        if (browser.network.length > 0) throw new Error(`chapter ${c + 1} (${own.map((t) => `${t.path}, a ${t.scene.kind} scene`).join('; ')}) tried to reach the network, and was blocked: ${browser.network.join(', ')}. A scene loads nothing from the network.`)
        log(`reel: chapter ${c + 1}/${chapters.length} captured (${plan.length} of ${frames} frames)`)
      }
    } finally {
      await browser.close()
    }
    const captureMs = sinceMs(tc)
    if (worn) fallbacks.push(...faceFallbacks(worn))

    // The assembly: one segment per chapter, each clip placed in its beat's time; the segments joined
    // with a cut, the voices laid per scene and the chapters written.
    const te = performance.now()
    mkdirSync(join(work, 'seg'), { recursive: true })
    for (const [c, own] of chapters.entries()) {
      const id = pad2(c)
      const frames = framesOf(own)
      const inputs = ['-f', 'concat', '-safe', '0', '-i', join(work, 'frames', id, 'frames.txt')]
      let graph = `[0:v]fps=${fps},tpad=stop_mode=clone:stop=${fps},setpts=PTS-STARTPTS[b0]`
      let i = 0
      for (const t of own) {
        const placed = slots.get(t.n) ?? []
        for (const w of clipWindows(t, own, fps)) {
          const s = placed.find((x) => x.name === w.slot)
          if (!s) throw new Error(`${t.path}: its page has no slot named ${w.slot}`)
          const [x, y, sw, sh] = [Math.round(s.x * scale), Math.round(s.y * scale), even(s.w * scale), even(s.h * scale)]
          // the clip from its window's start, its last frame held to the window's end; half a frame of margin each side.
          // Its corners are the screen's: one frame of rounded alpha, held for the whole clip
          const [from, to] = [(w.from - 0.5 / fps).toFixed(6), (w.to - 0.5 / fps).toFixed(6)]
          inputs.push('-i', w.file)
          graph += `;color=c=white:s=${sw}x${sh}:r=${fps}:d=${(1 / fps).toFixed(6)},format=gray,geq=lum='${roundedAlpha(SCREEN_RADIUS * scale)}'[m${i}]`
          graph += `;[${i + 1}:v]fps=${fps},scale=${sw}:${sh}:force_original_aspect_ratio=decrease,pad=${sw}:${sh}:(ow-iw)/2:(oh-ih)/2:color=${ffColor(look.deep)},format=yuva420p[k${i}]`
          graph += `;[k${i}][m${i}]alphamerge,setpts=PTS-STARTPTS+${w.from.toFixed(6)}/TB[c${i}]`
          graph += `;[b${i}][c${i}]overlay=${x}:${y}:eof_action=repeat:enable='gte(t,${from})*lt(t,${to})'[b${i + 1}]`
          i++
        }
      }
      graph += `;[b${i}]format=yuv420p[v]`
      await ffmpeg([...inputs, '-filter_complex', graph, '-map', '[v]', '-frames:v', String(frames), '-r', String(fps), '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'animation', '-crf', '20', '-threads', THREADS, join(work, 'seg', `${id}.mp4`)])
    }
    for (const t of scenes) {
      // each scene's audio lasts its frames; its line starts VOICE_AT into its beat, after its chapter's title beat
      const sec = t.frames / fps
      const wav = join(work, 'seg', `s${pad2(t.n)}.wav`)
      if (t.voice !== undefined && t.silent === undefined) await ffmpeg(['-i', t.voice, '-af', `adelay=${Math.round((t.lead / fps + VOICE_AT) * 1000)},apad`, '-t', sec.toFixed(6), '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', '-threads', THREADS, wav])
      else await ffmpeg(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', sec.toFixed(6), '-c:a', 'pcm_s16le', '-threads', THREADS, wav])
    }
    const list = (name: string, files: string[]) => {
      const f = join(work, `list-${name}.txt`)
      writeFileSync(f, files.map((file) => concatLine(file)).join('\n'))
      return f
    }
    await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list('mp4', chapters.map((_, c) => join(work, 'seg', `${pad2(c)}.mp4`))), '-c', 'copy', '-threads', THREADS, join(work, 'video.mp4')])
    await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list('wav', scenes.map((t) => join(work, 'seg', `s${pad2(t.n)}.wav`))), '-c', 'copy', '-threads', THREADS, join(work, 'audio.wav')])
    const spans = chapterSpans(scenes, reel.chapters.map((c) => c.title), fps)
    writeFileSync(join(work, 'meta.txt'), ffmetadata(reel.title, spans))
    await ffmpeg(['-i', join(work, 'video.mp4'), '-i', join(work, 'audio.wav'), '-i', join(work, 'meta.txt'), '-map', '0:v', '-map', '1:a', '-map_metadata', '2', '-map_chapters', '2', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-shortest', '-threads', THREADS, temp])
    const encodeMs = sinceMs(te)

    // The thumbnail sheet, from the finished MP4 before it takes its name. One that cannot be written
    // leaves the MP4 as it is, says why, and leaves no sheet of an earlier render beside it.
    const ts = performance.now()
    let thumbs: Sheet | null = null
    try {
      thumbs = await writeSheet(temp, sheetTemp, basename(sheetPath(out)), { frames: total, fps, width, height })
    } catch (error) {
      if (stopping()) throw error
      fallbacks.push({ what: 'thumbnails', used: "no thumbnail sheet: the review page's timeline shows its chapters without pictures", why: (error as Error).message.split('\n')[0] ?? '' })
    }
    const thumbsMs = sinceMs(ts)
    renameSync(temp, out)
    if (thumbs) renameSync(sheetTemp, sheetPath(out))
    else rmSync(sheetPath(out), { force: true })

    const kitten = findKitten(env)
    const silent = scenes.filter((t) => t.silent !== undefined).map((t) => ({ scene: t.path, n: t.n, persona: t.persona?.name ?? null, line: t.scene.say ?? '', why: t.silent ?? '' }))
    const report = {
      schema: 1,
      reel: reel.title,
      storyboard: resolve(reelFile),
      out,
      seconds: Number((total / fps).toFixed(3)),
      frames: total,
      fps,
      width,
      height,
      captured,
      capturedShare: Number((captured / Math.max(1, total)).toFixed(3)),
      look: look.name,
      ...lookReport(worn),
      chapters: spans.map((c) => ({ title: c.title, start: c.start / 1000, end: c.end / 1000 })),
      thumbs,
      scenes: scenes.map((t) => ({
        n: t.n,
        scene: t.path,
        chapter: reel.chapters[t.chapter]?.title ?? '',
        kind: t.scene.kind,
        persona: t.persona?.name ?? null,
        start: Number((t.start / fps).toFixed(3)),
        sec: Number((t.frames / fps).toFixed(3)),
        settled: Number((t.settled / fps).toFixed(3)),
        say: t.scene.say ?? null,
        parts: t.parts.map((p) => ({ text: p.text, start: Number(((t.start + t.lead) / fps + VOICE_AT + p.start).toFixed(3)), end: Number(((t.start + t.lead) / fps + VOICE_AT + p.end).toFixed(3)) })),
        voice: t.scene.say === undefined ? null : t.silent === undefined ? 'kitten' : 'silent',
        ...(isScreen(t.scene.kind) ? { ring: rings.get(t.n) ?? null } : {}),
      })),
      silent,
      fallbacks,
      tools: { node: process.version, chrome: chromeVersion, ffmpeg: ffmpegVersion(), kitten: 'why' in kitten ? null : kitten.version },
      voices: { made: voices.made, cached: voices.cached },
      ms: { voice: voiceMs, capture: captureMs, encode: encodeMs, thumbs: thumbsMs, total: sinceMs(t0) },
      bytes: statSync(out).size,
    }
    const reportFile = reportPath(out)
    writeFileSync(`${reportFile}.part`, `${JSON.stringify(report, null, 1)}\n`)
    renameSync(`${reportFile}.part`, reportFile)
    for (const s of silent) log(`reel: silent line: ${s.scene} (${s.persona ?? 'no persona'}): ${s.why}`)
    for (const f of fallbacks) log(`reel: fallback: ${f.what}: ${f.used} (${f.why})`)
    const m = Math.floor(report.seconds / 60)
    const sec = (report.seconds - m * 60).toFixed(1).padStart(4, '0')
    print(`reel: wrote ${out} (${m}:${sec}, ${scenes.length} scenes, ${spans.length} chapters, ${silent.length} silent line${silent.length === 1 ? '' : 's'}); report: ${reportFile}${thumbs ? `; thumbnails: ${sheetPath(out)}` : ''}`)
    return 0
  } catch (error) {
    // stopped by a signal: the stop says so, and removes what is held
    if (!stopping()) log(`reel: the render failed: ${(error as Error).message}`)
    return 1
  } finally {
    rmSync(temp, { force: true })
    dropPath(temp)
    rmSync(sheetTemp, { force: true })
    dropPath(sheetTemp)
    if (env.REEL_KEEP_WORK === '1') log(`reel: the work folder is kept: ${work}`)
    else rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    dropPath(work)
  }
}

/** Records a walk through a page as a clip. Resolves to the exit code. */
export async function walk(walkFile: string, outArg: string, { env = process.env, log = stderrLog }: { env?: NodeJS.ProcessEnv; log?: Log } = {}): Promise<number> {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(walkFile, 'utf8'))
  } catch (error) {
    log(`reel: ${walkFile} cannot be read: ${(error as Error).message}`)
    return 2
  }
  const { walk: w, problems } = checkWalk(raw)
  if (!w) {
    log(`reel: ${walkFile} is refused:\n  ${problems.join('\n  ')}`)
    return 2
  }
  const out = resolve(outArg)
  if (!out.endsWith('.mp4')) {
    log(`reel: ${outArg}: the output is an .mp4 file\n${USAGE}`)
    return 2
  }
  const waited = await waitOnMachine(env, log)
  if (waited !== null) return waited
  const fps = w.fps ?? FPS
  const url = /^[a-z]+:/.test(w.url) ? w.url : pathToFileURL(resolve(dirname(resolve(walkFile)), w.url)).href
  const dir = mkdtempSync(join(tmpdir(), 'reel-walk-'))
  holdPath(dir)
  mkdirSync(dirname(out), { recursive: true })
  const temp = join(dirname(out), `.${basename(out, '.mp4')}.${process.pid}.part.mp4`)
  holdPath(temp)
  try {
    // a walk may film a site served on this machine: its browser keeps the network
    const browser = await Browser.launch(findChrome(env).path)
    try {
      const page = await browser.newPage(w.width, w.height)
      await page.goto(url)
      await page.eval('document.fonts.ready.then(()=>new Promise(r=>setTimeout(r,400)))')
      const ys: number[] = []
      for (const s of w.steps) {
        ys.push(typeof s.to === 'number' ? s.to : await page.eval<number>(`(()=>{const e=document.querySelector(${JSON.stringify(s.to)});return e?Math.max(0,e.getBoundingClientRect().top+scrollY-${s.offset ?? 24}):0})()`))
      }
      const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
      const yAt = (t: number): number => {
        const st = w.steps
        if (t <= (st[0]?.at ?? 0)) return ys[0] ?? 0
        for (let i = 1; i < st.length; i++) {
          const a = st[i - 1]?.at ?? 0
          const b = st[i]?.at ?? 0
          if (t <= b) return (ys[i - 1] ?? 0) + ((ys[i] ?? 0) - (ys[i - 1] ?? 0)) * ease((t - a) / (b - a))
        }
        return ys.at(-1) ?? 0
      }
      const n = Math.round(w.seconds * fps)
      for (let f = 0; f < n; f++) {
        await page.eval(`(scrollTo(0,${yAt(f / fps).toFixed(1)}),new Promise(r=>requestAnimationFrame(r)))`)
        writeFileSync(join(dir, frameName(f)), await page.shot({ width: w.width, height: w.height, quality: 90 }))
      }
    } finally {
      await browser.close()
    }
    await ffmpeg(['-framerate', String(fps), '-i', join(dir, '%05d.jpg'), '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-threads', THREADS, temp])
    renameSync(temp, out)
    console.log(`reel: wrote ${out} (${probeSeconds(out).toFixed(2)} s)`)
    return 0
  } catch (error) {
    if (!stopping()) log(`reel: the walk failed: ${(error as Error).message}`)
    return 1
  } finally {
    rmSync(temp, { force: true })
    rmSync(dir, { recursive: true, force: true })
    dropPath(temp)
    dropPath(dir)
  }
}

/** The command line. Resolves to the exit code. */
export async function main(argv: readonly string[]): Promise<number> {
  const [cmd, a, b, ...rest] = argv
  if (cmd === 'look') return lookMain(argv.slice(1), stderrLog)
  const run = cmd === 'render' ? render : cmd === 'walk' ? walk : null
  const look = cmd === 'render' && rest.length === 2 && rest[0] === '--look' ? rest[1] : undefined
  if (run && a && b && (rest.length === 0 || look)) {
    stopOnSignals(stderrLog)
    return look ? render(a, b, { look }) : run(a, b)
  }
  if (cmd === 'film') {
    stopOnSignals(stderrLog)
    return filmMain(argv.slice(1), { env: process.env, log: stderrLog, wait: () => waitOnMachine(process.env, stderrLog) })
  }
  if (cmd === 'facts' && a === 'out') {
    // with --sigma it runs Sigma's recapture under the gate lock: a signal kills it and removes the lock
    if (argv.includes('--sigma')) stopOnSignals(stderrLog)
    return factsOutMain(argv.slice(2), { wait: () => waitOnMachine(process.env, stderrLog) })
  }
  if (cmd === 'facts' && a === 'in') {
    // with --sigma it runs `sigma states` in each worktree: a signal kills the call's process group
    if (argv.includes('--sigma')) stopOnSignals(stderrLog)
    return factsInMain(argv.slice(2))
  }
  if (cmd === 'narrated') return narratedMain(argv.slice(1))
  if (cmd === 'check' && a === undefined) {
    stopOnSignals(stderrLog)
    const env = process.env
    return checkCommand({ env, log: stderrLog, print: (line) => console.log(line), render: (file, to) => render(file, to, { env, check: false, print: stderrLog }), wait: () => waitOnMachine(env, stderrLog) })
  }
  if (cmd === 'serve') return serveMain(argv.slice(1))
  if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
    console.log(USAGE)
    return 0
  }
  stderrLog(USAGE)
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2))
}
