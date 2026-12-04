// grimoire · tests for the story view's element list: a captured tree flattened, with what the inspect panel shows.
//   Run:  node tools/sigma/tests/inspect.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const leaf = (over) => ({ type: 'RCTView', testID: null, className: null, style: {}, text: null, owners: [], box: null, children: [], ...over })

const TREE = {
  storyId: 's--a',
  platform: 'ios',
  window: { width: 400, height: 800, scale: 3, fontScale: 1 },
  root: leaf({
    testID: 'design-canvas-root',
    style: { flex: 1 },
    box: { x: 0, y: 60, width: 400, height: 700 },
    children: [
      leaf({
        testID: 'card',
        className: 'p-4 mx-2 rounded-xl bg-black',
        owners: ['Card'],
        style: { padding: 14, paddingLeft: 20, marginHorizontal: 7, marginTop: 4, borderRadius: 24, borderWidth: 1, borderColor: '#ffffff33', backgroundColor: '#000000' },
        box: { x: 7, y: 80.3333, width: 386, height: 120 },
        children: [
          leaf({
            type: 'RCTText',
            className: 'text-xl font-medium text-white',
            owners: ['Card', 'Title'],
            text: 'Messages',
            style: { color: '#ffffff', fontSize: 17.5, fontFamily: 'Montserrat', fontWeight: '500', lineHeight: 22.75, letterSpacing: 0.5 },
            box: { x: 27, y: 94.3333, width: 100, height: 23 },
          }),
          leaf({ type: 'RCTView' }),
        ],
      }),
    ],
  }),
}

const noSides = { top: null, right: null, bottom: null, left: null }
const noFont = { family: null, size: null, weight: null, lineHeight: null, letterSpacing: null }

test('flattenTree lists every element with its parent, label, element path and everything the inspect panel shows', () => {
  assert.deepEqual(sigma.flattenTree(TREE), [
    {
      id: 0,
      parent: null,
      label: 'design-canvas-root',
      path: '@design-canvas-root',
      type: 'RCTView',
      box: { x: 0, y: 60, width: 400, height: 700 },
      pixels: { left: 0, top: 180, width: 1200, height: 2100 },
      testID: 'design-canvas-root',
      className: null,
      owners: [],
      text: null,
      spacing: { padding: noSides, margin: noSides },
      colors: { background: null, text: null, border: null },
      font: noFont,
      borderWidth: null,
      borderRadius: null,
      style: { flex: 1 },
    },
    {
      id: 1,
      parent: 0,
      label: 'card',
      path: '@card',
      type: 'RCTView',
      box: { x: 7, y: 80.3333, width: 386, height: 120 },
      pixels: { left: 21, top: 241, width: 1158, height: 360 },
      testID: 'card',
      className: 'p-4 mx-2 rounded-xl bg-black',
      owners: ['Card'],
      text: null,
      spacing: { padding: { top: 14, right: 14, bottom: 14, left: 20 }, margin: { top: 4, right: 7, bottom: null, left: 7 } },
      colors: { background: '#000000', text: null, border: '#ffffff33' },
      font: noFont,
      borderWidth: 1,
      borderRadius: 24,
      style: { padding: 14, paddingLeft: 20, marginHorizontal: 7, marginTop: 4, borderRadius: 24, borderWidth: 1, borderColor: '#ffffff33', backgroundColor: '#000000' },
    },
    {
      id: 2,
      parent: 1,
      label: 'Messages',
      path: '@card/Title:RCTText',
      type: 'RCTText',
      box: { x: 27, y: 94.3333, width: 100, height: 23 },
      pixels: { left: 81, top: 283, width: 300, height: 69 },
      testID: null,
      className: 'text-xl font-medium text-white',
      owners: ['Card', 'Title'],
      text: 'Messages',
      spacing: { padding: noSides, margin: noSides },
      colors: { background: null, text: '#ffffff', border: null },
      font: { family: 'Montserrat', size: 17.5, weight: '500', lineHeight: 22.75, letterSpacing: 0.5 },
      borderWidth: null,
      borderRadius: null,
      style: { color: '#ffffff', fontSize: 17.5, fontFamily: 'Montserrat', fontWeight: '500', lineHeight: 22.75, letterSpacing: 0.5 },
    },
  ])
})
