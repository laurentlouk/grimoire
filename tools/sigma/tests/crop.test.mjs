// grimoire · tests for a component's crop of a story's screenshot: what it paints, with a margin, on the pixel grid.
//   Run:  node tools/sigma/tests/crop.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const WINDOW = { x: 0, y: 0, width: 400, height: 800 }

const node = (type, box, options = {}) => ({
  type,
  testID: null,
  className: null,
  style: options.style ?? {},
  text: options.text ?? null,
  owners: options.owners ?? [],
  box,
  children: options.children ?? [],
})

const text = (box, owners, content = 'hello') => node('RCTText', box, { owners, text: content })

const fill = (box, owners, children = []) => node('RCTView', box, { owners, style: { backgroundColor: '#222222' }, children })

/** The capture's wrappers (full-size, one painted backdrop) around `inside`. */
const story = (scale, ...inside) => ({
  storyId: 's--a',
  platform: 'ios',
  window: { width: 400, height: 800, scale, fontScale: 1 },
  root: node('RCTView', WINDOW, { children: [node('RCTView', WINDOW, { style: { backgroundColor: '#111111' }, children: inside })] }),
})

test('cropOf is the union of what the component paints, plus an 8pt margin', () => {
  const tree = story(2, fill({ x: 100, y: 300, width: 200, height: 60 }, ['Pill'], [text({ x: 110, y: 310, width: 80, height: 20 }, ['Pill', 'Text'])]))
  assert.deepEqual(sigma.cropOf(tree, ['Pill']), { x: 92, y: 292, width: 216, height: 76, scale: 2 })
})

test("cropOf ignores what the story's own wrapper paints around the component", () => {
  const tree = story(2, fill({ x: 20, y: 100, width: 360, height: 600 }, ['Frame'], [fill({ x: 150, y: 400, width: 100, height: 40 }, ['Frame', 'Badge'])]))
  assert.deepEqual(sigma.cropOf(tree, ['Badge']), { x: 142, y: 392, width: 116, height: 56, scale: 2 })
})

test('cropOf matches a wrapped owner such as ForwardRef(Badge)', () => {
  const tree = story(2, fill({ x: 150, y: 400, width: 100, height: 40 }, ['ForwardRef(Badge)']))
  assert.deepEqual(sigma.cropOf(tree, ['Badge']), { x: 142, y: 392, width: 116, height: 56, scale: 2 })
})

test('cropOf falls back to everything painted when no owner is the component', () => {
  const tree = story(3, text({ x: 50, y: 60, width: 100, height: 30 }, ['Other']), fill({ x: 200, y: 70, width: 40, height: 40 }, ['Other']))
  assert.deepEqual(sigma.cropOf(tree, ['Missing']), { x: 42, y: 52, width: 206, height: 66, scale: 3 })
})

test('cropOf clamps the margin to the window', () => {
  const tree = story(2, fill({ x: 2, y: 3, width: 100, height: 40 }, ['Pill']))
  assert.deepEqual(sigma.cropOf(tree, ['Pill']), { x: 0, y: 0, width: 110, height: 51, scale: 2 })
})

test('cropOf snaps to the pixel grid, outwards', () => {
  const tree = story(3, fill({ x: 100.1, y: 200.2, width: 50.1, height: 20.1 }, ['Pill']))
  const crop = sigma.cropOf(tree, ['Pill'])
  // 92.1 → 276.3 px, down to 276; 158.2 → 474.6 px, up to 475; 192.2 → 576.6, down to 576; 228.3 → 684.9, up to 685.
  assert.deepEqual(sigma.cropPixels(crop), { x: 276, y: 576, width: 199, height: 109 })
  assert.equal(crop.scale, 3)
  assert.ok(Math.abs(crop.x * 3 - 276) < 1e-9 && Math.abs((crop.x + crop.width) * 3 - 475) < 1e-9, `on the grid: ${JSON.stringify(crop)}`)
})

test('cropOf keeps the whole window for a component that fills the screen', () => {
  const tree = story(2, fill({ x: 0, y: 40, width: 400, height: 700 }, ['Screen'], [text({ x: 20, y: 60, width: 100, height: 20 }, ['Screen'])]))
  assert.deepEqual(sigma.cropOf(tree, ['Screen']), { x: 0, y: 0, width: 400, height: 800, scale: 2 })
})

test('cropOf keeps the safe area, not the whole window, for a full-screen component of a padded story', () => {
  // A component story is padded into the safe area; the padding is not part of what the story shows.
  const safeArea = { x: 0, y: 62, width: 400, height: 704 }
  const tree = {
    ...story(2),
    root: node('RCTView', WINDOW, {
      style: { flex: 1, paddingTop: 62, paddingBottom: 34 },
      children: [
        node('RCTView', safeArea, {
          style: { backgroundColor: '#111111' },
          children: [fill({ x: 0, y: 70, width: 400, height: 690 }, ['Background'], [text({ x: 20, y: 80, width: 100, height: 20 }, ['Background'])])],
        }),
      ],
    }),
  }
  assert.deepEqual(sigma.cropOf(tree, ['Background']), { x: 0, y: 62, width: 400, height: 704, scale: 2 })
})

test('cropOf leaves out the backdrop behind a sheet, so the crop is the sheet', () => {
  const tree = story(
    2,
    node('RCTView', WINDOW, { owners: ['Sheet'], style: { backgroundColor: 'rgba(17, 17, 17, 0.40)' } }),
    node('ExpoBlurView', WINDOW, { owners: ['Sheet', 'BlurView'] }),
    fill({ x: 0, y: 560, width: 400, height: 240 }, ['Sheet'], [text({ x: 20, y: 580, width: 100, height: 20 }, ['Sheet'])]),
  )
  assert.deepEqual(sigma.cropOf(tree, ['Sheet']), { x: 0, y: 552, width: 400, height: 248, scale: 2 })
})

test('cropOf keeps the whole window when nothing is painted', () => {
  assert.deepEqual(sigma.cropOf(story(2), ['Pill']), { x: 0, y: 0, width: 400, height: 800, scale: 2 })
})

test('cropOf leaves out what is laid out off the screen', () => {
  const tree = story(2, fill({ x: 100, y: 300, width: 100, height: 40 }, ['Sheet']), fill({ x: 100, y: 900, width: 300, height: 300 }, ['Sheet']))
  assert.deepEqual(sigma.cropOf(tree, ['Sheet']), { x: 92, y: 292, width: 116, height: 56, scale: 2 })
})

test('cropFileName is the image hash and the pixel rectangle', () => {
  assert.equal(sigma.cropFileName('abc123', { x: 92, y: 292.5, width: 216, height: 76, scale: 2 }), 'crops/abc123-184x585x432x152.png')
})

test("a crop that rounds past the screenshot's edge is clamped to the image, never thrown on (a full-page web capture: 1743.25 CSS px at 2x is 3487 rows of a 3486-row image)", () => {
  const crop = { x: 0, y: 0, width: 390, height: 1743.25, scale: 2 }
  assert.deepEqual(
    [sigma.cropPixels(crop, { width: 780, height: 3486 }), sigma.cropPixels(crop)],
    [{ x: 0, y: 0, width: 780, height: 3486 }, { x: 0, y: 0, width: 780, height: 3487 }],
  )
  assert.deepEqual(
    sigma.cropPixels({ x: 380, y: 10, width: 20, height: 5, scale: 2 }, { width: 780, height: 3486 }),
    { x: 760, y: 20, width: 20, height: 10 },
  )
})
