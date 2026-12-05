// grimoire · tests for reel's voices (src/reel/voice.ts): the batch protocol of kokoro-say.py, run
// with the voice environment's Python and its clean variables, against a fake voice environment;
// the cache per line; a line with no voice, silent with its reason and its reading-pace captions;
// and the real kokoro-say.py skipping the jobs it already made (system Python, no Kokoro needed).
//   Run:  node tools/reel/tests/voice.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { FIXTURES, HAS_PYTHON3, KOKORO_SCRIPT, fakeVoiceHome, needs, reel, temp } from './support.mjs'

const storyboard = () => JSON.parse(readFileSync(path.join(FIXTURES, 'every-kind.json'), 'utf8'))
const calls = (home) => readFileSync(path.join(home, 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))

test('the batch protocol, against the fake voice environment: one call, a clean environment, a wav and its timings per line', async () => {
  const home = fakeVoiceHome()
  const env = { ...process.env, GRIMOIRE_VOICE_HOME: home, XDG_CACHE_HOME: temp('cache'), PYTHONPATH: '/somewhere/else' }
  const scenes = reel.planScenes(storyboard(), FIXTURES)
  const result = await reel.voiceScenes(scenes, { env, work: temp('work') })
  assert.deepEqual(result, { kokoro: 'kokoro-onnx==fake', why: null, made: 3, cached: 0 })

  // one call: the environment's Python, then kokoro-say.py, --home and --batch, with Python's path cleaned
  const [call, ...more] = calls(home)
  assert.equal(more.length, 0)
  assert.equal(call.args[0], reel.KOKORO_SCRIPT)
  assert.equal(call.args[0], KOKORO_SCRIPT, 'the script beside the engine, in grimoire-voice')
  assert.deepEqual(call.args.slice(1, 4), ['--home', home, '--batch'])
  assert.deepEqual(call.env, { PYTHONSAFEPATH: '1', PYTHONNOUSERSITE: '1', PYTHONPATH: '', PYTHONHOME: '' })
  // each job is { text, voice, speed, out }, its wav in the user cache, named by voice, speed and text
  const jobs = JSON.parse(readFileSync(call.args[4], 'utf8'))
  const cache = path.join(env.XDG_CACHE_HOME, 'grimoire', 'reel', 'voices')
  assert.deepEqual(jobs.map((j) => Object.keys(j).sort()), Array(4).fill(['out', 'speed', 'text', 'voice']))
  assert.deepEqual(jobs.map((j) => [j.voice, j.text]), [['af_heart', 'One. Two.'], ['bf_emma', 'Only one.'], ['am_adam', 'This line fails (fail).'], ['af_bella', 'Your call.']])
  for (const j of jobs) assert.equal(j.out, path.join(cache, `${reel.lineKey(j.voice, j.speed, j.text)}.wav`))

  // the wav's length and each sentence's times
  const title = scenes.find((t) => t.scene.kind === 'title')
  assert.equal(title.voice, jobs[0].out)
  assert.equal(title.voiceSec, 2.22)
  assert.deepEqual(title.parts, [{ text: 'One.', start: 0, end: 1 }, { text: 'Two.', start: 1.22, end: 2.22 }])
  assert.equal(title.silent, undefined)

  // rendering again makes nothing: every voiced line comes from the cache
  const again = reel.planScenes(storyboard(), FIXTURES)
  assert.deepEqual(await reel.voiceScenes(again, { env, work: temp('work') }), { kokoro: 'kokoro-onnx==fake', why: null, made: 0, cached: 3 })
  // the failed line was tried again (it is not cached), and nothing else
  assert.equal(calls(home).length, 2)
  assert.deepEqual(JSON.parse(readFileSync(calls(home)[1].args[4], 'utf8')).map((j) => j.text), ['This line fails (fail).'])
})

test('a line with no voice renders silent, with its reason and its captions at a reading pace', async () => {
  const env = { ...process.env, GRIMOIRE_VOICE_HOME: fakeVoiceHome(), XDG_CACHE_HOME: temp('cache') }
  const scenes = reel.planScenes(storyboard(), FIXTURES)
  await reel.voiceScenes(scenes, { env, work: temp('work') })
  const flow = scenes.find((t) => t.scene.kind === 'flow')
  assert.equal(flow.silent, 'Kokoro failed on this line: the fake voice fails on (fail)')
  assert.deepEqual(flow.parts, reel.silentParts('This line fails (fail).'))
  assert.equal(flow.voiceSec, flow.parts.at(-1).end)

  // with no Kokoro installed, every line is silent, and the reason points to the setup
  const none = { ...process.env, GRIMOIRE_VOICE_HOME: temp('no-voice'), XDG_CACHE_HOME: temp('cache') }
  const silent = reel.planScenes(storyboard(), FIXTURES)
  const result = await reel.voiceScenes(silent, { env: none, work: temp('work') })
  assert.match(result.why, /^Kokoro is not installed \(no .*kokoro\/installed\.json\): run \/talk setup/)
  const lines = silent.filter((t) => t.scene.say)
  assert.equal(lines.length, 4)
  for (const t of lines) {
    assert.equal(t.silent, result.why)
    assert.deepEqual(t.parts, reel.silentParts(t.scene.say))
  }
})

test('kokoro-say.py --batch skips a job whose two files exist, and prints one JSON line per job', { skip: needs(HAS_PYTHON3, 'python3') }, () => {
  const dir = temp('batch-cached')
  const jobs = writeJobs(dir, [
    { text: 'One. Two.', voice: 'af_heart', speed: 1, out: path.join(dir, 'a.wav') },
    { text: 'Again.', voice: 'bf_emma', speed: 1.1, out: path.join(dir, 'b.wav') },
  ])
  // both lines already made: the fake voice environment writes their wavs and sidecars
  const home = fakeVoiceHome()
  spawnSync(path.join(home, 'kokoro', '.venv', 'bin', 'python'), [KOKORO_SCRIPT, '--home', home, '--batch', jobs])
  assert.ok(existsSync(path.join(dir, 'a.wav.json')) && existsSync(path.join(dir, 'b.wav.json')))
  // the real script, on the system Python: with every job made, it never imports Kokoro
  const r = spawnSync('python3', [KOKORO_SCRIPT, '--home', temp('home'), '--batch', jobs], { encoding: 'utf8', env: { ...process.env, ...reel.KOKORO_ENV } })
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(
    r.stdout.trim().split('\n').map((l) => JSON.parse(l)),
    [
      { out: path.join(dir, 'a.wav'), sec: 2.22, parts: [{ text: 'One.', start: 0, end: 1 }, { text: 'Two.', start: 1.22, end: 2.22 }], cached: true },
      { out: path.join(dir, 'b.wav'), sec: 1, parts: [{ text: 'Again.', start: 0, end: 1 }], cached: true },
    ],
  )
})

function writeJobs(dir, jobs) {
  const file = path.join(dir, `jobs-${jobs.length}.json`)
  writeFileSync(file, JSON.stringify(jobs))
  return file
}
