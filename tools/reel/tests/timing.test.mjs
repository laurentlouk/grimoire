// grimoire · tests for reel's timing (src/reel/timing.ts): a scene lasts as long as its line or its
// clip and never less than its hold; only the frames inside an animation are captured, and a hold
// repeats one frame; a silent line's captions keep a reading pace; chapters are written for FFmpeg.
//   Run:  node tools/reel/tests/timing.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reel } from './support.mjs'

test('a scene lasts as long as its line or its clip, and never less than its hold', () => {
  const { VOICE_AT, CLIP_AT, sceneSeconds } = reel
  // the line: from VOICE_AT, with 0.75 s of breath after it
  assert.equal(sceneSeconds({ voiceSec: 10, clipSecs: [] }), VOICE_AT + 10 + 0.75)
  // the longest clip: from CLIP_AT, its last frame held 0.6 s
  assert.equal(sceneSeconds({ voiceSec: 2, clipSecs: [4, 9] }), CLIP_AT + 9 + 0.6)
  // the longer of the two
  assert.equal(sceneSeconds({ voiceSec: 12, clipSecs: [9] }), VOICE_AT + 12 + 0.75)
  // never less than its hold
  assert.equal(sceneSeconds({ voiceSec: 2, clipSecs: [], hold: 6 }), 6)
  assert.equal(sceneSeconds({ voiceSec: 8, clipSecs: [], hold: 6 }), VOICE_AT + 8 + 0.75)
  // and never less than the shortest scene, 2.5 s
  assert.equal(sceneSeconds({ voiceSec: 0, clipSecs: [] }), 2.5)
})

test('the frame plan captures only the frames inside an animation, and a hold repeats one frame', () => {
  // 90 frames at 30 fps; one animation from 100 ms to 500 ms, another from 1000 ms to 1100 ms
  const frames = reel.framePlan({ frames: 90, fps: 30, spans: [[100, 500], [1000, 1100]], end: 1100 })
  // frame 3 (100 ms) to one past 500 ms (frame 16), then frame 30 (1000 ms) to one past 1100 ms (frame 34)
  assert.deepEqual(frames, [0, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 30, 31, 32, 33, 34])
  // the list FFmpeg reads: each captured frame lasts until the next captured one, the last to the scene's end
  const list = reel.holdList(frames, 90, 30)
  assert.match(list, /^ffconcat version 1\.0\n/)
  assert.match(list, /file '00016\.jpg'\nduration 0\.466667\n/)
  assert.match(list, /file '00034\.jpg'\nduration 1\.866667\nfile '00034\.jpg'\n$/)
  const total = [...list.matchAll(/duration (\S+)/g)].reduce((s, m) => s + Number(m[1]), 0)
  assert.ok(Math.abs(total - 3) < 1e-4, `the scene's frames last ${total} s, not 3 s`)
  // a still scene is one frame, held
  assert.deepEqual(reel.framePlan({ frames: 75, fps: 30, spans: [], end: 0 }), [0])
  // an animation that never ends: every frame
  assert.equal(reel.framePlan({ frames: 12, fps: 30, spans: [], end: -1 }).length, 12)
})

test('a silent line\'s captions are timed at a reading pace, sentence by sentence', () => {
  const parts = reel.silentParts('A short one. Then a sentence of eight words in it! Ok?')
  assert.deepEqual(parts.map((p) => p.text), ['A short one.', 'Then a sentence of eight words in it!', 'Ok?'])
  // 2.6 words a second, at least a second each, 0.22 s between two
  assert.deepEqual(parts.map((p) => [p.start, p.end]), [[0, 1.154], [1.374, 4.451], [4.671, 5.671]])
})

test('the chapters are written for FFmpeg with their special characters escaped', () => {
  const meta = reel.ffmetadata('A = B', [{ title: 'One; #1', start: 0, end: 2500 }, { title: 'Two\\three', start: 2500, end: 4000 }])
  assert.equal(meta, ';FFMETADATA1\ntitle=A \\= B\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=2500\ntitle=One\\; \\#1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=2500\nEND=4000\ntitle=Two\\\\three\n')
})
