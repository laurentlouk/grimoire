// grimoire · tests for reel's stage (src/reel/stage.ts) and its chapter pages (src/reel/scenes.ts).
// The director places a chapter's beats in reading order and moves the camera between them: a push
// after the title, push and pull in turn, a straight pan onto a diagram, no move before the first
// beat. A chapter's page holds the set, one camera wrapper per move, each beat with its body timed
// from its reveal, the title beat revealed word by word, and the captions' strip outside the camera.
// It loads nothing, every animation ends, a diagram is still, and a screen fills the frame with no
// window around it. The words move: a heading word by word with its accent, items on the line's
// sentences, a decision's focus pull and struck options, and a title's prompt typed, then lifted. A
// screen's heading leads in on the set, then the camera pushes into it. A stills scene carries its
// pictures, wipes from the before to the after, rings what changed, and pans a full-length page; a
// picture over 16 MB is never carried. Compare plays A, wipes, then plays B. Another look changes the
// tokens only.
//   Run:  node tools/reel/tests/scenes.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, truncateSync } from 'node:fs'
import path from 'node:path'
import { FIXTURES, makePng, reel, temp } from './support.mjs'

const storyboard = JSON.parse(readFileSync(path.join(FIXTURES, 'every-kind.json'), 'utf8'))

/** Each chapter's scenes and page, laid out with every line silent (its captions at a reading pace), as a render with no voice does. */
function chapterPages(story, look, base = FIXTURES) {
  const scenes = reel.planScenes(story, base)
  for (const t of scenes) {
    if (!t.scene.say) continue
    t.parts = reel.silentParts(t.scene.say)
    t.voiceSec = t.parts.at(-1).end
  }
  reel.layout(scenes, story.fps ?? 30)
  return story.chapters.map((_, c) => {
    const own = scenes.filter((t) => t.chapter === c)
    return { own, html: reel.chapterHtml(story, own, look) }
  })
}

/** A beat's section in a page, from its opening tag to its end. */
function beatOf(html, n) {
  const at = html.search(new RegExp(`<section class="beat k-[a-z]+" data-beat="${n}"`))
  assert.ok(at >= 0, `no beat ${n} in the page`)
  return html.slice(at, html.indexOf('</section>', at) + '</section>'.length)
}

/** A storyboard's scenes, laid out at 10 fps with no line, split by chapter. */
function chaptersOf(story) {
  const scenes = reel.planScenes(story, FIXTURES)
  reel.layout(scenes, story.fps ?? 30)
  return story.chapters.map((_, c) => scenes.filter((t) => t.chapter === c))
}

const words = (kind, heading) => ({ points: { kind, heading, points: ['One'] }, decision: { kind, label: 'D', question: 'Q?', choice: heading, why: ['W'] }, status: { kind, heading, rows: [{ mark: 'done', text: 'Done' }] } })[kind]

test('the director: a title beat, then the beats in reading order; a push after the title, push and pull alternating, a straight pan onto a diagram', () => {
  const story = { title: 'Stage', fps: 10, chapters: [{ id: 'a', title: 'A', scenes: [
    words('points', 'Points'), words('decision', 'Decision'), { kind: 'bars', heading: 'Bars', rows: [{ label: 'x', value: 1 }] },
    { kind: 'stills', heading: 'Screens', a: { label: 'Before' }, b: { label: 'After' } }, words('status', 'Status'),
  ] }] }
  const [chapter] = chaptersOf(story)
  const { beats, moves } = reel.stage(chapter, 10)
  // [scene, kind, x, y, start, end, reveal, arrive, leave], in pixels of the field and seconds of the chapter:
  // each beat 380 px after the last one's 1920, 300 px up or down on a push or a pull, level on a pan. With no line,
  // a beat of words lasts until its one item is in, and a breath: 0.7 + 0.77 + 0.48 + 0.75 = 2.7 s; a decision's
  // reason waits for the focus pull to its choice too, 0.7 s more: 3.4 s
  assert.deepEqual(beats.map((b) => [b.scene, b.kind, b.x, b.y, b.start, b.end, b.reveal, b.arrive, b.leave]), [
    [null, 'chapter', 0, 0, 0, 1.6, 0, null, 1.6], // the chapter's title, 1.6 s, with no move into it
    [0, 'points', 2300, 300, 1.6, 4.3, 2.3, 1.6, 4.3], // its words show 0.7 s into the move
    [1, 'decision', 4600, 0, 4.3, 7.7, 5, 4.3, 7.7],
    [2, 'bars', 6900, 0, 7.7, 10.2, 8.8, 7.7, 10.2], // a diagram fades in once the camera has parked, 1.1 s in
    // a screen's heading leads in, then the camera pushes into it: 0.7 + 0.15 + 0.62 + 0.3 + 0.9 s, and a breath: 3.4 s
    [3, 'stills', 9200, 300, 10.2, 13.6, 10.9, 10.2, 13.6],
    [4, 'status', 11500, 0, 13.6, 16.3, 14.3, 13.6, null],
  ])
  // [kind, at, sec, from, to]: one move into each beat but the first
  assert.deepEqual(moves.map((m) => [m.kind, m.at, m.sec, m.from, m.to]), [
    ['push', 1.6, 1.1, 0, 1], // the camera pushes from the title into the first beat
    ['pull', 4.3, 1.1, 1, 2],
    ['pan', 7.7, 1.1, 2, 3], // onto a diagram: straight, level
    ['push', 10.2, 1.1, 3, 4], // onto a screen
    ['pull', 13.6, 1.1, 4, 5],
  ])
})

test('the director: a chapter that opens on a title scene has no title beat and no move before it; a diagram right after a title beat is panned onto', () => {
  const story = { title: 'Stage', fps: 10, chapters: [
    { id: 'a', title: 'A', scenes: [{ kind: 'title', tab: 'T', heading: 'Opening' }, words('points', 'Points')] },
    { id: 'b', title: 'B', scenes: [{ kind: 'flow', heading: 'Flow', steps: [{ title: 'One' }] }] },
  ] }
  const [a, b] = chaptersOf(story)
  const first = reel.stage(a, 10)
  assert.deepEqual(first.beats.map((x) => [x.scene, x.kind, x.x, x.y, x.start, x.end, x.reveal, x.arrive, x.leave]), [
    [0, 'title', 0, 0, 0, 2.5, 0, null, 2.5], // shown at once
    [1, 'points', 2300, 300, 2.5, 5.2, 3.2, 2.5, null],
  ])
  assert.deepEqual(first.moves.map((m) => [m.kind, m.at, m.from, m.to]), [['push', 2.5, 0, 1]])
  // its times are the chapter's: the second chapter starts at 0 again
  const second = reel.stage(b, 10)
  assert.deepEqual(second.beats.map((x) => [x.scene, x.kind, x.x, x.y, x.start, x.reveal]), [[null, 'chapter', 0, 0, 0, 0], [2, 'flow', 2300, 0, 1.6, 2.7]])
  assert.deepEqual(second.moves.map((m) => [m.kind, m.at, m.from, m.to]), [['pan', 1.6, 0, 1]])
})

