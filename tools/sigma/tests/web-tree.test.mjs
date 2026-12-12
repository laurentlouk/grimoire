// grimoire · tests for the web tree: what the collector read in the page, mapped to the tree contract
// the board reads (the React Native collector's), and the CSS colours and gradients it holds.
//   Run:  node tools/sigma/tests/web-tree.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const { parseCssColor, parseCssGradients, webTreeNode } = sigma

const hex = (value) => (value === null ? null : `#${(value >>> 0).toString(16).padStart(8, '0')}`)

test('parseCssColor reads what a browser computes: rgb and rgba, hex, oklch, oklab, color(srgb), transparent', () => {
  assert.deepEqual(
    [
      'rgb(93, 230, 196)',
      'rgba(0, 0, 0, 0.5)',
      'rgb(0 0 0 / 25%)',
      '#5de6c4',
      '#fff',
      '#11223380',
      'oklch(63.7% 0.237 25.331)',
      'oklch(0.637 0.237 25.331 / 0.5)',
      'oklab(0.5 0 0)',
      'oklab(1 0 0 / 0.1)',
      'color(srgb 1 0.5 0)',
      'color(srgb 1 0.5 0 / 0.5)',
      'transparent',
      'currentcolor',
      'not a colour',
    ].map((text) => hex(parseCssColor(text))),
    ['#5de6c4ff', '#00000080', '#00000040', '#5de6c4ff', '#ffffffff', '#11223380', '#fb2c36ff', '#fb2c3680', '#636363ff', '#ffffff1a', '#ff8000ff', '#ff800080', '#00000000', null, null],
  )
})

test('parseCssGradients reads every gradient of a background-image, its geometry as svg attributes in the box', () => {
  assert.deepEqual(parseCssGradients('linear-gradient(90deg, rgb(255, 0, 0), rgb(0, 0, 255))'), [
    {
      kind: 'linear',
      paint: 'fill',
      units: 'objectBoundingBox',
      transform: null,
      x1: '0',
      y1: '0.5',
      x2: '1',
      y2: '0.5',
      stops: [
        { offset: 0, color: 'rgb(255, 0, 0)', opacity: 1 },
        { offset: 1, color: 'rgb(0, 0, 255)', opacity: 1 },
      ],
    },
  ])
  assert.deepEqual(
    parseCssGradients('linear-gradient(to right in oklab, oklch(0.7 0.1 200) 0%, rgba(0, 0, 0, 0.5) 25%, rgb(1, 2, 3)), url("http://localhost:4317/noise.png"), radial-gradient(circle at 50% 0%, rgb(255, 255, 255), rgba(0, 0, 0, 0))'),
    [
      {
        kind: 'linear',
        paint: 'fill',
        units: 'objectBoundingBox',
        transform: null,
        x1: '0',
        y1: '0.5',
        x2: '1',
        y2: '0.5',
        stops: [
          { offset: 0, color: 'oklch(0.7 0.1 200)', opacity: 1 },
          { offset: 0.25, color: 'rgba(0, 0, 0, 0.5)', opacity: 1 },
          { offset: 1, color: 'rgb(1, 2, 3)', opacity: 1 },
        ],
      },
      {
        kind: 'radial',
        paint: 'fill',
        units: 'objectBoundingBox',
        transform: null,
        cx: '50%',
        cy: '0%',
        rx: '50%',
        ry: '50%',
        fx: null,
        fy: null,
        stops: [
          { offset: 0, color: 'rgb(255, 255, 255)', opacity: 1 },
          { offset: 1, color: 'rgba(0, 0, 0, 0)', opacity: 1 },
        ],
      },
    ],
  )
  assert.deepEqual(
    parseCssGradients('linear-gradient(rgb(0, 0, 0), rgb(9, 9, 9) 40%, rgb(1, 1, 1), rgb(2, 2, 2))').map((gradient) => [gradient.x1, gradient.y1, gradient.x2, gradient.y2, gradient.stops.map((stop) => stop.offset)]),
    [['0.5', '0', '0.5', '1', [0, 0.4, 0.7, 1]]],
    'no angle is to bottom; a stop without a position sits halfway between its neighbours',
  )
  assert.deepEqual(parseCssGradients('none'), [])
})

