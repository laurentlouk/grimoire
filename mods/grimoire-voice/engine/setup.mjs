#!/usr/bin/env node
// grimoire-voice · installs an engine into the user's voice folder, after their yes: the natural
// voice (Kokoro, the default), or the ears (Parakeet, `--engine parakeet`), which write down what
// the listener heard.
//
//   node engine/setup.mjs [--engine kokoro|parakeet] [--home <voice folder>] [--base <download URL>]
//
// The voice folder is ~/.claude/grimoire-voice unless --home or GRIMOIRE_VOICE_HOME names another;
// the models come from the engine's pinned source unless --base or GRIMOIRE_VOICE_MODELS_URL names a
// mirror. A mirror cannot change what is installed: every file is checked against its pinned size and
// SHA-256 before it is moved into place.
//
// What it does, each step skipped when already done:
//   1. finds uv (kokoro-onnx 0.6.1 needs Python below 3.14, which uv provides);
//   2. makes a Python 3.13 environment in <engine>/.venv and installs the pinned packages;
//   3. downloads each model into a temporary file beside its place, checks it, then renames it;
//   4. proves the environment works: Kokoro lists its voices into kokoro/voices.txt, Parakeet loads
//      its models (engine/parakeet-hear.py --check);
//   5. writes <engine>/installed.json, so a finished install is not repeated.
//
// Progress goes to stdout, one line per step (the mod shows the last one); a failure is one line on
// stderr and exit code 1, and leaves nothing half-installed in place. Node built-ins only: nothing
// here is a dependency of grimoire, and each engine's code and model stay in the user's folder.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { accessSync, constants, createReadStream, createWriteStream, existsSync, rmSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

export const PYTHON = '3.13'
export const PACKAGES = ['kokoro-onnx==0.6.1', 'onnxruntime==1.32.0']
export const BASE = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/'
// The fp32 model and its voices, as the release published them.
export const MODELS = [
  { name: 'kokoro-v1.0.onnx', bytes: 325532387, sha256: '7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5' },
  { name: 'voices-v1.0.bin', bytes: 28214398, sha256: 'bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d' },
]

// The ears: NVIDIA's Parakeet TDT 0.6B v3 (CC BY 4.0), in ONNX, its encoder and decoder quantized to
// 8 bits, at a pinned commit of its conversion. The runtime and numpy are all it needs: the decoding is
// ours (engine/parakeet-hear.py).
export const PARAKEET_PACKAGES = ['numpy==2.5.5', 'onnxruntime==1.32.0']
export const PARAKEET_BASE = 'https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/8f23f0c03c8761650bdb5b40aaf3e40d2c15f1ce/'
export const PARAKEET_MODELS = [
  { name: 'nemo128.onnx', bytes: 139764, sha256: 'a9fde1486ebfcc08f328d75ad4610c67835fea58c73ba57e3209a6f6cf019e9f' },
  { name: 'encoder-model.int8.onnx', bytes: 652183999, sha256: '6139d2fa7e1b086097b277c7149725edbab89cc7c7ae64b23c741be4055aff09' },
  { name: 'decoder_joint-model.int8.onnx', bytes: 18202004, sha256: 'eea7483ee3d1a30375daedc8ed83e3960c91b098812127a0d99d1c8977667a70' },
  { name: 'vocab.txt', bytes: 93939, sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d' },
]
// The transcriber the listener runs, beside this file.
export const HEAR_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'parakeet-hear.py')

// Each engine: its folder in the voice folder, what it installs, how it proves it works, and how it
// is named to the person.
export const ENGINES = {
  kokoro: { folder: 'kokoro', packages: PACKAGES, base: BASE, models: MODELS, title: 'The natural voice' },
  parakeet: { folder: 'parakeet', packages: PARAKEET_PACKAGES, base: PARAKEET_BASE, models: PARAKEET_MODELS, title: 'Parakeet' },
}

export const UV_MISSING =
  'uv is not installed, and the natural voice needs it to make its Python environment. ' +
  'Install it with `brew install uv` (or see https://docs.astral.sh/uv/), then run /talk setup again.'

// The voices file is a numpy archive: its entries are the voices. Importing kokoro_onnx and
// onnxruntime first proves the environment works before the install is called finished.
const LIST_VOICES = 'import sys, numpy, onnxruntime, kokoro_onnx; print("\\n".join(sorted(numpy.load(sys.argv[1]).files)))'

const MB = (bytes) => Math.round(bytes / 1048576)
const lastLine = (text) => String(text ?? '').trim().split('\n').filter(Boolean).at(-1) ?? ''

