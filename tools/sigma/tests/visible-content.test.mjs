// grimoire · tests for what a captured story visibly draws: the nodes that paint, inside the story area.
//   Run:  node tools/sigma/tests/visible-content.test.mjs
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
  owners: [],
  box,
  children: options.children ?? [],
})

/** The capture's wrappers (full-size, one painted backdrop) around `inside`. */
const story = (...inside) => ({
  storyId: 's--a',
  platform: 'ios',
  window: { width: 400, height: 800, scale: 2, fontScale: 1 },
  root: node('RCTView', WINDOW, {
    children: [node('KeyboardControllerView', WINDOW, { children: [node('RCTView', WINDOW, { style: { backgroundColor: '#111111' }, children: inside })] })],
  }),
})

const box = (x, y, width, height) => ({ x, y, width, height })
const has = (tree) => sigma.hasVisibleContent(tree)

test('hasVisibleContent is false for the wrappers alone, even a painted full-size backdrop', () => {
  assert.equal(has(story(node('RCTView', WINDOW, { style: { backgroundColor: '#000' } }))), false)
})

test('hasVisibleContent treats a backdrop filling the safe area of a padded root as a wrapper, and still sees what is inside it', () => {
  // A component story is kept inside the safe area: the root is padded and the wrappers fill what is left.
  const safeArea = box(0, 62, 400, 704)
  const padded = (...inside) => ({
    ...story(),
    root: node('RCTView', WINDOW, {
      style: { flex: 1, paddingTop: 62, paddingBottom: 34 },
      children: [node('RCTView', safeArea, { style: { backgroundColor: '#111111' }, children: inside })],
    }),
  })
  assert.deepEqual([has(padded()), has(padded(node('RCTText', box(10, 70, 50, 20), { text: 'Label' })))], [false, true])
  assert.deepEqual(sigma.storyArea(padded()), safeArea)
})

test('hasVisibleContent is true for text on screen', () => {
  assert.equal(has(story(node('RCTText', box(10, 10, 50, 20), { text: 'hello' }))), true)
})

test('hasVisibleContent is false for empty text', () => {
  assert.equal(has(story(node('RCTText', box(10, 10, 50, 20), { text: '  ' }))), false)
})

test('hasVisibleContent is false for text laid out beyond the screen', () => {
  assert.equal(has(story(node('RCTText', box(438, 315, 74, 24), { text: 'discover' }))), false)
})

test('hasVisibleContent is true for a painted view smaller than the story area (a bar, a pill)', () => {
  assert.equal(has(story(node('RCTView', box(20, 20, 100, 8), { style: { backgroundColor: '#fff' } }))), true)
})

test('hasVisibleContent is false for a view that only lays out', () => {
  assert.equal(has(story(node('RCTView', box(20, 20, 100, 8), { style: { flex: 1 } }))), false)
})

test('hasVisibleContent is true for an image, and for an svg that draws a shape', () => {
  assert.deepEqual(
    [
      has(story(node('RCTImageView', box(0, 0, 40, 40)))),
      has(story(node('RNSVGSvgView', box(0, 0, 24, 16), { children: [node('RNSVGGroup', null, { children: [node('RNSVGPath', null)] })] }))),
    ],
    [true, true],
  )
})

test('hasVisibleContent is false for an svg that holds no shape', () => {
  assert.equal(has(story(node('RNSVGSvgView', box(0, 0, 24, 16), { children: [node('RNSVGDefs', null)] }))), false)
})

test('hasVisibleContent is false for content clipped by an overflow-hidden ancestor with no height', () => {
  assert.equal(has(story(node('RCTView', box(0, 800, 400, 0), { style: { overflow: 'hidden' }, children: [node('RCTText', box(10, 800, 40, 16), { text: 'done' })] }))), false)
})

test('hasVisibleContent is false for content under display: none', () => {
  assert.equal(has(story(node('RCTView', box(0, 0, 100, 100), { style: { display: 'none' }, children: [node('RCTText', box(0, 0, 40, 16), { text: 'x' })] }))), false)
})

test('hasVisibleContent is false when the root cannot be measured', () => {
  assert.equal(has({ ...story(), root: node('RCTView', null) }), false)
})

test('paintedNodes lists what draws, in tree order, the wrappers left out', () => {
  const label = node('RCTText', box(10, 10, 50, 20), { text: 'hello' })
  const bar = node('RCTView', box(20, 40, 100, 8), { style: { backgroundColor: '#fff' } })
  assert.deepEqual(sigma.paintedNodes(story(label, node('RCTView', box(0, 0, 10, 10)), bar)), [label, bar])
})