/** A raw element as the collector reads it: every whitelisted style at the browser's default. */
const raw = (overrides = {}, css = {}) => ({
  tag: 'div',
  testID: null,
  className: null,
  text: null,
  owners: [],
  box: { x: 0, y: 0, width: 100, height: 40 },
  src: null,
  children: [],
  ...overrides,
  css: {
    display: 'block',
    visibility: 'visible',
    opacity: '1',
    'overflow-x': 'visible',
    'overflow-y': 'visible',
    color: 'rgb(0, 0, 0)',
    'background-color': 'rgba(0, 0, 0, 0)',
    'background-image': 'none',
    'border-top-width': '0px',
    'border-right-width': '0px',
    'border-bottom-width': '0px',
    'border-left-width': '0px',
    'border-top-style': 'none',
    'border-right-style': 'none',
    'border-bottom-style': 'none',
    'border-left-style': 'none',
    'border-top-color': 'rgb(0, 0, 0)',
    'border-right-color': 'rgb(0, 0, 0)',
    'border-bottom-color': 'rgb(0, 0, 0)',
    'border-left-color': 'rgb(0, 0, 0)',
    'border-top-left-radius': '0px',
    'border-top-right-radius': '0px',
    'border-bottom-right-radius': '0px',
    'border-bottom-left-radius': '0px',
    'padding-top': '0px',
    'padding-right': '0px',
    'padding-bottom': '0px',
    'padding-left': '0px',
    'margin-top': '0px',
    'margin-right': '0px',
    'margin-bottom': '0px',
    'margin-left': '0px',
    'row-gap': 'normal',
    'column-gap': 'normal',
    'font-family': 'Inter, "Inter Fallback", sans-serif',
    'font-size': '16px',
    'font-weight': '400',
    'font-style': 'normal',
    'line-height': 'normal',
    'letter-spacing': 'normal',
    'box-shadow': 'none',
    '-webkit-font-smoothing': 'auto',
    ...css,
  },
})

const OPTIONS = { ownComponents: new Set(['Page', 'Button', 'Card']), origin: 'http://localhost:4317' }

test('webTreeNode maps a box to the React Native keys the board reads: equal sides as one, defaults left out', () => {
  const node = webTreeNode(
    raw(
      { className: 'card', testID: 'card', owners: [{ name: 'Router', key: 1 }, { name: 'Page', key: 2 }, { name: 'Card', key: 7 }] },
      {
        'background-color': 'rgb(11, 16, 32)',
        'border-top-width': '1px',
        'border-right-width': '1px',
        'border-bottom-width': '1px',
        'border-left-width': '1px',
        'border-top-style': 'solid',
        'border-right-style': 'solid',
        'border-bottom-style': 'solid',
        'border-left-style': 'solid',
        'border-top-color': 'oklch(0.7 0.1 200)',
        'border-right-color': 'oklch(0.7 0.1 200)',
        'border-bottom-color': 'oklch(0.7 0.1 200)',
        'border-left-color': 'oklch(0.7 0.1 200)',
        'border-top-left-radius': '16px',
        'border-top-right-radius': '16px',
        'border-bottom-right-radius': '16px',
        'border-bottom-left-radius': '16px',
        'padding-top': '8px',
        'padding-right': '16px',
        'padding-bottom': '8px',
        'padding-left': '16px',
        'margin-top': '-4px',
        'row-gap': '12px',
        'column-gap': '12px',
        opacity: '0.8',
        'overflow-x': 'hidden',
        'overflow-y': 'hidden',
        'box-shadow': 'rgba(0, 0, 0, 0.1) 0px 1px 2px 0px',
      },
    ),
    OPTIONS,
  )
  assert.deepEqual(node, {
    type: 'div',
    testID: 'card',
    className: 'card',
    style: {
      backgroundColor: 'rgb(11, 16, 32)',
      borderWidth: 1,
      borderColor: 'oklch(0.7 0.1 200)',
      borderRadius: 16,
      paddingTop: 8,
      paddingRight: 16,
      paddingBottom: 8,
      paddingLeft: 16,
      marginTop: -4,
      gap: 12,
      opacity: 0.8,
      overflow: 'hidden',
      boxShadow: 'rgba(0, 0, 0, 0.1) 0px 1px 2px 0px',
    },
    text: null,
    owners: ['Page', 'Card'],
    ownerKeys: [2, 7],
    box: { x: 0, y: 0, width: 100, height: 40 },
    children: [],
  })
})

