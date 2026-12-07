// grimoire · tests for the company's look (src/reel/look.ts): an app's Sigma catalog mapped onto the
// scene tokens by spec D14's rules. Five fixture catalogs (fixtures/looks/) each give their tokens,
// faces and fallbacks: a dark app, a light app, an app with no saturated colour, an app whose ink fails
// the 4.5:1 floor, and an app with a missing face. Then `reel look` on the command line, a look file a
// render refuses, and a look's faces embedded in a chapter's page. Grimoire's own look, the fallback
// for each of them, is a calm light set. The set (spec D7) is derived from a look's tokens: grimoire's
// as slice 1 drew it, a light app's light, a dark app's dark. No real font is committed: each test
// writes stubs that start like their format.
//   Run:  node tools/reel/tests/look.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { FIXTURES, reel, renderEnv, runCli, temp } from './support.mjs'

const LOOKS = path.join(FIXTURES, 'looks')
const G = reel.GRIMOIRE_LOOK
const SYSTEM = G.sans
const catalogFile = (name) => path.join(LOOKS, `${name}.catalog.json`)
const catalogOf = (name) => JSON.parse(readFileSync(catalogFile(name), 'utf8'))

/** Writes the catalog's font files into `root`, each a stub with its format's first bytes, except those in `skip`. */
function writeFonts(raw, root, skip = []) {
  for (const { file } of raw.tokens.fonts) {
    if (skip.includes(file)) continue
    mkdirSync(path.join(root, path.dirname(file)), { recursive: true })
    writeFileSync(path.join(root, file), Buffer.concat([Buffer.from(file.endsWith('.otf') ? 'OTTO' : '\0\u0001\0\0', 'latin1'), Buffer.alloc(60)]))
  }
  return root
}

/** A fixture's look, in a repository of its own that holds its font files (but those in `skip`). */
function lookOf(name, skip = []) {
  const raw = catalogOf(name)
  const root = writeFonts(raw, temp(`repo-${name}`), skip)
  return { root, ...reel.lookOfCatalog(raw, { catalog: catalogFile(name), root, name }) }
}

const facesOf = (look) => look.faces.map((f) => [f.role, f.family, f.file, f.weight, f.format])
/** The fallbacks of the faces alone. */
const faceFallbacks = (look) => look.fallbacks.filter((f) => f.what === 'look.sans' || f.what === 'look.serif')
const TONES = ['red', 'slate', 'amber', 'green', 'violet', 'mute']
const onOf = (tone) => `on${tone[0].toUpperCase()}${tone.slice(1)}`
/** The pairs of text and what it is drawn on that the look holds to the 4.5:1 floor. */
const FLOORED = ['ink/bg', 'ink/panel', 'mute/bg', ...TONES.map((t) => `${onOf(t)}/${t}`)]
/** The pairs it shows without a floor (D14): the accent and the tones, drawn as text on the background. */
const SHOWN = ['red', 'slate', 'amber', 'green', 'violet'].map((t) => `${t}/bg`)

/** The dark fixture with a light amber beside a dark violet: no one colour reads on both. */
function lightAndDark() {
  const raw = catalogOf('dark')
  for (const c of raw.tokens.colors) c.id = { '#f59e0bff': '#fde047ff', '#c084fcff': '#4c1d95ff' }[c.id] ?? c.id
  return raw
}
const app = (sans = 'reel-sans', serif = sans) => ({ sans: `"${sans}", ${SYSTEM}`, serif: `"${serif}", ${SYSTEM}` })

/** A fixture's set (spec D7): its look as a render reads it, with the fallbacks its look file names. */
const setOfLook = (look) => reel.setOf({ ...look.look, name: look.name }, look.fallbacks)
/** The first chapter of the every-kind fixture, laid out, and its page in a look. */
function firstPage(look) {
  const story = JSON.parse(readFileSync(path.join(FIXTURES, 'every-kind.json'), 'utf8'))
  const scenes = reel.planScenes(story, FIXTURES)
  reel.layout(scenes, 10)
  return reel.chapterHtml(story, scenes.filter((t) => t.chapter === 0), look)
}
/** Grimoire's set as slice 1 drew it (0.78.0): its field, lit by its accent, its slate and its green. */
const SLICE_1_SET = `.set{position:absolute;inset:0;background:
radial-gradient(1150px 800px at 12% 4%,color-mix(in srgb,var(--red) 16%,transparent),transparent 66%),
radial-gradient(1100px 900px at 94% 16%,color-mix(in srgb,var(--slate) 20%,transparent),transparent 64%),
radial-gradient(1100px 760px at 60% 112%,color-mix(in srgb,var(--green) 18%,transparent),transparent 64%),
linear-gradient(180deg,color-mix(in srgb,var(--panel) 40%,var(--bg)),var(--bg))}`
/** What the set's glass and screens wear on a dark field: a rim of the ink, and black shadows. */
const DARK_GLASS = '.glass{border-color:color-mix(in srgb,var(--ink) 12%,transparent);box-shadow:0 30px 80px rgba(0,0,0,.36),0 8px 24px rgba(0,0,0,.18)}\n.scr{box-shadow:0 46px 110px rgba(0,0,0,.6),0 10px 28px rgba(0,0,0,.24)}'
const lit = (token, color, strength) => ({ token, color, strength })
const FULLY_LIT = 'the light from its accent, its slate and its green'

