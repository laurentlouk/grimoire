// grimoire · tests for reel's timing (src/reel/timing.ts): a scene lasts as long as its line or its
// clip and never less than its hold; a move opens every beat but its chapter's first, a chapter that
// does not open on a title scene opens on a title beat, and each scene says when it settles; only
// the frames inside an animation are captured, and a hold repeats one frame; a silent line's
// captions keep a reading pace; chapters are written for FFmpeg.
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

/** Two chapters: one opens on a title scene, the other on a diagram, so it gets a title beat. */
const STAGED = {
  title: 'Staged',
  fps: 10,
  chapters: [
    { id: 'a', title: 'A', scenes: [{ kind: 'title', tab: 'T', heading: 'Opening' }, { kind: 'points', heading: 'Points', points: ['One'] }] },
    { id: 'b', title: 'B', scenes: [{ kind: 'bars', heading: 'Bars', rows: [{ label: 'x', value: 1 }] }, { kind: 'stills', heading: 'Screens', a: { label: 'Before' }, b: { label: 'After' } }] },
  ],
}

test('layout: a move opens every beat but its chapter\'s first, and a chapter that opens on another kind than a title gets a title beat', () => {
  const scenes = reel.planScenes(STAGED, '/')
  assert.equal(reel.layout(scenes, 10), 118)
  // [start, frames, lead (the title beat's frames), moves, settled], in frames at 10 fps, with no line:
  assert.deepEqual(scenes.map((t) => [t.start, t.frames, t.lead, t.moves, t.settled]), [
    [0, 25, 0, false, 8], // the chapter's first beat: no move; the shortest scene, 2.5 s; its one word in 0.15 + 0.62 s after it shows
    // a move of 1.1 s; its words show 0.7 s in and its heading is in 0.77 s later: 1.47 s. Its one item slides in then,
    // over 0.48 s, and a breath of 0.75 s follows: 0.7 + 0.77 + 0.48 + 0.75 = 2.7 s
    [25, 27, 0, true, 40],
    [52, 41, 16, true, 84], // the title beat (1.6 s), then a move; a diagram fades in once parked, over 0.5 s: 1.6 s after its beat
    [93, 25, 0, true, 104], // a screen shows 0.7 s in, over 0.4 s: settled when the camera parks, 1.1 s
  ])
  // each chapter starts at its title beat
  assert.deepEqual(reel.chapterSpans(scenes, ['A', 'B'], 10), [{ title: 'A', start: 0, end: 5200 }, { title: 'B', start: 5200, end: 11800 }])
  assert.equal(reel.MOVE, 1.1)
  assert.equal(reel.TITLE_BEAT, 1.6)
})

test('a heading reveals word by word, 0.11 s apart and all within 0.6 s; its beat settles once its last word has risen', () => {
  assert.deepEqual(reel.wordTimes('Some points', 0.15), [0.15, 0.26])
  // ten words share 0.6 s: 0.0667 s apart
  assert.deepEqual(reel.wordTimes('Save the cart *for later*, before a line is built', 0.15), [0.15, 0.217, 0.283, 0.35, 0.417, 0.483, 0.55, 0.617, 0.683, 0.75])
  assert.deepEqual(reel.wordTimes('  One  ', 0.4), [0.4])
  assert.equal(reel.HEADING_AT, 0.15)
  assert.equal(reel.WORD_RISE, 0.62)
  const story = { title: 'W', fps: 10, chapters: [{ id: 'a', title: 'A', scenes: [
    { kind: 'title', tab: 'T', heading: 'Save the cart *for later*' },
    { kind: 'points', heading: 'Three short words', points: ['One'] },
    { kind: 'status', heading: 'Save the cart *for later*, before a line is built', rows: [{ mark: 'done', text: 'Done' }] },
    { kind: 'ask', heading: 'Yours', items: ['A'] },
    { kind: 'decision', label: 'D1', question: 'Where does a saved cart live?', choice: 'On the account', why: ['It follows the shopper'] },
  ] }] }
  const scenes = reel.planScenes(story, '/')
  reel.layout(scenes, 10)
  // each scene's words from its reveal, and its heading in when the last word has risen (0.62 s):
  assert.deepEqual(scenes.map((t) => reel.revealsOf(t).words), [
    [0.15, 0.26, 0.37, 0.48, 0.59],
    [0.15, 0.26, 0.37],
    [0.15, 0.217, 0.283, 0.35, 0.417, 0.483, 0.55, 0.617, 0.683, 0.75],
    [0.15],
    [0.15, 0.26, 0.37, 0.48, 0.59, 0.7], // a decision opens on its question
  ])
  // settled, in frames from the scene's start at 10 fps: the title shows at once, so 0.59 + 0.62 = 1.21 s; the
  // others show 0.7 s into their move: 0.7 + 0.37 + 0.62 = 1.69 s, 0.7 + 1.37 = 2.07 s, 0.7 + 0.77 = 1.47 s
  assert.deepEqual(scenes.map((t) => t.settled - t.start).slice(0, 4), [12, 17, 21, 15])
  // diagrams and screens have no heading to reveal
  const flat = reel.planScenes(STAGED, '/')
  reel.layout(flat, 10)
  assert.deepEqual(flat.map((t) => reel.revealsOf(t)?.words ?? null), [[0.15], [0.15], null, null])
})

