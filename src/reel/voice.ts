// reel · the voices: each line read by its persona's Kitten voice, through grimoire-voice's one
// Kitten script (mods/grimoire-voice/engine/kitten-say.py --batch), run with the voice
// environment's Python. Each line is cached in the user cache by a hash of the model (its packages,
// its files and the script), its voice, speed, sentence gap and text, so rendering again makes only
// what is missing. The batch has a
// deadline. A line with no voice is silent: its caption still shows, timed at a reading pace, and
// the render report names it.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { userCacheBase } from './chrome.ts'
import { holdChild, killNow } from './held.ts'
import { SENTENCE_GAP, silentParts } from './timing.ts'
import type { Part, Timed } from './types.ts'

/** kitten-say.py, beside the engine: the installed plugin is the whole repository. */
export const KITTEN_SCRIPT = fileURLToPath(new URL('../../mods/grimoire-voice/engine/kitten-say.py', import.meta.url))

/**
 * The voice environment's Python runs with nothing on its path but its own: not the script's
 * folder, not the user's site, not the host's PYTHONPATH or PYTHONHOME. The same variables
 * grimoire-voice sets (mods/grimoire-voice/engine/setup.mjs, PYTHON_ENV); Python reads an empty one as unset.
 */
export const VOICE_ENV: Readonly<Record<string, string>> = { PYTHONSAFEPATH: '1', PYTHONNOUSERSITE: '1', PYTHONPATH: '', PYTHONHOME: '' }

/** The voice folder: GRIMOIRE_VOICE_HOME, else ~/.claude/grimoire-voice. */
export const voiceHome = (env: NodeJS.ProcessEnv): string => (env.GRIMOIRE_VOICE_HOME || join(homedir(), '.claude', 'grimoire-voice')).replace(/\/+$/, '')

/** Where the lines are cached: <user cache>/grimoire/reel/voices. */
export const voiceCacheDir = (env: NodeJS.ProcessEnv): string => join(userCacheBase(env), 'grimoire', 'reel', 'voices')

/**
 * The installed Kitten: its Python, its packages' versions, and `model`, what names its voice (the
 * packages, the model files' hashes, and the script's own, since the script reads the text aloud).
 */
export type Kitten = { python: string; script: string; home: string; version: string; model: string }

/** The installed Kitten (its installed.json and its Python), or why there is none. */
export function findKitten(env: NodeJS.ProcessEnv, script = KITTEN_SCRIPT): Kitten | { why: string } {
  const home = voiceHome(env)
  const marker = join(home, 'kitten', 'installed.json')
  const python = join(home, 'kitten', '.venv', 'bin', 'python')
  if (!existsSync(marker) || !existsSync(python)) return { why: `Kitten is not installed (no ${marker}): run /talk setup for its voices` }
  if (!existsSync(script)) return { why: `${script} is missing beside the engine` }
  const reads = createHash('sha256').update(readFileSync(script)).digest('hex').slice(0, 16)
  let version = 'kitten'
  let model = JSON.stringify({ packages: null, models: null, script: reads })
  try {
    const installed = JSON.parse(readFileSync(marker, 'utf8')) as { packages?: unknown; models?: unknown }
    if (Array.isArray(installed.packages)) version = installed.packages.map(String).join(', ')
    model = JSON.stringify({ packages: installed.packages ?? null, models: installed.models ?? null, script: reads })
  } catch {
    // an unreadable marker still names an environment
  }
  return { python, script, home, version, model }
}

/** A batch job, as kitten-say.py --batch reads it: `gap` is the silence between two sentences, in seconds. */
export type VoiceJob = { text: string; voice: string; speed: number; gap: number; out: string }
/** A batch result: the wav's length and its sentences' times, or why the line failed. */
export type VoiceResult = { out: string; sec: number; parts: Part[] } | { out: string; error: string }

/** A line's cache key: the model, and the line's voice, speed, gap and text. Another model or gap never serves an old wav. */
export const lineKey = ({ model, voice, speed, gap, text }: { model: string; voice: string; speed: number; gap: number; text: string }): string =>
  createHash('sha256').update(JSON.stringify([model, voice, speed, gap, text])).digest('hex').slice(0, 20)

/** A batch's deadline: 30 s a line, 2 min at least (the model loads first). */
export const batchTimeoutMs = (lines: number): number => Math.max(120000, lines * 30000)
const inSeconds = (ms: number): string => `${ms >= 60000 && ms % 60000 === 0 ? `${ms / 60000} min` : `${ms / 1000} s`}`

/** A wav file's length in seconds, from its header. */
export function wavSeconds(buf: Buffer): number {
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a wav file')
  let byteRate = 0
  for (let at = 12; at + 8 <= buf.length; ) {
    const id = buf.toString('ascii', at, at + 4)
    const size = buf.readUInt32LE(at + 4)
    if (id === 'fmt ') byteRate = buf.readUInt32LE(at + 16)
    if (id === 'data') {
      if (byteRate <= 0) throw new Error('a wav file with no format before its data')
      return Math.min(size, buf.length - at - 8) / byteRate
    }
    at += 8 + size + (size % 2)
  }
  throw new Error('a wav file with no data')
}

/** A cached line: its wav and its sidecar of sentence times, both present; null when either is missing or unreadable. */
export function readCached(out: string): { sec: number; parts: Part[] } | null {
  if (!existsSync(out) || !existsSync(`${out}.json`)) return null
  try {
    const parts = JSON.parse(readFileSync(`${out}.json`, 'utf8')) as Part[]
    if (!Array.isArray(parts)) return null
    return { sec: wavSeconds(readFileSync(out)), parts }
  } catch {
    return null
  }
}

