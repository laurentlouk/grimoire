// grimoire · tests for the alignment of measured boxes against the screenshot
//   Run:  node tools/sigma/tests/capture-align.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sigma, testPng } from './support.mjs'

const { alignmentReport } = sigma
const encodePng = testPng

const node = (over) => ({
  type: 'View',
  testID: null,
  className: null,
  style: {},
  text: null,
  owners: [],
  box: null,
  children: [],
  ...over,
})

// 40 x 30 px screenshot at scale 2 (20 x 15 pt), grey background, with:
// - a red rectangle at px x 4..13, y 6..15 (10 x 10 px)
// - a blue rectangle at px x 20..35, y 2..9 (16 x 8 px)
const GREY = [30, 30, 30, 255]
const RED = [255, 0, 0, 255]
const BLUE = [0, 0, 255, 255]
const png = encodePng(40, 30, (x, y) => {
  if (x >= 4 && x <= 13 && y >= 6 && y <= 15) return RED
  if (x >= 20 && x <= 35 && y >= 2 && y <= 9) return BLUE
  return GREY
})

const tree = (children) => ({
  storyId: 's--a',
  platform: 'ios',
  window: { width: 20, height: 15, scale: 2, fontScale: 1 },
  root: node({
    testID: 'root',
    box: { x: 0, y: 0, width: 20, height: 15 },
    children,
  }),
})

describe('alignmentReport', () => {
  it('compares each solid-coloured box with where that colour really is, in pixels', () => {
    const report = alignmentReport(
      png,
      tree([
        // Exact: pt box 2,3 5x5 -> px 4,6 .. 14,16 (right/bottom exclusive).
        node({
          testID: 'red',
          style: { backgroundColor: '#ff0000' },
          box: { x: 2, y: 3, width: 5, height: 5 },
        }),
        // Predicted one point (2 px) too far right and 0.5 pt too low.
        node({
          testID: 'blue',
          style: { backgroundColor: '#0000ff' },
          box: { x: 11, y: 1.5, width: 8, height: 4 },
        }),
      ]),
    )

    assert.deepEqual(report, [
      {
        testID: 'red',
        expected: { left: 4, top: 6, right: 14, bottom: 16 },
        actual: { left: 4, top: 6, right: 14, bottom: 16 },
        offset: { left: 0, top: 0, right: 0, bottom: 0 },
        maxOffset: 0,
      },
      {
        testID: 'blue',
        expected: { left: 22, top: 3, right: 38, bottom: 11 },
        actual: { left: 20, top: 2, right: 36, bottom: 10 },
        offset: { left: -2, top: -1, right: -2, bottom: -1 },
        maxOffset: 2,
      },
    ])
  })

  it('leaves an edge out when a child covers that whole side of the element', () => {
    // Magenta spans px x 4..35; a white child covers its left 18 px, more
    // than the search margin, so the magenta's left edge is invisible but its
    // other three edges are not.
    const covered = encodePng(40, 30, (x, y) => {
      if (x >= 4 && x <= 21 && y >= 6 && y <= 15) return [255, 255, 255, 255]
      if (x >= 4 && x <= 35 && y >= 6 && y <= 15) return [255, 0, 255, 255]
      return GREY
    })

    const [row] = alignmentReport(
      covered,
      tree([
        node({
          testID: 'magenta',
          style: { backgroundColor: '#ff00ff' },
          box: { x: 2, y: 3, width: 16, height: 5 },
        }),
      ]),
    )

    assert.deepEqual(row, {
      testID: 'magenta',
      expected: { left: 4, top: 6, right: 36, bottom: 16 },
      actual: { left: null, top: 6, right: 36, bottom: 16 },
      offset: { left: null, top: 0, right: 0, bottom: 0 },
      maxOffset: 0,
    })
  })

  it('skips elements with no hex background, no box, or a colour that is not on screen', () => {
    const report = alignmentReport(
      png,
      tree([
        node({
          testID: 'transparent',
          box: { x: 0, y: 0, width: 5, height: 5 },
        }),
        node({
          testID: 'unmeasured',
          style: { backgroundColor: '#ff0000' },
        }),
        node({
          testID: 'green',
          style: { backgroundColor: '#00ff00' },
          box: { x: 1, y: 1, width: 5, height: 5 },
        }),
      ]),
    )

    assert.deepEqual(report, [
      {
        testID: 'green',
        expected: { left: 2, top: 2, right: 12, bottom: 12 },
        actual: null,
        offset: null,
        maxOffset: null,
      },
    ])
  })
})
