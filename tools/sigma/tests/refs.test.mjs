// grimoire · tests for Sigma's element references: the `sigma://` string Claude is handed, and the
// element path inside it, stable across recaptures of unchanged code.
//   Run:  node tools/sigma/tests/refs.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const node = (type, extra = {}, children = []) => ({ type, testID: null, className: null, style: {}, text: null, owners: [], box: { x: 0, y: 0, width: 10, height: 10 }, children, ...extra })

/** A story: a root with a testID, a card made of two rows, a second card, and a button with its own testID. */
const tree = () => ({
  storyId: 'molecules-card--two',
  platform: 'ios',
  window: { width: 100, height: 100, scale: 3, fontScale: 1 },
  root: node('RCTView', { testID: 'story-root' }, [
    node('RCTView', { owners: ['Card'] }, [
      node('RCTText', { owners: ['Card', 'Text'], text: 'first' }),
      node('RCTText', { owners: ['Card', 'Text'], text: 'second' }),
    ]),
    node('RCTView', { owners: ['Card'] }, [node('RCTText', { owners: ['Card', 'Text'], text: 'third' })]),
    node('RCTView', { owners: ['Button'], testID: 'save-button' }, [node('RCTText', { owners: ['Button', 'Text'], text: 'Save' })]),
    node('RCTView', { testID: 'twice' }),
    node('RCTView', { testID: 'twice' }, [node('RCTView', { owners: ['Dot'] })]),
  ]),
})

test('every element gets a path: a unique testID anchors it, a component boundary names its owner, a repeated sibling its index', () => {
  const paths = sigma.elementPaths(tree())
  const t = tree()
  const all = []
  const visit = (n) => {
    all.push(n)
    n.children.forEach(visit)
  }
  visit(t.root)
  const fresh = sigma.elementPaths(t)
  assert.deepEqual(
    all.map((n) => fresh.get(n)),
    [
      '@story-root',
      '@story-root/Card:RCTView',
      '@story-root/Card:RCTView/Text:RCTText',
      '@story-root/Card:RCTView/Text:RCTText[1]',
      '@story-root/Card:RCTView[1]',
      '@story-root/Card:RCTView[1]/Text:RCTText',
      '@save-button',
      '@save-button/Text:RCTText',
      '@story-root/RCTView',
      '@story-root/RCTView[1]',
      '@story-root/RCTView[1]/Dot:RCTView',
    ],
  )
  assert.equal(paths.size, 11)
})

test('a path is the same for a recapture of the same code, and resolves back to its element', () => {
  const first = sigma.elementPaths(tree())
  const again = tree()
  const second = sigma.elementPaths(again)
  assert.deepEqual([...first.values()], [...second.values()])
  for (const [element, elementPath] of second) assert.equal(sigma.resolveElementPath(again, elementPath), element, elementPath)
})

test('a path that names nothing resolves to null', () => {
  for (const missing of ['@%zz', '@nobody', '@story-root/Card:RCTView[7]', '@story-root/Nope:RCTView', '', '@twice']) assert.equal(sigma.resolveElementPath(tree(), missing), null, missing)
})

test('characters a reference uses are escaped in names: a testID with a slash, a bracket, a hash or a space', () => {
  const t = tree()
  t.root.children[0].testID = 'row/1 [a]#b'
  const paths = sigma.elementPaths(t)
  const card = t.root.children[0]
  assert.equal(paths.get(card), '@row%2F1%20%5Ba%5D%23b')
  assert.equal(paths.get(card.children[1]), '@row%2F1%20%5Ba%5D%23b/Text:RCTText[1]')
  assert.equal(sigma.resolveElementPath(t, paths.get(card.children[1])), card.children[1])
})

test('a reference is formatted and parsed back: app, platform, state and element path', () => {
  const ref = { app: 'mobile', platform: 'ios', state: 'molecules-card--two', path: '@story-root/Card:RCTView[1]/Text:RCTText' }
  const text = sigma.formatRef(ref)
  assert.equal(text, 'sigma://mobile/ios/molecules-card--two#@story-root/Card:RCTView[1]/Text:RCTText')
  assert.deepEqual(sigma.parseRef(text), ref)
})

test('a reference escapes an app or state that holds a slash or a hash, and still parses back', () => {
  const ref = { app: 'web site', platform: 'web', state: 'en/a#b--390x844', path: '@x' }
  const text = sigma.formatRef(ref)
  assert.equal(text, 'sigma://web%20site/web/en%2Fa%23b--390x844#@x')
  assert.deepEqual(sigma.parseRef(text), ref)
})

test('a reference pasted with the summary after it, or with spaces around, is still read', () => {
  assert.deepEqual(sigma.parseRef('  sigma://mobile/android/s--1#@root  Button (components/button.tsx:4)'), { app: 'mobile', platform: 'android', state: 's--1', path: '@root' })
})

test('what is not a reference is refused with why', () => {
  for (const [text, reason] of [
    ['https://mobile/ios/s#@x', 'a Sigma reference starts with sigma://'],
    ['sigma://mobile/ios/s', 'a Sigma reference names an element after #'],
    ['sigma://mobile/tv/s#@x', 'a Sigma reference names its platform: ios, android or web'],
    ['sigma://mobile/ios#@x', 'a Sigma reference is sigma://<app>/<platform>/<state>#<element path>'],
    ['sigma://mob%zz/ios/s#@x', 'a Sigma reference is sigma://<app>/<platform>/<state>#<element path>'],
  ])
    assert.throws(() => sigma.parseRef(text), { message: `${reason}: ${text.trim()}` }, text)
})
