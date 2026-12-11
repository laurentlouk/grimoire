// grimoire · tests for the code-improvement report (spec D9): from the catalog, the Design System
// flags a layer that imports a higher one, look-alikes (components that render the same tree) and
// unused components, on each component's README and in the system's. It changes no code.
//   Run:  node tools/sigma/tests/improve.test.mjs
// Needs Sigma's dependencies (npm ci --prefix tools/sigma); skips without them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { NEEDS_DEPS, sigma } from './support.mjs'
import { appRepo, git } from './gate-support.mjs'
import { filesUnder, init, initCapture, initHub, node, text } from './canvas-support.mjs'

const write = (root, file, content) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  writeFileSync(path.join(root, file), content)
}

const STORY = (level, name) => `import { ${name} } from "../../../components/${level}/${name.toLowerCase()}";

type Meta<P> = { title: string; component: (props: P) => unknown };

const ${name}Meta: Meta<{ label: string }> = { title: "${level[0].toUpperCase()}${level.slice(1)}/${name}", component: ${name} };

export default ${name}Meta;

export const Default = { args: { label: "one" } };
`

/**
 * The fixture app's components replaced by one of each case, every other one used:
 *   Badge, an atom whose file imports Card, a molecule: a layer that imports a higher one;
 *   Chip and Tag, two atoms drawn with the same tree: look-alikes;
 *   Spare, an atom nothing imports: unused.
 * `more` adds components (each `[level, name, body, imports]`), stories, files, and the home screen's
 * imports and elements.
 */
function oneOfEachApp(more = {}) {
  const app = appRepo()
  for (const gone of ['components/atoms/pill', 'components/atoms/icon', 'components/molecules', 'components/organisms', 'components/themed.tsx', '.storybook/stories']) rmSync(path.join(app, gone), { recursive: true, force: true })
  const component = (level, name, body, imports = '') => {
    const folder = `components/${level}/${name.toLowerCase()}`
    write(app, `${folder}/${name.toLowerCase()}.tsx`, `${imports}export const ${name} = ({ label }: { label: string }) => ${body};\n`)
    write(app, `${folder}/index.ts`, `export * from "./${name.toLowerCase()}";\n`)
  }
  const withText = 'import { Text } from "../text";\n\n'
  component('molecules', 'Card', '<div className="p-4">{label}</div>')
  component('atoms', 'Badge', '<Card label={label} />', 'import { Card } from "../../molecules/card";\n\n')
  component('atoms', 'Chip', '<div className="rounded p-1"><Text>{label}</Text></div>', withText)
  component('atoms', 'Tag', '<div className="rounded p-1"><Text>{label}</Text></div>', withText)
  component('atoms', 'Spare', '<div>{label}</div>')
  for (const [level, name, body, imports] of more.components ?? []) component(level, name, body, imports ?? withText)
  for (const name of ['Chip', 'Tag', ...(more.stories ?? [])]) write(app, `.storybook/stories/atoms/${name.toLowerCase()}.stories.tsx`, STORY('atoms', name))
  for (const [file, content] of Object.entries(more.files ?? {})) write(app, file, content)
  const imports = ['Badge', 'Chip', 'Tag', ...(more.used ?? [])].map((name) => `import { ${name} } from "../components/atoms/${name.toLowerCase()}";`)
  const elements = ['Badge', 'Chip', 'Tag', ...(more.used ?? [])].map((name) => `      <${name} label="x" />`)
  write(
    app,
    'app/home.tsx',
    `${[...imports, 'import { Card } from "../components/molecules/card";', ...(more.homeImports ?? [])].join('\n')}

export default function Home() {
  return (
    <div>
${[...elements, '      <Card label="c" />', ...(more.homeElements ?? []).map((element) => `      ${element}`)].join('\n')}
    </div>
  );
}
`,
  )
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'one of each')
  return app
}

