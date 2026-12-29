// grimoire · tests for what a change reaches: the app's import graph, and the captured states whose
// imports reach the changed files (the set `sigma recapture` captures again).
//   Run:  node tools/sigma/tests/reach.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describeGrowth, growth } from './growth.mjs'
import { fixtureConfig, sigma } from './support.mjs'

const write = (root, files) => {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  return root
}

/** A small native app: two components, a hook, a screen, their stories, Storybook's preview, a Tailwind config. */
const nativeApp = () =>
  write(mkdtempSync(path.join(tmpdir(), 'sigma-reach-')), {
    'components/atoms/button/index.ts': "export * from './button'\n",
    'components/atoms/button/button.tsx': "import { cn } from '@/utils/cn'\nimport { Icon } from './icon'\nexport const Button = () => null\n",
    'components/atoms/button/icon.tsx': 'export const Icon = () => null\n',
    'components/atoms/button/icon.ios.tsx': 'export const Icon = () => null\n',
    'components/molecules/card.tsx': "import { Button } from '../atoms/button'\nconst lazy = () => import('../../hooks/use-thing')\nexport const Card = () => null\n",
    'hooks/use-thing.ts': "const x = require('../utils/format')\nexport const useThing = () => x\n",
    'utils/cn.ts': "import clsx from 'clsx'\nexport const cn = clsx\n",
    'utils/format.js': 'module.exports = {}\n',
    'utils/unused.ts': 'export const unused = 1\n',
    'app/settings.tsx': "import { Card } from '@/components/molecules/card'\nimport './settings.css'\nexport default function Settings() {}\n",
    'app/settings.css': '.a {}\n',
    '.storybook/preview.tsx': 'export default {}\n',
    '.storybook/stories/button.stories.tsx': "import { Button } from '@/components/atoms/button'\nexport default {}\n",
    '.storybook/stories/card.stories.tsx': "import { Card } from '@/components/molecules/card'\nexport default {}\n",
    '.storybook/stories/settings.stories.tsx': "import Settings from '@/app/settings'\nexport default {}\n",
    'tailwind.config.ts': 'export default {}\n',
    'node_modules/clsx/index.js': 'module.exports = () => null\n',
  })

test('the import graph follows relative and aliased imports, re-exports, require and import(), index files, platform files and CSS, and not packages', () => {
  const root = nativeApp()
  const graph = sigma.buildImportGraph(root, { importAlias: '@/', skipAtRoot: [] })
  assert.deepEqual(Object.fromEntries([...graph.imports].filter(([, to]) => to.length > 0)), {
    '.storybook/stories/button.stories.tsx': ['components/atoms/button/index.ts'],
    '.storybook/stories/card.stories.tsx': ['components/molecules/card.tsx'],
    '.storybook/stories/settings.stories.tsx': ['app/settings.tsx'],
    'app/settings.tsx': ['app/settings.css', 'components/molecules/card.tsx'],
    'components/atoms/button/button.tsx': ['components/atoms/button/icon.ios.tsx', 'components/atoms/button/icon.tsx', 'utils/cn.ts'],
    'components/atoms/button/index.ts': ['components/atoms/button/button.tsx'],
    'components/molecules/card.tsx': ['components/atoms/button/index.ts', 'hooks/use-thing.ts'],
    'hooks/use-thing.ts': ['utils/format.js'],
  })
  assert.deepEqual([...sigma.dependentsOf(graph, ['utils/cn.ts'])].sort(), [
    '.storybook/stories/button.stories.tsx',
    '.storybook/stories/card.stories.tsx',
    '.storybook/stories/settings.stories.tsx',
    'app/settings.tsx',
    'components/atoms/button/button.tsx',
    'components/atoms/button/index.ts',
    'components/molecules/card.tsx',
    'utils/cn.ts',
  ])
})

