// grimoire · tests for the code-improvement report (spec D9): from the catalog, the Design System
// flags a layer that imports a higher one, look-alikes (components that draw the same boxes) and
// unused components, on each component's README and in the system's. It changes no code.
//   Run:  node tools/sigma/tests/improve.test.mjs
// Needs Sigma's dependencies (npm ci --prefix tools/sigma); skips without them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { NEEDS_DEPS } from './support.mjs'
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
 *   Chip and Tag, two atoms drawn with the same boxes: look-alikes;
 *   Spare, an atom no file imports: unused.
 */
function oneOfEachApp() {
  const app = appRepo()
  for (const gone of ['components/atoms/pill', 'components/atoms/icon', 'components/molecules', 'components/organisms', 'components/themed.tsx', '.storybook/stories']) rmSync(path.join(app, gone), { recursive: true, force: true })
  const component = (level, name, body, imports = '') => {
    const folder = `components/${level}/${name.toLowerCase()}`
    write(app, `${folder}/${name.toLowerCase()}.tsx`, `${imports}export const ${name} = ({ label }: { label: string }) => ${body};\n`)
    write(app, `${folder}/index.ts`, `export * from "./${name.toLowerCase()}";\n`)
  }
  component('molecules', 'Card', '<div className="p-4">{label}</div>')
  component('atoms', 'Badge', '<Card label={label} />', 'import { Card } from "../../molecules/card";\n\n')
  component('atoms', 'Chip', '<div className="rounded p-1"><Text>{label}</Text></div>', 'import { Text } from "../text";\n\n')
  component('atoms', 'Tag', '<div className="rounded p-1"><Text>{label}</Text></div>', 'import { Text } from "../text";\n\n')
  component('atoms', 'Spare', '<div>{label}</div>')
  write(app, '.storybook/stories/atoms/chip.stories.tsx', STORY('atoms', 'Chip'))
  write(app, '.storybook/stories/atoms/tag.stories.tsx', STORY('atoms', 'Tag'))
  write(
    app,
    'app/home.tsx',
    `import { Badge } from "../components/atoms/badge";
import { Card } from "../components/molecules/card";
import { Chip } from "../components/atoms/chip";
import { Tag } from "../components/atoms/tag";

export default function Home() {
  return (
    <div>
      <Badge label="b" />
      <Card label="c" />
      <Chip label="x" />
      <Tag label="y" />
    </div>
  );
}
`,
  )
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'one of each')
  return app
}

/** A story's tree: the component's own box, rounded and padded, around a text it draws through Text. */
const drawn = (owner, label) =>
  node('RCTView', [], {}, {
    box: { x: 0, y: 0, width: 390, height: 40 },
    children: [node('RCTView', [owner], { borderRadius: 4, padding: 4 }, { box: { x: 0, y: 0, width: 40, height: 24 }, children: [text([owner, 'Text'], label, { x: 4, y: 4, width: 32, height: 16 })] })],
  })

const TREES = { 'atoms-chip--default': drawn('Chip', 'one'), 'atoms-tag--default': drawn('Tag', 'two') }
const TITLES = { 'atoms-chip--default': ['Atoms/Chip', 'Default'], 'atoms-tag--default': ['Atoms/Tag', 'Default'] }

/** The lines of a README's "Code improvements" section; null when it has none. */
const improvementsOf = (readme) => {
  const at = readme.indexOf('\n## Code improvements\n')
  if (at < 0) return null
  const rest = readme.slice(at + '\n## Code improvements\n'.length)
  const end = rest.indexOf('\n## ')
  return (end < 0 ? rest : rest.slice(0, end)).split('\n').filter((line) => line !== '')
}

const LAYER = '- **Layer:** Badge, in atoms, imports Card, in molecules: a higher layer.'
const LOOK_ALIKE = '- **Look-alike:** Chip and Tag draw the same boxes: likely duplicates.'
const NOTE = "Sigma flags what the code's arrangement could improve. It changes no code: each fix is the owner's choice."
const UNUSED = '- **Unused:** no file imports Spare, stories and tests aside.'

test('a fixture with one layer break, one pair of look-alikes and one unused component gets exactly those three flags, on each component and in the system, and no code changes', { skip: NEEDS_DEPS }, async () => {
  const app = oneOfEachApp()
  const { hub, dir } = initHub(app)
  const code = new Map(filesUnder(app).filter((file) => !file.startsWith('.git/') && !file.startsWith('node_modules')).map((file) => [file, readFileSync(path.join(app, file), 'utf8')]))
  const { report } = await init(hub, initCapture(dir, app, [], { trees: TREES, titles: TITLES, failed: [] }))
  assert.equal(report.status, 'done', JSON.stringify(report))

  const system = path.join(hub, 'sigma', 'design', 'mobile', 'system', 'project')
  assert.deepEqual(improvementsOf(readFileSync(path.join(system, 'README.md'), 'utf8')), [NOTE, LAYER, LOOK_ALIKE, UNUSED])

  const components = readdirSync(path.join(system, 'components'), { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name !== 'Cover').map((entry) => entry.name).sort()
  assert.deepEqual(components, ['Badge', 'Card', 'Chip', 'Spare', 'Tag', 'Text'])
  const flagged = Object.fromEntries(components.map((name) => [name, improvementsOf(readFileSync(path.join(system, 'components', name, 'README.md'), 'utf8'))]))
  assert.deepEqual(flagged, {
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

test('a component with nothing to flag has no section, and a component that draws no box of its own is no look-alike', { skip: NEEDS_DEPS }, async () => {
  const app = oneOfEachApp()
  const { hub, dir } = initHub(app)
  // Chip and Tag draw only their text: no box of their own to compare.
  const bare = (owner, label) => node('RCTView', [], {}, { box: { x: 0, y: 0, width: 390, height: 40 }, children: [text([owner], label, { x: 0, y: 0, width: 32, height: 16 })] })
  await init(hub, initCapture(dir, app, [], { trees: { 'atoms-chip--default': bare('Chip', 'one'), 'atoms-tag--default': bare('Tag', 'two') }, titles: TITLES, failed: [] }))
  const system = path.join(hub, 'sigma', 'design', 'mobile', 'system', 'project')
  assert.deepEqual(improvementsOf(readFileSync(path.join(system, 'README.md'), 'utf8')).slice(1), [LAYER, UNUSED])
  assert.equal(improvementsOf(readFileSync(path.join(system, 'components', 'Chip', 'README.md'), 'utf8')), null)
})