// The voice folder's parts, for one engine (Kokoro's by default).
export function paths(home, folder = 'kokoro') {
  const root = path.join(home, folder)
  const venv = path.join(root, '.venv')
  return { root, kokoro: root, venv, python: path.join(venv, 'bin', 'python'), models: path.join(root, 'models'), voices: path.join(root, 'voices.txt'), marker: path.join(root, 'installed.json') }
}

// A command's full path: on PATH, or where its installers put it. The desktop app's PATH can be
// short, so the usual homes of uv are looked in too.
export function findCommand(name, env = process.env) {
  const dirs = [...String(env.PATH ?? '').split(path.delimiter), path.join(env.HOME ?? homedir(), '.local', 'bin'), path.join(env.HOME ?? homedir(), '.cargo', 'bin'), '/opt/homebrew/bin', '/usr/local/bin']
  for (const dir of dirs.filter(Boolean)) {
    try {
      accessSync(path.join(dir, name), constants.X_OK)
      return path.join(dir, name)
    } catch {
      // not here
    }
  }
  return null
}

// Runs a command to its end: { code, stdout, stderr }, code null when it could not start.
export function runCommand(cmd, args) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const out = []
    const err = []
    child.stdout.on('data', (d) => out.push(d))
    child.stderr.on('data', (d) => err.push(d))
    child.on('error', (e) => resolve({ code: null, stdout: '', stderr: e.message }))
    child.on('close', (code) => resolve({ code, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() }))
  })
}

async function sha256File(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

const isAlive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code === 'EPERM'
  }
}

// The temporary file a download in progress writes, to delete it if this process is stopped.
let downloading = null

/**
 * Installs an engine (`kokoro`, the natural voice, or `parakeet`, the ears) into `home`. Resolves
 * `{ isInstalled: true, isRepeated }` (isRepeated false when it was already there), or rejects with
 * an Error whose message says why, for the person. `fetch`, `run`, `which` and `log` are the world it
 * touches, replaced in tests; `models` too.
 */
export async function setup({ home, engine = 'kokoro', base, models, fetch = globalThis.fetch, run = runCommand, which = findCommand, log = (line) => console.log(line) }) {
  const spec = ENGINES[engine]
  if (!spec) throw new Error(`There is no engine called ${engine}: kokoro or parakeet.`)
  base ??= spec.base
  models ??= spec.models
  const at = paths(home, spec.folder)
  const pins = { python: PYTHON, packages: spec.packages, models: Object.fromEntries(models.map((m) => [m.name, m.sha256])) }

  if (await isInstalled(at, models, pins, engine)) {
    log(`${spec.title} is already installed.`)
    return { isInstalled: true, isRepeated: false }
  }

  const uv = which('uv')
  if (!uv) throw new Error(UV_MISSING)
  await mkdir(at.models, { recursive: true })

  const must = async (what, cmd, args) => {
    const r = await run(cmd, args)
    if (r.code !== 0) throw new Error(`${what} failed (${r.code === null ? 'it could not start' : `exit code ${r.code}`}): ${lastLine(r.stderr) || 'no message'}`)
    return r
  }
  if (!existsSync(at.python)) {
    log(`Making a Python ${PYTHON} environment with uv.`)
    await must(`Making the Python ${PYTHON} environment`, uv, ['venv', '--python', PYTHON, at.venv])
  }
  log(`Installing ${spec.packages.join(' and ').replaceAll('==', ' ')} with uv.`)
  await must('Installing the Python packages', uv, ['pip', 'install', '--python', at.python, ...spec.packages])

  for (const model of models) await download(model, at.models, base, fetch, log)

  if (engine === 'parakeet') {
    // Loading the models and transcribing a second of silence proves the environment and the files.
    log('Checking the environment and loading the models.')
    await must('Loading Parakeet', at.python, ['-I', HEAR_SCRIPT, '--check', '--models', at.models])
    await writeFile(at.marker, `${JSON.stringify({ ...pins, installedAt: new Date().toISOString() }, null, 2)}\n`)
    log('Parakeet is installed: what you say is written down by it, on your Mac.')
    return { isInstalled: true, isRepeated: true }
  }

  log('Checking the environment and listing the voices.')
  const listed = await must('Reading the voices', at.python, ['-I', '-c', LIST_VOICES, path.join(at.models, 'voices-v1.0.bin')])
  const voices = listed.stdout.split('\n').map((v) => v.trim()).filter((v) => /^[a-z]{2}_[a-z]+$/.test(v))
  if (voices.length === 0) throw new Error('Reading the voices failed: the voices file lists none.')
  await writeFile(at.voices, `${voices.join('\n')}\n`)
  await writeFile(at.marker, `${JSON.stringify({ ...pins, voices: voices.length, installedAt: new Date().toISOString() }, null, 2)}\n`)
  log(`The natural voice is installed: ${voices.length} voices.`)
  return { isInstalled: true, isRepeated: true }
}

