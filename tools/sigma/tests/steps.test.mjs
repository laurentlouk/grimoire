// grimoire · tests for the gate and the refresh going step by step (spec 2026-12-17-sigma-own-first):
// the changed code's own states first; when one changed, the states that use it listed at risk, for
// the AI to pick from; what was not checked said. For any kind of change, not only a component's.
//   Run:  node tools/sigma/tests/steps.test.mjs
// The capture and gh are fakes: no device, no browser, no GitHub.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { NEEDS_DEPS, SIGMA, sigma } from './support.mjs'
import { appRepo, changeCode, fakeCapture, fakeGh, failingCapture, git, hubOver, readJson, rounderPill, stateTree, stoppingCapture, widerTabs, writeCapture } from './gate-support.mjs'

const PILL = 'components/atoms/pill/pill.tsx'
const PILL_INDEX = 'components/atoms/pill/index.ts'
const TABS_FILE = 'components/molecules/toggle-tabs/toggle-tabs.tsx'
const CN = 'utils/cn.ts'
const PILL_ID = 'atoms-pill--time'
const TABS_ID = 'molecules-toggletabs--first-active'
const MAIN_AT = new Date('2026-12-16T09:30:00.000Z')
const AT = new Date('2026-12-17T10:00:00.000Z')
const WHY = 'the tabs hold a Pill in a tight row'

/** Commits every change of the app's checkout. */
const commit = (app, message) => {
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', message)
  return git(app, 'rev-parse', 'HEAD')
}

/** main captured on iOS (the Pill's story and the tabs, which are made of it), built and baselined; then a branch that makes `change`, committed. */
async function prWith(change, { max = null } = {}) {
  const app = appRepo()
  const { hub, dir, out } = hubOver(app)
  if (max !== null) {
    const file = path.join(hub, 'grimoire.config.json')
    const config = readJson(file)
    writeFileSync(file, JSON.stringify({ ...config, sigma: { ...config.sigma, preview: { max } } }))
  }
  writeCapture(dir, app)
  await sigma.runHubBuild({ hub })
  await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => MAIN_AT })
  const main = git(app, 'rev-parse', 'HEAD')
  git(app, 'checkout', '-qb', 'work')
  change(app)
  commit(app, 'the change')
  return { app, hub, dir, out, main }
}

const options = (overrides) => ({
  app: null,
  ref: 'main',
  lockWait: 0,
  lockDir: path.join(mkdtempSync(path.join(tmpdir(), 'sigma-steps-lock-')), 'gate.lock'),
  pid: process.pid,
  gh: fakeGh([]),
  exec: async () => assert.fail('nothing is published for a local target'),
  now: () => AT,
  log: () => {},
  ...overrides,
})
const gate = (hub, capture, overrides = {}) => sigma.runGate({ hub, ...options({ capture, ...overrides }) })
const pick = (states, why = WHY) => ({ check: { states, why } })
/** The stories each call of the capture took: `took <id>` (gate-support.mjs, stoppingCapture), and each call's own pattern. */
const askedFor = (calls) => calls.map((call) => (typeof call === 'string' ? call : call[call.indexOf('--only') + 1]))
const only = (...ids) => `^(?:${ids.join('|')})$`
/** A capture whose states draw what main drew: the code changed, the look did not. */
const unchanged = (dir, app, calls) => stoppingCapture(dir, app, calls, { suffix: 'main' })
const stampOf = (app) => readFileSync(path.join(app, '.sigma-green'), 'utf8')
const notesOn = (report) => report.notes.filter((note) => !note.includes('never captured'))

test('a component whose own story draws as main does: nothing that uses it is captured, and the gate stamps', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prWith(rounderPill)
  const calls = []
  const report = await gate(hub, unchanged(dir, app, calls))
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(askedFor(calls), [only(PILL_ID), `took ${PILL_ID}`])
  assert.deepEqual(notesOn(report), ["mobile: the changed code's own state did not change, so the state that uses it was not captured"])
  assert.equal(stampOf(app).includes('check:'), false)
  assert.equal(existsSync(path.join(dir, 'gate-check.json')), false)
})

