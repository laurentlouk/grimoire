// grimoire · a full render with Chrome and FFmpeg: a storyboard with every scene kind, two clips and
// the fake voice environment, rendered into an MP4 whose duration and chapters ffprobe reads back,
// with no network request seen over the DevTools protocol and a silent line named in the report;
// a scene that reaches the network stops the render; and a walk recorded as a clip. It drives a
// browser and an encoder: it runs alone, after the other test files (scripts/run-tests.mjs, SERIAL).
//   Run:  node tools/reel/tests/render.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { CHROME, FIXTURES, HAS_FFMPEG, makeClip, needs, probe, renderEnv, runCli, temp } from './support.mjs'

const skip = needs(CHROME !== null, 'a Chrome (or REEL_CHROME)') || needs(HAS_FFMPEG, 'FFmpeg')

// Each scene's frames at 10 fps, by the timing's rules, with the fake voices' 1 s sentences:
const EXPECTED = [
  34, // title: two sentences, 2.22 s, from 0.45 s, then 0.75 s: 3.42 s
  25, // points: one sentence, 1 s: 2.2 s, so the shortest scene, 2.5 s
  30, // decision: no line, a hold of 3 s
  25, // bars: no line
  27, // flow: its line fails, so it is silent, read at 2.6 words a second: 1.538 s, so 2.738 s
  36, // compare: the longest clip, 2 s, from 1 s, its last frame held 0.6 s: 3.6 s
  26, // clip: 1 s, so 2.6 s
  25, // status
  25, // stats
  25, // ask: one sentence
  25, // html
]

test('a full render: its duration, its chapters read back by ffprobe, no network request, and its silent line named', { skip, timeout: 600000 }, async () => {
  const dir = temp('render')
  cpSync(path.join(FIXTURES, 'every-kind.json'), path.join(dir, 'reel.json'))
  mkdirSync(path.join(dir, 'clips'))
  makeClip(path.join(dir, 'clips', 'a.mp4'), 1)
  makeClip(path.join(dir, 'clips', 'b.mp4'), 2)
  const out = path.join(dir, 'out', 'every-kind.mp4')
  const r = await runCli(['render', path.join(dir, 'reel.json'), out], renderEnv({ REEL_KEEP_WORK: '1' }))
  assert.equal(r.code, 0, r.stderr)
  const work = /the work folder is kept: (\S+)/.exec(r.stderr)?.[1]
  try {
    // written under a temporary name, then renamed: only the MP4 and its report are left
    assert.deepEqual(readdirSync(path.join(dir, 'out')).sort(), ['every-kind.mp4', 'every-kind.mp4.report.json'])
    assert.doesNotMatch(r.stderr, /network request/)
    const report = JSON.parse(readFileSync(`${out}.report.json`, 'utf8'))
    const seconds = EXPECTED.reduce((a, b) => a + b, 0) / 10
    assert.deepEqual(report.scenes.map((s) => Math.round(s.sec * 10)), EXPECTED)
    assert.equal(report.seconds, seconds)

    // what ffprobe reads back: the duration, the picture's size, a sound track, and the chapters
    const p = probe(out)
    assert.ok(Math.abs(Number(p.format.duration) - seconds) < 0.1, `${p.format.duration} s, not ${seconds} s`)
    assert.deepEqual(p.streams.filter((s) => s.codec_type === 'video').map((s) => [s.width, s.height]), [[640, 360]])
    assert.equal(p.streams.filter((s) => s.codec_type === 'audio').length, 1)
    assert.deepEqual(
      p.chapters.map((c) => [c.tags.title, Number(c.start_time), Number(c.end_time)]),
      [['The opening', 0, 5.9], ['The middle; with = and #', 5.9, 20.3], ['The close', 20.3, 30.3]],
    )

    // the silent line: named in the report, with its reason, and its caption still on its page
    assert.deepEqual(report.silent, [{ scene: 'chapters[1].scenes[2]', n: 4, persona: 'Marco', line: 'This line fails (fail).', why: 'Kokoro failed on this line: the fake voice fails on (fail)' }])
    assert.deepEqual(report.scenes.map((s) => s.voice), ['kokoro', 'kokoro', null, null, 'silent', null, null, null, null, 'kokoro', null])
    assert.match(readFileSync(path.join(work, 'scenes', '04.html'), 'utf8'), /<p class="cap"><span class="last"[^>]*>This line fails \(fail\)\.<\/span>/)
    assert.deepEqual(report.fallbacks, [])
    assert.equal(report.tools.node, process.version)
    assert.match(report.tools.chrome, /Chrome\/\d+/)
    assert.match(report.tools.ffmpeg, /^\S+$/)
    assert.equal(report.tools.kokoro, 'kokoro-onnx==fake')
    // only the frames that move were captured
    assert.ok(report.captured < report.frames, `${report.captured} of ${report.frames} frames captured`)
  } finally {
    if (work) rmSync(work, { recursive: true, force: true })
  }
})

test('a scene that makes a network request stops the render, naming the scene and the URL', { skip, timeout: 120000 }, async () => {
  const dir = temp('network')
  // a port nothing listens on: the request is refused at once, and the watcher still sees it
  const url = 'http://127.0.0.1:9/pixel.png'
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify({ title: 'Net', fps: 10, width: 320, height: 180, chapters: [{ id: 'a', title: 'A', scenes: [{ kind: 'html', html: `<img src="${url}">` }] }] }))
  const out = path.join(dir, 'net.mp4')
  const r = await runCli(['render', path.join(dir, 'reel.json'), out], renderEnv())
  assert.equal(r.code, 1)
  assert.ok(r.stderr.includes(`chapters[0].scenes[0] (a html scene) made a network request: ${url}`), r.stderr)
  assert.deepEqual(readdirSync(dir), ['reel.json'])
})

test('a walk records a page, scrolled step by step, as a clip', { skip, timeout: 120000 }, async () => {
  const dir = temp('walk')
  writeFileSync(path.join(dir, 'page.html'), `<!DOCTYPE html><body style="margin:0">${Array.from({ length: 6 }, (_, i) => `<section id="s${i}" style="height:400px;background:hsl(${i * 60} 60% 50%)">${i}</section>`).join('')}</body>`)
  writeFileSync(path.join(dir, 'walk.json'), JSON.stringify({ url: 'page.html', width: 320, height: 180, fps: 10, seconds: 1.5, steps: [{ at: 0, to: 0 }, { at: 1, to: '#s3' }] }))
  const out = path.join(dir, 'walk.mp4')
  const r = await runCli(['walk', path.join(dir, 'walk.json'), out], renderEnv())
  assert.equal(r.code, 0, r.stderr)
  const p = probe(out)
  assert.ok(Math.abs(Number(p.format.duration) - 1.5) < 0.1, `${p.format.duration} s`)
  assert.deepEqual(p.streams.map((s) => [s.codec_type, s.width, s.height]), [['video', 320, 180]])
  assert.equal(existsSync(path.join(dir, `.walk.${r.child.pid}.part.mp4`)), false)
})
