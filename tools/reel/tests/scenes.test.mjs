// grimoire · tests for reel's scene pages (src/reel/scenes.ts): every scene kind's page holds no
// http: or https: URL and links nothing, grimoire's look is the system font stack, and a look's
// tokens are CSS variables the templates read. A stills scene carries its images in its page, and
// pans a full-length page from its top to its bottom; a picture over 16 MB is never carried.
//   Run:  node tools/reel/tests/scenes.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, truncateSync } from 'node:fs'
import path from 'node:path'
import { FIXTURES, makePng, reel, temp } from './support.mjs'

const storyboard = JSON.parse(readFileSync(path.join(FIXTURES, 'every-kind.json'), 'utf8'))

/** Every scene's page, with its line's captions timed as if it were silent. */
function pages(look) {
  const scenes = reel.planScenes(storyboard, FIXTURES)
  return scenes.map((t) => {
    if (t.scene.say) t.parts = reel.silentParts(t.scene.say)
    return { t, html: reel.sceneHtml(storyboard, t, storyboard.chapters.length, look) }
  })
}

test('every scene kind renders with no http: or https: URL in its page', () => {
  const all = pages()
  assert.deepEqual([...new Set(all.map(({ t }) => t.scene.kind))].sort(), [...reel.SCENE_KINDS].sort(), 'the fixture holds every scene kind')
  for (const { t, html } of all) {
    assert.doesNotMatch(html, /https?:/i, `${t.path} (${t.scene.kind})`)
    assert.doesNotMatch(html, /<link\b|@import|@font-face|\burl\(/i, `${t.path} (${t.scene.kind}) loads nothing`)
  }
})

test('grimoire\'s look is the system font stack, and its tokens are CSS variables the templates read', () => {
  assert.match(reel.lookCss(reel.GRIMOIRE_LOOK), /--sans:ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif/)
  assert.match(reel.lookCss(reel.GRIMOIRE_LOOK), /--serif:ui-serif, "New York", "Iowan Old Style", Georgia, serif/)
  const plain = pages()
  const other = pages({ ...reel.GRIMOIRE_LOOK, bg: '#ffffff', red: '#123456', serif: 'Fraunces, serif' })
  for (const [i, { t, html }] of plain.entries()) {
    assert.match(html, /font:400 32px\/1\.35 var\(--sans\)/, t.path)
    // another look changes the tokens only: the page past its :root is the same
    const body = (h) => h.slice(h.indexOf('}', h.indexOf(':root{')))
    assert.equal(body(other[i].html), body(html), `${t.path}: only the tokens change`)
    assert.match(other[i].html, /--bg:#ffffff;.*--red:#123456;.*--serif:Fraunces, serif/)
  }
})

test('a line\'s captions are on its page, timed from when the line starts', () => {
  const flow = pages().find(({ t }) => t.scene.kind === 'flow')
  // the line starts at VOICE_AT (0.45 s): its one sentence shows then
  assert.match(flow.html, /<p class="cap"><span class="last" style="--a:0\.450s;--b:2\.108s">This line fails \(fail\)\.<\/span><\/p>/)
  assert.match(flow.html, /<b>Marco<\/b><span>Architect<\/span>/)
  const noCaptions = reel.sceneHtml({ ...storyboard, captions: false }, flow.t, 3)
  assert.doesNotMatch(noCaptions, /class="cap"/)
})

test('a stills scene carries its two images in its page, each under its label, and pans a full-length page', () => {
  const dir = temp('stills')
  const phone = makePng(path.join(dir, 'phone.png'), 9, 16)
  const page = makePng(path.join(dir, 'page.png'), 8, 40, (x, y) => [y * 6, 90, 120])
  const storyboard = { title: 'Stills', chapters: [{ id: 'screens', title: 'What changed on screen', scenes: [
    { kind: 'stills', heading: 'The summary', a: { label: 'Before', image: 'phone.png' }, b: { label: 'After', image: 'page.png' } },
    { kind: 'stills', heading: 'A new state', a: { label: 'Before: none, a new state' }, b: { label: 'After', image: 'phone.png' } },
  ] }] }
  assert.deepEqual(reel.checkReel(storyboard).problems, [])
  const [both, one] = reel.planScenes(storyboard, dir)
  assert.deepEqual(both.stills, [{ slot: 'a', file: phone }, { slot: 'b', file: page }])
  assert.deepEqual(one.stills, [{ slot: 'b', file: phone }])
  both.frames = 150 // 5 s at 30 fps, as the layout gives it
  const html = reel.sceneHtml(storyboard, both, 1)
  // each image is in the page as a data: URL, so the page still loads nothing
  const data = (file) => `data:image/png;base64,${readFileSync(file).toString('base64')}`
  assert.ok(html.includes(`<figure class="in" style="--i:2"><p>Before</p><div class="shot"><img src="${data(phone)}" alt=""></div></figure>`), html)
  // the after side's label is the accent's, as compare's B; a page five times taller than wide pans,
  // from 1 s into the scene to 0.6 s before its end
  assert.ok(html.includes(`<figure class="in" style="--i:3"><p class="b">After</p><div class="shot pan" style="--pan:3.400s"><img src="${data(page)}" alt=""></div></figure>`), html)
  assert.doesNotMatch(html, /https?:|<link\b|@import|\burl\(/i)
  // a side with no image is an empty frame under its label
  assert.match(reel.sceneHtml(storyboard, one, 1), /<figure class="in" style="--i:2"><p>Before: none, a new state<\/p><div class="shot none"><\/div><\/figure>/)
})

test('a picture over 16 MB is never carried in the page: its side is an empty frame that says so', () => {
  const dir = temp('huge')
  const huge = makePng(path.join(dir, 'huge.png'), 9, 16)
  truncateSync(huge, 16 * 1024 * 1024 + 1) // a sparse file: its size, not its bytes, is over the cap
  const small = makePng(path.join(dir, 'small.png'), 9, 16)
  const storyboard = { title: 'Stills', chapters: [{ id: 'screens', title: 'What changed on screen', scenes: [
    { kind: 'stills', heading: 'The summary', a: { label: 'Before', image: 'huge.png' }, b: { label: 'After', image: 'small.png' } },
  ] }] }
  const [t] = reel.planScenes(storyboard, dir)
  t.frames = 150
  const html = reel.sceneHtml(storyboard, t, 1)
  assert.ok(html.includes('<figure class="in" style="--i:2"><p>Before</p><div class="shot none"><span>The picture is over 16 MB: too large to show</span></div></figure>'), html)
  assert.ok(html.includes(`<img src="data:image/png;base64,${readFileSync(small).toString('base64')}" alt="">`))
  assert.ok(html.length < 1024 * 1024, 'the large picture is not in the page')
})
