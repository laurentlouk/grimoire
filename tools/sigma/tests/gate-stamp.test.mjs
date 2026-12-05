// grimoire · tests for the gate's stamp and UI paths: the stamp's lines (the committed tree hash
// first, as the hub's other stamp gates hold it), and the globs that say a change touches the UI.
//   Run:  node tools/sigma/tests/gate-stamp.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const STAMP = {
  tree: '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
  apps: ['site', 'mobile'],
  preview: '/hub/sigma/captures/index.html',
  at: '2026-12-04T10:00:00.000Z',
}

test('a stamp is the committed tree hash, then the apps it certifies, the preview and when, one per line; it reads back', () => {
  const text = sigma.formatStamp(STAMP)
  assert.equal(text, '4b825dc642cb6eb9a060e54bf8d69288fbee4904\napps: mobile, site\npreview: /hub/sigma/captures/index.html\nat: 2026-12-04T10:00:00.000Z\n')
  assert.deepEqual(sigma.parseStamp(text), { ...STAMP, apps: ['mobile', 'site'] })
  assert.equal(sigma.STAMP_FILE, '.sigma-green')
})

test('a stamp that is not one is read as none: empty, a first line that is no hash', () => {
  assert.equal(sigma.parseStamp(''), null)
  assert.equal(sigma.parseStamp('green\n'), null)
  // A bare hash, as a hand-written stamp might be, certifies no app.
  assert.deepEqual(sigma.parseStamp('4b825dc642cb6eb9a060e54bf8d69288fbee4904\n'), { tree: '4b825dc642cb6eb9a060e54bf8d69288fbee4904', apps: [], preview: null, at: null })
})

test('UI globs: ** crosses folders, * and ? stay in one, a trailing slash is the folder, anything else is the file itself', () => {
  const globs = ['src/components/**', 'src/app/**/page.tsx', 'tailwind.config.?s', 'src/styles/*.css', 'public/']
  const ui = (file) => sigma.matchesGlobs(file, globs)
  assert.deepEqual(
    ['src/components/button.tsx', 'src/components/a/b/c.tsx', 'src/app/page.tsx', 'src/app/[lng]/blog/page.tsx', 'src/app/[lng]/layout.tsx', 'tailwind.config.js', 'tailwind.config.mjs', 'src/styles/app.css', 'src/styles/x/app.css', 'public/logo.svg', 'README.md', 'src/componentsX/a.tsx'].map(
      (file) => [file, ui(file)],
    ),
    [
      ['src/components/button.tsx', true],
      ['src/components/a/b/c.tsx', true],
      ['src/app/page.tsx', true],
      ['src/app/[lng]/blog/page.tsx', true],
      ['src/app/[lng]/layout.tsx', false],
      ['tailwind.config.js', true],
      ['tailwind.config.mjs', false],
      ['src/styles/app.css', true],
      ['src/styles/x/app.css', false],
      ['public/logo.svg', true],
      ['README.md', false],
      ['src/componentsX/a.tsx', false],
    ],
  )
})

test("an app's UI globs: its sigma entry's gate.paths, else what its build config lays out (components, routes, stories, token files)", () => {
  const build = {
    components: { dir: 'components', levels: [] },
    routes: { dir: 'app' },
    stories: { dir: '.storybook' },
    tokens: { tailwindConfig: 'tailwind.config.js', themeCss: ['src/styles/app.css'] },
  }
  assert.deepEqual(sigma.uiGlobsOf({ gate: { paths: ['src/ui/**'] } }, build), ['src/ui/**'])
  assert.deepEqual(sigma.uiGlobsOf({}, build), ['.storybook/**', 'app/**', 'components/**', 'src/styles/app.css', 'tailwind.config.js'])
  assert.deepEqual(sigma.uiGlobsOf({}, { components: { dir: 'src/components' }, routes: { dir: 'src/app' }, stories: { dir: '.storybook' }, tokens: { tailwindConfig: null } }), ['.storybook/**', 'src/app/**', 'src/components/**'])
})
