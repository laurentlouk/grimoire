// grimoire · the pinned tools with real renders (spec D16), through the CLI: `reel check` stores the
// reference on its first run, renders nothing while nothing changed, and renders the reference again
// when FFmpeg's version changes (a fake FFmpeg on PATH that prints another version and runs the real
// one), then passes. A stored reference whose frames differ fails the check, and stops `reel render`:
// its report names the tool and the scenes, and no MP4 is written. It renders with Chrome and FFmpeg:
// it runs alone, after the other test files (scripts/run-tests.mjs, SERIAL).
//   Run:  node tools/reel/tests/check-render.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { CHROME, HAS_FFMPEG, fakeFfmpeg, needs, reel, renderEnv, runCli, temp } from './support.mjs'

const skip = needs(CHROME !== null, 'a Chrome (or REEL_CHROME)') || needs(HAS_FFMPEG, 'FFmpeg')
const SCENES = reel.SCENE_KINDS.length // tools/reel/reference.json: every scene kind, once (check.test.mjs)
const realFfmpeg = () => reel.toolVersions(process.env).ffmpeg

test('`reel check`: the first run stores the reference, the next renders nothing, and a faked FFmpeg version renders it again and passes', { skip, timeout: 600000 }, async () => {
  const env = renderEnv({}, { checked: false })
  const first = await runCli(['check'], env)
  assert.equal(first.code, 0, first.stderr)
  // stdout: the verdict alone; the reference's own render prints nothing there
  assert.equal(first.stdout.split('\n').filter(Boolean).length, 1, first.stdout)
  assert.match(first.stdout, /^reel check: the reference is stored \(no tools are recorded yet\), with chrome .*, ffmpeg \S+, node v[\d.]+, kokoro kokoro-onnx==fake: recorded in /m)
  const pinned = reel.readPinned(env)
  assert.equal(pinned.tools.ffmpeg, realFfmpeg())
  assert.equal(pinned.reference.scenes.length, SCENES)

  const unchanged = await runCli(['check'], env)
  assert.equal(unchanged.code, 0, unchanged.stderr)
  assert.match(unchanged.stdout, /^reel check: the tools are unchanged since .*: no render needed\n$/)
  assert.equal(unchanged.stderr, '', 'nothing rendered')

  const faked = { ...env, PATH: `${fakeFfmpeg('9.9.9-fake')}:${env.PATH}` }
  const changed = await runCli(['check'], faked)
  assert.equal(changed.code, 0, changed.stderr)
  assert.ok(changed.stderr.includes(`reel check: ffmpeg changed (${realFfmpeg()} → 9.9.9-fake): rendering the reference (`), changed.stderr)
  assert.equal(changed.stderr.match(/^reel check: {3}chapters\[\d\]\.scenes\[\d\] \(\w+\): SSIM [01]\.\d{4}$/gm)?.length, SCENES, changed.stderr)
  assert.match(changed.stdout, /reel check: passed: ffmpeg changed \(\S+ → 9\.9\.9-fake\), and every scene of the reference is at 0\.98 or above/)
  assert.equal(reel.readPinned(env).tools.ffmpeg, '9.9.9-fake')
})

test('a failed check stops `reel render`: the report names the tool and the scenes, and no MP4 is written', { skip, timeout: 600000 }, async () => {
  const env = renderEnv({}, { checked: false })
  const first = await runCli(['check'], env)
  assert.equal(first.code, 0, first.stderr)

  // the stored reference, with a red box over two of its scenes: frames a tool update would break
  const pinned = reel.readPinned(env)
  const [bars, flow] = [pinned.reference.scenes[3], pinned.reference.scenes[4]]
  const stored = path.join(path.dirname(reel.toolsFile(env)), 'reference.mp4')
  const boxed = `${stored}.boxed.mp4`
  const box = `drawbox=x=0:y=0:w=iw/2:h=ih:color=red:t=fill:enable='between(n,${bars.start},${flow.start + flow.frames - 1})'`
  const r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', stored, '-vf', box, '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', '-threads', '4', boxed], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  renameSync(boxed, stored)

  const dir = temp('stopped')
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify({ title: 'Stopped', fps: 10, width: 320, height: 180, chapters: [{ id: 'a', title: 'A', scenes: [{ kind: 'title', tab: 'T', heading: 'H' }] }] }))
  const out = path.join(dir, 'out', 'stopped.mp4')
  const faked = { ...env, PATH: `${fakeFfmpeg('9.9.9-fake')}:${env.PATH}` }
  const stopped = await runCli(['render', path.join(dir, 'reel.json'), out], faked)
  assert.equal(stopped.code, 1, stopped.stderr)
  assert.match(stopped.stderr, /reel check: failed: ffmpeg changed \(\S+ → 9\.9\.9-fake\), and 2 of 12 scenes of the reference differ from the stored ones: chapters\[1\]\.scenes\[0\] \(bars\): SSIM 0\.\d{4}, under 0\.98; chapters\[1\]\.scenes\[1\] \(flow\): SSIM 0\.\d{4}, under 0\.98\./)
  assert.match(stopped.stderr, /reel: the render is stopped: the tools check failed \(ffmpeg changed \(\S+ → 9\.9\.9-fake\)\)\. The report: /)
  assert.equal(existsSync(out), false, 'no MP4')
  assert.equal(stopped.stdout, '', 'the reference rendered for the check writes no line of the render\'s own')

  const report = JSON.parse(readFileSync(`${out}.report.json`, 'utf8'))
  assert.equal(report.written, false)
  assert.equal(report.stopped, 'the tools check failed')
  assert.deepEqual(report.check.changed, [{ tool: 'ffmpeg', was: realFfmpeg(), now: '9.9.9-fake' }])
  assert.deepEqual(report.check.differ.map((s) => [s.scene, s.kind]), [['chapters[1].scenes[0]', 'bars'], ['chapters[1].scenes[1]', 'flow']])
  assert.equal(report.check.scenes.length, SCENES)
  // nothing is recorded, and the new frames are kept beside the reference
  assert.equal(reel.readPinned(env).tools.ffmpeg, realFfmpeg())
  assert.ok(existsSync(report.check.kept))
})