test('a component whose own story changed: the gate stops with no stamp and lists what uses it, with what changed, for the AI to pick from; the pick alone is then captured', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, out, main } = await prWith(rounderPill)
  const calls = []
  const capture = stoppingCapture(dir, app, calls)
  const list = path.join(dir, 'gate-check.json')
  const command = (states) => `  node ${SIGMA} gate --hub ${hub} --app mobile --check ${states} --why '<one line>'`
  const first = await gate(hub, capture)
  assert.deepEqual([first.status, first.message], [
    'choose',
    [
      'mobile: 1 state uses what changed, and none was captured again: choose which to check. No stamp yet.',
      "What changed in the own states of the PR's code (1 of 1):",
      `  ios/${PILL_ID}`,
      `    RCTText: text "${PILL_ID}@main" → "${PILL_ID}@pr"`,
      'At risk, the nearest first:',
      `  ${TABS_FILE}: ${TABS_ID}`,
      `All of it, with the trees and the pictures: ${list}`,
      'Read what changed and the code that uses it. Name the states it may break, at most 12:',
      command("'<state>,<state>'"),
      'When it can break none:',
      command('none'),
    ].join('\n'),
  ])
  assert.deepEqual(askedFor(calls), [only(PILL_ID), `took ${PILL_ID}`])
  assert.equal(existsSync(path.join(app, '.sigma-green')), false)
  const { versionKey, config, baseline, ...choice } = readJson(list)
  assert.deepEqual([typeof versionKey, typeof config, baseline], ['string', 'string', `${main} ${MAIN_AT.toISOString()}`])
  const tree = (folder) => path.join(folder, 'trees', 'ios', `${PILL_ID}.json`)
  assert.deepEqual(choice, {
    version: 1,
    max: 12,
    changed: [{ state: PILL_ID, platform: 'ios', changes: [`RCTText: text "${PILL_ID}@main" → "${PILL_ID}@pr"`], before: tree(path.join(out, 'baseline', 'mobile')), after: tree(dir), picture: path.join(dir, 'images', `${PILL_ID}@pr.png`) }],
    loose: [],
    // Two imports away: through the Pill's index.
    atRisk: [{ file: TABS_FILE, steps: 2, states: [TABS_ID], uses: [PILL] }],
  })
  for (const file of [choice.changed[0].before, choice.changed[0].after, choice.changed[0].picture]) assert.equal(existsSync(file), true, file)

  calls.length = 0
  const second = await gate(hub, capture, pick([TABS_ID]))
  assert.equal(second.status, 'stamped', second.message)
  assert.deepEqual(askedFor(calls), [only(PILL_ID, TABS_ID), `took ${TABS_ID}`], 'the own state is not taken again')
  assert.deepEqual(notesOn(second), [`mobile: 1 state at risk, 1 checked (${TABS_ID} changed): ${WHY}.`])
  assert.equal(stampOf(app), `${git(app, 'rev-parse', 'HEAD^{tree}')}\napps: mobile\npreview: ${path.join(out, 'index.html')}\nat: 2026-12-17T10:00:00.000Z\ncheck: mobile: 1 of 1 states at risk (${TABS_ID}): ${WHY}\n`)
  const record = readJson(path.join(dir, 'recaptures', 'latest.json'))
  assert.deepEqual([record.since, record.states.map((state) => state.id), record.check], [main, [PILL_ID, TABS_ID], { atRisk: 1, picked: [TABS_ID], why: WHY, left: [] }])
  assert.deepEqual(readJson(path.join(dir, 'manifest.json')).stories.map((story) => story.image.hash), [`${PILL_ID}@pr`, `${TABS_ID}@pr`])
  assert.equal(existsSync(list), false, 'the list goes with the stamp')
})

