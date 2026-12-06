// grimoire · video out rendered: the skeleton `reel facts out` writes for a rough run, its words filled
// with placeholders, holds under `reel narrated`, then renders with Chrome and FFmpeg into an MP4
// whose ten chapters and duration ffprobe reads back. It drives a browser and an encoder: it runs
// alone, after the other test files (scripts/run-tests.mjs, SERIAL).
//   Run:  node tools/reel/tests/video-out-render.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { CHROME, FIXTURES, HAS_FFMPEG, needs, probe, renderEnv, runCli, temp } from './support.mjs'

const skip = needs(CHROME !== null, 'a Chrome (or REEL_CHROME)') || needs(HAS_FFMPEG, 'FFmpeg')
const RUN = '20261202-100000-ledger-rough'

test('the skeleton with placeholder words renders, with video out\'s ten chapters', { skip, timeout: 600000 }, async () => {
  const root = temp('video-out')
  const facts = await runCli(['facts', 'out', '--run', path.join(FIXTURES, 'runs', RUN), '--root', root], { ...process.env, CLAUDE_CONFIG_DIR: temp('claude') })
  assert.equal(facts.code, 0, facts.stderr)
  const dir = path.join(root, '.grimoire', 'reels', `${RUN}-out`)
  const skeleton = JSON.parse(readFileSync(path.join(dir, 'skeleton.json'), 'utf8'))

  // the narrator's part, as placeholders: every empty word filled
  const reel = structuredClone(skeleton)
  for (const chapter of reel.chapters) for (const scene of chapter.scenes) for (const key of ['say', 'heading', 'sub', 'label']) if (scene[key] === '') scene[key] = `Placeholder ${key} for ${scene.id}.`
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify(reel))
  const held = await runCli(['narrated', path.join(dir, 'skeleton.json'), path.join(dir, 'reel.json')], process.env)
  assert.equal(held.code, 0, held.stderr)

  // a small, fast render: the size and the frame rate are the render's, not the narrator's
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify({ ...reel, fps: 10, width: 640, height: 360 }))
  const out = path.join(dir, 'video-out.mp4')
  const r = await runCli(['render', path.join(dir, 'reel.json'), out], renderEnv())
  assert.equal(r.code, 0, r.stderr)
  const report = JSON.parse(readFileSync(`${out}.report.json`, 'utf8'))
  assert.equal(report.scenes.length, skeleton.chapters.reduce((n, c) => n + c.scenes.length, 0))
  assert.deepEqual(report.fallbacks, [])
  const p = probe(out)
  assert.ok(Math.abs(Number(p.format.duration) - report.seconds) < 0.1, `${p.format.duration} s, not ${report.seconds} s`)
  assert.deepEqual(p.streams.filter((s) => s.codec_type === 'video').map((s) => [s.width, s.height]), [[640, 360]])
  assert.deepEqual(p.chapters.map((c) => c.tags.title), [
    'What you got',
    'See it run',
    'What changed on screen',
    "How it's built",
    'Changes to the plan',
    'Went well and went wrong',
    'What was added',
    'What was hard',
    'Quality',
    'The bill and your call',
  ])
})
