// grimoire · tests for reel's voices (src/reel/voice.ts): the batch protocol of kitten-say.py, run
// with the voice environment's Python and its clean variables, against a fake voice environment;
// the cache per line, keyed by the model and the gap too; a line with no voice, silent with its reason
// and its reading-pace captions; a batch stopped at its deadline; and the real kitten-say.py skipping
// the jobs it already made (system Python, no Kitten needed).
//   Run:  node tools/reel/tests/voice.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { FIXTURES, HAS_PYTHON3, KITTEN_SCRIPT, fakeVoiceHome, needs, reel, temp } from './support.mjs'

const storyboard = () => JSON.parse(readFileSync(path.join(FIXTURES, 'every-kind.json'), 'utf8'))
const calls = (home) => readFileSync(path.join(home, 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))

test('the batch protocol, against the fake voice environment: one call, a clean environment, a wav and its timings per line', async () => {
  const home = fakeVoiceHome()
  const env = { ...process.env, GRIMOIRE_VOICE_HOME: home, XDG_CACHE_HOME: temp('cache'), PYTHONPATH: '/somewhere/else' }
  const scenes = reel.planScenes(storyboard(), FIXTURES)
  const result = await reel.voiceScenes(scenes, { env, work: temp('work') })
  assert.deepEqual(result, { kitten: 'onnxruntime==fake', why: null, made: 3, cached: 0 })

  // one call: the environment's Python, then kitten-say.py, --home and --batch, with Python's path cleaned
  const [call, ...more] = calls(home)
  assert.equal(more.length, 0)
  assert.equal(call.args[0], reel.KITTEN_SCRIPT)
  assert.equal(call.args[0], KITTEN_SCRIPT, 'the script beside the engine, in grimoire-voice')
  assert.deepEqual(call.args.slice(1, 4), ['--home', home, '--batch'])
  assert.deepEqual(call.env, { PYTHONSAFEPATH: '1', PYTHONNOUSERSITE: '1', PYTHONPATH: '', PYTHONHOME: '' })
  // each job is { text, voice, speed, gap, out }, its wav in the user cache, named by the model, voice,
  // speed, gap and text
  const jobs = JSON.parse(readFileSync(call.args[4], 'utf8'))
  const cache = path.join(env.XDG_CACHE_HOME, 'grimoire', 'reel', 'voices')
  const { model } = reel.findKitten(env)
  assert.deepEqual(jobs.map((j) => Object.keys(j).sort()), Array(4).fill(['gap', 'out', 'speed', 'text', 'voice']))
  assert.deepEqual(jobs.map((j) => [j.voice, j.text, j.gap]), [['grace', 'One. Two.', 0.22], ['iris', 'Only one.', 0.22], ['otis', 'This line fails (fail).', 0.22], ['diana', 'Your call.', 0.22]])
  for (const j of jobs) assert.equal(j.out, path.join(cache, `${reel.lineKey({ model, voice: j.voice, speed: j.speed, gap: j.gap, text: j.text })}.wav`))

  // the wav's length and each sentence's times
  const title = scenes.find((t) => t.scene.kind === 'title')
  assert.equal(title.voice, jobs[0].out)
  assert.equal(title.voiceSec, 2.22)
  assert.deepEqual(title.parts, [{ text: 'One.', start: 0, end: 1 }, { text: 'Two.', start: 1.22, end: 2.22 }])
  assert.equal(title.silent, undefined)

  // rendering again makes nothing: every voiced line comes from the cache
  const again = reel.planScenes(storyboard(), FIXTURES)
  assert.deepEqual(await reel.voiceScenes(again, { env, work: temp('work') }), { kitten: 'onnxruntime==fake', why: null, made: 0, cached: 3 })
  // the failed line was tried again (it is not cached), and nothing else
  assert.equal(calls(home).length, 2)
  assert.deepEqual(JSON.parse(readFileSync(calls(home)[1].args[4], 'utf8')).map((j) => j.text), ['This line fails (fail).'])
})

test('a line with no voice renders silent, with its reason and its captions at a reading pace', async () => {
  const env = { ...process.env, GRIMOIRE_VOICE_HOME: fakeVoiceHome(), XDG_CACHE_HOME: temp('cache') }
  const scenes = reel.planScenes(storyboard(), FIXTURES)
  await reel.voiceScenes(scenes, { env, work: temp('work') })
  const flow = scenes.find((t) => t.scene.kind === 'flow')
  assert.equal(flow.silent, 'Kitten failed on this line: the fake voice fails on (fail)')
  assert.deepEqual(flow.parts, reel.silentParts('This line fails (fail).'))
  assert.equal(flow.voiceSec, flow.parts.at(-1).end)

  // with no Kitten installed, every line is silent, and the reason points to the setup
  const none = { ...process.env, GRIMOIRE_VOICE_HOME: temp('no-voice'), XDG_CACHE_HOME: temp('cache') }
  const silent = reel.planScenes(storyboard(), FIXTURES)
  const result = await reel.voiceScenes(silent, { env: none, work: temp('work') })
  assert.match(result.why, /^Kitten is not installed \(no .*kitten\/installed\.json\): run \/talk setup for its voices$/)
  const lines = silent.filter((t) => t.scene.say)
  assert.equal(lines.length, 4)
  for (const t of lines) {
    assert.equal(t.silent, result.why)
    assert.deepEqual(t.parts, reel.silentParts(t.scene.say))
  }
})

