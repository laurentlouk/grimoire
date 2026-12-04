// grimoire · tests for the token inventory: every colour, text style, font, paint and scale step the
// captures draw, named after the token the code declares for it, and what each component draws off-token.
//   Run:  node tools/sigma/tests/token-inventory.test.mjs   (needs npm ci --prefix tools/sigma: React Native's colour parser)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { HAS_DEPS, NEEDS_DEPS, sigma, toolchain } from './support.mjs'

const BOX = { x: 0, y: 0, width: 100, height: 40 }

const node = (type, fields = {}, children = []) => ({ type, testID: null, className: null, style: {}, text: null, owners: [], box: BOX, children, ...fields })

const tree = (storyId, platform, root) => ({ storyId, platform, tree: { storyId, platform, window: { width: 402, height: 874, scale: 3, fontScale: 1 }, root } })

const NO_DECLARED = { textStyles: [], fonts: [], tailwindColors: [], constantColors: [], ramps: [] }

const input = (overrides) => ({
  trees: [],
  declared: NO_DECLARED,
  componentOf: (owners) => (owners.length ? `components/${owners[owners.length - 1]}.tsx#X` : null),
  palette: {},
  staticColors: [],
  textureSize: () => ({ width: 100, height: 100 }),
  scales: { spacing: [0, 3.5, 7, 14], radius: [0, 3.5, 7, 9999], borderWidth: [0, 1, 2] },
  normalizeColor: HAS_DEPS ? toolchain().normalizeColor : null,
  ...overrides,
})

/** A paint's id, as the inventory defines it: its role and layers (boxes left out), hashed. */
const paintId = (role, layers) =>
  createHash('sha1')
    .update(JSON.stringify([role, layers.map((layer) => ({ ...layer, box: undefined }))]))
    .digest('hex')
    .slice(0, 12)

test('colorId is the colour as #rrggbbaa, as the app parses it, and null for no colour or a fully transparent one', { skip: NEEDS_DEPS }, () => {
  const { normalizeColor } = toolchain()
  assert.deepEqual(
    ['#222', ' rgba(34, 34, 34, 0.5) ', 'tomato', 'transparent', 'nope', 12].map((value) => sigma.colorId(value, normalizeColor)),
    ['#222222ff', '#22222280', '#ff6347ff', null, null, null],
  )
})

test('colours: joins every spelling of one colour, with its roles, names, counts per platform, components and stories, and leaves out what is fully transparent', { skip: NEEDS_DEPS }, () => {
  const inventory = sigma.buildTokenInventory(
    input({
      trees: [
        tree(
          'a--one',
          'ios',
          node('View', { style: { backgroundColor: '#222', borderColor: 'rgba(34, 34, 34, 1)' }, owners: ['Card'] }, [
            node('Text', { style: { color: '#FFFFFF' }, text: 'Hi', owners: ['Card'] }),
            node('View', { style: { backgroundColor: 'transparent' } }),
          ]),
        ),
        tree('a--one', 'android', node('View', { style: { backgroundColor: '#222222' }, owners: ['Card'] })),
      ],
      declared: { ...NO_DECLARED, constantColors: [{ name: 'SURFACE', value: '#222222', file: 'constants/x.ts' }] },
      palette: { white: '#ffffff' },
      staticColors: [{ file: 'components/Card.tsx', colors: ['#222', '#ff00ff'] }],
    }),
  )

  assert.deepEqual(inventory.colors, [
    {
      id: '#222222ff',
      spellings: ['#222', '#222222', 'rgba(34, 34, 34, 1)'],
      names: [{ name: 'SURFACE', source: 'constant', file: 'constants/x.ts' }],
      roles: ['background', 'border'],
      use: { count: { ios: 2, android: 1 }, components: ['components/Card.tsx#X'], stories: ['a--one'] },
      files: ['components/Card.tsx'],
      near: [],
    },
    {
      id: '#ffffffff',
      spellings: ['#FFFFFF'],
      names: [{ name: 'white', source: 'tailwind-palette', file: null }],
      roles: ['text'],
      use: { count: { ios: 1 }, components: ['components/Card.tsx#X'], stories: ['a--one'] },
      files: [],
      near: [],
    },
    {
      id: '#ff00ffff',
      spellings: ['#ff00ff'],
      names: [],
      roles: [],
      use: { count: {}, components: [], stories: [] },
      files: ['components/Card.tsx'],
      near: [],
    },
  ])
})