/** A line's parts as a voice says them: each sentence `sec` long, 0.22 s apart. */
const said = (...secs) => {
  let at = 0
  return secs.map((sec, i) => {
    if (i > 0) at += 0.22
    const part = { text: `Sentence ${i + 1}.`, start: Math.round(at * 1000) / 1000, end: Math.round((at + sec) * 1000) / 1000 }
    at += sec
    return part
  })
}

test('items appear at the start of the line\'s sentences, item i at sentence i, never before the heading is in; past the sentences, 0.15 s apart', () => {
  assert.equal(reel.ITEM_STEP, 0.15)
  assert.equal(reel.ITEM_IN, 0.48)
  assert.equal(reel.AFTER_ITEMS, 0.6)
  const story = { title: 'Items', fps: 10, chapters: [{ id: 'a', title: 'A', scenes: [
    { kind: 'points', heading: 'Three short words', points: ['One', 'Two', 'Three'], pill: { text: 'Pill', tone: 'green' } },
    { kind: 'status', heading: 'Rows', rows: ['done', 'other', 'missing', 'stop'].map((mark) => ({ mark, text: mark })) },
    { kind: 'ask', heading: 'Your call', items: ['A', 'B', 'Neither'], footer: 'Pick one' },
    { kind: 'points', heading: 'Quiet', points: ['One', 'Two', 'Three'] },
  ] }] }
  const scenes = reel.planScenes(story, '/')
  scenes[0].parts = said(1, 1) // two sentences, three items
  scenes[1].parts = said(2, 1.4, 1.6, 1) // a sentence per row
  scenes[2].parts = said(0.3, 0.4, 2) // short sentences: the heading is not in yet
  for (const t of scenes) t.voiceSec = t.parts.at(-1)?.end ?? 0
  reel.layout(scenes, 10)
  // a list's beat always opens with a move: its words show 0.7 s in, and its line starts 0.9 s in, 0.2 s after
  // the reveal. Each scene's [heading in, items, what comes last, done], in seconds from its reveal:
  assert.deepEqual(scenes.map((t) => { const r = reel.revealsOf(t); return [r.headingIn, r.items, r.last, r.done] }), [
    // the heading is in at 0.99 s, after sentence 1 (0.2 s): item 1 waits for it. Item 2 at sentence 2 (0.2 + 1.22 s);
    // item 3 has no sentence: 0.15 s after item 2. The pill 0.6 s after the last item, done once it has popped (0.36 s)
    [0.99, [0.99, 1.42, 1.57], 2.17, 2.53],
    // a sentence per row: 0.2, 2.42, 4.04 and 5.86 s, the first once the heading is in (0.77 s); done once the last has slid in (0.48 s)
    [0.77, [0.77, 2.42, 4.04, 5.86], null, 6.34],
    // two sentences start before the heading is in (0.88 s): the first item then, the second 0.15 s after it; the third
    // at its sentence (1.34 s). The footer 0.6 s after the last item, done once it has faded in (0.5 s)
    [0.88, [0.88, 1.03, 1.34], 1.94, 2.44],
    // no line: from the heading in, 0.15 s apart
    [0.77, [0.77, 0.92, 1.07], null, 1.55],
  ])
  // a beat lasts as long as its line, or until its last reveal is done and a breath (0.75 s) after it, whichever is longer.
  // In frames at 10 fps, the first scene's title beat (16 frames) included:
  assert.deepEqual(scenes.map((t) => t.frames), [
    56, // the reveals: 0.7 + 2.53 + 0.75 = 3.98 s, longer than the line: 0.9 + 2.22 + 0.75 = 3.87 s
    83, // the line: 0.9 + 6.66 + 0.75 = 8.31 s
    48, // the line: 0.9 + 3.14 + 0.75 = 4.79 s
    30, // no line: the reveals, 0.7 + 1.55 + 0.75 = 3 s, past the shortest scene's 2.5 s
  ])
})