test('a line\'s cache key holds the model, the script and the gap: another model or script makes every line again', async () => {
  const key = { model: 'm1', voice: 'grace', speed: 1, gap: 0.22, text: 'One.' }
  assert.notEqual(reel.lineKey({ ...key, gap: 0.3 }), reel.lineKey(key))
  assert.notEqual(reel.lineKey({ ...key, model: 'm2' }), reel.lineKey(key))

  const home = fakeVoiceHome()
  const env = { ...process.env, GRIMOIRE_VOICE_HOME: home, XDG_CACHE_HOME: temp('cache') }
  assert.equal((await reel.voiceScenes(reel.planScenes(storyboard(), FIXTURES), { env, work: temp('work') })).made, 3)
  // the voice environment now holds another model file: no wav of the old one is served
  const installed = path.join(home, 'kitten', 'installed.json')
  writeFileSync(installed, JSON.stringify({ ...JSON.parse(readFileSync(installed, 'utf8')), models: { 'kitten_tts_2_mini.onnx': 'another-hash' } }))
  const again = await reel.voiceScenes(reel.planScenes(storyboard(), FIXTURES), { env, work: temp('work') })
  assert.deepEqual([again.made, again.cached], [3, 0])
  // the script reads the text aloud: another script is another voice too
  const script = path.join(temp('script'), 'kitten-say.py')
  writeFileSync(script, `${readFileSync(KITTEN_SCRIPT, 'utf8')}\n# changed\n`)
  assert.notEqual(reel.findKitten(env, script).model, reel.findKitten(env).model)
  const changed = await reel.voiceScenes(reel.planScenes(storyboard(), FIXTURES), { env, work: temp('work'), script })
  assert.deepEqual([changed.made, changed.cached], [3, 0])
})

test('a voice batch that never ends is stopped at its deadline: its child killed, its lines silent with the reason', async () => {
  const home = fakeVoiceHome()
  const env = { ...process.env, GRIMOIRE_VOICE_HOME: home, XDG_CACHE_HOME: temp('cache') }
  const reelJson = { title: 'Hang', chapters: [{ id: 'a', title: 'A', scenes: [
    { kind: 'title', tab: 'T', heading: 'H', persona: 'po', say: 'Ready.' },
    { kind: 'title', tab: 'T', heading: 'H', persona: 'design', say: 'This one hangs (hang).' },
  ] }] }
  const scenes = reel.planScenes(reelJson, FIXTURES)
  const t0 = performance.now()
  const result = await reel.voiceScenes(scenes, { env, work: temp('work'), timeoutMs: 500 })
  assert.ok(performance.now() - t0 < 10000, 'it gave up at its deadline')
  assert.deepEqual([result.why, result.made], [null, 1])
  assert.equal(scenes[0].silent, undefined, 'the line made before the deadline keeps its voice')
  assert.equal(scenes[1].silent, 'Kitten failed on this line: kitten-say.py did not finish in 0.5 s (the deadline for 2 lines): stopped')
  assert.deepEqual(scenes[1].parts, reel.silentParts('This one hangs (hang).'))
  // the child that hung is gone
  const pid = Number(readFileSync(path.join(home, 'hang.pid'), 'utf8'))
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
  rmSync(path.join(home, 'hang.pid'))
})

test('kitten-say.py --batch skips a job whose two files exist, and prints one JSON line per job', { skip: needs(HAS_PYTHON3, 'python3') }, () => {
  const dir = temp('batch-cached')
  const jobs = writeJobs(dir, [
    { text: 'One. Two.', voice: 'grace', speed: 1, out: path.join(dir, 'a.wav') },
    { text: 'Again.', voice: 'iris', speed: 1.1, out: path.join(dir, 'b.wav') },
  ])
  // both lines already made: the fake voice environment writes their wavs and sidecars
  const home = fakeVoiceHome()
  spawnSync(path.join(home, 'kitten', '.venv', 'bin', 'python'), [KITTEN_SCRIPT, '--home', home, '--batch', jobs])
  assert.ok(existsSync(path.join(dir, 'a.wav.json')) && existsSync(path.join(dir, 'b.wav.json')))
  // the real script, on the system Python: with every job made, it never imports numpy or the model
  const r = spawnSync('python3', [KITTEN_SCRIPT, '--home', temp('home'), '--batch', jobs], { encoding: 'utf8', env: { ...process.env, ...reel.VOICE_ENV } })
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(
    r.stdout.trim().split('\n').map((l) => JSON.parse(l)),
    [
      { out: path.join(dir, 'a.wav'), sec: 2.22, parts: [{ text: 'One.', start: 0, end: 1 }, { text: 'Two.', start: 1.22, end: 2.22 }], cached: true },
      { out: path.join(dir, 'b.wav'), sec: 1, parts: [{ text: 'Again.', start: 0, end: 1 }], cached: true },
    ],
  )
  // a sidecar that cannot be read is never served: the line is made again (here, with no model, it fails)
  writeFileSync(path.join(dir, 'b.wav.json'), JSON.stringify({ not: 'a list' }))
  const again = spawnSync('python3', [KITTEN_SCRIPT, '--home', temp('home'), '--batch', jobs], { encoding: 'utf8', env: { ...process.env, ...reel.VOICE_ENV } })
  assert.equal(again.status, 1, 'the line could not be made again')
  const [a, b] = again.stdout.trim().split('\n').map((l) => JSON.parse(l))
  assert.equal(a.cached, true)
  assert.deepEqual(Object.keys(b), ['out', 'error'])
})

function writeJobs(dir, jobs) {
  const file = path.join(dir, `jobs-${jobs.length}.json`)
  writeFileSync(file, JSON.stringify(jobs))
  return file
}
