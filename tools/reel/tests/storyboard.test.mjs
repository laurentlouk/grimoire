// grimoire · tests for reel's storyboard check (src/reel/types.ts): a reel.json that breaks the schema
// is refused with the field's path, the five personas are the defaults, and a storyboard's own
// personas replace them by id. A title scene's prompt is a non-empty string, and data: `reel
// narrated` refuses a narrator's change to it.
//   Run:  node tools/reel/tests/storyboard.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { FIXTURES, reel, renderEnv, runCli, temp } from './support.mjs'

const fixture = () => JSON.parse(readFileSync(path.join(FIXTURES, 'every-kind.json'), 'utf8'))

test('the every-kind storyboard holds', () => {
  const { reel: checked, problems } = reel.checkReel(fixture())
  assert.deepEqual(problems, [])
  assert.equal(checked.chapters.length, 3)
})

test('a storyboard that breaks the schema is refused, with the field\'s path', () => {
  const cases = [
    [(r) => (r.chapters[0].scenes[1].points[1] = 7), 'chapters[0].scenes[1].points[1]: must be a non-empty string'],
    [(r) => (r.chapters[1].scenes[0].kind = 'slideshow'), 'chapters[1].scenes[0].kind: must be one of title, points, decision, bars, flow, compare, clip, stills, status, stats, ask, html'],
    [(r) => delete r.chapters[2].scenes[0].rows[1].mark, 'chapters[2].scenes[0].rows[1].mark: is missing'],
    [(r) => (r.chapters[0].scenes[0].sya = 'typo'), 'chapters[0].scenes[0].sya: is not a field here'],
    [(r) => (r.chapters[1].scenes[1].rows[0].tone = 'pink'), 'chapters[1].scenes[1].rows[0].tone: must be one of red, slate, amber, green, violet, mute'],
    [(r) => (r.personas[0].voice = 'Otis'), 'personas[0].voice: must be a Kitten voice, like grace'],
    [(r) => (r.personas[0].voice = 'am_adam'), 'personas[0].voice: must be a Kitten voice, like grace'],
    [(r) => (r.chapters[0].scenes[0].persona = 'ceo'), 'chapters[0].scenes[0].persona: no persona is called ceo (po, design, arch, lead, qa)'],
    [(r) => delete r.chapters[2].scenes[2].persona, 'chapters[2].scenes[2].say: a line needs a persona to read it'],
    [(r) => (r.height = 400), 'height: must be width × 9/16 (the scenes are laid out at 16:9), so 360 for a width of 640'],
    [(r) => (r.chapters[2].id = 'open'), 'chapters[2].id: repeats chapters[0].id (open)'],
    [(r) => (r.chapters = []), 'chapters: must hold at least 1 item'],
    [(r) => (r.chapters[1].scenes[5].a.image = 3), 'chapters[1].scenes[5].a.image: must be a non-empty string'],
    [(r) => delete r.chapters[1].scenes[5].b.label, 'chapters[1].scenes[5].b.label: is missing'],
    [(r) => (r.chapters[1].scenes[5].a.canvas = 'changes/shop.home.before.dc.html'), 'chapters[1].scenes[5].a: has an image or a canvas, not both'],
    [(r) => (r.chapters[1].scenes[5].b = { label: 'After', canvas: 'changes/home.png' }), 'chapters[1].scenes[5].b.canvas: must name an artboard, a .dc.html file'],
  ]
  for (const [breakIt, problem] of cases) {
    const raw = fixture()
    breakIt(raw)
    const { reel: checked, problems } = reel.checkReel(raw)
    assert.equal(checked, null, problem)
    assert.deepEqual(problems, [problem])
  }
  assert.deepEqual(reel.checkReel([]).problems, ['the storyboard: must be a JSON object'])
})

test('the render refuses a broken storyboard before anything runs, and writes nothing', async () => {
  const dir = temp('refused')
  const raw = fixture()
  raw.chapters[1].scenes[2].steps[0].title = ''
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify(raw))
  const out = path.join(dir, 'out', 'reel.mp4')
  const r = await runCli(['render', path.join(dir, 'reel.json'), out], renderEnv({ REEL_CHROME: path.join(dir, 'no-chrome') }))
  assert.equal(r.code, 2)
  assert.match(r.stderr, /is refused:\n {2}chapters\[1\]\.scenes\[2\]\.steps\[0\]\.title: must be a non-empty string/)
  assert.equal(existsSync(path.join(dir, 'out')), false)
})