test('colours: flags colours too close to tell apart as near-duplicates of each other', { skip: NEEDS_DEPS }, () => {
  const inventory = sigma.buildTokenInventory(
    input({
      trees: [
        tree(
          'a--one',
          'ios',
          node('View', { style: { backgroundColor: '#111111' } }, [node('View', { style: { backgroundColor: '#121212' } }), node('View', { style: { backgroundColor: '#ff0000' } })]),
        ),
      ],
    }),
  )
  assert.deepEqual(
    inventory.colors.map((color) => [color.id, color.near]),
    [
      ['#111111ff', ['#121212ff']],
      ['#121212ff', ['#111111ff']],
      ['#ff0000ff', []],
    ],
  )
})

const TYPE_DECLARED = {
  ...NO_DECLARED,
  textStyles: [
    {
      name: 'body-1',
      file: 'components/atoms/text/text.tsx',
      style: { fontFamily: 'Montserrat', fontSize: 10.5, fontWeight: '500', lineHeight: 14, letterSpacing: null },
    },
  ],
  fonts: [
    { file: 'assets/fonts/Montserrat-Medium.ttf', family: 'Montserrat', weight: 500, italic: false, registeredAs: [] },
    { file: 'assets/fonts/Montserrat-Black.ttf', family: 'Montserrat', weight: 900, italic: false, registeredAs: ['MontSerratBlack'] },
  ],
}

test("typography: names each text style the captures draw after the Text variant it matches, with the font file that renders it, nested text inheriting its paragraph's style", { skip: NEEDS_DEPS }, () => {
  const inventory = sigma.buildTokenInventory(
    input({
      declared: TYPE_DECLARED,
      trees: [
        tree(
          'a--one',
          'ios',
          node('View', {}, [
            node('RCTText', { style: { fontFamily: 'Montserrat', fontSize: 10.5, fontWeight: '500', lineHeight: 14 }, text: 'Hello bold', owners: ['Label'] }, [
              node('RCTVirtualText', { style: { fontWeight: 900 }, text: 'bold', owners: ['Label'] }),
            ]),
            node('RCTText', { style: { fontFamily: 'MontSerratBlack', fontSize: 30 }, text: 'XP', owners: ['Badge'] }),
            node('RCTText', { style: { fontSize: 12 }, text: 'plain', owners: ['Badge'] }),
            node('RCTText', { style: { fontFamily: 'Inter', fontSize: 12 }, text: 'other', owners: ['Badge'] }),
          ]),
        ),
      ],
    }),
  )

  const label = { count: { ios: 1 }, components: ['components/Label.tsx#X'], stories: ['a--one'] }
  const badge = { count: { ios: 1 }, components: ['components/Badge.tsx#X'], stories: ['a--one'] }
  assert.deepEqual(inventory.textStyles, [
    {
      id: 'Montserrat|10.5|500|14|',
      style: { fontFamily: 'Montserrat', fontSize: 10.5, fontWeight: '500', lineHeight: 14, letterSpacing: null },
      names: [{ name: 'body-1', source: 'text-style', file: 'components/atoms/text/text.tsx' }],
      face: 'assets/fonts/Montserrat-Medium.ttf',
      sample: 'Hello bold',
      use: label,
    },
    {
      id: 'Montserrat|10.5|900|14|',
      style: { fontFamily: 'Montserrat', fontSize: 10.5, fontWeight: '900', lineHeight: 14, letterSpacing: null },
      names: [],
      face: 'assets/fonts/Montserrat-Black.ttf',
      sample: 'bold',
      use: label,
    },
    {
      id: 'MontSerratBlack|30|400||',
      style: { fontFamily: 'MontSerratBlack', fontSize: 30, fontWeight: '400', lineHeight: null, letterSpacing: null },
      names: [],
      face: 'assets/fonts/Montserrat-Black.ttf',
      sample: 'XP',
      use: badge,
    },
    {
      id: '|12|400||',
      style: { fontFamily: null, fontSize: 12, fontWeight: '400', lineHeight: null, letterSpacing: null },
      names: [],
      face: null,
      sample: 'plain',
      use: badge,
    },
    {
      id: 'Inter|12|400||',
      style: { fontFamily: 'Inter', fontSize: 12, fontWeight: '400', lineHeight: null, letterSpacing: null },
      names: [],
      face: null,
      sample: 'other',
      use: badge,
    },
  ])
  assert.deepEqual(
    inventory.fonts.map((font) => [font.file, font.use.count]),
    [
      ['assets/fonts/Montserrat-Medium.ttf', { ios: 1 }],
      ['assets/fonts/Montserrat-Black.ttf', { ios: 2 }],
    ],
  )
})