test('webTreeNode says what an svg element paints with and a digest of its outline, a group only its outline', () => {
  const path = (fill, d) => raw({ tag: 'path', outline: `d=${d}` }, { fill, stroke: 'none' })
  const icon = (fill, d = 'M18 6 6 18') => webTreeNode(raw({ tag: 'svg', outline: 'viewBox=0 0 24 24', children: [path(fill, d)] }, { fill: 'rgb(0, 0, 0)', stroke: 'none' }), OPTIONS)
  const black = icon('rgb(0, 0, 0)')
  assert.deepEqual([Object.keys(black.svg), black.children[0].svg.fill, Object.keys(black.children[0].svg)], [['shape'], 'rgb(0, 0, 0)', ['fill', 'shape']])
  assert.match(black.children[0].svg.shape, /^[0-9a-f]{16}$/)
  assert.deepEqual(icon('rgb(27, 23, 252)').children[0].svg, { fill: 'rgb(27, 23, 252)', shape: black.children[0].svg.shape }, 'another colour, the same outline')
  assert.notEqual(icon('rgb(0, 0, 0)', 'M0 0h24').children[0].svg.shape, black.children[0].svg.shape, 'another path, another outline')
  assert.equal(icon('url("#r1:gradient") rgb(0, 0, 0)').children[0].svg.fill, 'url', "a gradient's id, drawn anew at each load, is no change")
  assert.equal('svg' in webTreeNode(raw({ tag: 'p' }), OPTIONS), false)
  // A gradient's stop says its colour, its opacity and place in the digest; a stroke's width counts where a stroke is.
  const marks = (tag, outline, css) => webTreeNode(raw({ tag, outline }, css), OPTIONS).svg
  const stop = marks('stop', 'offset=0', { fill: 'rgb(0, 0, 0)', stroke: 'none', 'stop-color': 'rgb(255, 0, 0)', 'stop-opacity': '1' })
  assert.deepEqual([Object.keys(stop), stop.stop], [['stop', 'shape'], 'rgb(255, 0, 0)'])
  assert.notEqual(marks('stop', 'offset=0', { 'stop-color': 'rgb(255, 0, 0)', 'stop-opacity': '0.5' }).shape, stop.shape)
  const line = (stroke, width) => marks('path', 'd=M0 0h24', { fill: 'none', stroke, 'stroke-width': width })
  assert.notEqual(line('rgb(0, 0, 0)', '2px').shape, line('rgb(0, 0, 0)', '1px').shape)
  assert.deepEqual(line('none', '2px'), line('none', '1px'))
})

