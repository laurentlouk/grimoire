// grimoire · tests for where Sigma finds a component's source: the `file:line` of its declaration,
// which a reference resolves an element's owners to.
//   Run:  node tools/sigma/tests/sources.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { FIXTURE_APP, sigma } from './support.mjs'

const write = (root, file, text) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  writeFileSync(path.join(root, file), text)
}

test('each owner name resolves to the line that declares it: a function, a const, a memo-wrapped function; a library or anonymous one to null', () => {
  const found = sigma.findDeclarations(FIXTURE_APP, ['Pill', 'ToggleTabs', 'SvgStar', 'Feed', 'FeedItem', 'Home', 'Animated(Anonymous)', 'View'])
  assert.deepEqual(Object.fromEntries(found), {
    Pill: { file: 'components/atoms/pill/pill.tsx', line: 14 },
    ToggleTabs: { file: 'components/molecules/toggle-tabs/toggle-tabs.tsx', line: 12 },
    SvgStar: { file: 'components/atoms/icon/star.tsx', line: 3 },
    Feed: { file: 'components/organisms/feed/feed.tsx', line: 8 },
    FeedItem: { file: 'components/organisms/feed/feed.tsx', line: 4 },
    Home: { file: 'app/home.tsx', line: 4 },
    'Animated(Anonymous)': null,
    View: null,
  })
})

test('a name declared in several files: the preferred file first, then app code before stories and tests, then the shorter path', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'sigma-sources-'))
  write(root, '.storybook/stories/button.stories.tsx', 'const Button = () => null\n')
  write(root, 'components/deep/inner/button.tsx', '\n\nexport function Button() {}\n')
  write(root, 'components/button.tsx', '// a button\nexport class Button {}\n')
  write(root, 'components/__tests__/card.tsx', 'export const Card = () => null\n')
  write(root, 'components/card.test.tsx', 'export const Card = () => null\n')
  write(root, 'components/card.tsx', '\n\n\nexport let Card = () => null\n')
  write(root, 'node_modules/lib/index.js', 'export function Card() {}\n')
  write(root, 'scripts/tool.ts', 'export function Tool() {}\n')
  assert.deepEqual(Object.fromEntries(sigma.findDeclarations(root, ['Button', 'Card', 'Tool'], { skipAtRoot: ['scripts'] })), {
    Button: { file: 'components/button.tsx', line: 2 },
    Card: { file: 'components/card.tsx', line: 4 },
    Tool: null,
  })
  assert.deepEqual(Object.fromEntries(sigma.findDeclarations(root, ['Button'], { prefer: new Map([['Button', 'components/deep/inner/button.tsx']]) })), {
    Button: { file: 'components/deep/inner/button.tsx', line: 3 },
  })
})

test('a name only a story declares still resolves there', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'sigma-sources-'))
  write(root, '.storybook/stories/button.stories.tsx', 'import x from "y"\nconst Wrapper = () => null\n')
  assert.deepEqual(Object.fromEntries(sigma.findDeclarations(root, ['Wrapper'])), { Wrapper: { file: '.storybook/stories/button.stories.tsx', line: 2 } })
})