test('the import graph reads every form of import: multi-line clauses, types, defaults with names, re-exports; a statement ended before its from imports nothing', () => {
  const root = write(mkdtempSync(path.join(tmpdir(), 'sigma-reach-forms-')), {
    'a.ts': 'export const a = 1\n',
    'b.ts': 'export const b = 1\n',
    'c.ts': 'export const c = 1\n',
    'd.ts': 'export const d = 1\n',
    'e.ts': 'export const e = 1\n',
    'f.ts': 'export const f = 1\n',
    'entry.tsx': [
      "import {\n  a,\n} from './a'",
      "import type { B } from \"./b\"",
      "import C, { c } from './c'",
      "export * from './d'",
      "export { e as E } from './e'",
      "import g; const from = './f'",
      "const imported = 'import x'; const z = from('./f')",
      '',
    ].join('\n'),
  })
  const graph = sigma.buildImportGraph(root, { importAlias: null, skipAtRoot: [] })
  assert.deepEqual(graph.imports.get('entry.tsx'), ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts'])
})

test('reading imports is linear: a file of unfinished imports takes about 4 times as long when it is 4 times as long', () => {
  // A clause with no `from` once took time quadratic in the file's length: 280 KB took seconds.
  // The check is how the time grows (growth.mjs), not a fixed budget, which a loaded machine can miss.
  const app = (imports) => write(mkdtempSync(path.join(tmpdir(), 'sigma-reach-long-')), { 'a.ts': 'export const a = 1\n', 'long.ts': `import { a } from './a'\n${'import '.repeat(imports)}\n` })
  const read = (root) => sigma.buildImportGraph(root, { importAlias: null, skipAtRoot: [] })
  const big = app(40_000)
  const verdict = growth(read, app(10_000), big)
  assert.ok(verdict.ratio <= verdict.limit, describeGrowth(verdict))
  assert.deepEqual(read(big).imports.get('long.ts'), ['a.ts'])
})

/** The catalog fields the selection reads: stories through components, screens and unmatched stories. */
const nativeCatalog = {
  components: [
    { id: 'components/atoms/button/button.tsx#Button', variants: [{ storyId: 'atoms-button--primary', storyFile: '.storybook/stories/button.stories.tsx' }] },
    { id: 'components/molecules/card.tsx#Card', variants: [{ storyId: 'molecules-card--basic', storyFile: '.storybook/stories/card.stories.tsx' }] },
  ],
  screens: { screens: [{ id: 'app/settings.tsx', file: 'app/settings.tsx', variants: [{ storyId: 'screens-settings--default', storyFile: '.storybook/stories/settings.stories.tsx', mappedBy: 'imports-route' }] }] },
  unmatchedStories: [],
}

const manifestOf = (entries) => ({ stories: entries.map(([id, platform]) => ({ id, platform })) })

const nativeManifest = manifestOf([
  ['atoms-button--primary', 'ios'],
  ['atoms-button--primary', 'android'],
  ['molecules-card--basic', 'ios'],
  ['screens-settings--default', 'ios'],
  ['tools-probe--boxes', 'ios'],
])

const layout = fixtureConfig({ components: { dir: 'components', levels: ['atoms', 'molecules'] }, tokens: { ...fixtureConfig().tokens, tailwindConfig: 'tailwind.config.ts' } })

test('a change to a component file recaptures every state whose imports reach it, on each platform it was captured on, with the files that reached it', () => {
  const root = nativeApp()
  const selection = sigma.recaptureSelection({ root, layout, catalog: nativeCatalog, manifest: nativeManifest, changed: ['components/atoms/button/icon.ios.tsx', 'utils/unused.ts', 'README.md'] })
  assert.deepEqual(selection, {
    states: [
      { id: 'atoms-button--primary', platforms: ['ios', 'android'], via: ['components/atoms/button/icon.ios.tsx'] },
      { id: 'molecules-card--basic', platforms: ['ios'], via: ['components/atoms/button/icon.ios.tsx'] },
      { id: 'screens-settings--default', platforms: ['ios'], via: ['components/atoms/button/icon.ios.tsx'] },
    ],
    gone: [],
    unreached: ['README.md', 'utils/unused.ts'],
    unmapped: ['tools-probe--boxes'],
    uncaptured: [],
  })
})

test('a removed file stays in the import graph with its text from before the change (`before`): what imported it still reaches it, and so do the files removed with it', () => {
  const root = nativeApp()
  // The change removes the Button's iOS icon and the glyph only that icon imported. button.tsx is
  // unchanged: its `./icon` now loads icon.tsx on iOS too, so what it renders changed.
  rmSync(path.join(root, 'components/atoms/button/icon.ios.tsx'))
  const before = new Map([
    ['components/atoms/button/icon.ios.tsx', "import { glyph } from './glyph'\nexport const Icon = () => glyph\n"],
    ['components/atoms/button/glyph.ts', 'export const glyph = 1\n'],
  ])
  const graph = sigma.buildImportGraph(root, { importAlias: '@/', skipAtRoot: [], before })
  assert.deepEqual(graph.imports.get('components/atoms/button/button.tsx'), ['components/atoms/button/icon.ios.tsx', 'components/atoms/button/icon.tsx', 'utils/cn.ts'])
  assert.deepEqual(graph.imports.get('components/atoms/button/icon.ios.tsx'), ['components/atoms/button/glyph.ts'])
  assert.deepEqual(graph.imports.get('components/atoms/button/glyph.ts'), [])
  const via = ['components/atoms/button/glyph.ts', 'components/atoms/button/icon.ios.tsx']
  assert.deepEqual(sigma.recaptureSelection({ root, layout, catalog: nativeCatalog, manifest: nativeManifest, changed: via, before }), {
    states: [
      { id: 'atoms-button--primary', platforms: ['ios', 'android'], via },
      { id: 'molecules-card--basic', platforms: ['ios'], via },
      { id: 'screens-settings--default', platforms: ['ios'], via },
    ],
    gone: [],
    unreached: [],
    unmapped: ['tools-probe--boxes'],
    uncaptured: [],
  })
  // Without its text from before, a removed file reaches nothing.
  assert.deepEqual(sigma.recaptureSelection({ root, layout, catalog: nativeCatalog, manifest: nativeManifest, changed: via }).unreached, via)
})

test('a file the change edits still imports what it imported before (`before`): a file it no longer imports, renamed away, is reached through it', () => {
  const root = nativeApp()
  // The change renames utils/cn.ts to utils/class-names.ts and points the Button, its only
  // importer, at the new name: at HEAD nothing imports utils/cn.ts any more.
  rmSync(path.join(root, 'utils/cn.ts'))
  write(root, {
    'utils/class-names.ts': "import clsx from 'clsx'\nexport const cn = clsx\n",
    'components/atoms/button/button.tsx': "import { cn } from '@/utils/class-names'\nimport { Icon } from './icon'\nexport const Button = () => null\n",
  })
  const before = new Map([
    ['utils/cn.ts', "import clsx from 'clsx'\nexport const cn = clsx\n"],
    ['components/atoms/button/button.tsx', "import { cn } from '@/utils/cn'\nimport { Icon } from './icon'\nexport const Button = () => null\n"],
  ])
  const graph = sigma.buildImportGraph(root, { importAlias: '@/', skipAtRoot: [], before })
  assert.deepEqual(graph.imports.get('components/atoms/button/button.tsx'), ['components/atoms/button/icon.ios.tsx', 'components/atoms/button/icon.tsx', 'utils/class-names.ts', 'utils/cn.ts'])
  const changed = ['components/atoms/button/button.tsx', 'utils/class-names.ts', 'utils/cn.ts']
  assert.deepEqual(sigma.recaptureSelection({ root, layout, catalog: nativeCatalog, manifest: nativeManifest, changed, before }), {
    states: [
      { id: 'atoms-button--primary', platforms: ['ios', 'android'], via: changed },
      { id: 'molecules-card--basic', platforms: ['ios'], via: changed },
      { id: 'screens-settings--default', platforms: ['ios'], via: changed },
    ],
    gone: [],
    unreached: [],
    unmapped: ['tools-probe--boxes'],
    uncaptured: [],
  })
  // Read at HEAD alone, the old name reaches nothing.
  assert.deepEqual(sigma.recaptureSelection({ root, layout, catalog: nativeCatalog, manifest: nativeManifest, changed, before: new Map([['utils/cn.ts', before.get('utils/cn.ts')]]) }).unreached, ['utils/cn.ts'])
})

test('given the states the changed code declares: a reached state it no longer declares is gone, and a reached one that neither the capture nor the catalog knew is new, on the platforms given', () => {
  const root = nativeApp()
  // The change deletes the Card's stories, renders a new Badge in the Button with a story of its
  // own, and adds a profile route made of the Card.
  rmSync(path.join(root, '.storybook/stories/card.stories.tsx'))
  write(root, {
    'components/atoms/button/badge.tsx': 'export const Badge = () => null\n',
    'components/atoms/button/button.tsx': "import { cn } from '@/utils/cn'\nimport { Icon } from './icon'\nimport { Badge } from './badge'\nexport const Button = () => null\n",
    '.storybook/stories/badge.stories.tsx': "import { Badge } from '@/components/atoms/button/badge'\nexport default {}\n",
    'app/profile.tsx': "import { Card } from '@/components/molecules/card'\nexport default function Profile() {}\n",
  })
  const before = new Map([['.storybook/stories/card.stories.tsx', "import { Card } from '@/components/molecules/card'\nexport default {}\n"]])
  // The catalog also knows a Button story the capture never took: reached and still declared, it is neither captured nor new.
  const catalog = { ...nativeCatalog, components: [{ id: 'components/atoms/button/button.tsx#Button', variants: [...nativeCatalog.components[0].variants, { storyId: 'atoms-button--disabled', storyFile: '.storybook/stories/button.stories.tsx' }] }, nativeCatalog.components[1]] }
  const declared = [
    { id: 'atoms-badge--default', file: '.storybook/stories/badge.stories.tsx', kind: 'story' },
    { id: 'atoms-button--disabled', file: '.storybook/stories/button.stories.tsx', kind: 'story' },
    { id: 'atoms-button--primary', file: '.storybook/stories/button.stories.tsx', kind: 'story' },
    { id: 'route-profile--signed-in', file: 'app/profile.tsx', kind: 'route' },
    { id: 'screens-settings--default', file: '.storybook/stories/settings.stories.tsx', kind: 'story' },
  ]
  const changed = ['.storybook/stories/badge.stories.tsx', '.storybook/stories/card.stories.tsx', 'app/profile.tsx', 'components/atoms/button/badge.tsx', 'components/atoms/button/button.tsx']
  const selection = sigma.recaptureSelection({ root, layout, catalog, manifest: nativeManifest, changed, before, current: { declared, platforms: ['ios', 'android'] } })
  assert.deepEqual(selection, {
    states: [
      { id: 'atoms-badge--default', platforms: ['ios', 'android'], via: ['.storybook/stories/badge.stories.tsx', 'components/atoms/button/badge.tsx'], added: true },
      { id: 'atoms-button--primary', platforms: ['ios', 'android'], via: ['components/atoms/button/badge.tsx', 'components/atoms/button/button.tsx'] },
      { id: 'route-profile--signed-in', platforms: ['ios', 'android'], via: ['app/profile.tsx', 'components/atoms/button/badge.tsx', 'components/atoms/button/button.tsx'], added: true },
      { id: 'screens-settings--default', platforms: ['ios'], via: ['components/atoms/button/badge.tsx', 'components/atoms/button/button.tsx'] },
    ],
    gone: [{ id: 'molecules-card--basic', platforms: ['ios'], via: ['.storybook/stories/card.stories.tsx', 'components/atoms/button/badge.tsx', 'components/atoms/button/button.tsx'] }],
    unreached: [],
    unmapped: ['tools-probe--boxes'],
    // The Button story the capture never took: reached, still declared.
    uncaptured: [{ id: 'atoms-button--disabled', via: ['components/atoms/button/badge.tsx', 'components/atoms/button/button.tsx'] }],
  })
})

test('a change to a file deeper in one screen recaptures only that screen; a stylesheet a route imports counts', () => {
  const root = nativeApp()
  assert.deepEqual(sigma.recaptureSelection({ root, layout, catalog: nativeCatalog, manifest: nativeManifest, changed: ['app/settings.css', 'utils/format.js'] }).states, [
    { id: 'molecules-card--basic', platforms: ['ios'], via: ['utils/format.js'] },
    { id: 'screens-settings--default', platforms: ['ios'], via: ['app/settings.css', 'utils/format.js'] },
  ])
})

test("a token file or Storybook's preview reaches every story", () => {
  const root = nativeApp()
  for (const changed of ['tailwind.config.ts', '.storybook/preview.tsx']) {
    const selection = sigma.recaptureSelection({ root, layout, catalog: nativeCatalog, manifest: nativeManifest, changed: [changed] })
    assert.deepEqual(
      selection.states.map((state) => [state.id, state.via]),
      [
        ['atoms-button--primary', [changed]],
        ['molecules-card--basic', [changed]],
        ['screens-settings--default', [changed]],
      ],
      changed,
    )
  }
})

test("a web page's state is reached through its page file and every layout above it, imports resolve through tsconfig's paths, and a theme stylesheet reaches every page", () => {
  const root = write(mkdtempSync(path.join(tmpdir(), 'sigma-reach-web-')), {
    'src/app/[lng]/layout.tsx': "import '@/styles/tailwind.css'\nimport { Navbar } from '@/components/navbar'\nexport default function L() {}\n",
    'src/app/[lng]/support/page.tsx': "import { Button } from '@/components/button'\nexport default function P() {}\n",
    'src/app/[lng]/about/page.tsx': 'export default function P() {}\n',
    'src/app/layout.tsx': 'export default function Root() {}\n',
    'src/components/button.tsx': 'export const Button = () => null\n',
    'src/components/navbar.tsx': 'export const Navbar = () => null\n',
    'src/styles/tailwind.css': '@theme {}\n',
    'tsconfig.json': '{\n  // the app resolves @/ into src/, as Next apps do\n  "compilerOptions": { "paths": { "@/*": ["./src/*"], }, },\n}\n',
  })
  const webLayout = fixtureConfig({ routes: { dir: 'src/app' }, components: { dir: 'src/components', levels: [] }, importAlias: '@/', tokens: { ...fixtureConfig().tokens, tailwindConfig: null, themeCss: ['src/styles/tailwind.css'] } })
  const catalog = {
    components: [],
    unmatchedStories: [],
    screens: {
      screens: [
        { id: 'src/app/[lng]/support/page.tsx', file: 'src/app/[lng]/support/page.tsx', variants: [{ storyId: 'en-support--390x844', mappedBy: 'route', storyFile: 'src/app/[lng]/support/page.tsx' }, { storyId: 'fr-support--390x844', mappedBy: 'route', storyFile: 'src/app/[lng]/support/page.tsx' }] },
        { id: 'src/app/[lng]/about/page.tsx', file: 'src/app/[lng]/about/page.tsx', variants: [{ storyId: 'en-about--390x844', mappedBy: 'route', storyFile: 'src/app/[lng]/about/page.tsx' }] },
      ],
    },
  }
  const manifest = manifestOf([
    ['en-support--390x844', 'web'],
    ['fr-support--390x844', 'web'],
    ['en-about--390x844', 'web'],
  ])
  const select = (changed) => sigma.recaptureSelection({ root, layout: webLayout, catalog, manifest, changed }).states.map((state) => state.id)
  assert.deepEqual(select(['src/components/button.tsx']), ['en-support--390x844', 'fr-support--390x844'])
  assert.deepEqual(select(['src/components/navbar.tsx']), ['en-about--390x844', 'en-support--390x844', 'fr-support--390x844'])
  assert.deepEqual(select(['src/app/layout.tsx']), ['en-about--390x844', 'en-support--390x844', 'fr-support--390x844'])
  assert.deepEqual(select(['src/styles/tailwind.css']), ['en-about--390x844', 'en-support--390x844', 'fr-support--390x844'])
})

test('a changed file no state reaches may still change what renders, unless it is clearly not UI: docs, tests and their tools, repository meta', () => {
  const notUi = [
    'README.md',
    'docs/guide.markdown',
    'notes.txt',
    'LICENSE',
    'CHANGELOG',
    'components/atoms/pill/pill.test.tsx',
    'components/atoms/pill/pill.spec.ts',
    'components/__tests__/pill.tsx',
    'components/__mocks__/pill.tsx',
    'components/__snapshots__/pill.test.tsx.snap',
    'e2e/login.ts',
    'tests/helpers.ts',
    'test/setup.js',
    '.github/workflows/ci.yml',
    '.husky/pre-commit',
    '.vscode/settings.json',
    '.gitignore',
    '.gitattributes',
    '.editorconfig',
    '.nvmrc',
    '.prettierrc',
    '.prettierrc.json',
    'prettier.config.js',
    '.prettierignore',
    '.eslintrc.js',
    'eslint.config.mjs',
    'eslint.blocking.config.mjs',
    '.eslintignore',
    'jest.config.js',
    'jest.setup.ts',
    'jest.env.js',
    'vitest.config.ts',
    'vitest.setup.ts',
    'playwright.config.ts',
    '.maestro/login.yaml',
    'test-utils/render.tsx',
    '.claude/settings.json',
    '.cursor/rules/style.mdc',
    'osv-scanner.toml',
    '.gitleaks.toml',
    '.gitleaksignore',
  ]
  const mayRender = [
    'package.json',
    'package-lock.json',
    'app.json',
    'babel.config.js',
    'metro.config.js',
    'tsconfig.json',
    'global.css',
    'patches/react-native+0.80.0.patch',
    'theme/base.css',
    'locales/fr.json',
    'utils/unused.ts',
    'assets/logo.png',
    'components/atoms/pill/pill.stories.tsx',
    'docs.ts',
    'latest/page.tsx',
    'contest/page.tsx',
  ]
  assert.deepEqual(sigma.renderingUnreached([...notUi, ...mayRender]), mayRender)
})

test('the --only pattern a recapture hands the capture matches exactly the selected ids, regex characters escaped', () => {
  const pattern = sigma.onlyPattern(['a.b--1', 'c(d)--2'])
  assert.equal(pattern, '^(?:a\\.b--1|c\\(d\\)--2)$')
  const re = new RegExp(pattern)
  assert.deepEqual(['a.b--1', 'axb--1', 'c(d)--2', 'a.b--10'].map((id) => re.test(id)), [true, false, true, false])
})

// ── the preview: the changed components first, then the screens that render them, capped, on one platform (spec D12) ──

/** The catalog fields the preview reads: each component's file, each screen's components (symbol-level, through barrels). */
const previewCatalog = {
  components: [
    {
      id: 'components/atoms/button/button.tsx#Button',
      file: 'components/atoms/button/button.tsx',
      variants: [
        { storyId: 'atoms-button--primary', storyFile: '.storybook/stories/button.stories.tsx' },
        { storyId: 'atoms-button--ghost', storyFile: '.storybook/stories/button.stories.tsx' },
      ],
    },
    { id: 'components/molecules/card.tsx#Card', file: 'components/molecules/card.tsx', variants: [{ storyId: 'molecules-card--basic', storyFile: '.storybook/stories/card.stories.tsx' }] },
  ],
  screens: {
    screens: [
      {
        id: 'app/settings.tsx',
        file: 'app/settings.tsx',
        components: ['components/atoms/button/button.tsx#Button', 'components/molecules/card.tsx#Card'],
        variants: [
          { storyId: 'screens-settings--default', storyFile: '.storybook/stories/settings.stories.tsx', mappedBy: 'imports-route' },
          { storyId: 'screens-settings--empty', storyFile: '.storybook/stories/settings.stories.tsx', mappedBy: 'imports-route' },
        ],
      },
      { id: 'app/profile.tsx', file: 'app/profile.tsx', components: ['components/atoms/button/button.tsx#Button'], variants: [{ storyId: 'screens-profile--default', storyFile: '.storybook/stories/profile.stories.tsx', mappedBy: 'imports-route' }] },
      { id: 'app/about.tsx', file: 'app/about.tsx', components: ['components/atoms/button/button.tsx#Button'], variants: [] },
    ],
  },
  unmatchedStories: [],
}

const preview = (root, changed, options = {}) =>
  sigma.previewSelection({ root, layout, catalog: previewCatalog, manifest: nativeManifest, changed, platform: 'ios', max: 12, named: [], catalogCurrent: true, ...options })

test("a preview takes the changed component's own stories, then each screen that renders it (its first state), then stops at the cap: the rest is listed, with why", () => {
  const root = nativeApp()
  const button = 'components/atoms/button/button.tsx'
  assert.deepEqual(preview(root, [button], { max: 3 }), {
    states: [
      { id: 'atoms-button--primary', platforms: ['ios'], via: [button], why: 'own story' },
      // Known to the catalog, never captured: captured as new, with no before.
      { id: 'atoms-button--ghost', platforms: ['ios'], via: [button], why: 'own story', added: true },
      { id: 'screens-settings--default', platforms: ['ios'], via: [button], why: 'screen' },
    ],
    left: [{ id: 'screens-profile--default', platforms: ['ios'], via: [button], why: 'screen' }],
    // Reached and not captured again, off the new board until the gate captures them: the primary
    // button's Android capture, and the card, which file reach reaches through the barrel.
    stale: [
      { id: 'atoms-button--primary', platforms: ['android'], via: [button] },
      { id: 'molecules-card--basic', platforms: ['ios'], via: [button] },
    ],
    gone: [],
    unreached: [],
    unmapped: [],
    uncaptured: [],
  })
})

test("a preview leaves out what file reach would add through a barrel: the card imports the button's barrel and has its own story, but renders on no screen of its own", () => {
  const root = nativeApp()
  const ids = preview(root, ['components/atoms/button/button.tsx']).states.map((state) => state.id)
  assert.deepEqual(ids, ['atoms-button--primary', 'atoms-button--ghost', 'screens-settings--default', 'screens-profile--default'])
  assert.ok(sigma.recaptureSelection({ root, layout, catalog: nativeCatalog, manifest: nativeManifest, changed: ['components/atoms/button/button.tsx'] }).states.some((state) => state.id === 'molecules-card--basic'))
})

test('a changed file the catalog does not place (a hook, a util, a stories file) falls back to file reach, every state it reaches by id, captured or not', () => {
  const root = nativeApp()
  const selection = preview(root, ['utils/cn.ts'])
  assert.deepEqual(
    selection.states.map((state) => [state.id, state.why, state.via, state.added === true]),
    [
      ['atoms-button--ghost', 'file reach', ['utils/cn.ts'], true],
      ['atoms-button--primary', 'file reach', ['utils/cn.ts'], false],
      ['molecules-card--basic', 'file reach', ['utils/cn.ts'], false],
      ['screens-settings--default', 'file reach', ['utils/cn.ts'], false],
      ['screens-settings--empty', 'file reach', ['utils/cn.ts'], true],
    ],
  )
  assert.deepEqual(selection.unreached, [])
})

test('a token file reaches every state, capped like the rest', () => {
  const root = nativeApp()
  const selection = preview(root, ['tailwind.config.ts'], { max: 2 })
  assert.deepEqual(selection.states.map((state) => state.id), ['atoms-button--ghost', 'atoms-button--primary'])
  assert.deepEqual(selection.left.map((state) => [state.id, state.why]), [
    ['molecules-card--basic', 'file reach'],
    // Every state the catalog knows, its stories file there or not.
    ['screens-profile--default', 'file reach'],
    ['screens-settings--default', 'file reach'],
    ['screens-settings--empty', 'file reach'],
  ])
})

test('a state a design names is captured whatever the cap: a drawn screen is compared with it, so none may be left out', () => {
  const root = nativeApp()
  const all = preview(root, ['components/atoms/button/button.tsx']).states.map((state) => state.id)
  const named = ['screens-profile--default', all[0]]
  const selection = preview(root, ['components/atoms/button/button.tsx'], { max: 1, named })
  assert.deepEqual(selection.states.map((state) => state.id).sort(), [...named].sort())
  assert.ok(!selection.left.some((state) => named.includes(state.id)) && !(selection.stale ?? []).some((state) => named.includes(state.id) && state.platforms.includes('ios')))
})

test('the states a design names come after the screens; one the catalog does not know is left out, and says so', () => {
  const root = nativeApp()
  const selection = preview(root, ['components/molecules/card.tsx'], { named: ['screens-profile--default', 'molecules-card--basic', 'screens-nowhere--default'] })
  assert.deepEqual(
    selection.states.map((state) => [state.id, state.why, state.via]),
    [
      ['molecules-card--basic', 'own story', ['components/molecules/card.tsx']],
      ['screens-settings--default', 'screen', ['components/molecules/card.tsx']],
      ['screens-profile--default', 'named', []],
    ],
  )
  assert.deepEqual(selection.left, [{ id: 'screens-nowhere--default', platforms: ['ios'], via: [], why: 'not in the catalog' }])
})

test('a component the catalog places but shows nowhere (no story, no screen) falls back to file reach; a file nothing reaches is unreached', () => {
  const root = write(nativeApp(), { 'components/atoms/badge.tsx': 'export const Badge = () => null\n', 'components/molecules/card.tsx': "import { Badge } from '../atoms/badge'\nexport const Card = () => null\n" })
  const catalog = { ...previewCatalog, components: [...previewCatalog.components, { id: 'components/atoms/badge.tsx#Badge', file: 'components/atoms/badge.tsx', variants: [] }] }
  const selection = preview(root, ['components/atoms/badge.tsx', 'utils/unused.ts'], { catalog })
  assert.deepEqual(selection.states.map((state) => [state.id, state.why]), [
    ['molecules-card--basic', 'file reach'],
    ['screens-settings--default', 'file reach'],
    ['screens-settings--empty', 'file reach'],
  ])
  assert.deepEqual(selection.unreached, ['utils/unused.ts'])
})

test('with a catalog that could not be rebuilt from the code, every changed file goes through file reach', () => {
  const root = nativeApp()
  const selection = preview(root, ['components/atoms/button/button.tsx'], { catalogCurrent: false })
  assert.deepEqual(selection.states.map((state) => [state.id, state.why]), [
    ['atoms-button--ghost', 'file reach'],
    ['atoms-button--primary', 'file reach'],
    ['molecules-card--basic', 'file reach'],
    ['screens-settings--default', 'file reach'],
    ['screens-settings--empty', 'file reach'],
  ])
})

test('a selection narrowed to one platform keeps the states on it; what it reached elsewhere is stale, kept off the new board', () => {
  const root = nativeApp()
  const selection = sigma.recaptureSelection({ root, layout, catalog: nativeCatalog, manifest: manifestOf([['atoms-button--primary', 'ios'], ['atoms-button--primary', 'android'], ['molecules-card--basic', 'android']]), changed: ['components/atoms/button/button.tsx'] })
  const narrowed = sigma.narrowToPlatform(selection, 'ios')
  assert.deepEqual(narrowed.states, [{ id: 'atoms-button--primary', platforms: ['ios'], via: ['components/atoms/button/button.tsx'] }])
  assert.deepEqual(narrowed.stale, [
    { id: 'atoms-button--primary', platforms: ['android'], via: ['components/atoms/button/button.tsx'] },
    { id: 'molecules-card--basic', platforms: ['android'], via: ['components/atoms/button/button.tsx'] },
  ])
})