test("webTreeNode gives a text element its text style and colour, and a box without text neither", () => {
  const heading = raw(
    { tag: 'h1', text: 'Contact', owners: [{ name: 'Page', key: 2 }] },
    { color: 'rgb(5, 6, 10)', 'font-size': '48px', 'font-weight': '700', 'line-height': '48px', 'letter-spacing': '-1.68px', 'font-family': '"Montserrat", "Montserrat Fallback"', 'font-style': 'italic' },
  )
  const wrapper = raw({ owners: [{ name: 'Page', key: 2 }], children: [heading] }, { color: 'rgb(5, 6, 10)', 'font-size': '48px' })
  assert.deepEqual(webTreeNode(wrapper, OPTIONS), {
    type: 'div',
    testID: null,
    className: null,
    style: {},
    text: null,
    owners: ['Page'],
    ownerKeys: [2],
    box: { x: 0, y: 0, width: 100, height: 40 },
    children: [
      {
        type: 'h1',
        testID: null,
        className: null,
        style: { color: 'rgb(5, 6, 10)', fontFamily: 'Montserrat', fontSize: 48, fontWeight: '700', fontStyle: 'italic', lineHeight: 48, letterSpacing: -1.68 },
        text: 'Contact',
        owners: ['Page'],
        ownerKeys: [2],
        box: { x: 0, y: 0, width: 100, height: 40 },
        children: [],
      },
    ],
  })
})

test("webTreeNode keeps a text's font smoothing when the page sets one, and leaves the browser's default and a box without text out", () => {
  const ink = { color: 'rgb(0, 0, 0)', fontFamily: 'Inter', fontSize: 16, fontWeight: '400' }
  assert.deepEqual(webTreeNode(raw({ tag: 'p', text: 'Hi' }, { '-webkit-font-smoothing': 'antialiased' }), OPTIONS).style, { ...ink, fontSmoothing: 'antialiased' })
  assert.deepEqual(webTreeNode(raw({ tag: 'p', text: 'Hi' }), OPTIONS).style, ink)
  assert.deepEqual(webTreeNode(raw({}, { '-webkit-font-smoothing': 'antialiased' }), OPTIONS).style, {})
})