test('the director: a clip right after its stills plays in its place, so the camera stays and the clip\'s beat cuts in over the still\'s', () => {
  const story = { title: 'Stage', fps: 10, chapters: [{ id: 'a', title: 'A', scenes: [
    { kind: 'stills', heading: 'Screens', a: { label: 'Before', image: 'a.png' }, b: { label: 'After', image: 'b.png' } }, { kind: 'clip', heading: 'In motion', clip: 'c.mp4' }, words('points', 'Points'),
  ] }] }
  const [chapter] = chaptersOf(story)
  const { beats, moves } = reel.stage(chapter, 10)
  // [scene, kind, x, y, start, end, reveal, arrive, leave, cutIn, cutOut]: the clip's beat at the still's place, from the cut
  assert.deepEqual(beats.map((b) => [b.scene, b.kind, b.x, b.y, b.start, b.end, b.reveal, b.arrive, b.leave, b.cutIn, b.cutOut]), [
    [null, 'chapter', 0, 0, 0, 1.6, 0, null, 1.6, null, null],
    [0, 'stills', 2300, 300, 1.6, 8.1, 2.3, 1.6, null, null, 8.1],
    [1, 'clip', 2300, 300, 8.1, 10.6, 8.1, null, 10.6, 8.1, null],
    [2, 'points', 4600, 0, 10.6, 13.3, 11.3, 10.6, null, null, null],
  ])
  // no move into the clip: the camera pushes into the screen, then leaves it from the clip's beat
  assert.deepEqual(moves.map((m) => [m.kind, m.at, m.from, m.to]), [['push', 1.6, 0, 1], ['pull', 10.6, 2, 3]])
})