test('the AI may pick none: no capture runs, the gate stamps, and what nobody looked at is said', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prWith(rounderPill)
  await gate(hub, stoppingCapture(dir, app, []))
  const report = await gate(hub, async () => assert.fail('nothing is left to capture'), pick([], 'a radius moves nothing around it'))
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(notesOn(report), ['mobile: 1 state at risk, none checked: a radius moves nothing around it. Nobody looked at it: it keeps main\'s capture.'])
  assert.match(stampOf(app), /\ncheck: mobile: 0 of 1 states at risk: a radius moves nothing around it\n$/)
  const manifest = readJson(path.join(dir, 'manifest.json'))
  assert.deepEqual([manifest.commit, manifest.stories.map((story) => story.image.hash)], [git(app, 'rev-parse', 'HEAD'), [`${PILL_ID}@pr`, `${TABS_ID}@main`]])
  assert.deepEqual(readJson(path.join(dir, 'recaptures', 'latest.json')).check, { atRisk: 1, picked: [], why: 'a radius moves nothing around it', left: [TABS_ID] })
})

test('a choice is of one code: after a new commit the states at risk are listed again, and the old choice is not taken', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prWith(rounderPill)
  await gate(hub, stoppingCapture(dir, app, []))
  changeCode(app, PILL, 'borderRadius: 8', 'borderRadius: 4')
  commit(app, 'rounder still')
  const calls = []
  const report = await gate(hub, stoppingCapture(dir, app, calls), pick([TABS_ID]))
  assert.deepEqual([report.status, report.message.split('\n')[0]], ['choose', 'mobile: 1 state uses what changed, and none was captured again: choose which to check. No stamp yet. The choice given was made for another list.'])
  assert.deepEqual(askedFor(calls), [only(PILL_ID), `took ${PILL_ID}`])
})

test('a pick the gate did not list, or more picks than the cap, is refused before any capture', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prWith(rounderPill)
  await gate(hub, stoppingCapture(dir, app, []))
  const none = async () => assert.fail('nothing is captured')
  const unknown = await gate(hub, none, pick(['atoms-badge--default', TABS_ID]))
  assert.deepEqual([unknown.status, unknown.message], ['refused', `--check names atoms-badge--default, not among the states at risk: they are listed in ${path.join(dir, 'gate-check.json')}. No stamp.`])
  const file = path.join(dir, 'gate-check.json')
  const choice = readJson(file)
  const many = Array.from({ length: 13 }, (_, at) => `atoms-row--r${at}`)
  writeFileSync(file, JSON.stringify({ ...choice, atRisk: [{ file: 'components/row.tsx', steps: 1, states: many, uses: [PILL] }] }))
  const past = await gate(hub, none, pick(many))
  assert.deepEqual([past.status, past.message], ['refused', '--check names 13 states of mobile, and 12 is the most: keep those the change may break first. No stamp.'])
})

test('a file with no story of its own (a helper) puts what uses it at risk at once; the picked state that changed lists nothing more', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prWith((root) => changeCode(root, CN, '.join(" ")', '.join("  ")'))
  const calls = []
  const capture = stoppingCapture(dir, app, calls)
  const first = await gate(hub, capture)
  assert.equal(first.status, 'choose', first.message)
  assert.deepEqual(first.message.split('\n').slice(0, 4), [
    'mobile: 1 state uses what changed, and none was captured again: choose which to check. No stamp yet.',
    `Changed, with no story of main's to compare with: ${CN}`,
    'At risk, the nearest first:',
    `  ${TABS_FILE}: ${TABS_ID}`,
  ])
  assert.deepEqual(calls, [], 'no state is the helper’s own')
  const second = await gate(hub, capture, pick([TABS_ID]))
  assert.equal(second.status, 'stamped', second.message)
  assert.deepEqual(askedFor(calls), [only(TABS_ID), `took ${TABS_ID}`])
})

test('a change that shows nowhere (a comment, a type) captures nothing and puts nothing at risk', { skip: NEEDS_DEPS }, async () => {
  const { hub } = await prWith((root) => {
    changeCode(root, PILL, '/** A rounded label. */', '/** The rounded label. */')
    changeCode(root, PILL, '  size?: number;', '  size?: number;\n  weight?: number;')
  })
  const report = await gate(hub, async () => assert.fail('nothing is captured'))
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(notesOn(report), [])
})

