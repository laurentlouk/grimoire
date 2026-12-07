// grimoire · a render in an app's own look, with Chrome and FFmpeg: `reel look` maps the dark fixture
// catalog, whose body face is a real font copied from this machine at run time (none is committed) and
// whose headings' face is broken, then `reel render --look` wears it. The frames show the app's dark
// set (spec D7): its background, lit by its accent and its slate at three quarters of their strength.
// Chrome loads the body's face, and the report names the set and the face Chrome refused. It drives a
// browser and an encoder: it runs alone, after the other test files (scripts/run-tests.mjs, SERIAL).
//   Run:  node tools/reel/tests/look-render.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { CHROME, FIXTURES, HAS_FFMPEG, needs, reel, renderEnv, runCli, temp } from './support.mjs'

/** A TrueType font this machine already has, to stand for an app's own face. */
const SYSTEM_TTF = [
  '/System/Library/Fonts/Supplemental/Georgia.ttf',
  '/System/Library/Fonts/Supplemental/Arial.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
].find((f) => existsSync(f))

const skip = needs(CHROME !== null, 'a Chrome (or REEL_CHROME)') || needs(HAS_FFMPEG, 'FFmpeg') || needs(SYSTEM_TTF !== undefined, 'a TrueType font on the system')

/** One pixel of the video's frame `n`, at (x, y), as [r, g, b]. In RGB before the crop: a 4:2:0 frame cannot be cut to one pixel. */
function pixel(file, n, x, y) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${n}),format=rgb24,crop=1:1:${x}:${y}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-threads', '4', '-'], { maxBuffer: 1 << 20 })
  if (r.status !== 0) throw new Error(`ffmpeg could not read frame ${n}: ${r.stderr}`)
  return [...r.stdout.subarray(0, 3)]
}

test('a render in a dark app\'s look: its dark set on the frames, its body face loaded, and the set and the face Chrome refused named', { skip, timeout: 300000 }, async () => {
  const dir = temp('look-render')
  const root = path.join(dir, 'repo')
  mkdirSync(path.join(root, 'fonts'), { recursive: true })
  copyFileSync(SYSTEM_TTF, path.join(root, 'fonts', 'Body-Regular.ttf'))
  // a TrueType header, then nothing a font holds: the look takes it, Chrome refuses it
  writeFileSync(path.join(root, 'fonts', 'Head-Bold.ttf'), Buffer.concat([Buffer.from('\0\u0001\0\0', 'latin1'), Buffer.alloc(200, 7)]))
  const raw = JSON.parse(readFileSync(path.join(FIXTURES, 'looks', 'dark.catalog.json'), 'utf8'))
  raw.tokens.fonts = [
    { file: 'fonts/Body-Regular.ttf', family: 'Body', weight: 400, italic: false, registeredAs: [], use: { count: { ios: 1 }, components: [], stories: [] } },
    { file: 'fonts/Head-Bold.ttf', family: 'Head', weight: 700, italic: false, registeredAs: [], use: { count: { ios: 1 }, components: [], stories: [] } },
  ]
  raw.tokens.textStyles = [
    { id: 'Body|16|400||', style: { fontFamily: 'Body', fontSize: 16, fontWeight: '400', lineHeight: null, letterSpacing: null }, names: [], face: 'fonts/Body-Regular.ttf', sample: 'Trips', use: { count: { ios: 50 }, components: [], stories: [] } },
    { id: 'Head|28|700||', style: { fontFamily: 'Head', fontSize: 28, fontWeight: '700', lineHeight: null, letterSpacing: null }, names: [], face: 'fonts/Head-Bold.ttf', sample: 'Lisbon', use: { count: { ios: 10 }, components: [], stories: [] } },
  ]
  const catalog = path.join(dir, 'captures', 'nightjar', 'site', 'data', 'catalog.json')
  mkdirSync(path.dirname(catalog), { recursive: true })
  writeFileSync(catalog, JSON.stringify(raw))
  const lookFile = path.join(dir, 'look.json')
  const env = renderEnv()
  const looked = await runCli(['look', '--catalog', catalog, '--root', root, '--out', lookFile], env)
  assert.equal(looked.code, 0, looked.stderr)

  const story = path.join(dir, 'reel.json')
  writeFileSync(story, JSON.stringify({
    title: 'Nightjar',
    fps: 10,
    width: 640,
    height: 360,
    chapters: [{ id: 'one', title: 'One', scenes: [
      { kind: 'title', tab: 'Video in', heading: 'The *trips* screen', sub: 'In the app\'s own look', hold: 1.5 },
      { kind: 'points', label: 'What', heading: 'Three points', points: ['First', 'Second'], pill: { text: 'Done', tone: 'green' }, hold: 1.5 },
    ] }],
  }))
  const out = path.join(dir, 'out', 'look.mp4')
  const r = await runCli(['render', story, out, '--look', lookFile], env)
  assert.equal(r.code, 0, r.stderr)
  const report = JSON.parse(readFileSync(`${out}.report.json`, 'utf8'))
  assert.equal(report.look, 'nightjar')
  assert.equal(report.lookFile, lookFile)
  assert.deepEqual(report.faces.map((f) => [f.role, f.file, f.weight, f.status]), [
    ['sans', 'fonts/Body-Regular.ttf', '1 1000', 'loaded'],
    ['serif', 'fonts/Head-Bold.ttf', '1 1000', 'error'],
  ])
  // the look's own fallback (its accent's on-colour), then the face Chrome refused
  assert.deepEqual(report.fallbacks, [
    { what: 'look.onRed', used: '#000000', why: 'no text colour of the app reads on the accent, #6366f1, at 4.5:1 (the best, #ffffff, is 4.47:1)' },
    { what: 'look.serif', used: 'the system font stack', why: 'Chrome could not load fonts/Head-Bold.ttf' },
  ])
  assert.match(r.stderr, /reel: fallback: look\.serif: the system font stack \(Chrome could not load fonts\/Head-Bold\.ttf\)/)
  assert.equal(report.contrast['ink/bg'], 15.27)
  // the report names the set and its source: the app's dark field, lit by its own accent, slate and green
  assert.deepEqual(report.set, {
    tone: 'dark',
    field: '#0b1120',
    lights: [{ token: 'red', color: '#6366f1', strength: 12 }, { token: 'slate', color: '#38bdf8', strength: 15 }, { token: 'green', color: '#22c55e', strength: 13.5 }],
    contrast: { 'ink/set': 11.31, 'ink/glass': 12.81 },
    from: 'the nightjar look: the field from its background, the light from its accent, its slate and its green, the glass from its panel',
  })
  // the frames show it, give or take the video's colour rounding. Its field's foot, left of the captions' strip, is
  // the app's background; at the top left the accent's light lies on it at 12%, at the top right the slate's at 15%.
  // The camera is parked on the title, whose words lie between them.
  for (const [x, y, want, what] of [[4, 356, '#0b1120', 'the background'], [77, 14, '#19203f', 'the accent\'s light'], [601, 57, '#142e45', 'the slate\'s light']]) {
    const got = pixel(out, 10, x, y)
    const hex = `#${got.map((c) => c.toString(16).padStart(2, '0')).join('')}`
    for (const [i, c] of got.entries()) assert.ok(Math.abs(c - Number.parseInt(want.slice(1 + 2 * i, 3 + 2 * i), 16)) <= 6, `${what}: the pixel at ${x},${y} is ${hex}, not ${want}`)
    // the field reads dark: white reads on it better than black
    assert.ok(reel.contrastOf(hex, '#ffffff') > reel.contrastOf(hex, '#000000'), `${what}: ${hex} reads light`)
  }
})
