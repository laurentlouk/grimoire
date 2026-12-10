// grimoire · kitten-say.py --batch against the real voice environment, when Kitten is installed on
// this machine (grimoire-voice's /talk setup): a wav and its sentence timings per line, captions as
// written while the voice says them in words, the gap its job asks between sentences, a line that
// fails on its own, a second run that makes nothing, and a line whose sidecar cannot be read made
// again. It loads the model once, at 4 threads: it runs alone, after the other test files
// (scripts/run-tests.mjs, SERIAL).
//   Run:  node tools/reel/tests/kitten.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { HAS_KITTEN, KITTEN_SCRIPT, VOICE_HOME, needs, reel, temp } from './support.mjs'

const python = path.join(VOICE_HOME, 'kitten', '.venv', 'bin', 'python')
const batch = (jobs) => spawnSync(python, [KITTEN_SCRIPT, '--home', VOICE_HOME, '--batch', jobs], { encoding: 'utf8', env: { ...process.env, ...reel.VOICE_ENV } })

test('kitten-say.py --batch works against the real environment', { skip: needs(HAS_KITTEN, "Kitten (grimoire-voice's /talk setup)"), timeout: 300000 }, () => {
  const dir = temp('kitten')
  const jobs = path.join(dir, 'jobs.json')
  writeFileSync(jobs, JSON.stringify([
    { text: 'Version 0.96.0 ships today. Dr. Jones reviews it at 9 a.m. tomorrow.', voice: 'grace', speed: 1, gap: 0.4, out: path.join(dir, 'ava.wav') },
    { text: 'A calmer voice.', voice: 'Iris', speed: 1.1, out: path.join(dir, 'iris.wav') },
    { text: 'No such voice.', voice: 'af_heart', speed: 1, out: path.join(dir, 'nobody.wav') },
  ]))
  const first = batch(jobs)
  assert.equal(first.status, 1, 'one line failed')
  const [ava, iris, nobody] = first.stdout.trim().split('\n').map((l) => JSON.parse(l))
  // each caption is the sentence as written; the engine's own split of a silent line agrees
  assert.deepEqual(ava.parts.map((p) => p.text), ['Version 0.96.0 ships today.', 'Dr. Jones reviews it at 9 a.m. tomorrow.'])
  assert.deepEqual(reel.sentences('Version 0.96.0 ships today. Dr. Jones reviews it at 9 a.m. tomorrow.'), ava.parts.map((p) => p.text))
  assert.ok(ava.sec > 2 && ava.sec < 15, `${ava.sec} s`)
  assert.equal(ava.parts[0].start, 0)
  // the second sentence starts the job's gap, 0.4 s, after the first ends
  assert.ok(ava.parts[0].end > 0.5 && Math.abs(ava.parts[1].start - (ava.parts[0].end + 0.4)) <= 0.002, JSON.stringify(ava.parts))
  assert.ok(Math.abs(ava.parts[1].end - ava.sec) < 0.01, 'the last sentence ends with the wav')
  // the engine reads the same wav and sidecar back
  const read = reel.readCached(ava.out)
  assert.ok(Math.abs(read.sec - ava.sec) < 0.001, `${read.sec} s read back, ${ava.sec} s made`)
  assert.deepEqual(read.parts, ava.parts)
  assert.equal(iris.parts.length, 1)
  assert.deepEqual(nobody, { out: path.join(dir, 'nobody.wav'), error: 'no Kitten voice is called af_heart' })
  assert.equal(existsSync(path.join(dir, 'nobody.wav')), false)

  // again: the two made lines are skipped, and come back the same
  const again = batch(jobs)
  const [ava2, iris2] = again.stdout.trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(ava2, { ...ava, cached: true })
  assert.deepEqual(iris2, { ...iris, cached: true })
  assert.deepEqual(JSON.parse(readFileSync(`${ava.out}.json`, 'utf8')), ava.parts)

  // a sidecar that cannot be read is not served: the line is made again, the same
  writeFileSync(`${iris.out}.json`, '{ cut sho')
  const third = batch(jobs)
  const [, iris3] = third.stdout.trim().split('\n').map((l) => JSON.parse(l))
  assert.equal(iris3.cached, undefined, 'made again, not served')
  assert.deepEqual(iris3.parts.map((p) => p.text), iris.parts.map((p) => p.text))
  assert.ok(Math.abs(iris3.sec - iris.sec) < 0.05, `${iris3.sec} s again, ${iris.sec} s before`)
  assert.deepEqual(reel.readCached(iris.out).parts, iris3.parts)
})