test('an own state that fails fails the gate first: the AI is not asked about what uses it', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prWith(rounderPill)
  const report = await gate(hub, failingCapture(dir, fakeCapture(dir, app, []), { [PILL_ID]: 'the screen never settled' }))
  assert.deepEqual([report.status, report.message.split('\n')[1]], ['failed', `  ios/${PILL_ID}: timeout: the screen never settled`])
  assert.equal(existsSync(path.join(dir, 'gate-check.json')), false)
})

test('a component that had no story, and gets its first with the change, has nothing to compare: what uses it is at risk', { skip: NEEDS_DEPS }, async () => {
  // main: the tabs draw a chip, which has no story of its own.
  const CHIP = 'components/atoms/chip/chip.tsx'
  const app = appRepo()
  mkdirSync(path.join(app, 'components', 'atoms', 'chip'), { recursive: true })
  writeFileSync(path.join(app, CHIP), 'export const Chip = ({ label }: { label: string }) => <div style={{ padding: 4 }}>{label}</div>;\n')
  changeCode(app, TABS_FILE, 'import { Text } from "../../atoms/text";', 'import { Text } from "../../atoms/text";\nimport { Chip } from "../../atoms/chip/chip";')
  changeCode(app, TABS_FILE, '      <Text className="text-[#fff]">', '      <Chip label="new" />\n      <Text className="text-[#fff]">')
  commit(app, 'a chip in the tabs')
  const { hub, dir } = hubOver(app)
  writeCapture(dir, app)
  await sigma.runHubBuild({ hub })
  await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => MAIN_AT })
  git(app, 'checkout', '-qb', 'work')
  changeCode(app, CHIP, 'padding: 4', 'padding: 12')
  writeFileSync(path.join(app, '.storybook/stories/atoms/badge.stories.tsx'), "import { Chip } from '../../../components/atoms/chip/chip'\n\nconst meta = { title: 'Atoms/Badge', component: Chip } as const\nexport default meta\n\nexport const Default = { args: { label: 'new' } }\n")
  commit(app, 'a wider chip, and its first story')
  const report = await gate(hub, fakeCapture(dir, app, [], 'pr', ['atoms-badge--default', PILL_ID, TABS_ID]))
  assert.deepEqual([report.status, report.message.split('\n').slice(0, 4)], [
    'choose',
    ['mobile: 1 state uses what changed, and none was captured again: choose which to check. No stamp yet.', `Changed, with no story of main's to compare with: ${CHIP}`, 'At risk, the nearest first:', `  ${TABS_FILE}: ${TABS_ID}`],
  ])
})

test('the second command keeps what the first was given: the files accepted, the states allowed to fail, the wait', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prWith((root) => {
    rounderPill(root)
    writeFileSync(path.join(root, 'babel.config.js'), 'module.exports = {}\n')
  })
  const given = { accept: ['babel.config.js'], allowFailed: ['a--x', 'b--y'], lockWait: 60 }
  const first = await gate(hub, stoppingCapture(dir, app, []), given)
  assert.equal(first.message.split('\n').at(-1), `  node ${SIGMA} gate --hub ${hub} --app mobile --lock-wait 60 --allow-failed a--x --allow-failed b--y --accept babel.config.js --check none --why '<one line>'`)
})

test('a choice given before any list, or that no app needed, is said as it is', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prWith(rounderPill)
  const early = await gate(hub, stoppingCapture(dir, app, []), pick([TABS_ID]))
  assert.equal(early.message.split('\n')[0], 'mobile: 1 state uses what changed, and none was captured again: choose which to check. No stamp yet. The choice given came before this list.')
  const quiet = await prWith(rounderPill)
  const report = await gate(quiet.hub, unchanged(quiet.dir, quiet.app, []), pick([TABS_ID]))
  assert.deepEqual([report.status, notesOn(report)], ['stamped', ["mobile: the changed code's own state did not change, so the state that uses it was not captured", '--check was not needed: no state was at risk']])
})

