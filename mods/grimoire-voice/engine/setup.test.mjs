// grimoire-voice · engine/setup.mjs, with fetch and the commands faked and a temporary voice folder:
// nothing is downloaded and nothing is installed. Run: node --test mods/grimoire-voice/engine/
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import { BASE, ENGINES, HEAR_SCRIPT, KITTEN_BASE, KITTEN_MODELS, KITTEN_PACKAGES, MODELS, PACKAGES, PARAKEET_BASE, PARAKEET_MODELS, PARAKEET_PACKAGES, paths, SAY_SCRIPT, setup, UV_MISSING } from './setup.mjs'

const roots = []
after(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })))
const tempHome = () => {
  const r = mkdtempSync(path.join(tmpdir(), 'grimoire-voice-setup-'))
  roots.push(r)
  return path.join(r, 'grimoire-voice')
}

// Small stand-ins for the two model files, pinned the way the real ones are.
const BYTES = { 'kokoro-v1.0.onnx': Buffer.from('a model, in a test'), 'voices-v1.0.bin': Buffer.from('the voices, in a test') }
const pinned = (name) => ({ name, bytes: BYTES[name].length, sha256: createHash('sha256').update(BYTES[name]).digest('hex') })
const FAKE_MODELS = MODELS.map((m) => pinned(m.name))

// The world setup touches, for Kokoro: what it fetched, what it ran, what it printed. `serve` answers a URL.
function world(home, { serve = (url) => new Response(BYTES[path.basename(new URL(url).pathname)]), uv = '/fake/bin/uv' } = {}) {
  const seen = { fetched: [], ran: [], lines: [] }
  const at = paths(home)
  return {
    seen,
    deps: {
      engine: 'kokoro',
      models: FAKE_MODELS,
      base: 'http://127.0.0.1:9/models/',
      which: (name) => (name === 'uv' ? uv : null),
      log: (line) => seen.lines.push(line),
      fetch: async (url) => {
        seen.fetched.push(String(url))
        return serve(String(url))
      },
      run: async (cmd, args) => {
        seen.ran.push([cmd, ...args])
        if (args[0] === 'venv') {
          mkdirSync(path.dirname(at.python), { recursive: true })
          writeFileSync(at.python, '')
        }
        if (cmd === at.python) return { code: 0, stdout: 'af_heart\nbf_emma\nam_adam\n', stderr: '' }
        return { code: 0, stdout: '', stderr: '' }
      },
    },
  }
}

test('a fresh install: uv makes the environment, the models are fetched and checked, the voices listed', async () => {
  const home = tempHome()
  const at = paths(home)
  const { seen, deps } = world(home)
  assert.deepEqual(await setup({ home, ...deps }), { isInstalled: true, isRepeated: true })
  assert.deepEqual(seen.ran, [
    ['/fake/bin/uv', 'venv', '--python', '3.13', at.venv],
    ['/fake/bin/uv', 'pip', 'install', '--python', at.python, 'kokoro-onnx==0.6.1', 'onnxruntime==1.32.0'],
    [at.python, '-I', '-c', seen.ran[2][3], path.join(at.models, 'voices-v1.0.bin')],
  ])
  assert.match(seen.ran[2][3], /import sys, numpy, onnxruntime, kokoro_onnx/)
  assert.deepEqual(seen.fetched, ['http://127.0.0.1:9/models/kokoro-v1.0.onnx', 'http://127.0.0.1:9/models/voices-v1.0.bin'])
  for (const m of MODELS) assert.deepEqual(readFileSync(path.join(at.models, m.name)), BYTES[m.name])
  assert.deepEqual(readdirSync(at.models).sort(), ['kokoro-v1.0.onnx', 'voices-v1.0.bin'])
  assert.equal(readFileSync(at.voices, 'utf8'), 'af_heart\nbf_emma\nam_adam\n')
  assert.equal(JSON.parse(readFileSync(at.marker, 'utf8')).packages.join(' '), PACKAGES.join(' '))
  assert.equal(seen.lines.at(-1), 'Kokoro is installed: 3 voices.')
})

test('a finished install is not repeated: nothing is run or fetched again', async () => {
  const home = tempHome()
  const first = world(home)
  await setup({ home, ...first.deps })
  const again = world(home)
  assert.deepEqual(await setup({ home, ...again.deps }), { isInstalled: true, isRepeated: false })
  assert.deepEqual(again.seen.ran, [])
  assert.deepEqual(again.seen.fetched, [])
  assert.deepEqual(again.seen.lines, ['Kokoro is already installed.'])
})