/**
 * Runs kitten-say.py --batch on `jobs`, with the environment's Python and its clean variables. Past
 * `timeoutMs` the child is killed. Resolves, once the child is gone, to one result per job: the
 * script's line for it, else an error naming why it has none.
 */
export function runBatch(kitten: Kitten, jobs: readonly VoiceJob[], work: string, env: NodeJS.ProcessEnv, log: (line: string) => void = () => {}, timeoutMs = batchTimeoutMs(jobs.length)): Promise<Map<string, VoiceResult>> {
  const file = join(work, 'voice-jobs.json')
  writeFileSync(file, JSON.stringify(jobs))
  return new Promise((resolve) => {
    const results = new Map<string, VoiceResult>()
    const child = spawn(kitten.python, [kitten.script, '--home', kitten.home, '--batch', file], { env: { ...env, ...VOICE_ENV }, stdio: ['ignore', 'pipe', 'pipe'] })
    holdChild(child)
    let late: string | null = null
    const deadline = setTimeout(() => {
      late = `kitten-say.py did not finish in ${inSeconds(timeoutMs)} (the deadline for ${jobs.length} line${jobs.length === 1 ? '' : 's'}): stopped`
      log(`voice: ${late}`)
      killNow(child)
    }, timeoutMs)
    let out = ''
    let err = ''
    const take = (line: string) => {
      if (line.trim() === '') return
      try {
        const r = JSON.parse(line) as VoiceResult
        if (typeof r.out === 'string') {
          results.set(r.out, r)
          log(`voice: ${'error' in r ? `failed (${r.error})` : `${r.sec.toFixed(1)} s`} ${r.out.split('/').at(-1) ?? ''}`)
        }
      } catch {
        // not a result line
      }
    }
    child.stdout.on('data', (d) => {
      out += d
      const lines = out.split('\n')
      out = lines.pop() ?? ''
      lines.forEach(take)
    })
    child.stderr.on('data', (d) => {
      err += d
    })
    let finished = false
    const finish = (why: string) => {
      if (finished) return
      finished = true
      clearTimeout(deadline)
      take(out)
      for (const job of jobs) if (!results.has(job.out)) results.set(job.out, { out: job.out, error: why })
      resolve(results)
    }
    child.on('error', (e) => finish(`the voice environment's Python did not start: ${e.message}`))
    child.on('close', (code) => finish(late ?? `kitten-say.py exited ${code}${err.trim() ? `: ${err.trim().split('\n').at(-1)}` : ''}`))
  })
}

/**
 * Gives every scene with a line its voice: the cached wav, else one kitten-say.py makes now, within the
 * batch's deadline (`timeoutMs`, else 30 s a line). A line with no voice (no Kitten, its line failed,
 * or the deadline passed) gets `silent` and its reading-pace timings. Returns the Kitten used, or why
 * there is none.
 */
export async function voiceScenes(scenes: Timed[], { env, work, log = () => {}, script = KITTEN_SCRIPT, timeoutMs }: { env: NodeJS.ProcessEnv; work: string; log?: (line: string) => void; script?: string; timeoutMs?: number }): Promise<{ kitten: string | null; why: string | null; made: number; cached: number }> {
  const lines = scenes.filter((t) => t.scene.say !== undefined && t.persona !== undefined)
  const silence = (t: Timed, why: string) => {
    t.silent = why
    t.voice = undefined
    t.parts = silentParts(t.scene.say ?? '')
    t.voiceSec = t.parts.at(-1)?.end ?? 0
  }
  if (lines.length === 0) return { kitten: null, why: null, made: 0, cached: 0 }
  // the model names the cache: with no Kitten, no wav can be known to be its own
  const kitten = findKitten(env, script)
  if ('why' in kitten) {
    for (const t of lines) silence(t, kitten.why)
    return { kitten: null, why: kitten.why, made: 0, cached: 0 }
  }
  const cacheDir = voiceCacheDir(env)
  const jobs: VoiceJob[] = []
  let cached = 0
  for (const t of lines) {
    const p = t.persona
    if (!p) continue
    const speed = p.speed ?? 1
    const text = t.scene.say ?? ''
    const out = join(cacheDir, `${lineKey({ model: kitten.model, voice: p.voice, speed, gap: SENTENCE_GAP, text })}.wav`)
    t.voice = out
    const hit = readCached(out)
    if (hit) {
      t.voiceSec = hit.sec
      t.parts = hit.parts
      cached++
    } else if (!jobs.some((j) => j.out === out)) jobs.push({ text, voice: p.voice, speed, gap: SENTENCE_GAP, out })
  }
  if (jobs.length === 0) return { kitten: kitten.version, why: null, made: 0, cached }
  mkdirSync(cacheDir, { recursive: true })
  log(`voices: ${jobs.length} line(s) to make with Kitten, ${cached} cached`)
  const results = await runBatch(kitten, jobs, work, env, log, timeoutMs ?? batchTimeoutMs(jobs.length))
  for (const t of lines) {
    const r = t.voice === undefined ? undefined : results.get(t.voice)
    if (t.voice === undefined || r === undefined) continue // it was cached
    const hit = 'error' in r ? null : readCached(t.voice)
    if (hit) {
      t.voiceSec = hit.sec
      t.parts = hit.parts
    } else silence(t, 'error' in r ? `Kitten failed on this line: ${r.error}` : `Kitten wrote no readable wav for this line (${t.voice})`)
  }
  const made = jobs.filter((j) => readCached(j.out) !== null).length
  return { kitten: kitten.version, why: null, made, cached }
}