test('a missing clip is refused with its field\'s path', async () => {
  const dir = temp('no-clip')
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify(fixture()))
  const r = await runCli(['render', path.join(dir, 'reel.json'), path.join(dir, 'reel.mp4')], renderEnv())
  assert.equal(r.code, 2)
  assert.match(r.stderr, /chapters\[1\]\.scenes\[3\]\.a\.clip: no such file .*clips\/a\.mp4/)
  // the stills' images are files too: each one missing is named with its field's path
  assert.match(r.stderr, /chapters\[1\]\.scenes\[5\]\.a\.image: no such file .*51174918fc0d1b7e\.png/)
  assert.match(r.stderr, /chapters\[1\]\.scenes\[5\]\.b\.image: no such file .*6934936a5bdb64a8\.png/)
  assert.match(r.stderr, /chapters\[1\]\.scenes\[4\]\.clip: no such file .*clips\/a\.mp4/)
})

test('a clip or a picture outside the storyboard\'s folder is refused, as written or through a link, and nothing runs', async () => {
  const outside = temp('outside')
  writeFileSync(path.join(outside, 'clip.mp4'), 'a clip')
  writeFileSync(path.join(outside, 'shot.png'), 'a picture')
  const dir = path.join(temp('escape'), 'reel')
  mkdirSync(path.join(dir, 'clips'), { recursive: true })
  symlinkSync(path.join(outside, 'clip.mp4'), path.join(dir, 'clips', 'linked.mp4'))
  const raw = fixture()
  raw.chapters[1].scenes[3].a.clip = `../../${path.basename(outside)}/clip.mp4`
  raw.chapters[1].scenes[3].b.clip = path.join(outside, 'clip.mp4')
  raw.chapters[1].scenes[4].clip = 'clips/linked.mp4'
  raw.chapters[1].scenes[5].a.image = '../shot.png'
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify(raw))
  const out = path.join(dir, 'out', 'reel.mp4')
  const r = await runCli(['render', path.join(dir, 'reel.json'), out], renderEnv({ REEL_CHROME: path.join(dir, 'no-chrome') }))
  assert.equal(r.code, 2)
  assert.match(r.stderr, /chapters\[1\]\.scenes\[3\]\.a\.clip: \.\.\/\.\.\/reel-test-outside-\S+\/clip\.mp4 lies outside the storyboard's folder/)
  assert.match(r.stderr, /chapters\[1\]\.scenes\[3\]\.b\.clip: \/\S+\/clip\.mp4 lies outside the storyboard's folder/)
  assert.match(r.stderr, /chapters\[1\]\.scenes\[4\]\.clip: clips\/linked\.mp4 lies outside the storyboard's folder/)
  assert.match(r.stderr, /chapters\[1\]\.scenes\[5\]\.a\.image: \.\.\/shot\.png lies outside the storyboard's folder/)
  assert.equal(existsSync(path.join(dir, 'out')), false)
})

test('an artboard outside the storyboard\'s project, or missing, is refused; one in its project beside the reel holds', async () => {
  // the storyboard is a reel's, <project>/.grimoire/reels/<id>/: its project holds the design folder
  const project = temp('project')
  const dir = path.join(project, '.grimoire', 'reels', 'run-out')
  mkdirSync(dir, { recursive: true })
  const changes = path.join(project, 'docs', 'specs', 'shop.design', 'changes')
  mkdirSync(changes, { recursive: true })
  writeFileSync(path.join(changes, 'shop.home.after.dc.html'), '<x-dc><div></div></x-dc>')
  const outside = temp('outside')
  writeFileSync(path.join(outside, 'board.dc.html'), '<x-dc><div></div></x-dc>')
  const raw = fixture()
  raw.chapters[1].scenes[5].a = { label: 'Before', canvas: path.join(outside, 'board.dc.html') }
  raw.chapters[1].scenes[5].b = { label: 'After', canvas: '../../../docs/specs/shop.design/changes/missing.dc.html' }
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify(raw))
  const r = await runCli(['render', path.join(dir, 'reel.json'), path.join(dir, 'out', 'reel.mp4')], renderEnv({ REEL_CHROME: path.join(dir, 'no-chrome') }))
  assert.equal(r.code, 2)
  assert.match(r.stderr, /chapters\[1\]\.scenes\[5\]\.a\.canvas: \/\S+\/board\.dc\.html lies outside the storyboard's project/)
  assert.match(r.stderr, /chapters\[1\]\.scenes\[5\]\.b\.canvas: no such file \S+missing\.dc\.html/)
  assert.equal(existsSync(path.join(dir, 'out')), false)
  // the reel's own artboard, from its project's design folder, is planned as a side to draw
  raw.chapters[1].scenes[5].a = { label: 'Before: none, a new screen' }
  raw.chapters[1].scenes[5].b = { label: 'After', canvas: '../../../docs/specs/shop.design/changes/shop.home.after.dc.html' }
  const planned = reel.planScenes(reel.checkReel(raw).reel, dir).find((t) => t.path === 'chapters[1].scenes[5]')
  assert.deepEqual(planned.stills, [{ slot: 'b', file: '', canvas: path.join(changes, 'shop.home.after.dc.html') }])
})

test('a title scene\'s prompt is data: a non-empty string, typed live; a storyboard without one still holds', () => {
  const raw = fixture()
  raw.chapters[0].scenes[0].prompt = 'Let a shop owner export the orders of a month'
  assert.deepEqual(reel.checkReel(raw).problems, [])
  assert.deepEqual(reel.checkReel(fixture()).problems, [], 'a storyboard written before the prompt')
  for (const [value, problem] of [
    ['', 'chapters[0].scenes[0].prompt: must be a non-empty string'],
    ['   ', 'chapters[0].scenes[0].prompt: must be a non-empty string'],
    [42, 'chapters[0].scenes[0].prompt: must be a non-empty string'],
  ]) {
    raw.chapters[0].scenes[0].prompt = value
    assert.deepEqual(reel.checkReel(raw).problems, [problem], JSON.stringify(value))
  }
  // a title scene's field only
  const points = fixture()
  points.chapters[0].scenes[1].prompt = 'Typed'
  assert.deepEqual(reel.checkReel(points).problems, ['chapters[0].scenes[1].prompt: is not a field here'])
})

test('reel narrated refuses a changed prompt: the narrator writes words, and a prompt is data', async () => {
  const dir = temp('prompt')
  // video in's opening, as `reel facts in` writes it: the words empty, the prompt the prototype's intent
  const skeleton = { title: 'Video in · Export', chapters: [{ id: 'summary', title: 'In 45 seconds', scenes: [
    { kind: 'title', id: 'summary-title', persona: 'po', say: '', tab: 'Video in', heading: '', sub: '', prompt: 'Let a shop owner export the orders of a month' },
  ] }] }
  writeFileSync(path.join(dir, 'skeleton.json'), JSON.stringify(skeleton))
  const narrated = async (change) => {
    const story = structuredClone(skeleton)
    Object.assign(story.chapters[0].scenes[0], { say: 'You asked for one thing.', heading: 'Export a *month*', sub: 'Before a line is built' })
    change(story)
    writeFileSync(path.join(dir, 'reel.json'), JSON.stringify(story))
    return runCli(['narrated', path.join(dir, 'skeleton.json'), path.join(dir, 'reel.json')], process.env)
  }
  const words = await narrated(() => {})
  assert.equal(words.code, 0, words.stderr)
  const changed = await narrated((r) => (r.chapters[0].scenes[0].prompt = 'Let a shop owner export every order'))
  assert.equal(changed.code, 1)
  assert.match(changed.stderr, /reel\.json is refused: 1 change outside the words, or a storyboard that does not hold:\n {2}chapters\[0\]\.scenes\[0\]\.prompt: changed from "Let a shop owner export the orders of a month" to "Let a shop owner export every order"\n$/)
  const dropped = await narrated((r) => delete r.chapters[0].scenes[0].prompt)
  assert.equal(dropped.code, 1)
  assert.match(dropped.stderr, /\n {2}chapters\[0\]\.scenes\[0\]\.prompt: was removed \(it was "Let a shop owner export the orders of a month"\)\n$/)
})

test('the five personas are the defaults, and a storyboard\'s own persona replaces one by its id', () => {
  const defaults = reel.personasOf({ title: 't', chapters: [] })
  assert.deepEqual(
    defaults.map((p) => `${p.name}:${p.voice}`),
    ['Ava:grace', 'Iris:iris', 'Marc:vincent', 'Leo:danny', 'Nora:diana'],
  )
  const own = reel.personasOf({ ...fixture(), personas: [...fixture().personas, { id: 'cfo', name: 'Zoe', role: 'Finance', voice: 'martha', color: '#fff' }] })
  assert.deepEqual(
    own.map((p) => `${p.id}:${p.name}:${p.voice}`),
    ['po:Ava:grace', 'design:Iris:iris', 'arch:Marco:otis', 'lead:Leo:danny', 'qa:Nora:diana', 'cfo:Zoe:martha'],
  )
})