test('a missing uv fails with how to install it, before anything is made', async () => {
  const home = tempHome()
  const { seen, deps } = world(home, { uv: null })
  await assert.rejects(setup({ home, ...deps }), (err) => err.message === UV_MISSING)
  assert.match(UV_MISSING, /brew install uv/)
  assert.deepEqual(seen.ran, [])
  assert.deepEqual(seen.fetched, [])
  assert.equal(existsSync(home), false)
})

test('a sum mismatch deletes the file and fails; nothing is installed', async () => {
  const home = tempHome()
  const at = paths(home)
  const { deps } = world(home, { serve: (url) => new Response(url.endsWith('.onnx') ? Buffer.from('a model, in a tesT') : BYTES['voices-v1.0.bin']) })
  await assert.rejects(setup({ home, ...deps }), /kokoro-v1\.0\.onnx does not match its pinned SHA-256: 18 bytes summing to .*It was deleted, and nothing was installed\./)
  assert.deepEqual(readdirSync(at.models), [])
  assert.equal(existsSync(at.marker), false)
})

test('a failed download keeps nothing; a model already checked in place is not fetched again', async () => {
  const home = tempHome()
  const at = paths(home)
  const failing = world(home, { serve: (url) => (url.endsWith('.bin') ? new Response('gone', { status: 404 }) : new Response(BYTES['kokoro-v1.0.onnx'])) })
  await assert.rejects(setup({ home, ...failing.deps }), /The download of voices-v1\.0\.bin failed: HTTP 404\. Nothing of it was kept\./)
  assert.deepEqual(readdirSync(at.models), ['kokoro-v1.0.onnx'])
  assert.equal(existsSync(at.marker), false)

  const retry = world(home)
  await setup({ home, ...retry.deps })
  assert.deepEqual(retry.seen.fetched, ['http://127.0.0.1:9/models/voices-v1.0.bin'])
  assert.ok(retry.seen.lines.includes('kokoro-v1.0.onnx is already here, checked.'))
  assert.equal(retry.seen.ran.filter((r) => r[1] === 'venv').length, 0) // the environment was kept
})

test('a model file in place that does not match is replaced, never used', async () => {
  const home = tempHome()
  const at = paths(home)
  mkdirSync(at.models, { recursive: true })
  writeFileSync(path.join(at.models, 'kokoro-v1.0.onnx'), 'something else')
  const { seen, deps } = world(home)
  await setup({ home, ...deps })
  assert.deepEqual(readFileSync(path.join(at.models, 'kokoro-v1.0.onnx')), BYTES['kokoro-v1.0.onnx'])
  assert.equal(seen.fetched.length, 2)
})

test('a failing command says which step and why', async () => {
  const home = tempHome()
  const { deps } = world(home)
  const run = async (cmd, args) => (args[0] === 'pip' ? { code: 2, stdout: '', stderr: 'resolving\nerror: No solution found for kokoro-onnx==0.6.1\n' } : deps.run(cmd, args))
  await assert.rejects(setup({ home, ...deps, run }), /^Error: Installing the Python packages failed \(exit code 2\): error: No solution found for kokoro-onnx==0\.6\.1$/)
})