test('every chapter\'s page holds no http: or https: URL, loads nothing, and every animation ends', () => {
  const all = chapterPages(storyboard)
  assert.deepEqual([...new Set(all.flatMap(({ own }) => own.map((t) => t.scene.kind)))].sort(), [...reel.SCENE_KINDS].sort(), 'the fixture holds every scene kind')
  for (const [c, { html }] of all.entries()) {
    assert.doesNotMatch(html, /https?:/i, `chapter ${c}`)
    assert.doesNotMatch(html, /<link\b|@import|@font-face|\burl\(/i, `chapter ${c} loads nothing`)
    assert.doesNotMatch(html, /\binfinite\b/, `chapter ${c}: every animation ends`)
    // no slide's top bar or track: the chapter's title beat says where the reel is
    assert.doesNotMatch(html, /class="(top|track)"/, `chapter ${c}`)
  }
  // each kind's CSS holds for its own beats only
  assert.match(all[0].html, /@scope \(\.k-title\)\{/)
  assert.match(all[0].html, /@scope \(\.k-points\)\{/)
  assert.doesNotMatch(all[0].html, /\.k-bars/)
})

test('a chapter that does not open on a title scene opens on its title beat: the reel and the chapter, then its title word by word', () => {
  const [open, middle] = chapterPages(storyboard)
  // the first chapter opens on its title scene: no title beat
  assert.doesNotMatch(open.html, /class="beat chap"/)
  const chap = (html) => html.slice(html.indexOf('<section class="beat chap"'), html.indexOf('</section>', html.indexOf('<section class="beat chap"')) + '</section>'.length)
  // six words from 0.15 s, 0.11 s apart; the beat loses focus as the camera pushes into the first beat, at 1.6 s
  assert.equal(
    chap(middle.html),
    '<section class="beat chap" style="left:0px;top:0px;animation:defocus 1.100s ease-in 1.600s forwards"><main class="stage"><p class="kick fade" style="--d:.1s">Every kind · Chapter 2 of 3</p><h1>' +
      '<span class="w" style="--w:0.150s">The</span> <span class="w" style="--w:0.260s">middle;</span> <span class="w" style="--w:0.370s">with</span> <span class="w" style="--w:0.480s">=</span> <span class="w" style="--w:0.590s">and</span> <span class="w" style="--w:0.700s">#</span>' +
      '</h1></main></section>',
  )
  // a marked word takes the accent; a long title's words share 0.6 s
  const long = { title: 'R', chapters: [{ id: 'a', title: 'Save the cart *for later*, before a line is built', scenes: [{ kind: 'points', heading: 'P', points: ['One'] }] }] }
  const [{ html }] = chapterPages(long)
  assert.ok(
    chap(html).includes(
      '<h1><span class="w" style="--w:0.150s">Save</span> <span class="w" style="--w:0.217s">the</span> <span class="w" style="--w:0.283s">cart</span> <span class="w acc" style="--w:0.350s">for</span> <span class="w acc" style="--w:0.417s">later,</span> <span class="w" style="--w:0.483s">before</span> <span class="w" style="--w:0.550s">a</span> <span class="w" style="--w:0.617s">line</span> <span class="w" style="--w:0.683s">is</span> <span class="w" style="--w:0.750s">built</span></h1>',
    ),
    chap(html),
  )
})

/** A beat's heading: its h1 or h2 (a decision's question), as written in the page. */
const headingOf = (beat) => /<(h1|h2|p class="q[^"]*"[^>]*)>(.*?)<\/(h1|h2|p)>/.exec(beat)?.[2] ?? null

test('a heading reveals word by word, each word rising out of a blur from the beat\'s reveal; the marked word takes the accent', () => {
  const story = { title: 'Words', fps: 10, chapters: [{ id: 'a', title: 'A', scenes: [
    { kind: 'title', tab: 'Video in', heading: 'Save the cart *for later*', sub: 'Before a line is built' },
    { kind: 'points', label: 'Points', heading: 'What we *streamed*', points: ['Rows'] },
    { kind: 'status', heading: 'Built, *checked*', rows: [{ mark: 'done', text: 'Done' }] },
    { kind: 'ask', heading: 'Your *call*', items: ['A'] },
    { kind: 'decision', label: 'D1', question: 'Where does a cart *live*?', choice: 'On the account', why: ['It follows the shopper'] },
    { kind: 'bars', heading: 'A *chart* stays still', rows: [{ label: 'x', value: 1 }] },
  ] }] }
  const [{ html }] = chapterPages(story)
  const w = (at, word, acc = false) => `<span class="${acc ? 'w acc' : 'w'}" style="--w:${at}s">${word}</span>`
  // the title shows at once: its words from 0.15 s, 0.11 s apart
  assert.equal(headingOf(beatOf(html, 0)), [w('0.150', 'Save'), w('0.260', 'the'), w('0.370', 'cart'), w('0.480', 'for', true), w('0.590', 'later', true)].join(' '))
  // each other beat's words from its own reveal (its body's data-t0), so the same times
  assert.equal(headingOf(beatOf(html, 1)), [w('0.150', 'What'), w('0.260', 'we'), w('0.370', 'streamed', true)].join(' '))
  assert.equal(headingOf(beatOf(html, 2)), [w('0.150', 'Built,'), w('0.260', 'checked', true)].join(' '))
  assert.equal(headingOf(beatOf(html, 3)), [w('0.150', 'Your'), w('0.260', 'call', true)].join(' '))
  // a decision opens on its question
  assert.equal(headingOf(beatOf(html, 4)), [w('0.150', 'Where'), w('0.260', 'does'), w('0.370', 'a'), w('0.480', 'cart'), w('0.590', 'live?', true)].join(' '))
  // a diagram is flat and still (spec D4): its heading is plain, its accent a highlight
  assert.equal(headingOf(beatOf(html, 5)), 'A <em>chart</em> stays still')
  // the title's tab rises first, and its sub fades in once the heading is in: its last word at 0.59 s, risen 0.62 s later
  assert.ok(beatOf(html, 0).includes('<main class="stage" data-t0="0.000"><span class="tab in" style="--i:0">Video in</span><h1>'), beatOf(html, 0))
  assert.ok(beatOf(html, 0).endsWith('</h1><p class="sub fade" style="--d:1.210s">Before a line is built</p></main></section>'), beatOf(html, 0))
  // the word's rise: out of a blur, in 0.62 s from its own delay
  assert.ok(html.includes('.w{display:inline-block;animation:word 0.62s cubic-bezier(.2,.8,.2,1) var(--w) both}'))
  assert.ok(html.includes('@keyframes word{from{opacity:0;transform:translateY(30px);filter:blur(10px)}}'))
})

test('a list\'s items appear on the line\'s sentences, item i at sentence i, once the heading is in; the rest 0.15 s apart, then the pill or the footer', () => {
  const story = { title: 'Items', fps: 10, chapters: [{ id: 'a', title: 'A', scenes: [
    // three items and two sentences
    { kind: 'points', persona: 'po', heading: 'What we *streamed*', points: ['Rows', 'Pages', 'Files'], pill: { text: 'Shipped', tone: 'green' }, say: 'We streamed the rows. Then the pages followed them, one by one.' },
    { kind: 'status', heading: 'Built', rows: [{ mark: 'done', text: 'Done' }, { mark: 'missing', text: 'Missing', why: 'a reason' }] },
    { kind: 'ask', persona: 'qa', heading: 'Your call', items: ['A', 'B'], footer: 'Pick one', say: 'Pick A. Or pick B, which waits.' },
  ] }] }
  const [{ own, html }] = chapterPages(story)
  // the points read at a reading pace: sentence 1 from 0 s to 1.538 s, sentence 2 from 1.758 s, each said 0.9 s into the
  // beat, 0.2 s after its reveal. The heading is in at 0.37 + 0.62 = 0.99 s, after sentence 1 starts: item 1 then;
  // item 2 at sentence 2 (1.958 s); item 3 0.15 s later; the pill 0.6 s after it
  assert.deepEqual(own[0].parts.map((p) => p.start), [0, 1.758])
  assert.equal(
    beatOf(html, 0).replace(/<h2>.*<\/h2>/, '<h2>…</h2>'),
    '<section class="beat k-points" data-beat="0" style="left:2300px;top:300px;animation:focus 1.100s ease-out 1.600s backwards,defocus 1.100s ease-in 8.100s forwards"><main class="stage" data-t0="2.300"><h2>…</h2>\n' +
      '<ul><li class="item" style="--d:0.990s">Rows</li><li class="item" style="--d:1.958s">Pages</li><li class="item" style="--d:2.108s">Files</li></ul>\n' +
      '<span class="pill pop" style="background:var(--green);color:var(--on-green);--d:2.708s">Shipped</span></main></section>',
  )
  // no line: each row 0.15 s apart from the heading in (0.77 s)
  assert.ok(beatOf(html, 1).includes('<div class="rows"><div class="r item" style="--d:0.770s">'), beatOf(html, 1))
  assert.ok(beatOf(html, 1).includes('<div class="r item" style="--d:0.920s">'), beatOf(html, 1))
  // the ask: two sentences, an item at each, the first once the heading is in (0.88 s); the footer 0.6 s after the last
  assert.deepEqual(own[2].parts.map((p) => p.start), [0, 1.22])
  assert.ok(beatOf(html, 2).includes('<ul><li class="item" style="--d:0.880s"><i></i>A</li><li class="item" style="--d:1.420s"><i></i>B</li></ul><p class="foot fade" style="--d:2.020s">Pick one</p>'), beatOf(html, 2))
  // an item slides in over 0.48 s from its own delay
  assert.ok(html.includes('.item{animation:slide 0.48s cubic-bezier(.2,.8,.2,1) var(--d) both}'))
})

test('a decision opens on its question, pulls focus to its choice, takes its reasons on the voice, strikes its rejected options one by one, and pops its pill last', () => {
  const story = { title: 'Decisions', fps: 10, chapters: [{ id: 'doors', title: 'One-way doors', scenes: [
    { kind: 'decision', persona: 'arch', label: 'Decision 1', question: 'Where does a saved cart *live*?', choice: 'On the shopper’s *account*', why: ['It follows them to any device', 'Support can see what was saved'],
      rejected: [{ name: 'On the device only', why: 'lost with the phone' }, { name: 'In a browser cookie', why: 'cleared by the browser' }], oneWay: true,
      say: 'We keep the cart on the account. It follows the shopper.' },
  ] }] }
  const [{ own, html }] = chapterPages(story)
  // read at a reading pace: sentence 2 at 2.912 s, so 0.2 + 2.912 s from the beat's reveal
  assert.deepEqual(own[0].parts.map((p) => p.start), [0, 2.912])
  const w = (at, word, acc = false) => `<span class="${acc ? 'w acc' : 'w'}" style="--w:${at}s">${word}</span>`
  // the question's words, the last risen at 0.7 + 0.62 = 1.32 s: there the question dims and the choice's card comes into
  // focus, over 0.7 s. Reason 1 once the choice is in (2.02 s), reason 2 at its sentence (3.112 s); the rejected options show
  // with the pull, each struck 0.6 s after the one before; the one-way pill last, 0.6 s after the last struck
  assert.equal(
    beatOf(html, 0),
    '<section class="beat k-decision" data-beat="0" style="left:2300px;top:300px;animation:focus 1.100s ease-out 1.600s backwards"><main class="stage" data-t0="2.300"><div class="label in">Decision 1</div>' +
      `<p class="q dim" style="--p:1.320s">${[w('0.150', 'Where'), w('0.260', 'does'), w('0.370', 'a'), w('0.480', 'saved'), w('0.590', 'cart'), w('0.700', 'live?', true)].join(' ')}</p>\n` +
      '<div class="card glass pull" style="--p:1.320s"><h2>On the shopper’s <em>account</em></h2><ul class="why"><li class="item" style="--d:2.020s">It follows them to any device</li><li class="item" style="--d:3.112s">Support can see what was saved</li></ul></div>\n' +
      '<div class="rej fade" style="--d:1.320s"><span><s style="--s:3.712s">On the device only<i></i></s> lost with the phone</span><span><s style="--s:4.312s">In a browser cookie<i></i></s> cleared by the browser</span></div>' +
      '<span class="pill pop" style="background:var(--red);color:var(--on-red);--d:4.912s">One-way door: yours to decide</span></main></section>',
  )
  // the pull: what it leaves dims softly, what it reaches comes into focus as a beat does when the camera arrives
  assert.ok(html.includes('@keyframes dim{to{filter:blur(1.5px);opacity:0.38}}'))
  assert.ok(html.includes('.dim{animation:dim 0.7s ease-out var(--p) forwards}.pull{animation:focus 0.7s ease-out var(--p) both}'))
  // a struck option: a line drawn across its name, left to right, as the name greys
  assert.match(html, /\.rej s\{[^}]*animation:grey 0\.4s ease-out var\(--s\) forwards\}\.rej s i\{[^}]*animation:strike 0\.4s cubic-bezier\(\.6,0,\.2,1\) var\(--s\) both\}/)
  assert.ok(html.includes('@keyframes strike{from{transform:scaleX(0)}}@keyframes grey{to{color:var(--mute)}}'))
  // easy to undo, or your call: the same place, last
  const easy = chapterPages({ ...story, chapters: [{ ...story.chapters[0], scenes: [{ ...story.chapters[0].scenes[0], oneWay: false }] }] })[0].html
  assert.ok(beatOf(easy, 0).includes('<span class="pill pop" style="background:var(--slate);color:var(--on-slate);--d:4.912s">Easy to undo: the factory decides</span>'))
})

test('a title scene with a prompt types it live into a prompt line, which lifts into the title; nothing in it moves once its sub is in', () => {
  const prompt = 'Let a shop owner export the orders'
  const story = { title: 'Video in', fps: 10, chapters: [{ id: 'summary', title: 'In 45 seconds', scenes: [
    { kind: 'title', persona: 'po', tab: 'Video in', heading: 'Export a *month*', sub: 'Before a line is built', prompt, say: 'You asked for one thing.' },
  ] }] }
  const [{ own, html }] = chapterPages(story)
  // each character shown at its second: hidden (no width) until then, so the caret follows the text. 34 characters, 0.045 s apart from 0.45 s
  const keys = [...prompt].map((c, i) => `<span class="k" style="--k:${(Math.round((0.45 + i * 0.045) * 1000) / 1000).toFixed(3)}s">${c}</span>`).join('')
  assert.ok(keys.startsWith('<span class="k" style="--k:0.450s">L</span><span class="k" style="--k:0.495s">e</span>'))
  assert.ok(keys.endsWith('<span class="k" style="--k:1.935s">s</span>'))
  const w = (at, word, acc = false) => `<span class="${acc ? 'w acc' : 'w'}" style="--w:${at}s">${word}</span>`
  // the send key pressed 0.1 s after the last character (2.035 s); the line lifts at 2.435 s; the tab and the title's words rise from 2.785 s; the sub at 3.625 s
  const send = '<b class="send" style="--d:2.035s"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5L12 5l6.5 6.5"/></svg></b>'
  assert.equal(
    beatOf(html, 0),
    '<section class="beat k-title" data-beat="0" style="left:0px;top:0px"><main class="stage" data-t0="0.000">' +
      `<div class="hero"><span class="tab up" style="--d:2.785s">Video in</span><h1>${[w('2.785', 'Export'), w('2.895', 'a'), w('3.005', 'month', true)].join(' ')}</h1><p class="sub fade" style="--d:3.625s">Before a line is built</p></div>` +
      `<div class="ask"><div class="prompt glass" style="--l:2.435s"><p class="typed">${keys}<i class="caret"></i></p>${send}</div></div></main></section>`,
  )
  // nothing in the beat starts after its sub has begun to fade in, and nothing loops: once it is in, a parked camera draws no frame
  const times = [...beatOf(html, 0).matchAll(/--[a-z]:(\d+\.\d+)s/g)].map((m) => Number(m[1]))
  assert.equal(Math.max(...times), 3.625)
  assert.equal(reel.revealsOf(own[0]).done, 4.125)
  assert.doesNotMatch(html, /\binfinite\b/)
  // the line: it rises in, then lifts away, up and out of focus, as the title rises in its place; a character takes its width in one step
  assert.match(html, /\.prompt\{[^}]*animation:rise 0\.5s cubic-bezier\(\.2,\.8,\.2,1\) 0s both,lift 0\.8s cubic-bezier\(\.6,0,\.2,1\) var\(--l\) forwards\}/)
  assert.match(html, /\.k\{animation:key \.01s steps\(1\) var\(--k\) both\}/)
  assert.ok(html.includes('@keyframes key{from{font-size:0}}@keyframes lift{to{opacity:0;transform:translateY(-150px) scale(.92);filter:blur(8px)}}@keyframes press{50%{transform:scale(.86)}}'))
  // a prompt's characters are escaped, and its whitespace runs typed as one space
  const odd = chapterPages({ ...story, chapters: [{ ...story.chapters[0], scenes: [{ ...story.chapters[0].scenes[0], prompt: 'A <b> &\n  "x"' }] }] })[0].html
  assert.ok(
    odd.includes('<p class="typed"><span class="k" style="--k:0.450s">A</span><span class="k" style="--k:0.495s"> </span><span class="k" style="--k:0.540s">&lt;</span><span class="k" style="--k:0.585s">b</span><span class="k" style="--k:0.630s">&gt;</span><span class="k" style="--k:0.675s"> </span><span class="k" style="--k:0.720s">&amp;</span><span class="k" style="--k:0.765s"> </span><span class="k" style="--k:0.810s">&quot;</span><span class="k" style="--k:0.855s">x</span><span class="k" style="--k:0.900s">&quot;</span><i class="caret"></i></p>'),
    odd,
  )
})