test('grimoire\'s own look is a calm light set: dark ink on a warm light field, its tones dark enough to read on it, white on each', () => {
  // a light field and white glass; the ink reads at 15:1 on the field
  assert.ok(reel.lchOf(G.bg).l > 90 && reel.lchOf(G.panel).l > 99, `${G.bg}, ${G.panel}`)
  assert.equal(Number(reel.contrastOf(G.ink, G.bg).toFixed(2)), 15.16)
  // the secondary text, the accent and every tone read as text on the field at 4.5:1 or more
  for (const k of ['mute', 'red', 'slate', 'amber', 'green', 'violet']) assert.ok(reel.contrastOf(G[k], G.bg) >= 4.5, `${k} ${G[k]} on ${G.bg}: ${reel.contrastOf(G[k], G.bg).toFixed(2)}`)
  // white is drawn on every tone, at 5:1 or more
  for (const t of TONES) {
    assert.equal(G[onOf(t)], '#ffffff', onOf(t))
    assert.ok(reel.contrastOf(G[onOf(t)], G[t]) >= 5, `white on ${t} ${G[t]}: ${reel.contrastOf(G[onOf(t)], G[t]).toFixed(2)}`)
  }
  // the system fonts, for the body and the headings
  assert.equal(G.sans, 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif')
  assert.equal(G.serif, G.sans)
  assert.equal(G.faces, undefined)
})

test('a dark app: its tokens from the catalog, an opaque background past a translucent scrim, and its two faces', () => {
  const look = lookOf('dark')
  assert.deepEqual(look.look, {
    bg: '#0b1120', // the scrim, #00000080, is used more but lets the page through
    panel: '#151e32',
    deep: '#080c16', // the background, darker
    ink: '#e2e8f0',
    mute: '#94a3b8',
    rule: '#1e293b',
    red: '#6366f1', // the accent: the most used saturated tint or background
    slate: '#38bdf8',
    amber: '#f59e0b',
    green: '#22c55e',
    violet: '#c084fc',
    onRed: '#000000', // the app's own white text reads at 4.47:1 on its indigo: under the floor, so pure black
    onSlate: '#0b1120',
    onAmber: '#0b1120',
    onGreen: '#0b1120',
    onViolet: '#0b1120',
    onMute: '#0b1120',
    ...app('reel-sans', 'reel-serif'),
  })
  // the body's family at the template's three weights, each file a range so no face is thickened; the headings' bold face
  assert.deepEqual(facesOf(look), [
    ['sans', 'Inter', 'assets/fonts/Inter-Regular.ttf', '1 450', 'truetype'],
    ['sans', 'Inter', 'assets/fonts/Inter-Medium.ttf', '451 550', 'truetype'],
    ['sans', 'Inter', 'assets/fonts/Inter-SemiBold.ttf', '551 1000', 'truetype'],
    ['serif', 'Sora', 'assets/fonts/Sora-Bold.ttf', '1 1000', 'truetype'],
  ])
  assert.equal(look.faces[0].path, path.join(look.root, 'assets/fonts/Inter-Regular.ttf'))
  assert.deepEqual(look.fallbacks, [{ what: 'look.onRed', used: '#000000', why: 'no text colour of the app reads on the accent, #6366f1, at 4.5:1 (the best, #ffffff, is 4.47:1)' }])
  assert.deepEqual(look.contrast, {
    'ink/bg': 15.27, 'ink/panel': 13.48, 'mute/bg': 7.34,
    'onRed/red': 4.7, 'onSlate/slate': 8.79, 'onAmber/amber': 8.77, 'onGreen/green': 8.26, 'onViolet/violet': 7.13, 'onMute/mute': 7.34,
    'red/bg': 4.22, 'slate/bg': 8.79, 'amber/bg': 8.77, 'green/bg': 8.26, 'violet/bg': 7.13, // shown, with no floor (D14)
  })
  assert.equal(look.from.onSlate, 'the background: what reads best on the slate')
  assert.equal(look.from.bg, '#0b1120ff (night): the most used opaque background, 220 uses')
  assert.equal(look.from.violet, '#c084fcff (purple-400): the palette\'s nearest hue, 3° from grimoire\'s, 10 uses')
  assert.doesNotMatch(JSON.stringify(look.look), /#ff00ff/, 'a colour only the source writes is drawn nowhere')
})

test('a light app: white, its background, is never its ink, and the brand blue is its accent, never a surface', () => {
  const look = lookOf('light')
  assert.deepEqual(look.look, {
    bg: '#ffffff',
    panel: '#f3f4f6', // the blue, the second background, is saturated and carries the ink at 3.4:1
    deep: '#ecedee', // the background, toward the ink
    ink: '#111827',
    mute: '#6b7280', // the blue, the next text colour, is saturated
    rule: '#e5e7eb',
    red: '#2563eb',
    slate: '#0891b2',
    amber: '#d97706',
    green: '#16a34a',
    violet: '#7c3aed',
    onRed: '#ffffff',
    onSlate: '#111827', // the ink reads on the lighter tones, the background on the darker ones
    onAmber: '#111827',
    onGreen: '#111827',
    onViolet: '#ffffff',
    onMute: '#ffffff',
    ...app(), // the bold style is the body's family: the headings share its faces
  })
  assert.deepEqual(facesOf(look), [
    ['sans', 'Manrope', 'assets/fonts/Manrope-Regular.ttf', '1 550', 'truetype'],
    ['sans', 'Manrope', 'assets/fonts/Manrope-Bold.otf', '551 1000', 'opentype'],
  ])
  assert.deepEqual(look.fallbacks, [])
  assert.equal(look.contrast['mute/bg'], 4.83)
})

test('an app with no saturated colour: the accent and the four tones are grimoire\'s, each named', () => {
  const look = lookOf('grey')
  assert.deepEqual(look.look, {
    bg: '#fafafa',
    panel: '#f0f0f0',
    deep: '#e8e8e8',
    ink: '#1a1a1a',
    mute: '#5c5c5c',
    rule: '#d4d4d4',
    red: G.red,
    slate: G.slate,
    amber: G.amber,
    green: G.green,
    violet: G.violet,
    onRed: '#fafafa', // the background reads better than the ink on grimoire's dark tones
    onSlate: '#fafafa',
    onAmber: '#fafafa',
    onGreen: '#fafafa',
    onViolet: '#fafafa',
    onMute: '#fafafa',
    ...app(),
  })
  assert.deepEqual(facesOf(look), [['sans', 'IBMPlexSans', 'assets/fonts/IBMPlexSans-Regular.ttf', '1 1000', 'truetype']])
  assert.deepEqual(look.fallbacks, [
    { what: 'look.red', used: G.red, why: 'the catalog has no saturated tint or background colour (chroma 30 or more): it is the accent' },
    { what: 'look.slate', used: G.slate, why: 'no colour of the palette (chroma 20 or more) lies within 30° of its hue (240°)' },
    { what: 'look.amber', used: G.amber, why: 'no colour of the palette (chroma 20 or more) lies within 30° of its hue (80°)' },
    { what: 'look.green', used: G.green, why: 'no colour of the palette (chroma 20 or more) lies within 30° of its hue (159°)' },
    { what: 'look.violet', used: G.violet, why: 'no colour of the palette (chroma 20 or more) lies within 30° of its hue (308°)' },
  ])
})

test('an app whose ink fails the 4.5:1 floor: its background, ink and surfaces are grimoire\'s, its accent and tones its own', () => {
  const look = lookOf('low-ink')
  assert.deepEqual(look.look, {
    bg: G.bg,
    panel: G.panel,
    deep: G.deep,
    ink: G.ink,
    mute: G.mute,
    rule: G.rule,
    red: '#e11d48',
    slate: '#0284c7',
    amber: '#d97706',
    green: '#16a34a',
    violet: '#7c3aed',
    onRed: '#ffffff',
    onSlate: '#000000',
    onAmber: G.ink, // grimoire's ink is dark and its background light: the ink reads on the light tones, the background on the dark one
    onGreen: G.ink,
    onViolet: G.bg,
    onMute: G.bg,
    ...app(),
  })
  const why = 'the ink #a3a3a3 on the background #ffffff is 2.52:1, under the 4.5:1 floor'
  const surface = 'the background and the ink are grimoire\'s, and this surface is read against them'
  assert.deepEqual(look.fallbacks, [
    { what: 'look.bg', used: G.bg, why },
    { what: 'look.ink', used: G.ink, why },
    { what: 'look.panel', used: G.panel, why: surface },
    { what: 'look.mute', used: G.mute, why: surface },
    { what: 'look.rule', used: G.rule, why: surface },
    { what: 'look.onRed', used: '#ffffff', why: 'no text colour of the app reads on the accent, #e11d48, at 4.5:1 (the best, #f4f1ec, is 4.17:1)' },
    { what: 'look.onSlate', used: '#000000', why: 'no text colour of the app reads on the slate, #0284c7, at 4.5:1 (the best, #191c21, is 4.17:1)' },
  ])
  assert.equal(look.contrast['ink/bg'], 15.16, 'the contrast the video shows: grimoire\'s')
})

test('an app with a missing face: the system font stack, named, for the body and for the headings', () => {
  const look = lookOf('no-face', ['assets/fonts/Brand-Regular.ttf'])
  assert.equal(look.look.sans, SYSTEM)
  assert.equal(look.look.serif, SYSTEM)
  assert.equal(look.look.bg, '#101418', 'the colours still hold')
  assert.equal(look.look.red, '#f97316')
  assert.deepEqual(look.faces, [])
  assert.deepEqual(faceFallbacks(look), [
    { what: 'look.sans', used: 'the system font stack', why: `assets/fonts/Brand-Regular.ttf is not in the repository (no ${path.join(look.root, 'assets/fonts/Brand-Regular.ttf')})` },
    { what: 'look.serif', used: 'the system font stack', why: 'the most used bold text style (the system font, 24px at 700) draws the system font' },
  ])
})

test('a face outside the repository, or a file that is not a font, is a missing face too', () => {
  const raw = catalogOf('dark')
  const base = temp('edge')
  const root = writeFonts(raw, path.join(base, 'repo'))
  mkdirSync(path.join(base, 'outside'))
  writeFileSync(path.join(base, 'outside', 'Inter-Regular.ttf'), Buffer.concat([Buffer.from('\0\u0001\0\0', 'latin1'), Buffer.alloc(60)]))
  raw.tokens.textStyles[0].face = '../outside/Inter-Regular.ttf'
  writeFileSync(path.join(root, 'assets/fonts/Sora-Bold.ttf'), 'not a font at all')
  const look = reel.lookOfCatalog(raw, { catalog: 'catalog.json', root, name: 'edge' })
  assert.deepEqual(look.faces, [])
  assert.deepEqual(faceFallbacks(look), [
    { what: 'look.sans', used: 'the system font stack', why: `../outside/Inter-Regular.ttf lies outside the repository (${root})` },
    { what: 'look.serif', used: 'the system font stack', why: 'assets/fonts/Sora-Bold.ttf is not a font file a page loads (not TrueType, OpenType, WOFF or WOFF2)' },
  ])
})

test('a face over 8 MB is refused for the system font; a folder named ..fonts is still inside the repository', () => {
  const raw = catalogOf('dark')
  const root = writeFonts(raw, temp('weigh'))
  truncateSync(path.join(root, 'assets/fonts/Sora-Bold.ttf'), 9 * 2 ** 20) // its first bytes stay a font's
  mkdirSync(path.join(root, '..fonts'))
  cpSync(path.join(root, 'assets/fonts/Inter-Regular.ttf'), path.join(root, '..fonts/Inter-Regular.ttf'))
  raw.tokens.textStyles[0].face = '..fonts/Inter-Regular.ttf'
  const look = reel.lookOfCatalog(raw, { catalog: 'catalog.json', root, name: 'weigh' })
  assert.equal(look.faces[0].file, '..fonts/Inter-Regular.ttf')
  assert.deepEqual(look.faces.map((f) => f.role), ['sans', 'sans', 'sans'])
  assert.deepEqual(faceFallbacks(look), [{ what: 'look.serif', used: 'the system font stack', why: 'assets/fonts/Sora-Bold.ttf weighs 9.0 MB, over the 8 MB a face may weigh' }])
})

test('a light tone beside a dark one: each pill and each mark wears the on-colour of its own tone, at 4.5:1', () => {
  const raw = lightAndDark()
  const look = reel.lookOfCatalog(raw, { catalog: 'catalog.json', root: writeFonts(raw, temp('tones')), name: 'tones' })
  assert.equal(look.look.amber, '#fde047')
  assert.equal(look.look.violet, '#4c1d95')
  for (const t of TONES) assert.ok(reel.contrastOf(look.look[onOf(t)], look.look[t]) >= 4.5, `${onOf(t)} ${look.look[onOf(t)]} on ${t} ${look.look[t]}`)
  assert.equal(look.look.onAmber, '#0b1120', 'the app\'s background, on its light amber')
  assert.equal(look.look.onViolet, '#ffffff', 'the app\'s own white text, on its dark violet')
  const storyboard = {
    title: 'Tones',
    chapters: [{ id: 'a', title: 'A', scenes: [
      { kind: 'points', heading: 'H', points: ['One'], pill: { text: 'Light', tone: 'amber' } },
      { kind: 'status', heading: 'S', rows: [{ mark: 'done', text: 'Done' }, { mark: 'extra', text: 'Extra' }] },
    ] }],
  }
  const scenes = reel.planScenes(storyboard, FIXTURES)
  reel.layout(scenes, 30)
  const html = reel.chapterHtml(storyboard, scenes, { ...look.look, name: 'tones' })
  assert.match(html, /--on-amber:#0b1120;/)
  assert.match(html, /<span class="pill pop" style="background:var\(--amber\);color:var\(--on-amber\);/)
  assert.match(html, /<i class="m" style="background:var\(--green\)"><svg [^>]*stroke="var\(--on-green\)"/)
  assert.match(html, /<i class="m" style="background:var\(--violet\)"><svg [^>]*stroke="var\(--on-violet\)"/)
})

test('every text pair the look reports reads at 4.5:1 or is named in its fallbacks; the accent and the tones on the background are shown', () => {
  const raw = lightAndDark()
  const looks = [...['dark', 'light', 'grey', 'low-ink', 'no-face'].map((name) => lookOf(name)), reel.lookOfCatalog(raw, { catalog: 'c', root: temp('pairs'), name: 'tones' })]
  for (const look of looks) {
    assert.deepEqual(Object.keys(look.contrast), [...FLOORED, ...SHOWN])
    for (const pair of [...FLOORED, ...SHOWN]) {
      const [a, b] = pair.split('/')
      assert.equal(look.contrast[pair], Math.round(reel.contrastOf(look.look[a], look.look[b]) * 100) / 100, `${look.name}: ${pair}`)
    }
    for (const pair of FLOORED) assert.ok(look.contrast[pair] >= 4.5 || look.fallbacks.some((f) => f.what === `contrast.${pair}`), `${look.name}: ${pair} is ${look.contrast[pair]}:1 and named nowhere`)
  }
})

test('grimoire\'s own set, from its tokens: its light field lit by its accent, its slate and its green, drawn as slice 1 drew it', () => {
  const set = reel.setOf(G)
  assert.deepEqual(set, {
    tone: 'light', // white reads worse than black on #f4f1ec
    field: '#f4f1ec',
    lights: [lit('red', '#c8372e', 16), lit('slate', '#067596', 20), lit('green', '#007c51', 18)],
    // the ink where the set is most lit (the top right, under the slate), and on the glass there: 66% of the panel
    contrast: { 'ink/set': 12, 'ink/glass': 15.22 },
    from: `the grimoire look: the field from its background, ${FULLY_LIT}, the glass from its panel`,
    fallbacks: [],
  })
  const page = firstPage(G)
  assert.ok(page.includes(`\n${SLICE_1_SET}\n.cam{`), 'the set, as slice 1 drew it, before the camera')
  assert.doesNotMatch(page, /\.glass\{border-color|rgba\(0,0,0/, 'a light set keeps the glass\'s own rim and its shadows')
  assert.equal(firstPage({ ...G, set }), page, 'the set derived from grimoire\'s tokens is the one its page draws')
})

test('a light app\'s set: its white field, lit by its own accent, slate and green; an app whose ink failed lights grimoire\'s field', () => {
  assert.deepEqual(setOfLook(lookOf('light')), {
    tone: 'light',
    field: '#ffffff',
    lights: [lit('red', '#2563eb', 16), lit('slate', '#0891b2', 20), lit('green', '#16a34a', 18)],
    contrast: { 'ink/set': 13.68, 'ink/glass': 15.27 },
    from: `the light look: the field from its background, ${FULLY_LIT}, the glass from its panel`,
    fallbacks: [],
  })
  // its background, its ink and its panel fell back to grimoire's: the set says so, and still wears the app's own colours
  assert.deepEqual(setOfLook(lookOf('low-ink')), {
    tone: 'light',
    field: G.bg,
    lights: [lit('red', '#e11d48', 16), lit('slate', '#0284c7', 20), lit('green', '#16a34a', 18)],
    contrast: { 'ink/set': 12.34, 'ink/glass': 15.34 },
    from: `the low-ink look: the field from its background (look.bg fell back), ${FULLY_LIT}, the glass from its panel (look.panel fell back)`,
    fallbacks: [],
  })
  const page = firstPage({ ...lookOf('light').look, name: 'light', set: setOfLook(lookOf('light')) })
  assert.ok(page.includes(`\n${SLICE_1_SET}\n.cam{`), 'a light set is drawn as grimoire\'s, in the app\'s tokens')
})

test('a dark app\'s set is dark: its lights at three quarters of their strength, its glass rimmed with the ink, its shadows black', () => {
  const set = setOfLook(lookOf('dark'))
  assert.deepEqual(set, {
    tone: 'dark', // white reads better than black on #0b1120
    field: '#0b1120',
    lights: [lit('red', '#6366f1', 12), lit('slate', '#38bdf8', 15), lit('green', '#22c55e', 13.5)],
    // its light ink, where its light tones lift the field most, still reads far above the floor, on the set and on the glass
    contrast: { 'ink/set': 11.31, 'ink/glass': 12.81 },
    from: `the dark look: the field from its background, ${FULLY_LIT}, the glass from its panel`,
    fallbacks: [],
  })
  const page = firstPage({ ...lookOf('dark').look, name: 'dark', set })
  assert.ok(page.includes(`\n.set{position:absolute;inset:0;background:
radial-gradient(1150px 800px at 12% 4%,color-mix(in srgb,var(--red) 12%,transparent),transparent 66%),
radial-gradient(1100px 900px at 94% 16%,color-mix(in srgb,var(--slate) 15%,transparent),transparent 64%),
radial-gradient(1100px 760px at 60% 112%,color-mix(in srgb,var(--green) 13.5%,transparent),transparent 64%),
linear-gradient(180deg,color-mix(in srgb,var(--panel) 40%,var(--bg)),var(--bg))}\n${DARK_GLASS}\n.cam{`), 'the dark set, then its glass and its screens\' shadows, after the base rules they change')
  // the glass keeps its fill, 66% of the panel, on both sets
  assert.match(page, /\.glass\{background:color-mix\(in srgb,var\(--panel\) 66%,transparent\)/)
  assert.ok(page.indexOf(DARK_GLASS) > page.indexOf('.glass{background:'))
  // a dark set from a dark app with no face of its own reads the same
  assert.equal(reel.setOf({ ...lookOf('no-face').look, name: 'no-face' }).tone, 'dark')
})

test('a grey app\'s set casts no light: its accent and tones are grimoire\'s fallbacks, and the field stays calm, each unlit place named', () => {
  const none = 'of its slate, green, violet and amber, none is the look\'s own colour: each fell back or is a grey'
  const set = setOfLook(lookOf('grey'))
  assert.deepEqual(set, {
    tone: 'light',
    field: '#fafafa',
    lights: [null, null, null],
    contrast: { 'ink/set': 16.1, 'ink/glass': 15.55 },
    from: 'the grey look: the field from its background, no light, the glass from its panel',
    fallbacks: [
      { what: 'set.lights[0]', used: 'unlit', why: 'the accent is grimoire\'s, not the look\'s own (look.red fell back)' },
      { what: 'set.lights[1]', used: 'unlit', why: none },
      { what: 'set.lights[2]', used: 'unlit', why: none },
    ],
  })
  // the field alone: its background, faded down from a touch of its panel
  const page = firstPage({ ...lookOf('grey').look, name: 'grey', set })
  assert.ok(page.includes('\n.set{position:absolute;inset:0;background:\nlinear-gradient(180deg,color-mix(in srgb,var(--panel) 40%,var(--bg)),var(--bg))}\n.cam{'))
  // a grey accent casts no light either, and the first two tones of its own light the rest: here its amber alone
  const fell = ['slate', 'green', 'violet'].map((k) => ({ what: `look.${k}`, used: G[k], why: 'no colour of the palette lies near its hue' }))
  assert.deepEqual(reel.setOf({ ...G, name: 'mono', red: '#737373' }, fell), {
    tone: 'light',
    field: G.bg,
    lights: [null, lit('amber', G.amber, 20), null],
    contrast: { 'ink/set': 12.16, 'ink/glass': 15.28 },
    from: 'the mono look: the field from its background, the light from its amber, the glass from its panel',
    fallbacks: [
      { what: 'set.lights[0]', used: 'unlit', why: 'the accent, #737373, is a grey (chroma 0, under 20)' },
      { what: 'set.lights[2]', used: 'unlit', why: 'of its slate, green, violet and amber, only its amber is the look\'s own colour: the others fell back or are grey' },
    ],
  })
})

test('the set keeps the ink at the 4.5:1 floor: its lights dim a quarter at a time, and an ink no set can carry is named', () => {
  // a grey ink, 5.1:1 on grimoire's field: at full strength the slate's light takes it to 4.03:1, at half it holds
  assert.deepEqual(reel.setOf({ ...G, name: 'grey-ink', ink: '#666666' }), {
    tone: 'light',
    field: G.bg,
    lights: [lit('red', G.red, 8), lit('slate', G.slate, 10), lit('green', G.green, 9)],
    contrast: { 'ink/set': 4.64, 'ink/glass': 5.37 },
    from: `the grey-ink look: the field from its background, ${FULLY_LIT}, the glass from its panel`,
    fallbacks: [{ what: 'set.lights', used: 'at 50% of their strength', why: 'at full strength the ink reads at 4.03:1 on the set where it is most lit, under the 4.5:1 floor' }],
  })
  // an ink that fails on the field itself: every light goes, and what still fails is named, never left silent
  assert.deepEqual(reel.setOf({ ...G, name: 'pale-ink', ink: '#999999' }), {
    tone: 'light',
    field: G.bg,
    lights: [null, null, null],
    contrast: { 'ink/set': 2.53, 'ink/glass': 2.73 },
    from: 'the pale-ink look: the field from its background, no light, the glass from its panel',
    fallbacks: [
      { what: 'set.lights', used: 'unlit', why: 'at full strength the ink reads at 2:1 on the set where it is most lit, under the 4.5:1 floor' },
      { what: 'contrast.ink/set', used: '#999999 on the set, unlit', why: 'it reads at 2.53:1, under the 4.5:1 floor' },
      { what: 'contrast.ink/glass', used: '#999999 on the glass, unlit', why: 'it reads at 2.73:1, under the 4.5:1 floor' },
    ],
  })
})

test('a look file is read as it is: its set goes to the page and the report, its unlit places to the fallbacks, and a bare file still renders', () => {
  const grey = lookOf('grey')
  const file = path.join(grey.root, 'look.json')
  writeFileSync(file, JSON.stringify(grey))
  const worn = reel.readLook(file)
  const set = setOfLook(grey)
  assert.deepEqual(worn.set, set)
  assert.deepEqual(worn.look.set, set, 'the look the pages wear carries it')
  // the look file's own fallbacks, then the set's
  assert.deepEqual(worn.fallbacks, [...grey.fallbacks, ...set.fallbacks])
  // the report names the set and its source; its fallbacks are the report's own list
  const { fallbacks, ...named } = set
  assert.equal(fallbacks.length, 3)
  assert.deepEqual(reel.lookReport(worn).set, named)
  // a render in no look file wears grimoire's set, named the same way
  const { fallbacks: none, ...own } = reel.setOf(G)
  assert.deepEqual(none, [])
  assert.deepEqual(reel.lookReport(null), { lookFile: null, faces: [], contrast: null, set: own })

  // a bare look file, with its tokens and root alone (no fallbacks, no contrasts, no faces): every token is its own
  const dark = lookOf('dark')
  const bare = path.join(dark.root, 'bare.json')
  writeFileSync(bare, JSON.stringify({ schema: 1, name: 'bare', root: dark.root, look: dark.look }))
  const plain = reel.readLook(bare)
  assert.deepEqual(plain.set, reel.setOf({ ...dark.look, name: 'bare' }))
  assert.deepEqual(plain.fallbacks, [])
  assert.ok(firstPage(plain.look).includes(DARK_GLASS), 'its page is drawn as a dark set')
})

test('reel look writes the look file and names its fallbacks; a call or a file it cannot read is refused', async () => {
  const dir = temp('cli')
  const capture = path.join(dir, 'captures', 'shop', 'site', 'data')
  mkdirSync(capture, { recursive: true })
  cpSync(catalogFile('grey'), path.join(capture, 'catalog.json'))
  const root = writeFonts(catalogOf('grey'), path.join(dir, 'repo'))
  const out = path.join(dir, 'look.json')
  const env = renderEnv()
  const r = await runCli(['look', '--catalog', path.join(capture, 'catalog.json'), '--root', root, '--out', out], env)
  assert.equal(r.code, 0, r.stderr)
  assert.match(r.stdout, new RegExp(`reel: wrote ${out.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: the look of shop, 1 face file, ink on background 16.67:1, 5 fallbacks`))
  assert.equal(r.stderr.split('\n').filter((l) => l.startsWith('reel: fallback: look.')).length, 5)
  const file = JSON.parse(readFileSync(out, 'utf8'))
  assert.equal(file.name, 'shop', 'the capture folder names the app')
  assert.deepEqual(file, reel.lookOfCatalog(catalogOf('grey'), { catalog: path.join(capture, 'catalog.json'), root, name: 'shop' }))

  const none = await runCli(['look', '--root', root], env)
  assert.equal(none.code, 2)
  assert.match(none.stderr, /--catalog is required\nusage: reel look --catalog <catalog.json>/)
  const notOne = await runCli(['look', '--catalog', path.join(FIXTURES, 'every-kind.json')], env)
  assert.equal(notOne.code, 2)
  assert.match(notOne.stderr, /every-kind\.json is refused: tokens: is missing/)
})

test('a render refuses a look file that is not one, before it waits on the machine or starts Chrome', async () => {
  const dir = temp('refuse')
  const story = path.join(dir, 'reel.json')
  writeFileSync(story, JSON.stringify({ title: 'T', chapters: [{ id: 'a', title: 'A', scenes: [{ kind: 'title', tab: 'T', heading: 'H' }] }] }))
  const bad = path.join(dir, 'look.json')
  const look = reel.lookOfCatalog(catalogOf('no-face'), { catalog: 'c', root: dir, name: 'x' })
  writeFileSync(bad, JSON.stringify({ ...look, look: { ...look.look, bg: 'red;}body{' } }))
  // a lock that is held: a render that got past the look would wait on it
  const lock = path.join(dir, 'held.lock')
  writeFileSync(lock, '')
  const r = await runCli(['render', story, path.join(dir, 'out.mp4'), '--look', bad], renderEnv({ REEL_WAIT_LOCKS: lock, REEL_WAIT_TIMEOUT: '0.01' }))
  assert.equal(r.code, 2)
  assert.match(r.stderr, /look\.json is refused: look\.bg: must be a colour, #rrggbb/)
  assert.doesNotMatch(r.stderr, /waiting/)
})

test('a look\'s faces are embedded in the page as data: URLs, each checked again: one gone, one moved outside, a path never trusted', () => {
  const look = lookOf('dark')
  const outside = temp('outside')
  writeFileSync(path.join(outside, 'Other.otf'), Buffer.concat([Buffer.from('OTTO', 'latin1'), Buffer.alloc(60, 1)]))
  const file = path.join(look.root, 'look.json')
  const faces = look.faces.map((f) => ({ ...f }))
  faces[0].path = path.join(outside, 'Other.otf') // the path in the file is not read: the root and the file are
  faces[3].file = path.relative(look.root, path.join(outside, 'Other.otf'))
  writeFileSync(file, JSON.stringify({ ...look, faces }))
  rmSync(path.join(look.root, 'assets/fonts/Inter-Medium.ttf'))
  const worn = reel.readLook(file)
  // a face that went missing since `reel look`, or that now lies outside the repository, is dropped and named
  assert.deepEqual(worn.faces.map((f) => [f.file, f.status]), [
    ['assets/fonts/Inter-Regular.ttf', 'unused'],
    ['assets/fonts/Inter-Medium.ttf', 'unread'],
    ['assets/fonts/Inter-SemiBold.ttf', 'unused'],
    [faces[3].file, 'unread'],
  ])
  assert.deepEqual(faceFallbacks(worn), [
    { what: 'look.sans', used: 'the system font stack', why: `assets/fonts/Inter-Medium.ttf is not in the repository (no ${path.join(look.root, 'assets/fonts/Inter-Medium.ttf')})` },
    { what: 'look.serif', used: 'the system font stack', why: `${faces[3].file} lies outside the repository (${look.root})` },
  ])
  const storyboard = JSON.parse(readFileSync(path.join(FIXTURES, 'every-kind.json'), 'utf8'))
  const scenes = reel.planScenes(storyboard, FIXTURES)
  reel.layout(scenes, 10)
  const html = reel.chapterHtml(storyboard, scenes.filter((t) => t.chapter === 0), worn.look)
  assert.match(html, /@font-face\{font-family:"reel-sans";src:url\(data:font\/ttf;base64,AAEAAA[A-Za-z0-9+/=]*\) format\("truetype"\);font-weight:1 450;font-style:normal;font-display:block\}/)
  assert.equal((html.match(/@font-face/g) ?? []).length, 2)
  assert.doesNotMatch(html, /font-family:"reel-serif"|T1RUTw/, 'neither the face outside nor the file its path named is embedded')
  assert.match(html, /--bg:#0b1120;.*--red:#6366f1;.*--sans:"reel-sans", ui-sans-serif/)
  assert.doesNotMatch(html, /https?:/i)
})