test('a decision opens on its question, pulls focus to its choice, takes its reasons on the voice, strikes its rejected options one by one, and pops its pill last', () => {
  assert.equal(reel.PULL, 0.7)
  assert.equal(reel.STRIKE, 0.4)
  const story = { title: 'Decisions', fps: 10, chapters: [{ id: 'a', title: 'A', scenes: [
    { kind: 'decision', label: 'D1', question: 'Where does a saved cart live?', choice: 'On the account', why: ['It follows them', 'Support sees it'], rejected: [{ name: 'The device', why: 'lost' }, { name: 'A cookie', why: 'cleared' }], oneWay: true },
    { kind: 'decision', label: 'D2', question: 'Which one?', choice: 'This one', why: ['A', 'B', 'C'] },
  ] }] }
  const scenes = reel.planScenes(story, '/')
  scenes[0].parts = said(2.5, 1.5, 1, 1)
  scenes[0].voiceSec = 6.66
  reel.layout(scenes, 10)
  const [one, two] = scenes.map((t) => reel.revealsOf(t))
  // the question's six words from 0.15 s, the last (0.7 s) risen at 1.32 s: focus pulls to the choice then, over 0.7 s
  assert.deepEqual([one.words, one.pull, one.headingIn], [[0.15, 0.26, 0.37, 0.48, 0.59, 0.7], 1.32, 2.02])
  // the reasons on the voice: sentence 1 starts at 0.2 s, before the choice is in, so reason 1 waits for it; reason 2 at
  // sentence 2 (0.2 + 2.72 s). Each rejected option struck 0.6 s after the one before, from the last reason; the pill last
  assert.deepEqual([one.items, one.struck, one.last], [[2.02, 2.92], [3.52, 4.12], 4.72])
  // done when the pill has popped (0.36 s); its line (0.9 + 6.66 + 0.75 = 8.31 s) is longer than its reveals (0.7 + 5.08 + 0.75)
  assert.equal(one.done, 5.08)
  // settled once the camera has parked and the choice is in: 0.7 + 2.02 s, plus the chapter's title beat (16 frames)
  assert.deepEqual([scenes[0].frames, scenes[0].settled], [16 + 83, 16 + 27])
  // no line, nothing rejected, no pill: the reasons 0.15 s apart from the choice in
  assert.deepEqual([two.pull, two.headingIn, two.items, two.struck, two.last, two.done], [0.88, 1.58, [1.58, 1.73, 1.88], [], null, 2.36])
  // its beat: 0.7 + 2.36 + 0.75 = 3.81 s
  assert.deepEqual([scenes[1].frames, scenes[1].settled - scenes[1].start], [38, 23])
})

test('layout with a voice: the line starts 0.9 s into its beat, so the beat lasts its line and a breath; settled does not wait for it', () => {
  const scenes = reel.planScenes(STAGED, '/')
  scenes[1].voiceSec = 2.34
  scenes[2].voiceSec = 2.34
  reel.layout(scenes, 10)
  assert.equal(reel.VOICE_AT, 0.9)
  // 0.9 s, the line's 2.34 s, then 0.75 s: 3.99 s; the title beat's 16 frames come first
  assert.deepEqual(scenes.map((t) => [t.start, t.frames, t.settled]), [[0, 25, 8], [25, 40, 40], [65, 56, 97], [121, 25, 132]])
})

test('layout: compare plays A then B, so it lasts both clips; a clip starts once the camera has parked', () => {
  const storyboard = { title: 'C', chapters: [{ id: 'c', title: 'C', scenes: [{ kind: 'title', tab: 'T', heading: 'H' }, { kind: 'compare', heading: 'A then B', a: { label: 'A', clip: 'a.mp4' }, b: { label: 'B', clip: 'b.mp4' } }] }] }
  const scenes = reel.planScenes(storyboard, '/')
  scenes[1].clips[0].sec = 1
  scenes[1].clips[1].sec = 2
  reel.layout(scenes, 10)
  // from 1.3 s, A's 1 s then B's 2 s, the last frame held 0.6 s: 4.9 s
  assert.equal(reel.CLIP_AT, 1.3)
  assert.equal(scenes[1].frames, 49)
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
