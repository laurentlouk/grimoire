// grimoire-voice · engine/setup.mjs, with fetch and the commands faked and a temporary voice folder:
// nothing is downloaded and nothing is installed. Run: node --test mods/grimoire-voice/engine/
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import { BASE, MODELS, PACKAGES, paths, setup, UV_MISSING } from './setup.mjs'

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

// The world setup touches: what it fetched, what it ran, what it printed. `serve` answers a URL.
function world(home, { serve = (url) => new Response(BYTES[path.basename(new URL(url).pathname)]), uv = '/fake/bin/uv' } = {}) {
  const seen = { fetched: [], ran: [], lines: [] }
  const at = paths(home)
  return {
    seen,
    deps: {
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
  assert.equal(seen.lines.at(-1), 'The natural voice is installed: 3 voices.')
})

test('a finished install is not repeated: nothing is run or fetched again', async () => {
  const home = tempHome()
  const first = world(home)
  await setup({ home, ...first.deps })
  const again = world(home)
  assert.deepEqual(await setup({ home, ...again.deps }), { isInstalled: true, isRepeated: false })
  assert.deepEqual(again.seen.ran, [])
  assert.deepEqual(again.seen.fetched, [])
  assert.deepEqual(again.seen.lines, ['The natural voice is already installed.'])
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