test("a radius that is a share of the box, or an ellipse's, is kept as CSS writes it: a circle is no square", () => {
  const corners = (...radii) => Object.fromEntries(['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((corner, index) => [`border-${corner}-radius`, radii[index] ?? radii[0]]))
  const styleOf = (...radii) => webTreeNode(raw({ tag: 'div' }, corners(...radii)), OPTIONS).style
  assert.deepEqual(styleOf('50%'), { borderRadius: '50%' })
  assert.deepEqual(styleOf('40px 20px'), { borderRadius: '40px / 20px' })
  assert.deepEqual(styleOf('50% 20%', '8px', '0px', '0%'), { borderTopLeftRadius: '50% 20%', borderTopRightRadius: 8 })
  assert.deepEqual(styleOf('calc(2% + 10px)'), { borderRadius: 'calc(2% + 10px)' })
  assert.deepEqual(styleOf('calc(2% + 10px) 20px'), { borderRadius: 'calc(2% + 10px) / 20px' })
  assert.deepEqual(styleOf('0px'), {})
})

test('webTreeNode says what else an element paints with, and nothing of a default or of a plain move', () => {
  const styleOf = (css, extra = {}) => webTreeNode(raw({ tag: 'a', ...extra }, css), OPTIONS).style
  assert.deepEqual(styleOf({ 'text-decoration-line': 'underline', rotate: '45deg', scale: '1.1', filter: 'blur(4px)', 'backdrop-filter': 'blur(8px)', 'mix-blend-mode': 'multiply', 'clip-path': 'circle(50%)', 'object-fit': 'cover', transform: 'matrix(0.7, 0.7, -0.7, 0.7, 0, 0)' }), {
    textDecorationLine: 'underline',
    rotate: '45deg',
    scale: '1.1',
    filter: 'blur(4px)',
    backdropFilter: 'blur(8px)',
    mixBlendMode: 'multiply',
    clipPath: 'circle(50%)',
    objectFit: 'cover',
    transform: 'matrix(0.7, 0.7, -0.7, 0.7, 0, 0)',
  })
  assert.deepEqual(styleOf({ 'text-decoration-line': 'none', rotate: 'none', scale: 'none', filter: 'none', 'backdrop-filter': 'none', 'mix-blend-mode': 'normal', 'clip-path': 'none', 'object-fit': 'fill', transform: 'matrix(1, 0, 0, 1, -50, 0)', 'background-size': 'auto' }), {})
  const border = (line, width = '2px') => ({ [`border-bottom-style`]: line, 'border-bottom-width': width, 'border-bottom-color': 'rgb(0, 0, 0)' })
  assert.deepEqual([styleOf(border('dashed')), styleOf(border('solid'))], [{ borderBottomWidth: 2, borderBottomColor: 'rgb(0, 0, 0)', borderBottomStyle: 'dashed' }, { borderBottomWidth: 2, borderBottomColor: 'rgb(0, 0, 0)' }])
  assert.deepEqual(styleOf({ 'background-image': 'url("http://localhost:4123/a.png")', 'background-size': 'cover' }), { backgroundSize: 'cover' })
  const aligned = { 'text-align': 'center', 'text-transform': 'uppercase', 'text-shadow': 'rgb(0, 0, 0) 1px 1px 2px' }
  const { textAlign, textTransform, textShadow } = styleOf(aligned, { text: 'Save' })
  assert.deepEqual([textAlign, textTransform, textShadow], ['center', 'uppercase', 'rgb(0, 0, 0) 1px 1px 2px'])
  assert.deepEqual(styleOf(aligned), {}, 'every element computes them: kept where there is a text')
})

test('webTreeNode keeps sides that differ apart, and names images and gradients, same-origin addresses as paths', () => {
  const node = webTreeNode(
    raw(
      { tag: 'img', src: 'http://localhost:4317/_next/image?url=%2Flogo.png&w=64&q=75' },
      {
        'border-bottom-width': '2px',
        'border-bottom-style': 'solid',
        'border-bottom-color': 'rgb(255, 0, 0)',
        'border-top-left-radius': '9999px',
        'border-top-right-radius': '3.35544e+07px',
        'margin-left': '24px',
        'margin-right': '24px',
        'row-gap': '8px',
        'column-gap': '4px',
        'background-image': 'linear-gradient(90deg, rgb(255, 0, 0), rgb(0, 0, 255)), url("https://cdn.example.com/a.png"), url("http://localhost:4317/noise.png")',
      },
    ),
    OPTIONS,
  )
  assert.deepEqual(node, {
    type: 'img',
    testID: null,
    className: null,
    style: {
      borderBottomWidth: 2,
      borderBottomColor: 'rgb(255, 0, 0)',
      borderTopLeftRadius: 9999,
      borderTopRightRadius: 9999,
      marginRight: 24,
      marginLeft: 24,
      rowGap: 8,
      columnGap: 4,
    },
    images: ['/_next/image?url=%2Flogo.png&w=64&q=75', 'https://cdn.example.com/a.png', '/noise.png'],
    gradients: [
      {
        kind: 'linear',
        paint: 'fill',
        units: 'objectBoundingBox',
        transform: null,
        x1: '0',
        y1: '0.5',
        x2: '1',
        y2: '0.5',
        stops: [
          { offset: 0, color: 'rgb(255, 0, 0)', opacity: 1 },
          { offset: 1, color: 'rgb(0, 0, 255)', opacity: 1 },
        ],
      },
    ],
    text: null,
    owners: [],
    ownerKeys: [],
    box: { x: 0, y: 0, width: 100, height: 40 },
    children: [],
  })
})

test('webTreeNode keeps every owner when the app names none, and a hidden element says so', () => {
  const node = webTreeNode(raw({ owners: [{ name: 'Router', key: 1 }, { name: 'Page', key: 2 }] }, { visibility: 'hidden' }), { ownComponents: null, origin: 'http://localhost:4317' })
  assert.deepEqual({ owners: node.owners, ownerKeys: node.ownerKeys, style: node.style }, { owners: ['Router', 'Page'], ownerKeys: [1, 2], style: { visibility: 'hidden' } })
})