async function isInstalled(at, models, pins, engine) {
  try {
    const mark = JSON.parse(await readFile(at.marker, 'utf8'))
    const same = mark.python === pins.python && JSON.stringify(mark.packages) === JSON.stringify(pins.packages) && models.every((m) => mark.models?.[m.name] === m.sha256)
    return same && existsSync(at.python) && (engine !== 'kokoro' || existsSync(at.voices)) && models.every((m) => existsSync(path.join(at.models, m.name)))
  } catch {
    return false
  }
}

// One model: kept when the file in place matches; otherwise downloaded into `.<name>.<pid>.part`,
// checked, and renamed into place only when its size and sum match. A file that does not match is
// deleted, never used.
async function download(model, dir, base, fetch, log) {
  const dest = path.join(dir, model.name)
  if (existsSync(dest)) {
    if ((await sha256File(dest)) === model.sha256) return log(`${model.name} is already here, checked.`)
    await rm(dest, { force: true })
  }
  // A part left by a setup that was killed (its process gone) is deleted; one in progress is not.
  for (const f of await readdir(dir)) {
    const pid = Number(new RegExp(`^\\.${model.name.replaceAll('.', '\\.')}\\.(\\d+)\\.part$`).exec(f)?.[1])
    if (pid && !isAlive(pid)) await rm(path.join(dir, f), { force: true })
  }

  const part = path.join(dir, `.${model.name}.${process.pid}.part`)
  const url = new URL(model.name, base.endsWith('/') ? base : `${base}/`)
  const failed = async (why) => {
    downloading = null
    await rm(part, { force: true })
    return new Error(`The download of ${model.name} failed: ${why}. Nothing of it was kept.`)
  }
  log(`Downloading ${model.name} (${MB(model.bytes)} MB).`)
  let res
  try {
    res = await fetch(url)
  } catch (err) {
    throw await failed(err?.cause?.message ?? err?.message ?? String(err))
  }
  if (!res.ok || !res.body) throw await failed(`HTTP ${res.status}`)

  const hash = createHash('sha256')
  let got = 0
  let shown = 0
  downloading = part
  const out = createWriteStream(part)
  try {
    for await (const chunk of res.body) {
      hash.update(chunk)
      got += chunk.length
      if (!out.write(chunk)) await new Promise((resolve) => out.once('drain', resolve))
      const tenth = Math.floor((got / model.bytes) * 10)
      if (tenth > shown && tenth < 10) {
        shown = tenth
        log(`Downloading ${model.name}: ${tenth * 10}% (${MB(got)} of ${MB(model.bytes)} MB).`)
      }
    }
    await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())))
  } catch (err) {
    out.destroy()
    throw await failed(err?.message ?? String(err))
  }

  const sum = hash.digest('hex')
  if (got !== model.bytes || sum !== model.sha256) {
    downloading = null
    await rm(part, { force: true })
    throw new Error(
      `${model.name} does not match its pinned SHA-256: ${got} bytes summing to ${sum.slice(0, 12)}…, ` +
        `where ${model.bytes} bytes summing to ${model.sha256.slice(0, 12)}… were expected. It was deleted, and nothing was installed.`,
    )
  }
  await rename(part, dest)
  downloading = null
  log(`${model.name} is downloaded and checked.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const { values } = parseArgs({ options: { home: { type: 'string' }, base: { type: 'string' }, engine: { type: 'string', default: 'kokoro' } } })
  const home = values.home ?? process.env.GRIMOIRE_VOICE_HOME ?? path.join(homedir(), '.claude', 'grimoire-voice')
  const base = values.base ?? process.env.GRIMOIRE_VOICE_MODELS_URL ?? ENGINES[values.engine]?.base
  // Stopped mid-download (the session that started it closed), the part is deleted, never used.
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
    process.on(signal, () => {
      if (downloading) rmSync(downloading, { force: true })
      process.exit(1)
    })
  }
  try {
    await setup({ home: path.resolve(home), engine: values.engine, base })
  } catch (err) {
    process.stderr.write(`${String(err?.message ?? err).replaceAll('\n', ' ')}\n`)
    process.exit(1)
  }
}