const WARM = {
  kind: 'linear',
  paint: 'fill',
  units: 'objectBoundingBox',
  x1: '0.15',
  y1: '0',
  x2: '1',
  y2: '1',
  transform: null,
  stops: [
    { offset: 0, color: '#FFC5ED', opacity: 1 },
    { offset: 1, color: '#FBFF31', opacity: 1 },
  ],
}
const EDGE = { ...WARM, paint: 'stroke' }

test("paints: stacks an element's colour, the gradients over it and the texture on top into one paint, named after the ramp it repeats", { skip: NEEDS_DEPS }, () => {
  const pillBox = { x: 0, y: 0, width: 80, height: 30 }
  const inventory = sigma.buildTokenInventory(
    input({
      declared: { ...NO_DECLARED, ramps: [{ name: 'WARM', file: 'constants/r.ts', stops: ['#ffc5ed', '#FBFF31'] }] },
      trees: [
        tree(
          'pill--xp',
          'ios',
          node('View', { owners: ['Pill'], box: pillBox }, [
            node('ViewManagerAdapter_ExpoLinearGradient', { owners: ['Pill'], gradients: [WARM], style: { backgroundColor: '#ffffff' }, box: pillBox }, [
              node('RCTImageView', { owners: ['Pill'], asset: { file: 'noise.png', resizeMode: 'repeat' }, style: { opacity: 0.25 }, box: pillBox }),
              node('RCTText', { owners: ['Pill'], text: 'XP', style: { fontSize: 10 }, box: { x: 30, y: 8, width: 20, height: 14 } }),
            ]),
          ]),
        ),
        tree('input--focus', 'android', node('RNSVGSvgViewAndroid', { owners: ['Border'], gradients: [EDGE] })),
      ],
    }),
  )

  const fillLayers = [
    { kind: 'color', color: '#ffffffff', opacity: 1 },
    { kind: 'gradient', gradient: WARM, box: { width: 80, height: 30 }, opacity: 1 },
    { kind: 'texture', file: 'noise.png', resizeMode: 'repeat', width: 100, height: 100, opacity: 0.25 },
  ]
  const strokeLayers = [{ kind: 'gradient', gradient: EDGE, box: { width: 100, height: 40 }, opacity: 1 }]
  assert.deepEqual(inventory.paints, [
    {
      id: paintId('fill', fillLayers),
      role: 'fill',
      box: { width: 80, height: 30 },
      layers: fillLayers,
      names: [{ name: 'WARM', source: 'ramp', file: 'constants/r.ts' }],
      use: { count: { ios: 1 }, components: ['components/Pill.tsx#X'], stories: ['pill--xp'] },
    },
    {
      id: paintId('stroke', strokeLayers),
      role: 'stroke',
      box: { width: 100, height: 40 },
      layers: strokeLayers,
      names: [{ name: 'WARM', source: 'ramp', file: 'constants/r.ts' }],
      use: { count: { android: 1 }, components: ['components/Border.tsx#X'], stories: ['input--focus'] },
    },
  ])
  // The pill's gradient is a layer of its paint, not a second paint; the gradient's stops are colours
  // of the inventory, drawn twice here (the fill and the outline), so they come before the white drawn once.
  assert.deepEqual(
    inventory.colors.map((c) => [c.id, c.roles, c.use.count]),
    [
      ['#ffc5edff', ['gradient'], { ios: 1, android: 1 }],
      ['#fbff31ff', ['gradient'], { ios: 1, android: 1 }],
      ['#ffffffff', ['background'], { ios: 1 }],
    ],
  )
})