test('a list is of one capture config and one baseline too: with another, the states at risk are listed again', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, out } = await prWith(rounderPill)
  await gate(hub, stoppingCapture(dir, app, []))
  const file = path.join(hub, 'sigma', 'mobile', 'capture.json')
  writeFileSync(file, JSON.stringify({ ...readJson(file), devices: { ios: 'iPhone 19 Pro', android: 'example_api36' } }))
  const calls = []
  const report = await gate(hub, stoppingCapture(dir, app, calls), pick([TABS_ID]))
  assert.deepEqual([report.status, askedFor(calls)], ['choose', [only(PILL_ID), `took ${PILL_ID}`]])
  // So is a baseline: one recorded since may hold other states.
  const info = path.join(out, 'baseline', 'mobile', 'baseline.json')
  writeFileSync(info, JSON.stringify({ ...readJson(info), at: AT.toISOString() }))
  assert.equal((await gate(hub, stoppingCapture(dir, app, []), pick([TABS_ID]))).status, 'choose')
})

test('--full after a list is a whole capture: no state main’s board lent to this code is taken for one of its own', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prWith(rounderPill)
  await gate(hub, stoppingCapture(dir, app, []))
  const calls = []
  const report = await gate(hub, stoppingCapture(dir, app, calls), { full: true })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual([calls[0].includes('--resume'), calls.slice(1)], [false, [`took ${PILL_ID}`, `took ${TABS_ID}`]])
})

// ── the split, for every kind of file ──

/** The steps of `change` on the fixture app against its main, each state named. */
async function stepsOfChange(change) {
  const { app, hub, out } = await prWith(change)
  const hubApp = sigma.readHub(hub).apps[0]
  const base = path.join(out, 'baseline', 'mobile')
  const against = await sigma.selectAgainstBaseline(hubApp, hub, { dir: base, commit: git(app, 'rev-parse', 'main'), manifest: readJson(path.join(base, 'manifest.json')) }, { byName: true, accept: ['tailwind.config.js'] })
  assert.equal(against.mode, 'recapture', JSON.stringify(against.unaccounted))
  const steps = sigma.stepsOf({ root: app, selection: against.selection, files: against.files, existed: against.read.existed, graph: against.read.graph, catalog: readJson(path.join(base, 'catalog.json')), declared: against.declared })
  return { own: steps.own.map((state) => state.id), owners: steps.owners, loose: steps.loose, using: steps.using.map((state) => state.id) }
}

test('a component, a story file, an index that passes a renamed file on: each one’s own states come first, and what uses it is kept apart', { skip: NEEDS_DEPS }, async () => {
  assert.deepEqual(await stepsOfChange(rounderPill), { own: [PILL_ID], owners: [{ file: PILL, states: [PILL_ID], added: false }], loose: [], using: [TABS_ID] })
  assert.deepEqual(await stepsOfChange(widerTabs), { own: [TABS_ID], owners: [{ file: TABS_FILE, states: [TABS_ID], added: false }], loose: [], using: [] })
  const STORIES = '.storybook/stories/atoms/pill.stories.tsx'
  const story = await stepsOfChange((root) => changeCode(root, STORIES, 'label: "', 'label: "a '))
  assert.deepEqual(story, { own: [PILL_ID], owners: [{ file: STORIES, states: [PILL_ID], added: false }], loose: [], using: [] })
  const VIEW = 'components/atoms/pill/pill-view.tsx'
  const renamed = await stepsOfChange((root) => {
    git(root, 'mv', PILL, VIEW)
    writeFileSync(path.join(root, PILL_INDEX), 'export * from "./pill-view";\n')
  })
  assert.deepEqual([renamed.own, renamed.loose, renamed.using], [[PILL_ID], [], [TABS_ID]])
})

