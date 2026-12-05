// grimoire · tests for the Tokens panel of the built site's design system canvas, opened in jsdom.
//   Run:  node tools/sigma/tests/tokens-view.test.mjs
// Needs Sigma's dependencies (npm ci --prefix tools/sigma); skips without them.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { catalogOf, click, FIXTURE_APP, FIXTURE_MANIFEST, NEEDS_DEPS, openSite, texts } from './support.mjs'

const PILL = 'components/atoms/pill/pill.tsx#Pill'

const used = (ios) => ({ count: { ios }, components: [PILL], stories: ['atoms-pill--time'] })
const unused = { count: {}, components: [], stories: [] }

const TOKENS = {
  fonts: [
    { file: 'assets/fonts/Montserrat/Montserrat-Medium.ttf', family: 'Montserrat', weight: 500, italic: false, registeredAs: [], use: used(4) },
    { file: 'assets/fonts/Montserrat/Montserrat-Thin.ttf', family: 'Montserrat', weight: 100, italic: false, registeredAs: [], use: unused },
  ],
  textStyles: [
    {
      id: 'Montserrat|10.5|500|14|',
      style: { fontFamily: 'Montserrat', fontSize: 10.5, fontWeight: '500', lineHeight: 14, letterSpacing: null },
      names: [{ name: 'body-1', source: 'text-style', file: 'components/atoms/text/text.tsx' }],
      face: 'assets/fonts/Montserrat/Montserrat-Medium.ttf',
      sample: 'Hello',
      use: used(3),
    },
    { id: '|16|400||', style: { fontFamily: null, fontSize: 16, fontWeight: '400', lineHeight: null, letterSpacing: null }, names: [], face: null, sample: 'Search', use: used(1) },
  ],
  colors: [
    {
      id: '#111111ff', spellings: ['#111', '#111111'], names: [{ name: 'Colors.dark.background', source: 'constant', file: 'constants/theme.ts' }],
      roles: ['background'], use: used(5), files: ['constants/theme.ts'], near: ['#121212ff'],
    },
    { id: '#121212ff', spellings: ['#121212'], names: [], roles: ['background'], use: used(2), files: ['components/atoms/pill/pill.tsx'], near: ['#111111ff'] },
    { id: '#ff00ffff', spellings: ['#ff00ff'], names: [], roles: [], use: unused, files: ['components/atoms/pill/pill.tsx'], near: [] },
  ],
  paints: [
    {
      id: 'warmnoise',
      role: 'fill',
      box: { width: 80, height: 30 },
      layers: [
        { kind: 'color', color: '#ffffffff', opacity: 1 },
        {
          kind: 'gradient',
          gradient: {
            kind: 'linear', paint: 'fill', units: 'objectBoundingBox', x1: '0.15', y1: '0', x2: '1', y2: '1', transform: null,
            stops: [
              { offset: 0, color: '#FFC5ED', opacity: 1 },
              { offset: 1, color: '#FBFF31', opacity: 1 },
            ],
          },
          box: { width: 80, height: 30 },
          opacity: 1,
        },
        { kind: 'texture', file: 'noise.png', resizeMode: 'repeat', width: 100, height: 100, opacity: 0.25 },
      ],
      names: [{ name: 'RAINBOW_RADIAL_GRADIENT.stops', source: 'ramp', file: 'constants/rainbow-gradient.ts' }],
      use: used(2),
    },
  ],
  radii: [{ value: 9999, onScale: true, use: used(2) }],
  spacing: [{ value: 12, onScale: false, use: used(2) }],
  borderWidths: [],
  divergences: [{ componentId: PILL, colors: ['#121212ff'], textStyles: ['|16|400||'], paints: [], radii: [], spacing: [12] }],
}

let built = null
const catalog = () => (built ??= { ...catalogOf({ root: FIXTURE_APP, manifest: FIXTURE_MANIFEST, treeOf: () => null }), tokens: TOKENS })

const open = (hash) => openSite(catalog(), FIXTURE_MANIFEST, hash)

const group = (doc, title) => {
  const found = [...doc.querySelectorAll('.tk-group')].find((node) => node.querySelector('h3')?.firstChild?.textContent === title)
  if (!found) throw new Error(`no group ${title}`)
  return found
}

