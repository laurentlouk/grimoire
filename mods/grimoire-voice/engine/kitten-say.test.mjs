// grimoire-voice · engine/kitten-say.py against a real install of the natural voice: how a text is said,
// where its sentences end, what the model is given, and a reply made into a wav. Skipped, with why,
// unless GRIMOIRE_VOICE_TEST_KITTEN names a voice folder Kitten is installed in (engine/setup.mjs --home).
// Run: GRIMOIRE_VOICE_TEST_KITTEN=~/.claude/grimoire-voice node --test mods/grimoire-voice/engine/
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'kitten-say.py')
const HOME = process.env.GRIMOIRE_VOICE_TEST_KITTEN
const PYTHON = HOME ? path.join(HOME, 'kitten', '.venv', 'bin', 'python') : ''
const skip = HOME && existsSync(path.join(HOME, 'kitten', 'installed.json')) ? false : 'GRIMOIRE_VOICE_TEST_KITTEN names no voice folder with Kitten installed'
// Isolated as the mod runs it, and no bytecode written beside the script.
const python = (args, input) => spawnSync(PYTHON, ['-I', '-B', ...args], { input, encoding: 'utf8', timeout: 240000 })

const roots = []
after(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })))

// The script loaded as a module: its text rules alone, without the model.
const SAID = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("kitten_say", sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
print(json.dumps([m.sentences(m.spoken(t)) for t in json.load(sys.stdin)]))
`

test('a reply is said in words, and its sentences end where a reader stops', { skip }, () => {
  const cases = [
    ['See https://example.com/x for it.', ['See a link for it.']],
    ['Version 0.90.0 ships it, about 300 MB, in 2.5 sec.', ['Version zero point ninety point zero ships it, about three hundred megabytes, in two point five seconds.']],
    ['It starts at 9:05 am. Then we go.', ['It starts at nine oh five AM.', 'Then we go.']],
    ['Meet at 9 a.m. tomorrow, or at 10:30 p.m. today.', ['Meet at nine AM tomorrow, or at ten thirty PM today.']],
    ['Mr. Smith met Dr. Jones. They talked.', ['Mr. Smith met Dr. Jones.', 'They talked.']],
    ['Run npm test: it passes.', ['Run npm test, it passes.']],
    ['Use `code_here` & go.', ['Use code here and go.']],
    ['Write to someone@example.com, e.g. today.', ['Write to an email address, for example, today.']],
  ]
  const r = python(['-c', SAID, SCRIPT], JSON.stringify(cases.map(([text]) => text)))
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.stdout), cases.map(([, said]) => said))
})

test('--phonemes: one line a sentence, in the model\'s alphabet, a word no dictionary has spelled too', { skip }, () => {
  const r = python([SCRIPT, '--home', HOME, '--phonemes'], 'Hello there. The zorbleflax is ready!')
  assert.equal(r.status, 0, r.stderr)
  const lines = r.stdout.trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(lines.map((l) => l.text), ['Hello there.', 'The zorbleflax is ready!'])
  const vocab = JSON.parse(readFileSync(path.join(HOME, 'kitten', 'models', 'vocab.json'), 'utf8'))
  const alphabet = new Set(Object.keys(vocab.vocab ?? vocab))
  for (const { lines: parts } of lines) {
    assert.ok(parts.length >= 1)
    for (const part of parts) for (const ch of part) assert.ok(alphabet.has(ch), `${JSON.stringify(ch)} is outside the model's alphabet`)
  }
  assert.ok(lines[1].lines.join('').length > 'ðə ɪz ɹɛdi!'.length) // the unknown word was spelled, not dropped
})

test('--out: a reply made into one 24 kHz wav, the second sentence after the first', { skip }, () => {
  const root = mkdtempSync(path.join(tmpdir(), 'grimoire-voice-kitten-'))
  roots.push(root)
  const out = path.join(root, 'reply.wav')
  const r = python([SCRIPT, '--home', HOME, '--voice', 'Grace', '--out', out], 'Grace reads this. Then a second sentence, a little longer than the first.')
  assert.equal(r.status, 0, r.stderr)
  const wav = readFileSync(out)
  assert.equal(wav.toString('latin1', 0, 4), 'RIFF')
  assert.equal(wav.readUInt16LE(22), 1) // mono
  assert.equal(wav.readUInt32LE(24), 24000)
  const seconds = (wav.length - 44) / 2 / 24000
  assert.ok(seconds > 3 && seconds < 15, `${seconds} s`)
})

test('a voice it does not have fails with a message and exit code 1, so the Mac voice reads instead', { skip }, () => {
  const r = python([SCRIPT, '--home', HOME, '--voice', 'nobody', '--out', path.join(tmpdir(), 'never.wav')], 'Hello.')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^kitten-say: .*nobody/m)
})
