// grimoire · what reel's tests share: the built engine, the tools a test needs (Chrome, FFmpeg,
// Python, Kokoro) and whether they are here, a fake voice environment, a user cache whose tools are
// already checked, a run of the CLI, and temp folders removed once the test file has run.
// `npm run reel:verify` sets REEL_VERIFY=1: then a test that would skip for a missing tool fails.
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { after } from 'node:test'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as reel from '../reel.mjs'

export { reel }
export const HERE = path.dirname(fileURLToPath(import.meta.url))
export const ROOT = path.resolve(HERE, '..', '..', '..')
export const REEL = path.join(ROOT, 'tools', 'reel', 'reel.mjs')
export const FIXTURES = path.join(HERE, 'fixtures')
export const KOKORO_SCRIPT = path.join(ROOT, 'mods', 'grimoire-voice', 'engine', 'kokoro-say.py')

/** Set by `npm run reel:verify` (scripts/reel-verify.mjs): nothing may skip. */
export const VERIFYING = process.env.REEL_VERIFY === '1'

/** The `skip` option of a test that needs what `has` says is here; under reel:verify a missing one fails the file. */
export function needs(has, what) {
  if (has) return false
  if (VERIFYING) throw new Error(`REEL_VERIFY is set: reel's tests may not skip, and ${what} is missing`)
  return `needs ${what}`
}

const runs = (bin, args) => {
  const r = spawnSync(bin, args, { encoding: 'utf8' })
  return !r.error && r.status === 0
}
export const HAS_FFMPEG = runs('ffmpeg', ['-hide_banner', '-version']) && runs('ffprobe', ['-hide_banner', '-version'])
export const CHROME = (() => {
  try {
    return reel.findChrome(process.env).path
  } catch {
    return null
  }
})()
export const HAS_PYTHON3 = runs('python3', ['--version'])
/** The real voice environment, when Kokoro is installed on this machine. */
export const VOICE_HOME = process.env.GRIMOIRE_VOICE_HOME || path.join(homedir(), '.claude', 'grimoire-voice')
export const HAS_KOKORO = existsSync(path.join(VOICE_HOME, 'kokoro', 'installed.json')) && existsSync(path.join(VOICE_HOME, 'kokoro', '.venv', 'bin', 'python'))

const made = []
/** A temp folder of the test file's own, removed with everything in it once its tests have run. */
export function temp(name) {
  const dir = mkdtempSync(path.join(tmpdir(), `reel-test-${name}-`))
  made.push(dir)
  return dir
}
after(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

/** A voice folder whose Python is the fake (fixtures/fake-python.mjs), with Kokoro's installed.json. */
export function fakeVoiceHome() {
  const home = temp('voice')
  const bin = path.join(home, 'kokoro', '.venv', 'bin')
  mkdirSync(bin, { recursive: true })
  copyFileSync(path.join(FIXTURES, 'fake-python.mjs'), path.join(bin, 'python'))
  chmodSync(path.join(bin, 'python'), 0o755)
  writeFileSync(path.join(home, 'kokoro', 'installed.json'), JSON.stringify({ python: '3.13', packages: ['kokoro-onnx==fake'] }))
  return home
}

/**
 * An environment for a render: the fake voices, a user cache of its own, and Chrome looked up as on
 * this machine. The cache records this machine's tools as checked (`checked: false` leaves it
 * empty), so the render's check renders no reference.
 */
export function renderEnv(extra = {}, { checked = true } = {}) {
  const env = {
    ...process.env,
    GRIMOIRE_VOICE_HOME: fakeVoiceHome(),
    XDG_CACHE_HOME: temp('cache'),
    GRIMOIRE_SIGMA_BROWSERS: reel.sigmaBrowsersDir(process.env),
    REEL_WAIT_LOCKS: '',
    ...extra,
  }
  if (checked) markChecked(env)
  return env
}

/**
 * Records the tools `env` finds as checked with this engine, in its user cache. Its reference is a
 * stand-in: no check reads it while nothing changed. Without Chrome or FFmpeg it records nothing,
 * and a render's check names what is missing.
 */
export function markChecked(env) {
  let tools
  try {
    tools = reel.toolVersions(env)
  } catch {
    return
  }
  const file = reel.toolsFile(env)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(path.join(path.dirname(file), 'reference.mp4'), '')
  writeFileSync(file, JSON.stringify({ schema: 1, checked: new Date().toISOString(), tools, engine: reel.engineId(), reference: { file: 'reference.mp4', fps: 10, scenes: [] } }))
}

/**
 * A bin folder whose `ffmpeg` prints `version` when asked for it, and runs the real FFmpeg for
 * anything else: an FFmpeg update that changes nothing. With `real` null, it runs nothing else.
 */
export function fakeFfmpeg(version, real = spawnSync('sh', ['-c', 'command -v ffmpeg'], { encoding: 'utf8' }).stdout.trim() || null) {
  const bin = temp('bin')
  const rest = real ? `exec '${real}' "$@"` : 'exit 1'
  writeFileSync(path.join(bin, 'ffmpeg'), `#!/bin/sh
for a in "$@"; do [ "$a" = -version ] && { echo 'ffmpeg version ${version} Copyright (c) 2000-2026 the FFmpeg developers'; exit 0; }; done
${rest}
`)
  chmodSync(path.join(bin, 'ffmpeg'), 0o755)
  return bin
}

/** Runs the CLI to its end: { code, stdout, stderr }. */
export function runCli(args, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [REEL, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('close', (code) => resolve({ code, stdout, stderr, child }))
  })
}

/** A short test clip, made with FFmpeg: `sec` seconds of a test pattern. */
export function makeClip(file, sec) {
  const r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc=size=320x200:rate=10`, '-t', String(sec), '-pix_fmt', 'yuv420p', '-threads', '4', file], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`ffmpeg could not make ${file}: ${r.stderr}`)
}

/** What ffprobe reads back from a video: its duration, streams and chapters. */
export function probe(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-show_chapters', '-of', 'json', file], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${r.stderr}`)
  return JSON.parse(r.stdout)
}