test('a new file is its importer’s change: an added helper puts nothing at risk on its own; a file added beside another, picked by its name, does', { skip: NEEDS_DEPS }, async () => {
  const added = await stepsOfChange((root) => {
    writeFileSync(path.join(root, 'utils', 'radius.ts'), 'export const radius = (n: number) => n\n')
    changeCode(root, PILL, 'import { Text } from "../text";', 'import { Text } from "../text";\nimport { radius } from "../../../utils/radius";')
    changeCode(root, PILL, 'borderRadius: 9999', 'borderRadius: radius(8)')
  })
  assert.deepEqual([added.own, added.loose, added.using], [[PILL_ID], [], [TABS_ID]])
  const platform = await stepsOfChange((root) => writeFileSync(path.join(root, 'utils', 'cn.ios.ts'), `${readFileSync(path.join(root, CN), 'utf8')}\nexport const ios = true\n`))
  assert.deepEqual([platform.own, platform.loose, platform.using], [[], ['utils/cn.ios.ts'], [TABS_ID]])
})

const selected = (id, ...shows) => ({ id, platforms: ['web'], via: shows, shows })
const NO_CATALOG = { components: [], screens: { screens: [] }, unmatchedStories: [] }

test('on the web a component’s own states are one page per look of it; a token file and Storybook’s preview have none, so every state that shows them is at risk', () => {
  const BUTTON = 'src/components/button.tsx'
  const THEME = 'src/styles/app.css'
  const states = [selected('home--40x60', BUTTON, THEME), selected('about--40x60', BUTTON, THEME), selected('terms--40x60', THEME)]
  // Two looks of the button, the second first seen on the about page; the home page shows it ten times.
  const catalog = { ...NO_CATALOG, components: [{ id: `${BUTTON}#Button`, file: BUTTON, variants: [{ storyId: 'about--40x60', storyFile: 'src/app/about/page.tsx' }] }] }
  const steps = sigma.stepsOf({ root: '/nowhere', selection: { states, gone: [], unreached: [], unmapped: [], uncaptured: [] }, files: [BUTTON, THEME], existed: new Set([BUTTON, THEME]), graph: { files: new Set(), imports: new Map(), resolve: () => [] }, catalog, declared: [] })
  assert.deepEqual({ own: steps.own.map((state) => state.id), owners: steps.owners, loose: steps.loose, using: steps.using.map((state) => state.id) }, { own: ['about--40x60'], owners: [{ file: BUTTON, states: ['about--40x60'], added: false }], loose: [THEME], using: ['home--40x60', 'terms--40x60'] })
})

test('a component whose own states failed on main and fail again has nothing to compare: what uses it is at risk; one of them compared the same is enough to keep it out', () => {
  const risk = (changed, blind, added = false) => sigma.atRisk({ own: [], owners: [{ file: 'a.tsx', states: ['a--x', 'a--y'], added }], loose: [], using: [selected('b--x', 'a.tsx')] }, new Set(changed), new Set(blind)).states.map((state) => state.id)
  assert.deepEqual([risk([], []), risk(['a--x'], []), risk([], ['a--y']), risk([], ['a--x', 'a--y'])], [[], ['b--x'], [], ['b--x']])
  // A component the change adds is its importer's change: what uses it goes through that one.
  assert.deepEqual(risk([], ['a--x', 'a--y'], true), [])
})

test('what changed in a state is said value by value: styles, texts, sizes, and the elements added and removed', () => {
  const box = (type, style, extra = {}) => ({ type, testID: null, className: null, style, text: null, owners: [], box: { x: 0, y: 0, width: 10, height: 10 }, children: [], ...extra })
  const tree = (root) => ({ ...stateTree('a--x', 'main'), root })
  const was = tree(box('View', { backgroundColor: '#111' }, { children: [box('Text', {}, { text: 'Save' }), box('Image', {})] }))
  const is = tree(box('View', { backgroundColor: '#222', opacity: 0.5 }, { box: { x: 0, y: 0, width: 10, height: 14 }, children: [box('Text', {}, { text: 'Save it' }), box('Switch', {})] }))
  assert.deepEqual(sigma.treeChanges(was, is), ['View: backgroundColor "#111" → "#222", opacity none → 0.5, box height 10 → 14', 'View/Text: text "Save" → "Save it"', 'View/Switch: added', 'View/Image: removed'])
  assert.deepEqual(sigma.treeChanges(was, was), [])
})