/** A move's keyframes: each step's [percent, x, y, scale]. */
function stepsOf(html, i) {
  const body = new RegExp(`@keyframes cam${i}\\{((?:[\\d.]+%\\{[^}]*\\})+)\\}`).exec(html)?.[1] ?? ''
  return [...body.matchAll(/([\d.]+)%\{transform:translate\((-?[\d.]+)px,(-?[\d.]+)px\) scale\(([\d.]+)\)\}/g)].map((m) => m.slice(1).map(Number))
}

test('the camera is one wrapper per move, nested, with the field inside the last; a pan stays level and square', () => {
  const [open, middle] = chapterPages(storyboard)
  // the first chapter: one move, a push at 3.9 s from its title scene to its points (2300, 300)
  assert.equal([...open.html.matchAll(/<div class="cam"/g)].length, 1)
  assert.ok(open.html.includes('<div class="cam" style="animation:cam0 1.100s linear 3.900s both"><div class="field">\n'))
  // the frame's centre eased from beat to beat, the camera backing off to 0.86 halfway, then square on the beat reached
  const push = stepsOf(open.html, 0)
  assert.equal(push.length, 25)
  assert.deepEqual(push[0], [0, 0, 0, 1])
  assert.deepEqual(push[12], [50, -854.6, -53.4, 0.86])
  assert.deepEqual(push[24], [100, -2300, -300, 1])
  // the second: its title beat, then six beats, so six moves, nested in order
  assert.ok(
    middle.html.includes(
      '<div class="cam" style="animation:cam0 1.100s linear 1.600s both"><div class="cam" style="animation:cam1 1.100s linear 6.300s both"><div class="cam" style="animation:cam2 1.100s linear 8.800s both"><div class="cam" style="animation:cam3 1.100s linear 12.000s both"><div class="cam" style="animation:cam4 1.100s linear 16.500s both"><div class="cam" style="animation:cam5 1.100s linear 20.100s both"><div class="field">\n',
    ),
  )
  assert.equal([...middle.html.matchAll(/<div class="cam"/g)].length, 6)
  assert.ok(middle.html.includes('\n</div></div></div></div></div></div></div>\n'), 'the field, then each wrapper, closed')
  // cam1 pans onto the bars, from (2300, 300) to (4600, 300): every step level, at scale 1, moving right to left
  const pan = stepsOf(middle.html, 1)
  assert.equal(pan.length, 25)
  assert.ok(pan.every(([, , y, s]) => y === 0 && s === 1), JSON.stringify(pan))
  assert.deepEqual([pan[0][1], pan[12][1], pan[24][1]], [0, -1150, -2300])
  assert.ok(pan.every(([, x], i) => i === 0 || x <= pan[i - 1][1]))
})