describe('design system canvas: the Tokens panel', { skip: NEEDS_DEPS }, () => {
  test('comes first, above the atoms, with a jump button, and groups every token by kind', () => {
    const doc = open('#/design-system')
    assert.equal(doc.querySelector('.ds-level')?.id, 'ds-level-tokens')
    assert.deepEqual(texts(doc.querySelectorAll('[aria-label=Sections] button')).slice(0, 2), ['Tokens', 'Atoms'])
    assert.deepEqual(
      [...doc.querySelectorAll('.tk-group > h3')].map((h) => h.firstChild?.textContent),
      ['Fonts', 'Text styles', 'Colours with a name', 'Colours with no name', 'Paints', 'Radii', 'Spacing', 'Border widths', 'Colours only in the code', 'Off-token, per component'],
    )
  })

  test("draws each font's sample in that font file, dims the fonts no capture draws, and draws text styles in their own font and size", () => {
    const doc = open('#/design-system')
    const fonts = [...group(doc, 'Fonts').querySelectorAll('.tk-card')]
    assert.deepEqual(
      fonts.map((card) => [card.querySelector('.tk-specimen')?.getAttribute('style'), card.classList.contains('tk-unused')]),
      [
        ["font-family:'canvas-Montserrat-Medium'", false],
        ["font-family:'canvas-Montserrat-Thin'", true],
      ],
    )
    // The specimen line is the project's sample text (the build config's site.sampleText).
    assert.deepEqual(texts(group(doc, 'Fonts').querySelectorAll('.tk-specimen-line')), ['Acme 0123456789', 'Acme 0123456789'])
    assert.equal(
      doc.head.querySelector('style')?.textContent,
      "@font-face{font-family:'canvas-Montserrat-Medium';src:url('fonts/Montserrat-Medium.ttf');font-display:block}\n" +
        "@font-face{font-family:'canvas-Montserrat-Thin';src:url('fonts/Montserrat-Thin.ttf');font-display:block}",
    )
    const styles = [...group(doc, 'Text styles').querySelectorAll('.tk-card')]
    assert.deepEqual(
      styles.map((card) => [
        texts(card.querySelectorAll('.badge')),
        card.querySelector('.tk-text-sample')?.getAttribute('style'),
        card.querySelector('.tk-text-sample')?.textContent,
        texts(card.querySelectorAll('.tk-meta')),
        card.classList.contains('tk-off'),
      ]),
      [
        [['body-1'], "font-family:'canvas-Montserrat-Medium';font-size:10.5px;line-height:14px;", 'Hello', ['Montserrat · 10.5 / 14 · 500', '3 elements'], false],
        [['off-token', 'system font'], 'font-family:-apple-system,Roboto,system-ui,sans-serif;font-weight:400;font-size:16px;', 'Search', ['system font · 16 · 400', '1 element'], true],
      ],
    )
  })

  test('splits colours into named, unnamed and only in the code, flagging the off-token ones and their near-duplicates', () => {
    const doc = open('#/design-system')
    const cards = (title) =>
      [...group(doc, title).querySelectorAll('.tk-card')].map((card) => [
        card.querySelector('.tk-label')?.textContent,
        texts(card.querySelectorAll('.badge')),
        card.querySelector('.tk-near')?.textContent ?? null,
        card.classList.contains('tk-off'),
      ])
    assert.deepEqual(
      [cards('Colours with a name'), cards('Colours with no name'), cards('Colours only in the code')],
      [[['#111111', ['Colors.dark.background'], '≈ 1 near-duplicate', false]], [['#121212', ['off-token'], '≈ 1 near-duplicate', true]], [['#ff00ff', [], null, true]]],
    )
  })

  test('draws a paint as one swatch, its colour, gradient and tiled noise stacked bottom first, and lists the layers top first', () => {
    const doc = open('#/design-system')
    const card = group(doc, 'Paints').querySelector('.tk-card')
    const swatch = card.querySelector('svg.tk-paint')
    assert.deepEqual([swatch.getAttribute('viewBox'), swatch.getAttribute('width'), swatch.getAttribute('height')], ['0 0 80 30', '220', '83'])
    // Bottom first: the white, the gradient (in an svg sized to its own element), the noise.
    assert.deepEqual(
      [...swatch.children].map((child) => [child.tagName, child.getAttribute('fill'), child.getAttribute('opacity')]),
      [
        ['defs', null, null],
        ['rect', '#ffffff', '1'],
        ['svg', null, '1'],
        ['rect', 'url(#tk-p1)', '0.25'],
      ],
    )
    const gradient = swatch.querySelector('linearGradient')
    assert.deepEqual(
      [
        gradient.getAttribute('id'),
        gradient.getAttribute('gradientUnits'),
        [gradient.getAttribute('x1'), gradient.getAttribute('y1'), gradient.getAttribute('x2'), gradient.getAttribute('y2')],
        [...gradient.querySelectorAll('stop')].map((stop) => [stop.getAttribute('offset'), stop.getAttribute('stop-color')]),
      ],
      [
        'tk-g0',
        'objectBoundingBox',
        ['0.15', '0', '1', '1'],
        [
          ['0', '#FFC5ED'],
          ['1', '#FBFF31'],
        ],
      ],
    )
    assert.equal(swatch.querySelector('pattern image')?.getAttribute('href'), 'textures/noise.png')
    assert.deepEqual(
      [texts(card.querySelectorAll('.badge')), texts(card.querySelectorAll('.tk-layers li'))],
      [['RAINBOW_RADIAL_GRADIENT.stops'], ['noise.png tiled at 25%', 'linear gradient, 2 stops', '#ffffff']],
    )
  })

  test("gives a paint's size in its side panel to two decimals at most", () => {
    const fractional = { ...catalog(), tokens: { ...TOKENS, paints: [{ ...TOKENS.paints[0], box: { width: 184, height: 74.66666412353516 } }] } }
    const doc = openSite(fractional, FIXTURE_MANIFEST, `#/design-system?focus=${encodeURIComponent('token:paint:warmnoise')}&panel=1`)
    const drawnAt = [...doc.querySelectorAll('.ds-panel .ds-section')].find((node) => node.querySelector('h2')?.textContent === 'Drawn at')
    assert.equal(drawnAt?.querySelector('p')?.textContent, '184 × 74.67 pt (first seen)')
  })

  test('lists, per component, the off-token values it draws, a click on one opening its token', () => {
    const doc = open('#/design-system')
    const row = group(doc, 'Off-token, per component').querySelector('.tk-div-row')
    assert.deepEqual([row.querySelector('.tk-div-name')?.textContent, texts(row.querySelectorAll('.chip'))], ['Pill', ['#121212', 'system font · 16 · 400', 'spacing 12']])
    click(doc, row.querySelectorAll('.chip')[0])
    const panel = doc.querySelector('.ds-panel')
    assert.deepEqual([panel.hidden, panel.querySelector('h1, h2')?.textContent], [false, '#121212'])
  })

  test("opens a colour's side panel with its names, spellings, near-duplicates, the components drawing it and the files writing it", () => {
    const doc = open(`#/design-system?focus=${encodeURIComponent('token:color:#111111ff')}&panel=1`)
    const panel = doc.querySelector('.ds-panel')
    const sectionText = (title) => [...panel.querySelectorAll('.ds-section')].find((node) => node.querySelector('h2')?.textContent === title)?.textContent?.slice(title.length)
    assert.deepEqual(
      [panel.hidden, sectionText('Names'), sectionText('Written as'), sectionText('Near-duplicates'), sectionText('Source files writing it (1)'), sectionText('Where it is drawn')],
      [false, 'Colors.dark.background constant · constants/theme.ts', '#111#111111', '#121212', 'constants/theme.ts', 'Elements drawing it — iOS: 5.Components (1)Pill atomsStories (1)atoms-pill--time'],
    )
  })

  test("says at what rem a radius is on Tailwind's scale, as the build config gives it", () => {
    const doc = open(`#/design-system?focus=${encodeURIComponent('token:radius:9999')}&panel=1`)
    const scale = [...doc.querySelectorAll('.ds-panel .ds-section')].find((node) => node.querySelector('h2')?.textContent === 'Scale')
    assert.equal(scale?.querySelector('p')?.textContent, "On Tailwind's scale at a 14 pt rem.")
  })
})
