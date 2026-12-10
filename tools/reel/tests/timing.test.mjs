// grimoire · tests for reel's timing (src/reel/timing.ts): a scene lasts as long as its line or its
// clip and never less than its hold; a move opens every beat but its chapter's first, a chapter that
// does not open on a title scene opens on a title beat, and each scene says when it settles; only
// the frames inside an animation are captured, and a hold repeats one frame; a silent line's
// captions keep a reading pace; chapters are written for FFmpeg. A beat's reveals: its heading's
// words, its items on its line's sentences, a decision's pull and strikes, a prompt's typing capped
// at 2.5 s; a beat settles once its heading is in, and lasts until its last reveal is done. A
// screen's heading leads in, then the camera pushes into it: a stills scene's wipe and cursor follow,
// its clips start once the push is done, and a compare lasts both its clips and the wipe between.
//   Run:  node tools/reel/tests/timing.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { HAS_PYTHON3, KITTEN_SCRIPT, needs, reel } from './support.mjs'

test('a scene lasts as long as its line or its clip, and never less than its hold', () => {
  const { VOICE_AT, sceneSeconds } = reel
  // the line: from VOICE_AT, with 0.75 s of breath after it
  assert.equal(sceneSeconds({ voiceSec: 10, clipSecs: [] }), VOICE_AT + 10 + 0.75)
  // the longest clip: from when its clips start, its last frame held 0.6 s
  assert.equal(sceneSeconds({ voiceSec: 2, clipSecs: [4, 9], clipAt: 2.98 }), 2.98 + 9 + 0.6)
  // the longer of the two
  assert.equal(sceneSeconds({ voiceSec: 12, clipSecs: [9], clipAt: 2.98 }), VOICE_AT + 12 + 0.75)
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
  assert.equal(reel.layout(scenes, 10), 127)
  // [start, frames, lead (the title beat's frames), moves, settled], in frames at 10 fps, with no line:
  assert.deepEqual(scenes.map((t) => [t.start, t.frames, t.lead, t.moves, t.settled]), [
    [0, 25, 0, false, 8], // the chapter's first beat: no move; the shortest scene, 2.5 s; its one word in 0.15 + 0.62 s after it shows
    // a move of 1.1 s; its words show 0.7 s in and its heading is in 0.77 s later: 1.47 s. Its one item slides in then,
    // over 0.48 s, and a breath of 0.75 s follows: 0.7 + 0.77 + 0.48 + 0.75 = 2.7 s
    [25, 27, 0, true, 40],
    [52, 41, 16, true, 84], // the title beat (1.6 s), then a move; a diagram fades in once parked, over 0.5 s: 1.6 s after its beat
    // a screen's heading shows 0.7 s in; its one word is in 0.15 + 0.62 s later, holds 0.3 s, then the push into the screen
    // takes 0.9 s: settled at 0.7 + 1.97 = 2.67 s. No before, so no wipe: 2.67 s and a breath of 0.75 s
    [93, 34, 0, true, 120],
  ])
  // each chapter starts at its title beat
  assert.deepEqual(reel.chapterSpans(scenes, ['A', 'B'], 10), [{ title: 'A', start: 0, end: 5200 }, { title: 'B', start: 5200, end: 12700 }])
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
  // diagrams have no heading to reveal; a screen's heading reveals on the set before its screen pushes in
  const flat = reel.planScenes(STAGED, '/')
  reel.layout(flat, 10)
  assert.deepEqual(flat.map((t) => reel.revealsOf(t)?.words ?? null), [[0.15], [0.15], null, [0.15]])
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

test('a prompt is typed at a steady pace, 0.045 s a character from 0.45 s; a long one quickens so its last character lands before the 2.5 s cap', () => {
  assert.deepEqual([reel.TYPE_AT, reel.TYPE_STEP, reel.TYPE_CAP], [0.45, 0.045, 2.5])
  assert.deepEqual(reel.typedTimes('Save it'), [0.45, 0.495, 0.54, 0.585, 0.63, 0.675, 0.72])
  // its whitespace runs are one space: 'Let a shop' is ten characters
  assert.equal(reel.typedTimes('  Let  a\n shop ').length, 10)
  // 100 characters: 0.025 s apart, the last at 0.45 + 99 × 0.025 = 2.925 s, before the cap at 0.45 + 2.5 s
  const hundred = reel.typedTimes('x'.repeat(100))
  assert.deepEqual([hundred[1], hundred.at(-1)], [0.475, 2.925])
  for (const n of [55, 56, 100, 300, 1000]) {
    const times = reel.typedTimes('y'.repeat(n))
    assert.equal(times.length, n)
    assert.ok(times.at(-1) < reel.TYPE_AT + reel.TYPE_CAP, `${n} characters: the last at ${times.at(-1)} s`)
    assert.ok(times.every((x, i) => i === 0 || x > times[i - 1]), `${n} characters: one at a time`)
  }
  // each character takes its step, so n characters take n steps: 55 at the steady pace take 2.475 s, the last at 0.45 + 54 ×
  // 0.045 = 2.88 s; 56 would take 2.52 s, past the cap, so they quicken to 2.5 / 56 s each: the last at 0.45 + 55 × 0.04464 s
  assert.equal(reel.typedTimes('y'.repeat(55)).at(-1), 2.88)
  assert.equal(reel.typedTimes('y'.repeat(56)).at(-1), 2.905)
})

test('a title scene with a prompt types it, lifts the line into the title, then reveals the title: it settles once the title is in, and lasts until its sub is', () => {
  assert.deepEqual([reel.LIFT_AFTER, reel.LIFT, reel.TITLE_IN_LIFT], [0.5, 0.8, 0.35])
  const story = { title: 'Video in', fps: 10, chapters: [{ id: 'summary', title: 'In 45 seconds', scenes: [
    { kind: 'title', tab: 'Video in', heading: 'Export a *month*', sub: 'Before a line is built', prompt: 'Let a shop owner export the orders' },
    { kind: 'title', tab: 'Video in', heading: 'Export a *month*', sub: 'Before a line is built' },
  ] }] }
  const scenes = reel.planScenes(story, '/')
  reel.layout(scenes, 10)
  const [typed, plain] = scenes.map((t) => reel.revealsOf(t))
  // 34 characters at the steady pace: the last at 0.45 + 33 × 0.045 = 1.935 s. The line lifts 0.5 s later, over 0.8 s, and
  // the title's words rise from 0.35 s into the lift; its last word is in at 3.005 + 0.62 s, and its sub fades in then (0.5 s)
  assert.deepEqual([typed.typed.length, typed.typed[0], typed.typed.at(-1), typed.lift], [34, 0.45, 1.935, 2.435])
  assert.deepEqual([typed.words, typed.headingIn, typed.last, typed.done], [[2.785, 2.895, 3.005], 3.625, 3.625, 4.125])
  // the opening shows at once: settled at 3.625 s, and its beat lasts its reveals and a breath, 4.125 + 0.75 s
  assert.deepEqual([scenes[0].start, scenes[0].settled, scenes[0].frames], [0, 36, 49])
  // a title scene with no prompt (a storyboard from before it) reveals its title at once, with nothing typed
  assert.deepEqual([plain.typed, plain.lift, plain.words, plain.headingIn], [[], null, [0.15, 0.26, 0.37], 0.99])
})

test('layout with a voice: the line starts 0.9 s into its beat, so the beat lasts its line and a breath; settled does not wait for it', () => {
  const scenes = reel.planScenes(STAGED, '/')
  scenes[1].voiceSec = 2.34
  scenes[2].voiceSec = 2.34
  reel.layout(scenes, 10)
  assert.equal(reel.VOICE_AT, 0.9)
  // 0.9 s, the line's 2.34 s, then 0.75 s: 3.99 s; the title beat's 16 frames come first
  assert.deepEqual(scenes.map((t) => [t.start, t.frames, t.settled]), [[0, 25, 8], [25, 40, 40], [65, 56, 97], [121, 34, 148]])
})

test('a screen leads in: its heading on the set, the push into the screen as the heading becomes its label; a before, the wipe, then the cursor and its ring; a clip once the push is done', () => {
  assert.deepEqual([reel.LEAD_HOLD, reel.PUSH_IN, reel.BEFORE_HOLD, reel.WIPE, reel.CURSOR_AFTER, reel.CURSOR_MOVE, reel.RING_IN, reel.CLIP_AFTER], [0.3, 0.9, 1, 0.8, 0.2, 0.6, 0.5, 0.2])
  const story = { title: 'Screens', fps: 10, chapters: [{ id: 'a', title: 'A', scenes: [
    { kind: 'clip', heading: 'Its motion', clip: 'c.mp4' },
    { kind: 'stills', heading: 'The summary', a: { label: 'Before', image: 'a.png' }, b: { label: 'After', image: 'b.png' } },
    { kind: 'compare', heading: 'A then B', a: { label: 'A', clip: 'a.mp4' }, b: { label: 'B', clip: 'b.mp4' } },
    { kind: 'clip', heading: '', clip: 'c.mp4' },
    { kind: 'stills', heading: 'A new state', a: { label: 'Before: none, a new state' }, b: { label: 'After', image: 'b.png' } },
  ] }] }
  const scenes = reel.planScenes(story, '/')
  scenes[0].clips[0].sec = 2
  Object.assign(scenes[2].clips[0], { sec: 1 })
  Object.assign(scenes[2].clips[1], { sec: 2 })
  scenes[3].clips[0].sec = 1
  reel.layout(scenes, 10)
  // in seconds from the beat's reveal, 0.7 s into its move: [words, push, heading in as its label, wipe, cursor, done]
  assert.deepEqual(scenes.map((t) => { const r = reel.revealsOf(t); return [r.words, r.push, r.headingIn, r.wipe, r.cursor, r.done] }), [
    // two words, the last in at 0.26 + 0.62 = 0.88 s; it holds 0.3 s, then the push takes 0.9 s: the label is in at 2.08 s
    [[0.15, 0.26], 1.18, 2.08, null, null, 2.08],
    // the before shows 1 s, the wipe takes 0.8 s, the cursor sets off 0.2 s later (4.08 s), travels 0.6 s, and its ring takes 0.5 s
    [[0.15, 0.26], 1.18, 2.08, 3.08, 4.08, 5.18],
    // a compare's wipe comes when A ends: its clips set it, and its length
    [[0.15, 0.26, 0.37], 1.29, 2.19, null, null, 2.19],
    // an empty heading: nothing to reveal, so the camera pushes into the screen at once
    [[], 0, 0.9, null, null, 0.9],
    // no before: the after shows alone, with no wipe and no cursor
    [[0.15, 0.26, 0.37], 1.29, 2.19, null, null, 2.19],
  ])
  // the clips start 0.2 s after the push, in seconds of the beat: 0.7 + 2.08 + 0.2, 0.7 + 2.19 + 0.2 and 0.7 + 0.9 + 0.2
  assert.deepEqual([scenes[0], scenes[2], scenes[3]].map((t) => reel.clipAt(t)), [2.98, 3.09, 1.8])
  // [frames, settled from the scene's start], at 10 fps; the chapter's title beat (16 frames) opens the first
  assert.deepEqual(scenes.map((t) => [t.frames, t.settled - t.start]), [
    [16 + 56, 16 + 28], // its clip from 2.98 s, 2 s, its last frame held 0.6 s: 5.58 s; settled once the label is in, 0.7 + 2.08 s
    [66, 28], // its reveals: 0.7 + 5.18 + 0.75 = 6.63 s
    [75, 29], // A from 3.09 s (1 s), the wipe (0.8 s), then B (2 s), its last frame held 0.6 s: 7.49 s
    [34, 16], // its clip from 1.8 s, 1 s, then 0.6 s: 3.4 s; settled at 0.7 + 0.9 s
    [36, 29], // 0.7 + 2.19 + 0.75 = 3.64 s
  ])
})

test('a clip right after a stills scene of its chapter plays in its after\'s place: no move, no lead-in, from 0.5 s', () => {
  const stills = (heading, after) => ({ kind: 'stills', heading, a: { label: 'Before', image: 'a.png' }, b: after ? { label: 'After', image: 'b.png' } : { label: 'No after' } })
  const clip = (heading) => ({ kind: 'clip', heading, clip: 'c.mp4' })
  const story = { title: 'In place', fps: 10, chapters: [
    { id: 'a', title: 'A', scenes: [stills('The summary', true), clip('In motion'), stills('No after', false), clip('Moves'), stills('Last one', true)] },
    { id: 'b', title: 'B', scenes: [clip('Next')] },
  ] }
  const scenes = reel.planScenes(story, '/')
  for (const t of scenes) for (const k of t.clips) k.sec = 1
  reel.layout(scenes, 10)
  // in place: after a stills scene whose after has a picture, in the same chapter. Not after an after with no picture, and
  // never across a chapter's cut
  assert.deepEqual(scenes.map((t) => t.moves), [true, false, true, true, true, true])
  assert.deepEqual(scenes.map((t) => reel.inPlace(t)), [false, true, false, false, false, false])
  // nothing leads in: no words, no push, its label at once
  const r = reel.revealsOf(scenes[1])
  assert.deepEqual([r.words, r.push, r.headingIn, r.wipe, r.cursor, r.done], [[], null, 0, null, null, 0])
  // its clip from 0.5 s into its beat; the others once the camera has pushed into theirs: 0.7 + 0.15 + 0.62 + 0.3 + 0.9 + 0.2 s
  assert.equal(reel.IN_PLACE_AT, 0.5)
  assert.deepEqual([1, 3, 5].map((i) => reel.clipAt(scenes[i])), [0.5, 2.87, 2.87])
  // [frames, settled from the scene's start], at 10 fps
  assert.deepEqual(scenes.map((t) => [t.frames, t.settled - t.start]), [
    [16 + 66, 16 + 28],
    [25, 0], // in place: its clip from 0.5 s, 1 s, then 0.6 s, under the shortest scene, 2.5 s; settled at once
    [53, 28], // an after with no picture: the wipe to its empty frame, and no cursor: 0.7 + 3.88 + 0.75 = 5.33 s
    [45, 27], // a clip with its own beat: from 2.87 s, 1 s, then 0.6 s: 4.47 s
    [66, 28],
    [16 + 45, 16 + 27], // the next chapter's first beat opens on its title beat, then a move
  ])
})

test('two screens in one stills scene (`ring: false`): the wipe, no cursor to wait for, and the clip after them gets its own beat', () => {
  const two = { kind: 'stills', heading: '', a: { label: 'Cart · ios', image: 'a.png' }, b: { label: 'Checkout · ios', image: 'b.png' }, ring: false }
  const story = { title: 'Two screens', fps: 10, chapters: [{ id: 'a', title: 'A', scenes: [two, { kind: 'clip', heading: '', clip: 'c.mp4' }] }] }
  const scenes = reel.planScenes(story, '/')
  for (const t of scenes) for (const k of t.clips) k.sec = 1
  reel.layout(scenes, 10)
  const r = reel.revealsOf(scenes[0])
  // the wipe still shows one screen after the other; nothing is compared, so no cursor sets off and the beat settles with the wipe
  assert.equal(r.cursor, null)
  assert.equal(r.done, Math.round((r.wipe + reel.WIPE) * 1000) / 1000)
  // the clip is not the second screen's: it gets its own move and lead-in, never that screen's frame
  assert.deepEqual([scenes[1].moves, reel.inPlace(scenes[1])], [true, false])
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

test('the split agrees with kitten-say.py\'s own, run on Python, line for line', { skip: needs(HAS_PYTHON3, 'python3') }, () => {
  const lines = [
    'Mr. Smith met Dr. Jones. They talked.', 'J. R. R. Tolkien wrote it. Then more.', 'Pick A. Or pick B, which waits.',
    'A. B. C. D. Done.', 'Meet at 9 a.m. tomorrow. Or at 10 p.m. Today works.', 'Tools, e.g. this one. And etc. Then more.',
    'Vs. them. No. 5 wins. Inc. and Ltd. too.', 'É. Durand signe. Ω. Then.', 'Version 0.96.0 ships today! Really? Yes…  Done.',
    '  Spaced\n out.   Done…  ...  ', 'i.e. the last. I.E. Upper. e.g. Upper.', 'Plan B. It works. Mrs. X. Y. Zed left.',
  ]
  // the script's module loads with the standard library alone: its split needs no model
  const py = `import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("kitten_say", sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
print(json.dumps([m.sentences(t) for t in json.load(sys.stdin)]))`
  const r = spawnSync('python3', ['-I', '-B', '-c', py, KITTEN_SCRIPT], { input: JSON.stringify(lines), encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(lines.map((l) => reel.sentences(l)), JSON.parse(r.stdout))
})

test('a line splits into sentences as kitten-say.py splits it: never after a title, an opening initial or a lowercase abbreviation', () => {
  const cases = [
    ['Mr. Smith met Dr. Jones. They talked.', ['Mr. Smith met Dr. Jones.', 'They talked.']],
    ['J. R. R. Tolkien wrote it. Then more.', ['J. R. R. Tolkien wrote it.', 'Then more.']],
    ['Pick A. Or pick B, which waits.', ['Pick A.', 'Or pick B, which waits.']],
    ['Meet at 9 a.m. tomorrow. Or at 10 p.m. Today works.', ['Meet at 9 a.m. tomorrow.', 'Or at 10 p.m.', 'Today works.']],
    ['Tools, e.g. this one. And etc. Then more.', ['Tools, e.g. this one.', 'And etc.', 'Then more.']],
    ['  Spaced\n out.   Done…  ...  ', ['Spaced out.', 'Done…']],
  ]
  for (const [line, want] of cases) assert.deepEqual(reel.sentences(line), want, line)
})

test('the chapters are written for FFmpeg with their special characters escaped', () => {
  const meta = reel.ffmetadata('A = B', [{ title: 'One; #1', start: 0, end: 2500 }, { title: 'Two\\three', start: 2500, end: 4000 }])
  assert.equal(meta, ';FFMETADATA1\ntitle=A \\= B\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=2500\ntitle=One\\; \\#1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=2500\nEND=4000\ntitle=Two\\\\three\n')
})