test('paints: takes as a paint layer only an image the app tiles somewhere, on both platforms, leaving photos out', { skip: NEEDS_DEPS }, () => {
  const box = { x: 0, y: 0, width: 50, height: 50 }
  const inventory = sigma.buildTokenInventory(
    input({
      trees: [
        tree('loader--busy', 'ios', node('RCTImageView', { owners: ['Loader'], asset: { file: 'noise.png', resizeMode: 'repeat' }, box })),
        tree(
          'stepper--one',
          'android',
          node('View', { owners: ['Stepper'], box }, [node('RCTImageView', { owners: ['Stepper'], asset: { file: 'noise.png', resizeMode: 'stretch' }, style: { opacity: 0.5 }, box })]),
        ),
        tree(
          'avatar--photo',
          'ios',
          node('View', { owners: ['Avatar'], style: { backgroundColor: '#222222' }, box }, [
            node('RCTImageView', { owners: ['Avatar'], asset: { file: 'photo-1.png', resizeMode: 'cover' }, box }),
          ]),
        ),
      ],
    }),
  )
  assert.deepEqual(
    inventory.paints.map((p) => [p.layers, p.use.count, p.use.components]),
    [
      [[{ kind: 'texture', file: 'noise.png', resizeMode: 'repeat', width: 100, height: 100, opacity: 1 }], { ios: 1 }, ['components/Loader.tsx#X']],
      [[{ kind: 'texture', file: 'noise.png', resizeMode: 'stretch', width: 100, height: 100, opacity: 0.5 }], { android: 1 }, ['components/Stepper.tsx#X']],
    ],
  )
})

test('scales and divergences: lists every radius, spacing and border width drawn, whether it sits on the Tailwind scale, and per component what it draws off-token', { skip: NEEDS_DEPS }, () => {
  const inventory = sigma.buildTokenInventory(
    input({
      palette: { black: '#000000' },
      trees: [
        tree(
          'chip--a',
          'ios',
          node('View', { owners: ['Chip'], style: { borderRadius: 7, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, backgroundColor: '#000' } }, [
            node('RCTText', { owners: ['Chip'], text: 'A', style: { fontSize: 13, color: '#123456' } }),
          ]),
        ),
      ],
    }),
  )
  const chip = { count: { ios: 1 }, components: ['components/Chip.tsx#X'], stories: ['chip--a'] }
  assert.deepEqual(
    [inventory.radii, inventory.spacing, inventory.borderWidths],
    [
      [{ value: 7, onScale: true, use: chip }],
      [
        { value: 7, onScale: true, use: chip },
        { value: 12, onScale: false, use: chip },
      ],
      [{ value: 1, onScale: true, use: chip }],
    ],
  )
  assert.deepEqual(inventory.divergences, [
    { componentId: 'components/Chip.tsx#X', colors: ['#123456ff'], textStyles: ['|13|400||'], paints: [], radii: [], spacing: [12] },
  ])
})

test('ownerResolver ties an element to the innermost catalog component in its owner chain, through memo and forwardRef names', () => {
  const componentOf = sigma.ownerResolver([
    { id: 'components/atoms/text/text.tsx#Text', name: 'Text', exportName: 'Text' },
    { id: 'components/molecules/button/button.tsx#Button', name: 'Button', exportName: 'Button' },
    { id: 'components/atoms/pill/index.ts#default', name: 'Pill', exportName: 'default' },
  ])
  assert.deepEqual(
    [componentOf(['Screen', 'ForwardRef(Button)', 'Text']), componentOf(['Button', 'Pressable', 'View']), componentOf(['Memo(Pill)']), componentOf(['Screen', 'View'])],
    ['components/atoms/text/text.tsx#Text', 'components/molecules/button/button.tsx#Button', 'components/atoms/pill/index.ts#default', null],
  )
})
