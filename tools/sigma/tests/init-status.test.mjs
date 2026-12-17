// grimoire · tests for `sigma init --status` (spec 2026-12-11 D1, D6): where each app stands in the
// chain init → update → draw → twins → publish → cleanup, read from the files alone, so a stopped run
// resumes at its next step and never captures again what is captured.
//   Run:  node tools/sigma/tests/init-status.test.mjs
// The design folder is written by hand, as `sigma init` writes it: no capture runs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { NEEDS_DEPS, SIGMA, sigma } from './support.mjs'
import { appRepo, git, hubOver } from './gate-support.mjs'

const PAYWALL = 'screens-paywall--monthly'
const PILL = 'atoms-pill--time'

const cli = (...args) => {
  const result = spawnSync(process.execPath, [SIGMA, ...args], { encoding: 'utf8' })
  return [result.status, result.stdout, result.stderr]
}
const write = (file, text) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}
const status = (hub) => {
  const [code, stdout, stderr] = cli('init', '--hub', hub, '--status', '--json')
  assert.deepEqual([code, stderr], [0, ''])
  return JSON.parse(stdout)[0]
}

/** Replaces a state's frame in a file with a drawing of it. */
function draw(file, state) {
  const html = readFileSync(file, 'utf8')
  writeFileSync(file, html.replace(sigma.frameOf(html, state), () => `<div data-sigma-state="${state}" style="width: 40px; height: 50px">drawn</div>`))
}

/** `trees.json` as the writer writes it, of no state. */
const KEPT = `${JSON.stringify({ version: 1, app: 'mobile', platform: 'ios', device: 'iPhone 18 Pro', images: {}, stories: [], catalog: { components: [], screens: { screens: [] }, unmatchedStories: [] } })}\n`

/** A hub whose canvas was written from the app's HEAD: a pill story and a paywall twin, both to draw, a screenshot kept. */
function writtenHub() {
  const app = appRepo()
  const { hub, dir } = hubOver(app)
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const head = git(app, 'rev-parse', 'HEAD')
  const states = [
    { id: PILL, kind: 'component', component: 'Pill', variant: 'Time', source: null, treeHash: 'pill' },
    { id: PAYWALL, kind: 'component', component: 'Paywall', variant: 'Monthly', source: null, treeHash: 'paywall' },
    { id: PAYWALL, kind: 'screen', artboard: `screens/project/${PAYWALL}.dc.html`, source: null, treeHash: 'paywall' },
  ]
  write(path.join(design, 'sigma.json'), `${JSON.stringify({ version: 1, app: 'mobile', platform: 'ios', commit: head, at: '2026-12-11T10:00:00.000Z', system: 'system/project', screens: 'screens/project', pages: [], states, uncaptured: [] })}\n`)
  write(path.join(design, 'trees.json'), KEPT)
  write(path.join(design, 'system/project/design-system.json'), `${JSON.stringify({ v: 3, title: 'mobile components' })}\n`)
  write(path.join(design, 'system/project/components/Pill/preview.html'), `<body>\n${sigma.toDrawFrame(PILL, 'Pill', 40, 50)}\n</body>\n`)
  write(path.join(design, 'system/project/components/Paywall/preview.html'), `<body>\n${sigma.toDrawFrame(PAYWALL, 'Paywall', 40, 50)}\n</body>\n`)
  write(path.join(design, 'screens/project/canvas.json'), `${JSON.stringify({ v: 3, title: 'mobile screens', designSystems: [{ namespace: 'mobile', artifact: null, version: null }] })}\n`)
  write(path.join(design, `screens/project/${PAYWALL}.dc.html`), `<head><link rel="stylesheet" href="ds/mobile/tokens.css"></head>\n<body>\n${sigma.toDrawFrame(PAYWALL, '/paywall', 40, 50)}\n</body>\n`)
  for (const state of [PILL, PAYWALL]) write(path.join(dir, 'draw', state, 'index.json'), `${JSON.stringify({ version: 2, state, frame: { x: 0, y: 0, width: 40, height: 50, scale: 3 } })}\n`)
  write(path.join(dir, 'images', 'shot.png'), 'a screenshot')
  write(path.join(dir, 'draw', 'pictures.json'), `${JSON.stringify({ pictures: [path.join(dir, 'images', 'shot.png')] })}\n`)
  return { app, hub, dir, design, head }
}