test('the pins are the release\'s files, fetched from its URL by default', () => {
  assert.equal(BASE, 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/')
  assert.deepEqual(MODELS.map((m) => [m.name, m.bytes]), [['kokoro-v1.0.onnx', 325532387], ['voices-v1.0.bin', 28214398]])
  for (const m of MODELS) assert.match(m.sha256, /^[0-9a-f]{64}$/)
})

test('the ears: --engine parakeet installs into parakeet/, with numpy and the runtime, and proves itself by loading the models', async () => {
  const home = tempHome()
  const at = paths(home, 'parakeet')
  const bytes = Object.fromEntries(PARAKEET_MODELS.map((m) => [m.name, Buffer.from(`${m.name}, in a test`)]))
  const models = PARAKEET_MODELS.map((m) => ({ name: m.name, bytes: bytes[m.name].length, sha256: createHash('sha256').update(bytes[m.name]).digest('hex') }))
  const ran = []
  const fetched = []
  const lines = []
  const deps = {
    models,
    base: 'http://127.0.0.1:9/ears/',
    which: (name) => (name === 'uv' ? '/fake/bin/uv' : null),
    log: (line) => lines.push(line),
    fetch: async (url) => {
      fetched.push(String(url))
      return new Response(bytes[path.basename(new URL(url).pathname)])
    },
    run: async (cmd, args) => {
      ran.push([cmd, ...args])
      if (args[0] === 'venv') {
        mkdirSync(path.dirname(at.python), { recursive: true })
        writeFileSync(at.python, '')
      }
      return { code: 0, stdout: cmd === at.python ? '{"ok": true}\n' : '', stderr: '' }
    },
  }
  assert.deepEqual(await setup({ home, engine: 'parakeet', ...deps }), { isInstalled: true, isRepeated: true })
  assert.deepEqual(ran, [
    ['/fake/bin/uv', 'venv', '--python', '3.13', at.venv],
    ['/fake/bin/uv', 'pip', 'install', '--python', at.python, 'numpy==2.5.5', 'onnxruntime==1.32.0'],
    [at.python, '-I', HEAR_SCRIPT, '--check', '--models', at.models],
  ])
  assert.match(HEAR_SCRIPT, /\/engine\/parakeet-hear\.py$/)
  assert.deepEqual(fetched, PARAKEET_MODELS.map((m) => `http://127.0.0.1:9/ears/${m.name}`))
  assert.deepEqual(readdirSync(at.models).sort(), PARAKEET_MODELS.map((m) => m.name).sort())
  assert.equal(existsSync(path.join(home, 'kokoro')), false) // the natural voice's folder is not touched
  assert.deepEqual(JSON.parse(readFileSync(at.marker, 'utf8')).packages, PARAKEET_PACKAGES)
  assert.equal(lines.at(-1), 'Parakeet is installed: what you say is written down by it, on your Mac.')

  // done once: not repeated, and its name in what it says
  const again = []
  assert.deepEqual(await setup({ home, engine: 'parakeet', ...deps, log: (l) => again.push(l) }), { isInstalled: true, isRepeated: false })
  assert.deepEqual(again, ['Parakeet is already installed.'])
})

test('a model that cannot load fails the ears\' install, and nothing is marked installed', async () => {
  const home = tempHome()
  const at = paths(home, 'parakeet')
  const models = [{ name: 'vocab.txt', bytes: 5, sha256: createHash('sha256').update('vocab').digest('hex') }]
  const run = async (cmd, args) => {
    if (args[0] === 'venv') {
      mkdirSync(path.dirname(at.python), { recursive: true })
      writeFileSync(at.python, '')
    }
    return cmd === at.python ? { code: 1, stdout: '', stderr: '{"error": "the models could not be loaded: NoSuchFile"}\n' } : { code: 0, stdout: '', stderr: '' }
  }
  await assert.rejects(
    setup({ home, engine: 'parakeet', models, base: 'http://127.0.0.1:9/', which: () => '/fake/bin/uv', log: () => {}, run, fetch: async () => new Response('vocab') }),
    /^Error: Loading Parakeet failed \(exit code 1\): \{"error": "the models could not be loaded: NoSuchFile"\}$/,
  )
  assert.equal(existsSync(at.marker), false)
})

test('an engine it does not know is refused before anything is made', async () => {
  const home = tempHome()
  await assert.rejects(setup({ home, engine: 'whisper', which: () => '/fake/bin/uv', log: () => {} }), /There is no engine called whisper: kitten, kokoro or parakeet\./)
  assert.equal(existsSync(home), false)
})

test('the ears\' pins: the conversion\'s files at a fixed commit, each with its size and SHA-256', () => {
  assert.match(PARAKEET_BASE, /^https:\/\/huggingface\.co\/[^/]+\/parakeet-tdt-0\.6b-v3-onnx\/resolve\/[0-9a-f]{40}\/$/)
  assert.deepEqual(PARAKEET_MODELS.map((m) => [m.name, m.bytes]), [['nemo128.onnx', 139764], ['encoder-model.int8.onnx', 652183999], ['decoder_joint-model.int8.onnx', 18202004], ['vocab.txt', 93939]])
  for (const m of PARAKEET_MODELS) assert.match(m.sha256, /^[0-9a-f]{64}$/)
  assert.deepEqual(Object.keys(ENGINES), ['kitten', 'kokoro', 'parakeet'])
})

test('the natural voice, by default: Kitten into kitten/, its files fetched from their paths and renamed, proved by its runner, which lists the voices', async () => {
  const home = tempHome()
  const at = paths(home, 'kitten')
  const bytes = Object.fromEntries(KITTEN_MODELS.map((m) => [m.from ?? m.name, Buffer.from(`${m.name}, in a test`)]))
  const models = KITTEN_MODELS.map((m) => ({ ...m, bytes: bytes[m.from ?? m.name].length, sha256: createHash('sha256').update(bytes[m.from ?? m.name]).digest('hex') }))
  const ran = []
  const fetched = []
  const lines = []
  const deps = {
    models,
    base: 'http://127.0.0.1:9/kitten/',
    which: (name) => (name === 'uv' ? '/fake/bin/uv' : null),
    log: (line) => lines.push(line),
    fetch: async (url) => {
      fetched.push(String(url))
      return new Response(bytes[new URL(url).pathname.replace('/kitten/', '')])
    },
    run: async (cmd, args) => {
      ran.push([cmd, ...args])
      if (args[0] === 'venv') {
        mkdirSync(path.dirname(at.python), { recursive: true })
        writeFileSync(at.python, '')
      }
      return { code: 0, stdout: cmd === at.python ? 'eleanor\ngrace\nNot a voice\ndanny\n' : '', stderr: '' }
    },
  }
  assert.deepEqual(await setup({ home, ...deps }), { isInstalled: true, isRepeated: true })
  assert.deepEqual(ran, [
    ['/fake/bin/uv', 'venv', '--python', '3.13', at.venv],
    ['/fake/bin/uv', 'pip', 'install', '--python', at.python, ...KITTEN_PACKAGES],
    [at.python, '-I', SAY_SCRIPT, '--check', '--home', home],
  ])
  assert.match(SAY_SCRIPT, /\/engine\/kitten-say\.py$/)
  assert.deepEqual(fetched, KITTEN_MODELS.map((m) => `http://127.0.0.1:9/kitten/${m.from ?? m.name}`))
  assert.deepEqual(readdirSync(at.models).sort(), ['cmu.json', 'kitten_tts_2_mini.onnx', 'speller.json', 'speller.safetensors', 'vocab.json', 'voices_en.npz'])
  assert.deepEqual(readFileSync(path.join(at.models, 'cmu.json')), bytes['g2p/cmu_misaki_us.json'])
  assert.equal(readFileSync(at.voices, 'utf8'), 'eleanor\ngrace\ndanny\n')
  assert.equal(existsSync(path.join(home, 'kokoro')), false)
  assert.deepEqual(JSON.parse(readFileSync(at.marker, 'utf8')).packages, KITTEN_PACKAGES)
  assert.ok(lines.includes('Installing numpy, onnxruntime, misaki, num2words, spacy, en_core_web_sm with uv.'))
  assert.equal(lines.at(-1), 'The natural voice is installed: 3 voices.')
  const again = []
  assert.deepEqual(await setup({ home, ...deps, log: (l) => again.push(l) }), { isInstalled: true, isRepeated: false })
  assert.deepEqual(again, ['The natural voice is already installed.'])
})

test('a natural voice whose check fails is not marked installed, and says why', async () => {
  const home = tempHome()
  const at = paths(home, 'kitten')
  const models = [{ name: 'vocab.json', bytes: 2, sha256: createHash('sha256').update('{}').digest('hex') }]
  const run = async (cmd, args) => {
    if (args[0] === 'venv') {
      mkdirSync(path.dirname(at.python), { recursive: true })
      writeFileSync(at.python, '')
    }
    return cmd === at.python ? { code: 1, stdout: '', stderr: 'Traceback (most recent call last):\nkitten-say: the model made no sound\n' } : { code: 0, stdout: '', stderr: '' }
  }
  await assert.rejects(
    setup({ home, models, base: 'http://127.0.0.1:9/', which: () => '/fake/bin/uv', log: () => {}, run, fetch: async () => new Response('{}') }),
    /^Error: Checking the natural voice failed \(exit code 1\): kitten-say: the model made no sound$/,
  )
  assert.equal(existsSync(at.marker), false)
  assert.equal(existsSync(at.voices), false)
})

test('the natural voice\'s pins: the model\'s files at a fixed commit, each with its size and SHA-256, and the English model\'s wheel by its sum', () => {
  assert.equal(KITTEN_BASE, 'https://huggingface.co/KittenML/kitten-tts-2-mini/resolve/8e89ae2a718ee4bb893c67d67657e520e6112faf/')
  assert.deepEqual(
    KITTEN_MODELS.map((m) => [m.name, m.from ?? m.name, m.bytes]),
    [
      ['kitten_tts_2_mini.onnx', 'kitten_tts_2_mini.onnx', 82711386],
      ['voices_en.npz', 'voices_en.npz', 5747328],
      ['vocab.json', 'vocab.json', 1324],
      ['cmu.json', 'g2p/cmu_misaki_us.json', 3418388],
      ['speller.safetensors', 'g2p/g2p_bart_en_us/model.safetensors', 3011692],
      ['speller.json', 'g2p/g2p_bart_en_us/config.json', 1257],
    ],
  )
  for (const m of KITTEN_MODELS) assert.match(m.sha256, /^[0-9a-f]{64}$/)
  for (const p of KITTEN_PACKAGES) assert.match(p, /==\d|#sha256=[0-9a-f]{64}$/)
})