const WINDOW_BOX = { x: 0, y: 0, width: 390, height: 40 }
/** A story's tree: the component's own box, of `style`, around `inside` (a text drawn through Text by default). */
const drawn = (owner, style, inside = text([owner, 'Text'], 'one', { x: 4, y: 4, width: 32, height: 16 })) =>
  node('RCTView', [], {}, { box: WINDOW_BOX, children: [node('RCTView', [owner], style, { box: { x: 0, y: 0, width: 40, height: 24 }, children: [inside] })] })
const ROUNDED = { borderRadius: 4, padding: 4 }

const TREES = { 'atoms-chip--default': drawn('Chip', ROUNDED), 'atoms-tag--default': drawn('Tag', ROUNDED) }
const capital = (word) => word.replace(/^./, (c) => c.toUpperCase())
const titlesOf = (trees) => Object.fromEntries(Object.keys(trees).map((id) => [id, [`Atoms/${capital(id.slice('atoms-'.length, id.indexOf('--')))}`, capital(id.slice(id.indexOf('--') + 2))]]))

/** The lines of a README's "Code improvements" section; null when it has none. */
const improvementsOf = (readme) => {
  const at = readme.indexOf('\n## Code improvements\n')
  if (at < 0) return null
  const rest = readme.slice(at + '\n## Code improvements\n'.length)
  const end = rest.indexOf('\n## ')
  return (end < 0 ? rest : rest.slice(0, end)).split('\n').filter((line) => line !== '')
}

const NOTE = "Sigma flags what the code's arrangement could improve. It changes no code: each fix is the owner's choice."
const LAYER = '- **Layer:** Badge, in atoms, imports Card, in molecules: a higher layer.'
const LOOK_ALIKE = '- **Look-alike:** Chip and Tag draw the same tree: likely duplicates.'
/** What every Unused flag ends with: what does not count as a use. */
const NOT_A_USE = 'a component only stories, config or native code reach counts as unused.'
const UNUSED = `- **Unused:** nothing imports Spare, stories and tests aside; ${NOT_A_USE}`

const systemOf = (hub) => path.join(hub, 'sigma', 'design', 'mobile', 'system', 'project')
const readmeOf = (hub, name) => readFileSync(path.join(systemOf(hub), ...(name === null ? [] : ['components', name]), 'README.md'), 'utf8')