test('a diagram is still: one plain fade once the camera parks, its bars at their length and its numbers at their value', () => {
  const [, middle, close] = chapterPages(storyboard)
  // bars, at 10 fps: the camera pans onto it at 6.3 s, after the decision (the title beat, then 4.7 s: its reveals, then a breath),
  // and parks at 7.4 s, when its body fades in
  assert.equal(
    beatOf(middle.html, 3),
    '<section class="beat k-bars" data-beat="3" style="left:4600px;top:300px;animation:focus 1.100s ease-out 6.300s backwards,defocus 1.100s ease-in 8.800s forwards"><main class="stage still" data-t0="7.400"><h2>Bars</h2><div class="rows"><div class="rl">Ours</div><div class="bar"><i style="width:574px;background:var(--green)"></i><b>12</b></div><div class="rl">Theirs</div><div class="bar"><i style="width:980px;background:var(--slate)"></i><b>20.5</b></div></div></main></section>',
  )
  assert.equal(
    beatOf(middle.html, 4),
    '<section class="beat k-flow" data-beat="4" style="left:6900px;top:300px;animation:focus 1.100s ease-out 8.800s backwards,defocus 1.100s ease-in 12.000s forwards"><main class="stage still" data-t0="9.900"><h2>A flow</h2><div class="steps" style="--k:2"><div class="step"><small>1</small><b>Step one</b><span>a note</span></div><div class="step you"><small>2</small><b>You</b></div></div></main></section>',
  )
  assert.equal(
    beatOf(close.html, 9),
    '<section class="beat k-stats" data-beat="9" style="left:4600px;top:300px;animation:focus 1.100s ease-out 4.600s backwards,defocus 1.100s ease-in 7.100s forwards"><main class="stage still" data-t0="5.700"><h2>Stats</h2><div class="grid" style="--k:2"><div class="stat" style="--k2:var(--slate)"><div class="v">42<small>k</small></div><div class="l">tokens</div></div><div class="stat" style="--k2:var(--amber)"><div class="v">3:30</div><div class="l">minutes</div></div></div></main></section>',
  )
  // nothing counts up: no animated number anywhere
  for (const { html } of [middle, close]) assert.doesNotMatch(html, /@property|counter\(|class="num/)
  // an html scene is a diagram too: its own markup, faded in once parked, its CSS kept to its beat
  assert.equal(beatOf(close.html, 11), '<section class="beat k-html" data-beat="11" style="left:9200px;top:0px;animation:focus 1.100s ease-out 10.700s backwards"><main class="stage still" data-t0="11.800"><h2 class="in">Free <em>html</em></h2></main></section>')
  assert.ok(close.html.includes('@scope ([data-beat="11"]){h2{color:var(--amber)}}'))
  // its keyframes are lifted out of the scope, where Chrome reads them
  const spin = { title: 'H', chapters: [{ id: 'h', title: 'H', scenes: [{ kind: 'html', html: '<h2>Spin</h2>', css: '@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(90deg)}}h2{animation:spin 1s both}' }] }] }
  assert.ok(chapterPages(spin)[0].html.includes('@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(90deg)}}@scope ([data-beat="0"]){h2{animation:spin 1s both}}'))
})

test('a screen fills the frame above the captions\' strip, with no window around it: its heading leads in, then compare plays A, wipes, then plays B', () => {
  const [, middle] = chapterPages(storyboard)
  // compare, its clips not probed (0 s, 16:9). Its heading rises word by word on the set, holds, then the camera pushes into
  // the screen (1.29 s from the reveal) as the heading shrinks into its label (in from 1.74 s). A plays once the push is done
  // and 0.2 s more (3.09 s into the beat), then the wipe (0.7 s earlier from the reveal: 2.39 s) brings B in its place, and the
  // label turns from A's to B's halfway through it. Each is as large as the frame above the strip allows
  assert.equal(
    beatOf(middle.html, 5),
    '<section class="beat k-compare" data-beat="5" style="left:9200px;top:0px;animation:focus 1.100s ease-out 12.000s backwards,defocus 1.100s ease-in 16.500s forwards"><main class="screen" data-t0="12.700">' +
      '<div class="shot" data-ring="a clip: there are no two pictures to compare" style="--p:1.290s">' +
      '<div class="unwipe" style="left:253px;top:108px;width:1415px;height:796px;--w:2.390s"><div class="scr" style="left:0px;top:0px;width:1415px;height:796px" data-slot="a"></div></div>' +
      '<div class="wipe" style="left:253px;top:108px;width:1415px;height:796px;--w:2.390s"><div class="scr" style="left:0px;top:0px;width:1415px;height:796px" data-slot="b"></div></div>' +
      '<i class="edge" style="left:253px;top:108px;height:796px;--w:2.390s;--ew:1595px"></i></div>' +
      '<div class="lead" style="--o:1.290s"><h2><span class="w" style="--w:0.150s">Before</span> <span class="w" style="--w:0.260s">and</span> <span class="w" style="--w:0.370s">after</span></h2></div>' +
      '<div class="tag glass cut" style="--ti:1.740s;--c:2.790s"><b>Before</b><i>·</i>Before and after</div><div class="tag glass later" style="--c:2.790s"><b class="acc">After</b><i>·</i>Before and after</div></main></section>',
  )
  // a clip: its heading leads in the same way, then it plays in its frame
  assert.equal(
    beatOf(middle.html, 6),
    '<section class="beat k-clip" data-beat="6" style="left:11500px;top:300px;animation:focus 1.100s ease-out 16.500s backwards,defocus 1.100s ease-in 20.100s forwards"><main class="screen" data-t0="17.200">' +
      '<div class="shot" data-ring="a clip: there are no two pictures to compare" style="--p:1.180s"><div class="scr" style="left:253px;top:108px;width:1415px;height:796px" data-slot="clip"></div></div>' +
      '<div class="lead" style="--o:1.180s"><h2><span class="w" style="--w:0.150s">A</span> <span class="w" style="--w:0.260s">clip</span></h2></div><div class="tag glass" style="--ti:1.630s">A clip</div></main></section>',
  )
  // probed: the wipe starts as A ends, each fitted to its own picture, the wipe over both; a phone's portrait screen takes the full height, centred
  const scenes = reel.planScenes(storyboard, FIXTURES)
  Object.assign(scenes[5].clips[0], { sec: 2, w: 1920, h: 1080 })
  Object.assign(scenes[5].clips[1], { sec: 3, w: 1280, h: 1024 })
  Object.assign(scenes[6].clips[0], { sec: 1, w: 1080, h: 1920 })
  reel.layout(scenes, 10)
  const html = reel.chapterHtml(storyboard, scenes.filter((t) => t.chapter === 1))
  assert.ok(
    beatOf(html, 5).includes(
      '<div class="unwipe" style="left:253px;top:108px;width:1415px;height:796px;--w:4.390s"><div class="scr" style="left:0px;top:0px;width:1415px;height:796px" data-slot="a"></div></div>' +
        '<div class="wipe" style="left:253px;top:108px;width:1415px;height:796px;--w:4.390s"><div class="scr" style="left:210px;top:0px;width:995px;height:796px" data-slot="b"></div></div>',
    ),
    beatOf(html, 5),
  )
  assert.ok(beatOf(html, 5).includes('<div class="tag glass cut" style="--ti:1.740s;--c:4.790s">'), beatOf(html, 5))
  assert.ok(beatOf(html, 6).includes('<div class="scr" style="left:736px;top:108px;width:448px;height:796px" data-slot="clip"></div>'), beatOf(html, 6))
  // with the captions off, a screen takes the whole frame
  const [, quiet] = chapterPages({ ...storyboard, captions: false })
  assert.ok(beatOf(quiet.html, 5).includes('<div class="unwipe" style="left:128px;top:108px;width:1664px;height:936px;--w:2.390s">'), beatOf(quiet.html, 5))
})

test('a stills scene carries its pictures in its page: the before, a wipe to the after in its place, then the cursor goes to what changed and rings it', () => {
  const dir = temp('stills')
  const phone = makePng(path.join(dir, 'phone.png'), 9, 16)
  const page = makePng(path.join(dir, 'page.png'), 8, 40, (x, y) => [y * 6, 90, 120])
  const button = makePng(path.join(dir, 'button.png'), 9, 16, (x, y) => (y > 10 && y < 13 ? [200, 40, 40] : [255, 255, 255]))
  const story = { title: 'Stills', chapters: [{ id: 'screens', title: 'What changed on screen', scenes: [
    { kind: 'stills', heading: 'The summary', a: { label: 'Before', image: 'phone.png' }, b: { label: 'After', image: 'page.png' }, hold: 6 },
    { kind: 'stills', heading: 'A new state', a: { label: 'Before: none, a new state' }, b: { label: 'After', image: 'phone.png' } },
    { kind: 'stills', heading: 'One button', a: { label: 'Before', image: 'phone.png' }, b: { label: 'After', image: 'button.png' } },
  ] }] }
  assert.deepEqual(reel.checkReel(story).problems, [])
  const [{ own, html }] = chapterPages(story, undefined, dir)
  assert.deepEqual(own[0].stills, [{ slot: 'a', file: phone }, { slot: 'b', file: page }])
  assert.deepEqual(own[1].stills, [{ slot: 'b', file: phone }])
  // each picture is in the page as a data: URL, so the page still loads nothing
  const data = (file) => `data:image/png;base64,${readFileSync(file).toString('base64')}`
  // at 30 fps: the title beat (1.6 s), then this beat; its heading shows 0.7 s in (2.3 s) and the camera pushes in 1.18 s later.
  // The before shows once the push is done, for 1 s, then the wipe brings the after in its place: 3.08 s from the reveal. The
  // page five times taller than wide pans: from 0.3 s after the wipe to 0.6 s before the beat's end, no cursor. The phone's
  // screen and the page take the full height, centred. The beat lasts its reveals, the cursor's time included, and a breath
  assert.equal(
    beatOf(html, 0),
    '<section class="beat k-stills" data-beat="0" style="left:2300px;top:300px;animation:focus 1.100s ease-out 1.600s backwards,defocus 1.100s ease-in 8.233s forwards"><main class="screen" data-t0="2.300">' +
      '<div class="shot" data-ring="the page pans: it is more than 3 times as tall as it is wide" style="--p:1.180s">' +
      `<div class="unwipe" style="left:736px;top:108px;width:448px;height:796px;--w:3.080s"><div class="scr" style="left:0px;top:0px;width:448px;height:796px"><img src="${data(phone)}" alt=""></div></div>` +
      `<div class="wipe" style="left:736px;top:108px;width:448px;height:796px;--w:3.080s"><div class="scr tall pan" style="left:0px;top:0px;width:448px;height:796px;--pd:4.180s;--pan:1.153s"><img src="${data(page)}" alt=""></div></div>` +
      '<i class="edge" style="left:736px;top:108px;height:796px;--w:3.080s;--ew:628px"></i></div>' +
      '<div class="lead" style="--o:1.180s"><h2><span class="w" style="--w:0.150s">The</span> <span class="w" style="--w:0.260s">summary</span></h2></div>' +
      '<div class="tag glass cut" style="--ti:1.630s;--c:3.480s"><b>Before</b><i>·</i>The summary</div><div class="tag glass later" style="--c:3.480s"><b class="acc">After</b><i>·</i>The summary</div></main></section>',
  )
  // a new state: the after alone, labelled New, with no wipe and no cursor
  assert.equal(
    beatOf(html, 1),
    '<section class="beat k-stills" data-beat="1" style="left:4600px;top:0px;animation:focus 1.100s ease-out 8.233s backwards,defocus 1.100s ease-in 11.867s forwards"><main class="screen" data-t0="8.933">' +
      `<div class="shot" data-ring="there is no before: a new state" style="--p:1.290s"><div class="scr" style="left:736px;top:108px;width:448px;height:796px"><img src="${data(phone)}" alt=""></div></div>` +
      '<div class="lead" style="--o:1.290s"><h2><span class="w" style="--w:0.150s">A</span> <span class="w" style="--w:0.260s">new</span> <span class="w" style="--w:0.370s">state</span></h2></div>' +
      '<div class="tag glass" style="--ti:1.740s"><b class="acc">New</b><i>·</i>A new state</div></main></section>',
  )
  // two pictures of one size: the page compares them (data-ring empty), and places the ring and the cursor's end once it has. The
  // cursor sets off from the frame's lower right 0.2 s after the wipe, and the ring is drawn as it arrives 0.6 s later. The after's
  // label can say the whole screen changed, if the page finds it did
  const svg = (h) => h.replace(/<svg[^]*?<\/svg>/g, '<svg/>')
  assert.equal(
    svg(beatOf(html, 2)),
    '<section class="beat k-stills" data-beat="2" style="left:6900px;top:300px;animation:focus 1.100s ease-out 11.867s backwards"><main class="screen" data-t0="12.567">' +
      '<div class="shot" data-ring="" style="--p:1.180s">' +
      `<div class="unwipe" style="left:736px;top:108px;width:448px;height:796px;--w:3.080s"><div class="scr" style="left:0px;top:0px;width:448px;height:796px"><img src="${data(phone)}" alt="" data-pic="a"></div></div>` +
      `<div class="wipe" style="left:736px;top:108px;width:448px;height:796px;--w:3.080s"><div class="scr" style="left:0px;top:0px;width:448px;height:796px"><img src="${data(button)}" alt="" data-pic="b"></div></div>` +
      '<i class="edge" style="left:736px;top:108px;height:796px;--w:3.080s;--ew:628px"></i>' +
      '<div class="ring" data-frame="736,108,448,796" style="--r:4.680s"></div><div class="cur" style="--c:4.080s;--k:4.680s;--x0:1090px;--y0:820px;--x1:1090px;--y1:820px"><svg/></div></div>' +
      '<div class="lead" style="--o:1.180s"><h2><span class="w" style="--w:0.150s">One</span> <span class="w" style="--w:0.260s">button</span></h2></div>' +
      '<div class="tag glass cut" style="--ti:1.630s;--c:3.480s"><b>Before</b><i>·</i>One button</div><div class="tag glass later" style="--c:3.480s"><b class="acc">After</b><i>·</i>One button<span class="all">· the whole screen changed</span></div></main></section>',
  )
  // the page's own check, before any frame: the threshold, the cells and the share past which the whole screen changed
  assert.match(html, /rings\(\)\{/)
  for (const [name, value] of [['RING_THRESHOLD', 60], ['RING_CELL', 8], ['RING_NOISE', 4], ['RING_WHOLE', 0.5]]) assert.equal(reel[name], value, name)
  assert.doesNotMatch(html, /https?:|<link\b|@import|\burl\(/i)
})

test('a clip right after its stills takes the after\'s frame exactly: it cuts in over the still at once, with no lead-in', () => {
  const dir = temp('in-place')
  makePng(path.join(dir, 'phone.png'), 9, 16)
  makePng(path.join(dir, 'button.png'), 9, 16, (x, y) => (y > 10 && y < 13 ? [200, 40, 40] : [255, 255, 255]))
  const story = { title: 'In place', chapters: [{ id: 'screens', title: 'What changed on screen', scenes: [
    { kind: 'stills', heading: 'One button', a: { label: 'Before', image: 'phone.png' }, b: { label: 'After', image: 'button.png' } },
    { kind: 'clip', heading: 'In motion', clip: 'clips/c.mp4' },
  ] }] }
  const [{ html }] = chapterPages(story, undefined, dir)
  // the still's beat is cut away as the clip's comes in, at its place: 1.6 + 6.633 s
  assert.ok(beatOf(html, 0).startsWith('<section class="beat k-stills" data-beat="0" style="left:2300px;top:300px;animation:focus 1.100s ease-out 1.600s backwards,cut .001s linear 8.233s forwards">'), beatOf(html, 0))
  // the clip's slot is the after's frame, the phone's, not the 16:9 frame an unprobed clip would get alone; its label shows at once
  assert.equal(
    beatOf(html, 1),
    '<section class="beat k-clip" data-beat="1" style="left:2300px;top:300px;animation:later .001s linear 8.233s both"><main class="screen" data-t0="8.233">' +
      '<div class="shot here" data-ring="a clip: there are no two pictures to compare"><div class="scr" style="left:736px;top:108px;width:448px;height:796px" data-slot="clip"></div></div>' +
      '<div class="tag glass later" style="--c:0.000s">In motion</div></main></section>',
  )
})

test('two screens in one stills scene (`ring: false`): the page compares nothing, draws no ring and no cursor, and says why', () => {
  const dir = temp('two-screens')
  makePng(path.join(dir, 'cart.png'), 9, 16)
  makePng(path.join(dir, 'checkout.png'), 9, 16, (x, y) => (y > 10 && y < 13 ? [200, 40, 40] : [255, 255, 255]))
  const story = { title: 'Two screens', chapters: [{ id: 'a', title: 'A', scenes: [
    { kind: 'stills', heading: '', a: { label: 'Cart · ios', image: 'cart.png' }, b: { label: 'Checkout · ios', image: 'checkout.png' }, ring: false },
  ] }] }
  const [{ html }] = chapterPages(story, undefined, dir)
  const beat = beatOf(html, 0)
  assert.ok(beat.includes('<div class="shot" data-ring="two screens, not one before and after: nothing to compare"'), beat)
  // no frame is marked for the page's compare, no ring or cursor is drawn, and no label says the whole screen changed
  assert.doesNotMatch(beat, /data-pic=|class="ring"|class="cur"|class="all"/)
  // both screens still show, one wiped in after the other, each under its own label
  assert.match(beat, /Cart · ios/)
  assert.match(beat, /Checkout · ios/)
})

test('a picture over 16 MB is never carried in the page: its side is an empty frame that says so', () => {
  const dir = temp('huge')
  const huge = makePng(path.join(dir, 'huge.png'), 9, 16)
  truncateSync(huge, 16 * 1024 * 1024 + 1) // a sparse file: its size, not its bytes, is over the cap
  const small = makePng(path.join(dir, 'small.png'), 9, 16)
  const story = { title: 'Stills', chapters: [{ id: 'screens', title: 'What changed on screen', scenes: [
    { kind: 'stills', heading: 'The summary', a: { label: 'Before', image: 'huge.png' }, b: { label: 'After', image: 'small.png' } },
  ] }] }
  const [{ html }] = chapterPages(story, undefined, dir)
  // its frame is the before's, inside the wipe's box; nothing is compared
  assert.ok(html.includes('<div class="unwipe" style="left:736px;top:108px;width:448px;height:796px;--w:3.080s"><div class="scr none" style="left:0px;top:0px;width:448px;height:796px"><span>The picture is over 16 MB: too large to show</span></div></div>'), html)
  assert.ok(html.includes('<div class="shot" data-ring="a picture is over 16 MB: too large to show"'), html)
  assert.ok(html.includes(`<img src="data:image/png;base64,${readFileSync(small).toString('base64')}" alt="">`))
  assert.ok(html.length < 1024 * 1024, 'the large picture is not in the page')
})

test('the captions\' strip is fixed outside the camera: the speaker of each run of beats, and each sentence timed in the chapter', () => {
  const [open, middle] = chapterPages(storyboard)
  const strip = (html) => html.slice(html.indexOf('<div class="strip'), html.lastIndexOf('\n<script>'))
  // the first chapter: Ava speaks its title scene, then Iris its points. Each line starts 0.9 s into its beat; a beat's last
  // sentence stays until 0.2 s before the beat ends, and the chapter's last until the cut
  assert.equal(
    strip(open.html),
    '<div class="strip glass"><div class="spk"><div class="who" style="animation:capout .2s ease-in 3.700s forwards"><i style="background:#ff5a4f"></i><div><b>Ava</b><span>Product owner</span></div></div><div class="who" style="animation:capin .2s ease-out 3.900s both"><i style="background:#c9a2ff"></i><div><b>Iris</b><span>Designer</span></div></div></div>' +
      '<div class="capt"><span style="--a:0.900s;--b:2.020s">One.</span><span style="--a:2.120s;--b:3.700s">Two.</span><span class="last" style="--a:4.800s">Only one.</span></div></div>',
  )
  // the second: only the flow has a speaker and a line, the beats around it none
  assert.equal(
    strip(middle.html),
    '<div class="strip glass"><div class="spk"><div class="who" style="animation:capin .2s ease-out 8.800s both,capout .2s ease-in 11.800s forwards"><i style="background:#7ab8d6"></i><div><b>Marco</b><span>Architect</span></div></div></div><div class="capt"><span style="--a:9.700s;--b:11.800s">This line fails (fail).</span></div></div>',
  )
  // the strip lies outside the camera: after the field and its wrappers
  assert.ok(open.html.indexOf('<div class="strip') > open.html.lastIndexOf('</section>'))
  // captions off: no strip, and the page says so for the screens' frame
  for (const { html } of chapterPages({ ...storyboard, captions: false })) {
    assert.doesNotMatch(html, /class="strip/)
    assert.match(html, /<body class="bare">/)
  }
})

test('grimoire\'s look is light and in the system fonts, and a look\'s tokens are CSS variables: another look changes the tokens only', () => {
  const system = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
  assert.equal(
    reel.lookCss(reel.GRIMOIRE_LOOK),
    `:root{--bg:#f4f1ec;--panel:#ffffff;--deep:#e8e4dc;--ink:#191c21;--mute:#5b616c;--rule:#d9d4cb;--red:#c8372e;--slate:#067596;--amber:#8f6500;--green:#007c51;--violet:#7d55c2;--on-red:#ffffff;--on-slate:#ffffff;--on-amber:#ffffff;--on-green:#ffffff;--on-violet:#ffffff;--on-mute:#ffffff;--sans:${system};--serif:${system}}`,
  )
  const plain = chapterPages(storyboard)
  const other = chapterPages(storyboard, { ...reel.GRIMOIRE_LOOK, bg: '#ffffff', red: '#123456', serif: 'Fraunces, serif' })
  for (const [c, { html }] of plain.entries()) {
    assert.match(html, /font:400 32px\/1\.35 var\(--sans\)/)
    // the set, behind everything, drawn from the tokens
    assert.ok(html.includes('<body>\n<div class="set"></div>\n'), `chapter ${c}`)
    assert.match(html, /\.set\{[^}]*color-mix\(in srgb,var\(--red\) 16%,transparent\)/)
    // another look changes the tokens only: the page past its :root is the same
    const body = (h) => h.slice(h.indexOf('}', h.indexOf(':root{')))
    assert.equal(body(other[c].html), body(html), `chapter ${c}: only the tokens change`)
    assert.match(other[c].html, /--bg:#ffffff;.*--red:#123456;.*--serif:Fraunces, serif/)
  }
})