// ── the refresh: step 1 alone ──

test('a refresh takes again the changed code’s own states, marks what uses them as not checked, and takes a marked one when asked', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, out, main } = await prWith(rounderPill)
  git(app, 'checkout', '-q', 'main')
  git(app, 'merge', '-q', '--ff-only', 'work')
  const base = path.join(out, 'baseline', 'mobile')
  const refresh = (capture, overrides = {}) => sigma.runBaselineRefresh({ hub, ...options({ capture, ...overrides }) })
  const calls = []
  // A list a PR's gate left is of the old baseline.
  writeFileSync(path.join(dir, 'gate-check.json'), '{}')
  const report = await refresh(stoppingCapture(dir, app, calls, { suffix: 'main2' }))
  assert.equal(report.status, 'done', report.message)
  assert.deepEqual([askedFor(calls), report.apps[0].captured], [[only(PILL_ID), `took ${PILL_ID}`], [PILL_ID]])
  // main's board: no list is left, nor the catalog the change was split with.
  assert.deepEqual(['gate-check.json', 'gate-catalog.json'].filter((file) => existsSync(path.join(dir, file))), [])
  assert.deepEqual(notesOn(report), [`mobile: 1 state uses what main changed and was not captured again: ${TABS_ID}. The baseline marks it as not checked since ${main.slice(0, 7)}. To take some: sigma baseline --refresh --check <state>[,<state>…]`])
  assert.deepEqual(readJson(path.join(base, 'not-checked.json')), { [`ios/${TABS_ID}`]: main })

  // A PR that then changes the tabs is told its before is older than the baseline.
  git(app, 'checkout', '-qb', 'tabs')
  widerTabs(app)
  commit(app, 'wider tabs')
  const gated = await gate(hub, stoppingCapture(dir, app, []))
  assert.equal(gated.status, 'stamped', gated.message)
  assert.deepEqual(notesOn(gated), [`mobile: main's capture of ${TABS_ID} (${main.slice(0, 7)}) is older than its baseline: what main changed since shows in it too`])

  // Asked for by name, the marked state is taken, though the baseline is already at main's HEAD.
  git(app, 'checkout', '-q', 'main')
  calls.length = 0
  const named = await refresh(stoppingCapture(dir, app, calls, { suffix: 'main2' }), { check: [TABS_ID, 'atoms-nowhere--x'] })
  assert.deepEqual([named.status, askedFor(calls), named.notes], ['done', [only(TABS_ID), `took ${TABS_ID}`], ["--check atoms-nowhere--x: no app's baseline holds it"]], named.message)
  assert.equal(existsSync(path.join(base, 'not-checked.json')), false)
})

test('a refresh whose own states draw as before marks nothing; recording the same commit again keeps the marks a refresh made', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, out, main } = await prWith(rounderPill)
  git(app, 'checkout', '-q', 'main')
  git(app, 'merge', '-q', '--ff-only', 'work')
  const base = path.join(out, 'baseline', 'mobile')
  const report = await sigma.runBaselineRefresh({ hub, ...options({ capture: unchanged(dir, app, []) }) })
  assert.deepEqual([report.status, notesOn(report), existsSync(path.join(base, 'not-checked.json'))], ['done', [], false], report.message)
  writeFileSync(path.join(base, 'not-checked.json'), JSON.stringify({ [`ios/${TABS_ID}`]: main }))
  await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => AT })
  assert.deepEqual(sigma.readNotChecked(base), { [`ios/${TABS_ID}`]: main })
  assert.equal(readJson(path.join(base, 'baseline.json')).at, AT.toISOString())
  // A state captured since is no older than the baseline: its mark goes.
  const result = path.join(dir, 'results', 'ios', `${TABS_ID}.json`)
  writeFileSync(result, JSON.stringify({ ...readJson(result), durationMs: 4321 }))
  await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => AT })
  assert.deepEqual(sigma.readNotChecked(base), {})
})