test('a fixture with one layer break, one pair of look-alikes and one unused component gets exactly those three flags, on each component and in the system, and no code changes', { skip: NEEDS_DEPS }, async () => {
  const app = oneOfEachApp()
  const { hub, dir } = initHub(app)
  const code = new Map(filesUnder(app).filter((file) => !file.startsWith('.git/') && !file.startsWith('node_modules')).map((file) => [file, readFileSync(path.join(app, file), 'utf8')]))
  const { report } = await init(hub, initCapture(dir, app, [], { trees: TREES, titles: titlesOf(TREES), failed: [] }))
  assert.equal(report.status, 'done', JSON.stringify(report))

  assert.deepEqual(improvementsOf(readmeOf(hub, null)), [NOTE, LAYER, LOOK_ALIKE, UNUSED])
  const components = readdirSync(path.join(systemOf(hub), 'components'), { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name !== 'Cover').map((entry) => entry.name).sort()
  assert.deepEqual(components, ['Badge', 'Card', 'Chip', 'Spare', 'Tag', 'Text'])
  assert.deepEqual(Object.fromEntries(components.map((name) => [name, improvementsOf(readmeOf(hub, name))])), {
    Badge: [NOTE, LAYER],
    Card: null,
    Chip: [NOTE, LOOK_ALIKE],
    Spare: [NOTE, UNUSED],
    Tag: [NOTE, LOOK_ALIKE],
    Text: null,
  })

  // A report only: the app's code is as it was.
  assert.deepEqual(git(app, 'status', '--porcelain'), '')
  for (const [file, content] of code) assert.equal(readFileSync(path.join(app, file), 'utf8'), content, file)
})

test('look-alikes render the same tree, from the Default story, wherever it is placed: three that do are one flag; one that draws no box of its own, two bare wrappers, and two wrappers around different components are none', { skip: NEEDS_DEPS }, async () => {
  const bare = (name) => ['atoms', name, '<div><Text>{label}</Text></div>']
  const app = oneOfEachApp({
    components: [
      ['atoms', 'Pip', '<div className="rounded p-1"><Text>{label}</Text></div>'],
      ['atoms', 'Nub', '<Text>{label}</Text>'],
      bare('Plain'),
      bare('Simple'),
      ['atoms', 'Ring', '<div className="border"><Text>{label}</Text></div>'],
      ['atoms', 'Dot', '<div />', ''],
      ['atoms', 'Halo', '<div className="border"><Dot label={label} /></div>', 'import { Dot } from "../dot";\n\n'],
    ],
    stories: ['Pip', 'Nub', 'Plain', 'Simple', 'Ring', 'Halo'],
    used: ['Pip', 'Nub', 'Plain', 'Simple', 'Ring', 'Halo'],
    files: {
      // Tag's first story is Disabled: its Default story is the one compared.
      '.storybook/stories/atoms/tag.stories.tsx': STORY('atoms', 'Tag').replace('export const Default', 'export const Disabled = { args: { label: "off" } };\n\nexport const Default'),
    },
  })
  const { hub, dir } = initHub(app)
  const trees = {
    ...TREES,
    'atoms-tag--disabled': drawn('Tag', { borderRadius: 12, padding: 4, backgroundColor: '#eeeeee' }),
    // Pip's story places it apart from the others: where it sits is not what it draws.
    'atoms-pip--default': drawn('Pip', { ...ROUNDED, marginTop: 12, alignSelf: 'center', width: 60 }),
    // Nub draws only its text, through Text: the same content as Chip's, and no box of its own.
    'atoms-nub--default': node('RCTView', [], {}, { box: WINDOW_BOX, children: [text(['Nub', 'Text'], 'one', { x: 4, y: 4, width: 32, height: 16 })] }),
    'atoms-plain--default': drawn('Plain', {}),
    'atoms-simple--default': drawn('Simple', {}),
    'atoms-ring--default': drawn('Ring', { borderWidth: 1 }),
    'atoms-halo--default': drawn('Halo', { borderWidth: 1 }, node('RCTView', ['Halo', 'Dot'], { width: 4, height: 4 }, { box: { x: 4, y: 4, width: 4, height: 4 } })),
  }
  await init(hub, initCapture(dir, app, [], { trees, titles: titlesOf(trees), failed: [] }))
  assert.deepEqual(improvementsOf(readmeOf(hub, null)), [NOTE, LAYER, '- **Look-alike:** Chip, Pip and Tag draw the same tree: likely duplicates.', UNUSED])
  for (const name of ['Nub', 'Plain', 'Simple', 'Ring', 'Halo', 'Dot']) assert.equal(improvementsOf(readmeOf(hub, name)), null, name)
})

test('a use is an import read: through a barrel, the alias, a namespace, `import()` or `require()` of a literal, or inside a default export; a file that only exports an import again uses nothing, and a component only unused ones import is unused too', { skip: NEEDS_DEPS }, async () => {
  const app = oneOfEachApp({
    components: [
      ['atoms', 'Glow', '<div>{label}</div>', ''],
      ['atoms', 'Beacon', '<div>{label}</div>', ''],
      ['atoms', 'Hush', '<div>{label}</div>', ''],
      ['atoms', 'Lone', '<div>{label}</div>', ''],
      ['atoms', 'Lazy', '<Deep label={label} />', 'import { Deep } from "../deep";\n\n'],
      ['atoms', 'Deep', '<div>{label}</div>', ''],
      ['atoms', 'Req', '<div>{label}</div>', ''],
      ['atoms', 'Shiny', '<div>{label}</div>', ''],
      ['atoms', 'Wrapped', '<div>{label}</div>', ''],
      ['atoms', 'Muted', '<div>{label}</div>', ''],
    ],
    files: {
      // Spare, unused, is now Lone's only importer.
      'components/atoms/spare/spare.tsx': 'import { Lone } from "../lone";\n\nexport const Spare = ({ label }: { label: string }) => <Lone label={label} />;\n',
      // A kit that passes Hush on: nobody imports the kit, so nothing uses Hush.
      'utils/kit.ts': 'import { Hush } from "../components/atoms/hush";\n\nexport { Hush };\n',
      // Loaded on demand as React.lazy does (its default export), and through require(): Lazy, Deep under it, and Req are used.
      'components/atoms/lazy/lazy.tsx': 'import { Deep } from "../deep";\n\nexport const Lazy = ({ label }: { label: string }) => <Deep label={label} />;\n\nexport default Lazy;\n',
      'utils/lazy.ts': 'const React = { lazy: (load: () => Promise<unknown>) => load };\n\nexport const LazyPanel = React.lazy(() => import("../components/atoms/lazy/lazy"));\n',
      'utils/req.ts': 'declare const require: (name: string) => unknown;\n\nexport const loaded = require("../components/atoms/req");\n',
      // Read inside a default export: a use. Exported as the default, alone: passed on, as Hush is.
      'utils/panel.tsx': 'import { Shiny } from "../components/atoms/shiny";\n\nexport default () => <Shiny label="s" />;\n',
      'utils/memo.tsx': 'import { Wrapped } from "../components/atoms/wrapped";\n\nconst memo = (component: unknown) => component;\n\nexport default memo(Wrapped);\n',
      'utils/default-kit.ts': 'import { Muted } from "../components/atoms/muted";\n\nexport default Muted;\n',
    },
    homeImports: ['import { Glow } from "@/components/atoms/glow";', 'import * as Beacons from "../components/atoms/beacon";'],
    homeElements: ['<Glow label="g" />', '<Beacons.Beacon label="b" />'],
  })
  const { hub, dir } = initHub(app)
  await init(hub, initCapture(dir, app, [], { trees: TREES, titles: titlesOf(TREES), failed: [] }))
  assert.deepEqual(improvementsOf(readmeOf(hub, null)), [
    NOTE,
    LAYER,
    LOOK_ALIKE,
    `- **Unused:** nothing imports Hush, stories and tests aside; ${NOT_A_USE}`,
    `- **Unused:** only components nothing uses import Lone (Spare), stories and tests aside; ${NOT_A_USE}`,
    `- **Unused:** nothing imports Muted, stories and tests aside; ${NOT_A_USE}`,
    UNUSED,
  ])
  for (const name of ['Glow', 'Beacon', 'Lazy', 'Deep', 'Req', 'Shiny', 'Wrapped']) assert.equal(improvementsOf(readmeOf(hub, name)), null, name)
})

/** A catalog entry as the report reads it. */
const entry = (name, level, { file = `components/${level}/${name.toLowerCase()}.tsx`, composes = [], usedBy = [] } = {}) => ({ id: `${file}#${name}`, name, level, file, composes, usedBy })
const COMPONENT = (e) => ({ name: e.name, entry: e, styled: false, look: null })
const LAYOUT = { levels: ['atoms', 'molecules', 'organisms'], routesDir: 'src/app' }
const used = [{ file: 'src/screens/home.tsx', componentIds: [] }]

test('the levels rank low to high in the config’s order; `other`, a level it does not name and a route page are never a layer break', { skip: NEEDS_DEPS }, () => {
  const card = entry('Card', 'molecules', { usedBy: used })
  const list = entry('List', 'organisms', { usedBy: used })
  const flags = sigma.codeImprovements(
    [
      entry('Badge', 'atoms', { composes: [card.id, list.id], usedBy: used }),
      entry('Panel', 'organisms', { composes: [card.id], usedBy: used }),
      entry('Loose', 'other', { file: 'components/loose.tsx', composes: [list.id], usedBy: used }),
      entry('Widget', 'widgets', { composes: [list.id], usedBy: used }),
      entry('Page', 'routes', { file: 'src/app/page.tsx', composes: [list.id] }),
      card,
      list,
    ].map(COMPONENT),
    LAYOUT,
  )
  assert.deepEqual(flags.map((flag) => [flag.kind, flag.components, flag.text]), [['layer', ['Badge'], 'Badge, in atoms, imports Card, in molecules and List, in organisms: a higher layer.']])
})

test('a route page is never unused: the framework loads it, by its level or by its file under the routes folder; what it imports is used, a cycle nothing else imports is not', { skip: NEEDS_DEPS }, () => {
  const page = entry('Page', 'routes', { file: 'src/app/page.tsx' })
  const layout = entry('Shell', 'other', { file: 'src/app/(group)/shell.tsx' })
  const ping = entry('Ping', 'atoms', { usedBy: [{ file: 'components/atoms/pong.tsx', componentIds: ['components/atoms/pong.tsx#Pong'] }] })
  const pong = entry('Pong', 'atoms', { usedBy: [{ file: 'components/atoms/ping.tsx', componentIds: [ping.id] }] })
  const hero = entry('Hero', 'atoms', { usedBy: [{ file: page.file, componentIds: [page.id] }] })
  const flags = sigma.codeImprovements([page, layout, ping, pong, hero].map(COMPONENT), LAYOUT)
  assert.deepEqual(flags.map((flag) => [flag.kind, flag.components]), [
    ['unused', ['Ping']],
    ['unused', ['Pong']],
  ])
})

test('a dynamic import uses what is read of the module: a destructuring, a member, a `.then` reader; React.lazy its default; a `require` the file declares itself loads nothing', { skip: NEEDS_DEPS }, async () => {
  const parts = ['Fern', 'Moss', 'Reed', 'Kelp', 'Sedge', 'Weed']
  const app = oneOfEachApp({
    components: [...parts, 'Pine'].map((name) => ['atoms', name, '<div>{label}</div>', '']),
    files: {
      // A barrel of six: each loader below reads one of them, and nothing reads Weed.
      'utils/parts.ts': parts.map((name) => `export { ${name} } from "../components/atoms/${name.toLowerCase()}";`).join('\n') + '\n',
      'utils/await.ts': 'export const load = async () => {\n  const { Fern } = await import("./parts");\n  return Fern;\n};\n',
      'utils/member.ts': 'export const load = async () => (await import("./parts")).Sedge;\n',
      'utils/then.ts': 'export const load = () => import("./parts").then((module) => module.Moss);\n',
      'utils/then-pick.ts': 'export const load = () => import("./parts").then(({ Reed }) => Reed);\n',
      'utils/require-pick.ts': 'declare const require: (name: string) => { Kelp: unknown };\n\nexport const { Kelp } = require("./parts");\n',
      // A require of the file's own: no module is loaded.
      'utils/own-require.ts': 'const require = (name: string) => name;\n\nexport const own = require("../components/atoms/pine");\n',
    },
  })
  const { hub, dir } = initHub(app)
  await init(hub, initCapture(dir, app, [], { trees: TREES, titles: titlesOf(TREES), failed: [] }))
  assert.deepEqual(improvementsOf(readmeOf(hub, null)), [
    NOTE,
    LAYER,
    LOOK_ALIKE,
    `- **Unused:** nothing imports Pine, stories and tests aside; ${NOT_A_USE}`,
    UNUSED,
    `- **Unused:** nothing imports Weed, stories and tests aside; ${NOT_A_USE}`,
  ])
})

test('a type wrapper around the default export is still a pass-on: `as`, `satisfies` and `!`', { skip: NEEDS_DEPS }, async () => {
  const app = oneOfEachApp({
    components: ['Ash', 'Oak', 'Elm'].map((name) => ['atoms', name, '<div>{label}</div>', '']),
    files: {
      'utils/as-kit.ts': 'import { Ash } from "../components/atoms/ash";\n\nexport default (Ash as unknown);\n',
      'utils/satisfies-kit.ts': 'import { Oak } from "../components/atoms/oak";\n\nexport default Oak satisfies unknown;\n',
      'utils/bang-kit.ts': 'import { Elm } from "../components/atoms/elm";\n\nexport default Elm!;\n',
    },
  })
  const { hub, dir } = initHub(app)
  await init(hub, initCapture(dir, app, [], { trees: TREES, titles: titlesOf(TREES), failed: [] }))
  assert.deepEqual(improvementsOf(readmeOf(hub, null)), [
    NOTE,
    LAYER,
    LOOK_ALIKE,
    ...['Ash', 'Elm', 'Oak'].map((name) => `- **Unused:** nothing imports ${name}, stories and tests aside; ${NOT_A_USE}`),
    UNUSED,
  ])
})

test('what a component renders sets its place in the story aside, but a native host drawn at its root keeps its size', { skip: NEEDS_DEPS }, () => {
  const context = { componentNamed: (owner) => (owner === 'Knob' ? { id: 'components/atoms/knob.tsx#Knob' } : null), designName: (id) => id.split('#')[1] }
  const look = (style, type = 'RCTView') => sigma.renderedLookOf({ node: node(type, ['Knob'], style), at: 0 }, context)
  // A box: where it sits and how wide the story makes it are aside.
  assert.equal(look({ padding: 4, marginTop: 12, width: 60 }), look({ padding: 4 }))
  assert.notEqual(look({ padding: 4 }), look({ padding: 8 }))
  // A native control: its size is what it draws.
  assert.notEqual(look({ width: 40, height: 20, marginTop: 12 }, 'RCTSwitch'), look({ width: 60, height: 30 }, 'RCTSwitch'))
  assert.equal(look({ width: 40, height: 20, marginTop: 12 }, 'RCTSwitch'), look({ width: 40, height: 20 }, 'RCTSwitch'))
})

test('on the web, an element with words of its own is a text, never a styled box, and the elements in it are still walked (spec 2026-12-11 W9)', { skip: NEEDS_DEPS }, () => {
  const ids = { Note: 'src/note.tsx#Note', Badge: 'src/badge.tsx#Badge' }
  const context = { componentNamed: (owner) => (owner in ids ? { id: ids[owner] } : null), designName: (id) => id.split('#')[1], web: true }
  const el = (type, owners, style, text, children = []) => ({ type, testID: null, className: null, style, text, owners, box: { x: 0, y: 0, width: 40, height: 10 }, children })
  const ink = { color: 'rgb(17, 24, 39)', fontSize: 16 }
  // A paragraph and its link: words in a style, no box of the component's own.
  const paragraph = el('p', ['Note'], ink, 'Read the', [el('a', ['Note'], ink, 'terms')])
  assert.equal(sigma.styledBoxOf({ node: paragraph, at: 0 }, context), false)
  // A badge with a fill inside it is one.
  assert.equal(sigma.styledBoxOf({ node: { ...paragraph, children: [...paragraph.children, el('span', ['Note'], { backgroundColor: 'rgb(220, 0, 0)' }, null)] }, at: 0 }, context), true)
  // A component started inside the paragraph is part of its look.
  const withBadge = { ...paragraph, children: [el('a', ['Note', 'Badge'], ink, 'terms')] }
  assert.notEqual(sigma.renderedLookOf({ node: withBadge, at: 0 }, context), sigma.renderedLookOf({ node: paragraph, at: 0 }, context))
})