test('sigma init --status walks an app through the chain, from the files alone: draw, twins, publish, cleanup, done', { skip: NEEDS_DEPS }, () => {
  const { hub, dir, design, head } = writtenHub()
  const publish = { system: 'create', screens: 'create' }
  assert.deepEqual(status(hub), { name: 'mobile', captured: head, head, keepsTrees: true, toDraw: 2, agents: 2, tokens: 420_000, copies: 0, noBrief: [], publish, kept: 1, next: 'draw' })
  assert.deepEqual(cli('init', '--hub', hub, '--status'), [0, `mobile: up to ${head.slice(0, 7)}, the app's HEAD: 2 frames to draw (2 agents, about 0.4 M tokens), 0 copies; system: create, screens: create; 1 picture kept: next: draw\n`, ''])

  draw(path.join(design, 'system/project/components/Pill/preview.html'), PILL)
  draw(path.join(design, 'system/project/components/Paywall/preview.html'), PAYWALL)
  assert.deepEqual(status(hub), { name: 'mobile', captured: head, head, keepsTrees: true, toDraw: 0, agents: 0, tokens: 0, copies: 1, noBrief: [], publish, kept: 1, next: 'twins' })

  assert.equal(cli('twins', '--hub', hub)[0], 0)
  assert.deepEqual(status(hub), { name: 'mobile', captured: head, head, keepsTrees: true, toDraw: 0, agents: 0, tokens: 0, copies: 0, noBrief: [], publish, kept: 1, next: 'publish' })

  // Published: the system, then the screens canvas naming it.
  const plan = path.join(hub, 'plan.json')
  for (const doc of ['system', 'screens']) {
    writeFileSync(plan, cli('publish', '--hub', hub, '--json')[1])
    assert.equal(cli('publish', '--hub', hub, '--app', 'mobile', '--record', '--doc', doc, '--slug', doc, '--url', `https://claude.ai/artifact/${doc}`, '--version', 'v1', '--plan', plan)[0], 0)
  }
  assert.deepEqual(status(hub), { name: 'mobile', captured: head, head, keepsTrees: true, toDraw: 0, agents: 0, tokens: 0, copies: 0, noBrief: [], publish: { system: 'current', screens: 'current' }, kept: 1, next: 'cleanup' })

  assert.equal(cli('init', '--hub', hub, '--cleanup')[0], 0)
  assert.deepEqual(status(hub), { name: 'mobile', captured: head, head, keepsTrees: true, toDraw: 0, agents: 0, tokens: 0, copies: 0, noBrief: [], publish: { system: 'current', screens: 'current' }, kept: 0, next: 'done' })
  assert.equal(cli('init', '--hub', hub, '--status')[1], `mobile: up to ${head.slice(0, 7)}, the app's HEAD: 0 frames to draw, 0 copies; system: current, screens: current; 0 pictures kept: next: done\n`)

  // A change to the system once published: publish again.
  write(path.join(design, 'system/project/README.md'), '# changed\n')
  assert.deepEqual(status(hub).publish, { system: 'changed', screens: 'current' })
  assert.equal(status(hub).next, 'publish')
  // The status stages nothing: the screens' index is staged by sigma publish alone.
  rmSync(path.join(dir, 'publish'), { recursive: true, force: true })
  status(hub)
  assert.deepEqual(readFileSync(path.join(design, 'screens/project/canvas.json'), 'utf8').includes('"artifact":null'), true)
})

test('sigma init --status sends an app to init when it has no canvas or a frame to draw has no brief, and to update when its code moved on or its trees are not kept', { skip: NEEDS_DEPS }, () => {
  const { app, hub, dir, design, head } = writtenHub()
  rmSync(path.join(dir, 'draw', PILL), { recursive: true })
  assert.deepEqual(status(hub), { name: 'mobile', captured: head, head, keepsTrees: true, toDraw: 1, agents: 1, tokens: 210_000, copies: 0, noBrief: [PILL], publish: { system: 'create', screens: 'create' }, kept: 1, next: 'draw' })
  draw(path.join(design, 'system/project/components/Paywall/preview.html'), PAYWALL)
  assert.equal(cli('twins', '--hub', hub)[0], 0)
  assert.equal(status(hub).next, 'init')

  writeFileSync(path.join(app, 'moved.txt'), 'moved\n')
  git(app, 'add', '.')
  git(app, 'commit', '-qm', 'moved')
  const moved = git(app, 'rev-parse', 'HEAD')
  assert.deepEqual([status(hub).head, status(hub).next], [moved, 'update'])
  assert.equal(cli('init', '--hub', hub, '--status')[1].split(': next: ')[0].startsWith(`mobile: up to ${head.slice(0, 7)}, the app is at ${moved.slice(0, 7)}: `), true)

  // An update records the commit the canvas stands for, though no drawing changed: the chain goes on.
  const record = JSON.parse(readFileSync(path.join(design, 'sigma.json'), 'utf8'))
  write(path.join(design, 'sigma.json'), `${JSON.stringify({ ...record, upTo: moved })}\n`)
  assert.deepEqual([status(hub).captured, status(hub).next], [moved, 'init'])
  // Written before Sigma kept the trees: the update keeps them first.
  rmSync(path.join(design, 'trees.json'))
  assert.deepEqual([status(hub).keepsTrees, status(hub).next], [false, 'update'])
  assert.match(cli('init', '--hub', hub, '--status')[1], /^mobile: up to [0-9a-f]{7}, the app's HEAD, its trees not kept yet: /)

  rmSync(path.join(design, 'sigma.json'))
  assert.deepEqual(status(hub), { name: 'mobile', captured: null, head: moved, keepsTrees: false, toDraw: 0, agents: 0, tokens: 0, copies: 0, noBrief: [], publish: null, kept: 1, next: 'init' })
  assert.deepEqual(cli('init', '--hub', hub, '--status', '--cleanup'), [2, '', `usage: sigma init --hub <dir> [--app <name>] (--full | --only <state>[,<state>…]) [--platform ios|android] [--resume] [--dry-run] [--lock-wait <seconds>]\n       sigma init --hub <dir> [--app <name>] --cleanup [--force]\n       sigma init --hub <dir> [--app <name>] --status [--json]\n`])
})
